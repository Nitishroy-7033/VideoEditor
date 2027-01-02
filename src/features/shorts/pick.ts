// How the AI chooses the Shorts: it reads the video piece by piece and marks strong moments, then it joins moments into Shorts.
// A small model makes mistakes with times and sums. So it only names numbers of lines and moments, and the math is done here. Plain functions only.
import { piecesOf, size, type Line } from './lines.ts';

export type Length = '15-30' | '30-60' | '60-90';
export const LENGTHS: Length[] = ['15-30', '30-60', '60-90'];
export const secondsOf = (length: Length) => length.split('-').map(Number) as [number, number];

/** Some lines of the video that are strong. `from`, `to`: first and last line. */
export interface Moment { from: number; to: number; what: string; score: number }
/** One Short. `parts` are played one after the other, each from its first to its last line. */
export interface Short { title: string; why: string; score: number; parts: [number, number][] }
/** A question to the AI and the shape of its answer. */
export interface Ask { text: string; schema: object; most: number }

const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
export const clock = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}:${two((s / 60) % 60)}` : `${Math.floor(s / 60)}`) + `:${two(s % 60)}`;
const whole = { type: 'integer' };
const words = (most: number) => ({ type: 'string', maxLength: most });
const object = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: object, least: number, most: number) => ({ type: 'array', items, minItems: least, maxItems: most });

/* ---------- First: read, and mark the strong moments ---------- */

const PIECE = 3000; // bytes that are read at once. With more, the AI names only what is at the beginning
const SHARED = 8; // lines

/** One question for each piece of the video. The pieces are small, so every part of the video has the same chance. */
export function readAsks(lines: Line[], count: number, length: Length): { piece: [number, number]; ask: Ask }[] {
  const pieces = piecesOf(lines, PIECE, SHARED);
  const each = playedFor(lines, [0, lines.length - 1]) / lines.length;
  return pieces.map((piece) => {
    const [from, to] = piece;
    const all = to - from + 1;
    const [least, longest] = secondsOf(length).map((s) => Math.min(all, Math.max(2, Math.round(s / each))));
    const most = Math.min(4, Math.max(2, Math.ceil((count * 2) / pieces.length)), Math.ceil(all / 4));
    const line = { enum: Array.from({ length: all }, (_, i) => from + i + 1) };
    const text = `Part of the transcript of a long video. Every line begins with its number.

${lines.slice(from, to + 1).map((l, i) => `${from + i + 1}: ${l.text}`).join('\n')}

You are a video editor. Find the ${most} best stories, examples, tips or surprising facts in this part that can stand alone as a short vertical video of ${least} to ${longest} lines. Never choose greetings, thanks or announcements. Somebody who sees only these lines must understand everything, so the first line is where the story is opened, before anything happens in it, and the last line is its result or its lesson.
For each say in a few words what happens, then give its first line, its last line, and a score from 0 to 100 for how much people want to watch it.`;
    return { piece, ask: { text, most: 60 + most * 80, schema: object({ stories: list(object({ what: words(90), first: line, last: line, score: whole }), 1, most) }) } };
  });
}

const number = (v: unknown, low: number, high: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, Math.round(v))) : null);
const text = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const answerOf = (answer: string): Record<string, unknown> => { try { const o = JSON.parse(answer); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const shared = (a: { from: number; to: number }, b: { from: number; to: number }) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from) + 1);

/** What the AI answered for a piece. Numbers outside the piece are left out. */
export function readAnswer(answer: string, [first, last]: [number, number]): Moment[] {
  const got = answerOf(answer).stories;
  return (Array.isArray(got) ? got : []).flatMap((m): Moment[] => {
    const [a, b] = [Number(m?.first) - 1, Number(m?.last) - 1];
    if (!Number.isInteger(a) || !Number.isInteger(b) || Math.min(a, b) < first || Math.min(a, b) > last) return [];
    return [{ from: Math.min(a, b), to: Math.min(last, Math.max(a, b)), what: text(m.what, 120), score: number(m.score, 0, 100) ?? 50 }];
  });
}

/** In the order of the video, no line twice. Of two that share lines the better one stays as it is, the other keeps what is left of it. */
export function tidy(moments: Moment[]): Moment[] {
  const kept: Moment[] = [];
  for (const m of [...moments].sort((a, b) => b.score - a.score || a.from - b.from)) {
    const own = { ...m };
    for (const k of kept) if (shared(own, k)) { if (own.from < k.from) own.to = k.from - 1; else own.from = k.to + 1; }
    if (own.to >= own.from && !kept.some((k) => shared(own, k)) && (own.to - own.from + 1) * 2 >= m.to - m.from + 1) kept.push(own);
  }
  return kept.sort((a, b) => a.from - b.from);
}

const GAP_LINES = 2; // so many lines between two parts are no real gap
/**
 * Moments that touch each other are mostly one thought that the AI told in two. They become one, when one of them is too short for a Short
 * and both together are not too long. Around a very short one, a line or two between them may be missing: it means little alone.
 */
export function touching(lines: Line[], moments: Moment[], length: Length): Moment[] {
  const [least, most] = secondsOf(length);
  const out: Moment[] = [];
  for (const m of moments) {
    const last = out[out.length - 1];
    const all = last ? playedFor(lines, [last.from, m.to]) : 0;
    const shorter = last ? Math.min(playedFor(lines, [last.from, last.to]), playedFor(lines, [m.from, m.to])) : 0;
    const between = last ? m.from - last.to - 1 : 0;
    if (last && all <= most && shorter < least && between <= (shorter < least / 2 ? GAP_LINES : 0)) {
      out[out.length - 1] = { from: last.from, to: m.to, what: last.score >= m.score ? last.what : m.what, score: Math.max(last.score, m.score) };
    } else out.push(m);
  }
  return out;
}

/* ---------- Where a story begins and ends: at the long pauses ---------- */

const CLEAR = 0.25; // seconds that a long pause is longer than a normal one
/**
 * How much the speaker pauses before each line, from 0 (as always) to 1 (something new begins), and the same after the last line.
 * Null when all pauses are alike, so they say nothing.
 */
export function breaksOf(lines: Line[]): number[] | null {
  const gaps = lines.slice(1).map((l, i) => Math.max(0, l.at - lines[i].end));
  const sorted = [...gaps].sort((a, b) => a - b);
  const at = (part: number) => sorted[Math.floor((sorted.length - 1) * part)] ?? 0;
  const [normal, long] = [at(0.5), at(0.93)];
  if (gaps.length < 20 || long - normal < CLEAR) return null;
  return [1, ...gaps.map((g) => Math.min(1, Math.max(0, (g - normal) / (long - normal))) ** 2), 1];
}

const WHOLE = /[.!?।…]["'»)]?$/; // a line that ends with its sentence
const NEARLY = 0.8; // of the least length: a whole story that is a bit short is better than one and a half
/**
 * Gives a moment the beginning and the end of its story. The AI finds what is strong, but it often begins in the middle of it.
 * The best place has a long pause before and after it, few long pauses inside, and nearly the wanted length.
 */
export function framed(lines: Line[], m: Moment, length: Length, breaks: number[]): Moment {
  const [least, most] = secondsOf(length);
  let best = { from: m.from, to: m.to, value: -Infinity };
  // Never in the middle of a sentence. Without full stops in the text all places are alike.
  const open = (i: number) => (i >= 0 && !WHOLE.test(lines[i].text) ? 1 : 0);
  for (let from = m.from; from >= 0 && playedFor(lines, [from, m.from]) <= most; from--) {
    let inside = 0;
    for (let to = from; to < lines.length; to++) {
      if (to > from) inside += breaks[to] ** 2;
      if (to < Math.min(m.to, m.from + 3)) continue;
      const all = playedFor(lines, [from, to]);
      if (all > most) break;
      const short = Math.max(0, least * NEARLY - all) / least;
      const lost = Math.max(0, m.to - to) / (m.to - m.from + 1);
      const value = breaks[from] * 1.3 + breaks[to + 1] - inside * 0.35 - short * 1.5 - lost * 0.6 - (open(from - 1) + open(to)) * 1.5;
      if (value > best.value) best = { from, to, value };
    }
  }
  return { ...m, from: best.from, to: best.to };
}
/** Of stories that share lines only the best one stays. */
export function apart(moments: Moment[]): Moment[] {
  const kept: Moment[] = [];
  for (const m of [...moments].sort((a, b) => b.score - a.score || a.from - b.from)) if (!kept.some((k) => shared(m, k))) kept.push(m);
  return kept.sort((a, b) => a.from - b.from);
}

/* ---------- Then: join moments into Shorts ---------- */

const textOf = (lines: Line[], m: { from: number; to: number }, most: number) => {
  const all = lines.slice(m.from, m.to + 1).map((l) => l.text).join(' ');
  const bytes = size(all); // other scripts need more of them, and more of the room of the AI
  return bytes > most ? `${all.slice(0, Math.floor((all.length * most) / bytes))} …` : all;
};
const MOST_MOMENTS = 36; // more do not fit into one question

/** Only the best moments go into the question, in the order of the video. */
export const shortList = (moments: Moment[]) => [...moments].sort((a, b) => b.score - a.score).slice(0, MOST_MOMENTS).sort((a, b) => a.from - b.from);

/** The moments with their numbers. Questions that begin with the same list are answered faster. */
function listOf(lines: Line[], moments: Moment[]): string {
  const each = Math.min(420, Math.floor(11000 / Math.max(1, moments.length)));
  return moments.map((m, i) => `[${i + 1}] at ${clock(lines[m.from].at)}, ${Math.round(lines[m.to].end - lines[m.from].at)} s: ${textOf(lines, m, each)}`).join('\n');
}

export function chooseAsk(lines: Line[], moments: Moment[], count: number): Ask {
  const text = `These are the strongest moments of one long video. Every moment has a number, its time in the video and its length.
${listOf(lines, moments)}

You are a video editor who makes short vertical videos that people watch to the end. Choose the ${count} best moments for ${count} different Shorts. They must make people stop and watch: a story in which something goes wrong, a surprise or a clear answer is better than a list of advice.
For each Short give the number of its moment, a catchy title of 3 to 8 words in the language of the transcript that is true for this moment, one short sentence why people will watch it, and a score from 0 to 100. Put the best Short first. Use each moment only once.`;
  return { text, most: 150 + count * 130, schema: object({ shorts: list(object({ moment: whole, title: words(80), why: words(160), score: whole }), 1, count) }) };
}

/** Which other moment goes on with the story of moment `own`? `others`: the moments that it may name. */
export function partnerAsk(lines: Line[], moments: Moment[], own: number, others: number[]): Ask {
  const text = `These are the strongest moments of one long video. Every moment has a number, its time in the video and its length.
${listOf(lines, moments)}

A short video is made from moment ${own + 1}:
"${textOf(lines, moments[own], 420)}"

Which other moment goes on with exactly this story or this claim, because it speaks about the same event, person or decision? First say what both have in common, or "nothing". Then give its number, or 0 when there is none.`;
  return { text, most: 100, schema: object({ common: words(90), number: { enum: [0, ...others.map((i) => i + 1)] } }) };
}
export function partnerAnswer(answer: string, others: number[]): number | null {
  const at = Number(answerOf(answer).number) - 1;
  return others.includes(at) ? at : null;
}
/** Do both moments, in the order of the video, tell the same story? First naming what happens makes the small model answer better. */
export function sameAsk(lines: Line[], first: Moment, later: Moment): Ask {
  const text = `First part of a video:
"${textOf(lines, first, 420)}"

A later part of the same video:
"${textOf(lines, later, 420)}"

Name in a few words what happens in the first part, then what happens in the later part. Then say if it is the very same event, person or decision, so that the later part continues the first one.`;
  return { text, most: 130, schema: object({ first: words(70), later: words(70), same: { enum: ['yes', 'no'] } }) };
}
export const sameAnswer = (answer: string) => answerOf(answer).same === 'yes';
/** The moments that could be joined with moment `own`: they are in no Short, and both together are not too long. None when it is long enough alone: a whole story needs no other. */
export const partnersFor = (lines: Line[], moments: Moment[], own: number, used: ReadonlySet<number>, length: Length) => moments.map((_, i) => i)
  .filter((i) => playedFor(lines, [moments[own].from, moments[own].to]) < secondsOf(length)[0] * NEARLY && i !== own && !used.has(i) && playedFor(lines, [moments[own].from, moments[own].to]) + playedFor(lines, [moments[i].from, moments[i].to]) <= secondsOf(length)[1]);

const KEPT_PAUSE = 0.4;
/** How long these lines are when they are played without the long pauses between them. */
export function playedFor(lines: Line[], [from, to]: [number, number]): number {
  let all = 0;
  for (let i = from; i <= to; i++) all += lines[i].end - lines[i].at + (i < to ? Math.min(KEPT_PAUSE, Math.max(0, lines[i + 1].at - lines[i].end)) : 0);
  return all;
}
const playedAll = (lines: Line[], parts: [number, number][]) => parts.reduce((n, p) => n + playedFor(lines, p), 0);

const ENOUGH = 0.5; // a good story that is a bit short is better than one that is filled up with other lines
/**
 * Makes a Short about as long as it was asked for. Too long: the last part goes, then the last lines. Much too short: what is said after its parts comes in.
 * `free` tells if a line may be taken. Nothing is taken from behind a long pause, because something else begins there.
 */
export function fitLength(lines: Line[], parts: [number, number][], length: Length, free: (line: number) => boolean): [number, number][] {
  const [least, most] = secondsOf(length);
  let now = parts.map(([a, b]): [number, number] => [a, b]);
  while (now.length > 1 && playedAll(lines, now) > most && playedAll(lines, now.slice(0, -1)) >= least * ENOUGH) now = now.slice(0, -1);
  for (let last = now[now.length - 1]; playedAll(lines, now) > most && (last[1] > last[0] || now.length > 1); last = now[now.length - 1]) {
    if (last[1] > last[0]) last[1]--; else now.pop();
  }
  const own = (i: number) => now.some(([a, b]) => i >= a && i <= b);
  const near = (i: number, j: number) => !!lines[j] && lines[j].at - lines[i].end < 3;
  // What comes after the last part first, then after the others. Never what is said before a part: its beginning makes people stay.
  while (playedAll(lines, now) < least * ENOUGH) {
    const take = (part: [number, number]) => {
      const next = part[1] + 1;
      if (!near(part[1], next) || own(next) || !free(next) || playedAll(lines, now) + playedFor(lines, [next, next]) > most) return false;
      part[1] = next;
      return true;
    };
    if (![...now].reverse().some(take)) break;
  }
  return now;
}

/** What the AI chose, made right: every moment is used once. Missing Shorts are made from the best moments that are left. `own`: the number of its moment in the list. */
export function chooseAnswer(answer: string, moments: Moment[], count: number): (Short & { own: number })[] {
  const used = new Set<number>();
  const found: (Short & { own: number })[] = [];
  const got = answerOf(answer).shorts;
  for (const s of Array.isArray(got) ? got : []) {
    const own = Number(s?.moment) - 1;
    const m = moments[own];
    if (!m || used.has(own) || found.length >= count) continue;
    used.add(own);
    found.push({ own, title: text(s.title, 80) || m.what || 'Short', why: text(s.why, 160), score: number(s.score, 0, 100) ?? m.score, parts: [[m.from, m.to]] });
  }
  for (const { m, own } of moments.map((m, own) => ({ m, own })).filter(({ own }) => !used.has(own)).sort((a, b) => b.m.score - a.m.score)) {
    if (found.length >= count) break;
    found.push({ own, title: m.what || 'Short', why: '', score: Math.min(m.score, ...found.map((f) => f.score)), parts: [[m.from, m.to]] });
  }
  return found;
}

/* ---------- Then: find where every part begins and ends ---------- */

const AFTER_PART = 7; // lines after a part that are shown too
/** The lines that are shown for a part. */
export const shownFor = (lines: Line[], [from, to]: [number, number]): [number, number] => [from, Math.min(lines.length - 1, to + AFTER_PART)];

/** Asks for every line on its own. Asked for the last line alone, the AI often goes on into the next topic. */
export function endAsk(lines: Line[], title: string, part: [number, number]): Ask {
  const [from, to] = shownFor(lines, part);
  const text = `Below is a part of a transcript. It begins with a story or a thought that fits the title "${title}".
Say for every line if it still belongs to it: "yes" when it goes on with the same story or thought or gives its lesson, "no" when something else begins: another question or topic, an announcement, thanks or a technical note.

${lines.slice(from, to + 1).map((l, i) => `${from + i + 1}: ${l.text}`).join('\n')}`;
  return { text, most: 20 + (to - from + 1) * 12, schema: object(Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [String(from + i + 1), { enum: ['yes', 'no'] }]))) };
}
/** The last line that belongs to the part. At least half of what was found strong stays. Null: the answer cannot be read. */
export function endAnswer(answer: string, lines: Line[], part: [number, number]): number | null {
  const got = answerOf(answer);
  const [from, to] = shownFor(lines, part);
  if (got[from + 1] !== 'yes' && got[from + 1] !== 'no') return null;
  let end = from;
  while (end < to && got[end + 2] === 'yes') end++;
  return Math.max(end, from + Math.ceil((part[1] - from + 1) / 2) - 1);
}

/**
 * Gives every Short its final parts. `ends`: the better last line, for each part of each Short.
 * A part that begins in the middle of a sentence gets its beginning. No line is in two Shorts. `taken`: lines that must not come in.
 */
export function settle(lines: Line[], shorts: Short[], ends: ((number | null)[] | undefined)[], length: Length, taken: [number, number][] = []): Short[] {
  const gone = new Set<number>();
  const mark = ([a, b]: [number, number]) => { for (let i = a; i <= b; i++) gone.add(i); };
  const free = (i: number) => i >= 0 && i < lines.length && !gone.has(i);
  taken.forEach(mark);
  shorts.forEach((s) => s.parts.forEach(mark));
  return shorts.map((s, n) => {
    const better = s.parts.map(([a, b], k): [number, number] => {
      const end = ends[n]?.[k] ?? b;
      const now: [number, number] = [a, Math.min(b, end)];
      while (now[1] < end && free(now[1] + 1)) now[1]++;
      for (let back = 0; back < 2 && free(now[0] - 1) && !WHOLE.test(lines[now[0] - 1].text) && lines[now[0]].at - lines[now[0] - 1].end < 0.9; back++) now[0]--;
      mark(now);
      return now;
    });
    const parts = glue(fitLength(lines, glue(better, free), length, free), free);
    parts.forEach(mark);
    return { ...s, parts };
  });
}
/** Shorts of a few seconds say nothing. Fewer good ones are better. */
export const longEnough = (lines: Line[], shorts: Short[], length: Length) => shorts.filter((s) => playedAll(lines, s.parts) >= secondsOf(length)[0] / 3);

/** The moments that are long enough to choose from. Those of less than half the wanted length come in only when there are too few others. */
export function worth(lines: Line[], moments: Moment[], length: Length, count: number): Moment[] {
  const long = (m: Moment) => playedFor(lines, [m.from, m.to]);
  const some = moments.filter((m) => long(m) >= secondsOf(length)[0] / 3);
  const good = some.filter((m) => long(m) >= secondsOf(length)[0] * ENOUGH);
  const rest = some.filter((m) => !good.includes(m)).sort((a, b) => long(b) - long(a)).slice(0, Math.max(0, count - good.length));
  return [...good, ...rest].sort((a, b) => a.from - b.from);
}

/** Parts that follow each other are one part. A line or two between them come in, because they belong to both. */
function glue(parts: [number, number][], free: (line: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    const between = last ? p[0] - last[1] - 1 : -1;
    if (last && between >= 0 && between <= GAP_LINES && Array.from({ length: between }, (_, i) => last[1] + 1 + i).every(free)) last[1] = p[1]; else out.push([...p]);
  }
  return out;
}

/* ---------- Last: look at the pictures ---------- */

export function lookAsk(short: Short): Ask {
  return {
    text: `These pictures are from one short video with the title "${short.title}". Look at them as a video editor.
Say in a few words what is seen. Then give a score from 0 to 100 for how good the picture is for a short vertical video: 0 is black, empty or so blurred that nothing can be recognized, 50 is normal, also for a screen, slides or a game, 100 is a clear picture of a person or something interesting.`,
    most: 120, schema: object({ seen: words(140), picture: whole }),
  };
}
const EMPTY = 4; // of 255: how much the brightness of a picture with nothing in it differs
/** Is there nothing to see? `pictures`: the brightness of points, 0 to 255. This is measured: the AI also gives 0 to a good picture of a screen. */
export const showsNothing = (pictures: number[][]) => pictures.length > 0 && pictures.every((all) => {
  const middle = all.reduce((n, v) => n + v, 0) / all.length;
  return Math.sqrt(all.reduce((n, v) => n + (v - middle) ** 2, 0) / all.length) < EMPTY;
});
/** The picture counts for a fifth. A Short with a picture that shows nothing (`bad`) falls to the end. */
export function lookAnswer(answer: string, short: Short, bad = false): Short & { seen: string; bad: boolean } {
  const got = answerOf(answer);
  // The AI often gives 0, or more than 100, to a good picture. Such a number says nothing.
  const given = Number(got.picture);
  const picture = given >= 10 && given <= 100 ? given : 50;
  return { ...short, seen: text(got.seen, 140), bad, score: bad ? Math.round(short.score / 2) : Math.round(short.score * 0.8 + picture * 0.2) };
}

/* ---------- Times ---------- */

const BEFORE = 0.12; // seconds kept before the first word and after the last one
const AFTER = 0.3;
/** The parts as seconds in the file. A little room stays around the words, but never so much that the word next to it is heard. */
export function timesOf(lines: Line[], parts: [number, number][], duration: number): [number, number][] {
  return parts.map(([a, b]) => {
    const before = lines[a - 1]?.end ?? 0;
    const after = lines[b + 1]?.at ?? duration;
    const from = Math.max(0, lines[a].at - BEFORE, Math.min(before, lines[a].at));
    return [from, Math.max(from + 0.1, Math.min(duration, lines[b].end + AFTER, Math.max(after, lines[b].end)))];
  });
}
