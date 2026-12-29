/** Work on subtitles: layers for languages, words and their times, joining, cutting, finding, tidying. Plain functions only. */
import { captionsOf, spread, timesOf, wordsOf, type Cue } from './captions.ts';
import { clamp, endOf, lengthOf, newId, newItem, newTrack, noAuto, SHORTEST, type Item, type Project, type TextStyle, type Track } from './project.ts';

/* ---------- Layers ---------- */

/** Every layer with subtitles. The one in the spoken language is first, then its translations. */
export function subtitleTracks(p: Project): Track[] {
  const used = new Set(p.items.filter((i) => i.caption).map((i) => i.track));
  return p.tracks.filter((t) => used.has(t.id) || t.from).sort((a, b) => Number(!!a.from) - Number(!!b.from));
}
export const cuesIn = (p: Project, track: string) => p.items.filter((i) => i.caption && i.track === track).sort((a, b) => a.at - b.at);
export const asCues = (items: Item[]): Cue[] => items.map((i) => ({ at: i.at, end: endOf(i), text: i.text!.content, words: timesOf(i).map((w) => w + i.at), ...(i.speaker && { speaker: i.speaker }) }));

/** One line of the side-by-side list: the original and what stands for it in the other language. Either can be missing. */
export interface Pair { id: string; at: number; one?: Item; two?: Item }
export function pairsOf(p: Project, first: string | undefined, second?: string): Pair[] {
  const ones = first ? cuesIn(p, first) : [];
  if (!second) return ones.map((one) => ({ id: one.id, at: one.at, one }));
  const left = new Map(cuesIn(p, second).map((i) => [i.id, i]));
  const rows: Pair[] = ones.map((one) => {
    const middle = one.at + lengthOf(one) / 2;
    const two = [...left.values()].find((i) => i.twin === one.id) ?? [...left.values()].find((i) => !i.twin && i.at <= middle && endOf(i) > middle);
    if (two) left.delete(two.id);
    return { id: one.id, at: one.at, one, two };
  });
  return [...rows, ...[...left.values()].map((two) => ({ id: two.id, at: two.at, two }))].sort((a, b) => a.at - b.at);
}
/** The original was changed after it was translated. */
export const isOld = (pair: Pair) => !!pair.one && !!pair.two?.was && pair.two.was !== pair.one.text!.content;

/** How far apart the texts of two languages are, as a part of the height. */
const between = (t: TextStyle) => clamp((t.size * t.height * 2 + t.size * 0.6) / 1080, 0.06, 0.3);

/** Adds a layer for a translation, or fills it again. A text that was corrected by hand stays, unless `all`. The original is never touched. */
export function addTranslation(p: Project, source: string, lang: string, name: string, texts: Map<string, string>, all = false): Project {
  const old = p.tracks.find((t) => t.from === source && t.lang === lang);
  if (old?.locked) return p;
  const track = old ?? { ...newTrack('text', p.tracks), name, lang, from: source };
  const there = old ? cuesIn(p, old.id) : [];
  const like = there[0];
  const drop = new Set<string>();
  const added: Item[] = [];
  for (const one of cuesIn(p, source)) {
    const text = texts.get(one.id)?.trim();
    if (!text) continue;
    const known = there.filter((i) => i.twin === one.id);
    if (known.some((i) => i.edited) && !all) continue;
    known.forEach((i) => drop.add(i.id));
    const { style, y } = { style: like?.text ?? one.text!, y: like?.y ?? (one.y > 0.5 ? one.y - between(one.text!) : one.y + between(one.text!)) };
    added.push(newItem({ type: 'text', name: 'Caption', caption: true, track: track.id, at: one.at, end: lengthOf(one), x: one.x, y: clamp(y, 0.04, 0.96), scale: one.scale, tIn: one.tIn, tOut: one.tOut, loop: one.loop, text: { ...style, content: text }, speaker: one.speaker, twin: one.id, was: one.text!.content }));
  }
  return { ...p, tracks: old ? p.tracks : [track, ...p.tracks], items: [...p.items.filter((i) => !drop.has(i.id)), ...added] };
}

/** Subtitles from a file as one more language. Those at the same time as an original belong to it. */
export function importLanguage(p: Project, source: string, lang: string, name: string, cues: Cue[]): Project {
  const like = cuesIn(p, source)[0];
  if (!like || !cues.length) return p;
  const track = { ...newTrack('text', p.tracks), name, lang, from: source };
  const ones = cuesIn(p, source);
  const y = clamp(like.y > 0.5 ? like.y - between(like.text!) : like.y + between(like.text!), 0.04, 0.96);
  const items = cues.map((c) => {
    const middle = (c.at + c.end) / 2;
    const one = ones.find((i) => i.at <= middle && endOf(i) > middle);
    return newItem({ type: 'text', name: 'Caption', caption: true, track: track.id, at: c.at, end: c.end - c.at, x: like.x, y, text: { ...like.text!, content: c.text }, edited: true, ...(one && { twin: one.id, was: one.text!.content }) });
  });
  return { ...p, tracks: [track, ...p.tracks], items: [...p.items, ...items] };
}

/** Which languages are seen in the video. With two of them they stand above each other. */
export const showLanguages = (p: Project, ids: string[]): Project => {
  const all = new Set(subtitleTracks(p).map((t) => t.id));
  return { ...p, tracks: p.tracks.map((t) => (all.has(t.id) ? { ...t, hidden: !ids.includes(t.id) } : t)) };
};

/** Translations get the times of their originals again. Their words stay. */
export function followTimes(p: Project, track: string): Project {
  const ones = new Map(p.items.filter((i) => i.caption).map((i) => [i.id, i]));
  return { ...p, items: p.items.map((i) => { const one = i.track === track && i.twin ? ones.get(i.twin) : undefined; return one ? { ...i, at: one.at, start: 0, end: lengthOf(one) * i.speed, words: undefined } : i; }) };
}

/* ---------- One subtitle ---------- */

const edit = (p: Project, id: string, run: (i: Item) => Item): Project => ({ ...p, items: p.items.map((i) => (i.id === id && i.text ? run(i) : i)) });
const strongOf = (item: Item, to: (n: number) => number | undefined): Item['strong'] => {
  const all = Object.entries(item.strong ?? {}).flatMap(([n, c]) => { const at = to(+n); return at === undefined || at < 0 ? [] : [[at, c] as const]; });
  return all.length ? Object.fromEntries(all) : undefined;
};

/** The place in `now` for each word of `old` that is still there, in the same order. */
function kept(old: string[], now: string[]): Map<number, number> {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || s;
  const [a, b] = [old.map(plain), now.map(plain)];
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out = new Map<number, number>();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) out.set(i++, j++);
    else if (len[i + 1][j] >= len[i][j + 1]) i++; else j++;
  }
  return out;
}

/** A new text. Words that are still there keep their time, new ones are put between them. Marks it as changed by hand. */
export function withText(item: Item, content: string): Item {
  const next = { ...item, edited: true, text: { ...item.text!, content } };
  const [old, now] = [wordsOf(item.text!.content), wordsOf(content)];
  if (!now.length || old.join(' ') === now.join(' ')) return next;
  const same = old.length === now.length; // only corrected, so every word keeps its place
  const place = same ? new Map(old.map((_, i) => [i, i])) : kept(old, now);
  if (!item.words && !item.strong) return next;
  const from = new Map([...place].map(([a, b]) => [b, a]));
  const times = timesOf(item);
  const long = lengthOf(item);
  const at: number[] = now.map((_, i) => (from.has(i) ? times[from.get(i)!] : NaN));
  for (let i = 0; i < at.length; i++) {
    if (!Number.isNaN(at[i])) continue;
    let end = i;
    while (end < at.length && Number.isNaN(at[end])) end++;
    const before = i ? at[i - 1] : 0;
    const after = end < at.length ? at[end] : long;
    const steps = end - i + (i ? 1 : 0);
    for (let k = i; k < end; k++) at[k] = before + ((after - before) * (k - i + (i ? 1 : 0))) / steps;
  }
  return { ...next, words: item.words && at, sure: item.sure && now.map((w, i) => (from.has(i) && old[from.get(i)!] === w ? item.sure![from.get(i)!] : 1)), strong: strongOf(item, (n) => place.get(n)) };
}
export const setText = (p: Project, id: string, content: string) => edit(p, id, (i) => withText(i, content));

/** Changes one word. Several words in its place are fine, none takes it away. */
export const setWord = (p: Project, id: string, n: number, word: string) => edit(p, id, (i) => {
  const all = wordsOf(i.text!.content);
  if (n < 0 || n >= all.length) return i;
  // The breaks between the lines stay where they are.
  let k = -1;
  const content = i.text!.content.replace(/\S+/g, (w) => (++k === n ? word.trim() : w)).replace(/ {2,}/g, ' ').replace(/ *\n */g, '\n').trim();
  return content ? withText(i, content) : i;
});

/** A word begins at another moment, between the words beside it. `into` counts from the start of the subtitle. */
export const setWordTime = (p: Project, id: string, n: number, into: number) => edit(p, id, (i) => {
  const words = [...timesOf(i)];
  if (n < 0 || n >= words.length) return i;
  words[n] = clamp(into, n ? words[n - 1] + 0.02 : 0, (words[n + 1] ?? lengthOf(i)) - 0.02);
  return { ...i, words, edited: true };
});

/** Marks a word, with a color of its own or '' for that of the style. null takes the mark away. */
export const markWord = (p: Project, id: string, n: number, color: string | null) => edit(p, id, (i) => {
  const { [n]: _, ...strong } = i.strong ?? {};
  if (color !== null) strong[n] = color;
  return { ...i, strong: Object.keys(strong).length ? strong : undefined };
});

/** Start and end, as far as the ones beside it leave room. The words stay at their time. */
export function setSpan(p: Project, id: string, at: number, end: number): Project {
  const item = p.items.find((i) => i.id === id);
  if (!item) return p;
  const others = p.items.filter((i) => i.track === item.track && i.id !== id);
  const wall = Math.max(0, ...others.filter((i) => endOf(i) <= item.at + 1e-3).map(endOf));
  const next = Math.min(Infinity, ...others.filter((i) => i.at >= endOf(item) - 1e-3).map((i) => i.at));
  const from = clamp(at, wall, Math.max(wall, next - SHORTEST));
  const to = clamp(end, from + SHORTEST, next);
  return edit(p, id, (i) => ({ ...i, at: from, start: 0, end: (to - from) * i.speed, edited: true, words: i.words?.map((w) => clamp(w + i.at - from, 0, to - from)) }));
}

/** Cuts before a word. Gives the id of the second part. */
export function splitBefore(p: Project, id: string, n: number): [Project, string] | null {
  const item = p.items.find((i) => i.id === id);
  if (!item?.text) return null;
  const words = wordsOf(item.text.content);
  const times = timesOf(item);
  if (n <= 0 || n >= words.length || lengthOf(item) < SHORTEST * 2) return null;
  const cut = clamp(times[n], SHORTEST, lengthOf(item) - SHORTEST);
  const first: Item = { ...item, end: item.start + cut * item.speed, tOut: null, edited: true, text: { ...item.text, content: words.slice(0, n).join(' ') }, words: times.slice(0, n).map((w) => Math.min(w, cut)), sure: item.sure?.slice(0, n), strong: strongOf(item, (k) => (k < n ? k : undefined)) };
  const second: Item = { ...item, id: newId(), at: item.at + cut, start: 0, end: (lengthOf(item) - cut) * item.speed, tIn: null, edited: true, twin: undefined, was: undefined, text: { ...item.text, content: words.slice(n).join(' ') }, words: times.slice(n).map((w) => Math.max(0, w - cut)), sure: item.sure?.slice(n), strong: strongOf(item, (k) => k - n) };
  return [{ ...p, items: p.items.flatMap((i) => (i.id === id ? [first, second] : [i])) }, second.id];
}

/** Joins subtitles of one layer that follow each other. The first keeps its look. */
export function mergeSubtitles(p: Project, ids: string[]): [Project, string] | null {
  const chosen = p.items.filter((i) => ids.includes(i.id) && i.caption && i.text).sort((a, b) => a.at - b.at);
  const [first] = chosen;
  if (chosen.length < 2 || chosen.some((i) => i.track !== first.track)) return null;
  const end = Math.max(...chosen.map(endOf));
  // One that lies between them and is not chosen would be covered.
  if (cuesIn(p, first.track).some((i) => !ids.includes(i.id) && i.at > first.at && i.at < end - 1e-3)) return null;
  let count = 0;
  const strong: Record<number, string> = {};
  for (const i of chosen) { for (const [n, c] of Object.entries(i.strong ?? {})) strong[+n + count] = c; count += wordsOf(i.text!.content).length; }
  const joined: Item = {
    ...first, start: 0, end: (end - first.at) * first.speed, edited: true, tOut: chosen.at(-1)!.tOut,
    text: { ...first.text!, content: chosen.map((i) => i.text!.content).join(' ') },
    words: chosen.flatMap((i) => timesOf(i).map((w) => w + i.at - first.at)),
    sure: chosen.some((i) => i.sure) ? chosen.flatMap((i) => i.sure ?? wordsOf(i.text!.content).map(() => 1)) : undefined,
    strong: Object.keys(strong).length ? strong : undefined,
  };
  return [{ ...p, items: p.items.flatMap((i) => (i.id === first.id ? [joined] : ids.includes(i.id) && chosen.includes(i) ? [] : [i])) }, first.id];
}

/** A new, empty place for a text at this time, as long as there is room for it. Null when another one is already there. */
export function addSubtitle(p: Project, track: string, at: number, style: TextStyle, y: number, content = 'New subtitle'): [Project, string] | null {
  const all = cuesIn(p, track);
  if (all.some((i) => i.at <= at + 1e-3 && endOf(i) > at + SHORTEST)) return null;
  const free = Math.min(...all.filter((i) => i.at > at + 1e-3).map((i) => i.at), at + 2) - at;
  if (free < SHORTEST) return null;
  const item = newItem({ type: 'text', name: 'Caption', caption: true, track, at, end: free, y: all[0]?.y ?? y, x: all[0]?.x ?? 0.5, text: { ...(all[0]?.text ?? style), content }, edited: true });
  return [{ ...p, items: [...p.items, item] }, item.id];
}

/* ---------- Many at once ---------- */

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export interface Finding { exact?: boolean; whole?: boolean }
/** Letters of other scripts count as letters too, so `\b` cannot be used. */
const seeking = (find: string, { exact, whole }: Finding) => new RegExp(whole ? `(?<![\\p{L}\\p{M}\\p{N}])${escaped(find)}(?![\\p{L}\\p{M}\\p{N}])` : escaped(find), exact ? 'gu' : 'giu');
export const findIn = (items: Item[], find: string, how: Finding = {}) => (find.trim() ? items.filter((i) => seeking(find, how).test(i.text!.content)) : []);
export function replaceIn(p: Project, ids: string[], find: string, to: string, how: Finding = {}): [Project, number] {
  let count = 0;
  if (!find.trim()) return [p, 0];
  const items = p.items.map((i) => {
    if (!ids.includes(i.id) || !i.text) return i;
    const content = i.text.content.replace(seeking(find, how), () => { count++; return to; });
    return content === i.text.content ? i : withText(i, content.replace(/ {2,}/g, ' ').trim());
  });
  return [{ ...p, items: items.filter((i) => !i.caption || i.text!.content.trim()) }, count];
}

/** Sounds people make while they think, by language. '' counts for all. */
const FILLERS: Record<string, string[]> = {
  '': ['umm', 'uh', 'uhh', 'uhm', 'hmm', 'mmm'],
  en: ['um', 'erm', 'er', 'ah', 'eh', 'you know', 'i mean', 'sort of', 'kind of'],
  hi: ['मतलब', 'उम', 'अम', 'हम्म'], es: ['este', 'o sea', 'pues'], fr: ['euh', 'heu', 'ben', 'du coup'], de: ['äh', 'ähm', 'halt', 'sozusagen'],
  it: ['cioè', 'ehm'], pt: ['tipo', 'né', 'hum'], ja: ['えっと', 'あの', 'えー'], ru: ['э', 'ну', 'типа'],
};
/** Words that are only sometimes a filler are found just when they stand between commas. */
const SOMETIMES = new Set(['you know', 'i mean', 'sort of', 'kind of', 'este', 'pues', 'halt', 'tipo', 'ну', 'मतलब', 'ben', 'du coup', 'o sea', 'あの', 'sozusagen']);
/** The numbers of the words that are fillers. */
export function fillersIn(text: string, lang = ''): number[] {
  const words = wordsOf(text);
  const plain = words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{M}]/gu, ''));
  const out = new Set<number>();
  for (const filler of [...FILLERS[''], ...(FILLERS[lang || 'en'] ?? [])]) {
    const parts = filler.split(' ');
    for (let i = 0; i + parts.length <= words.length; i++) {
      if (!parts.every((s, k) => plain[i + k] === s)) continue;
      const last = i + parts.length - 1;
      if (SOMETIMES.has(filler) && !(/[,.…]$/.test(words[last]) && (i === 0 || /[,.…?!]$/.test(words[i - 1])))) continue;
      parts.forEach((_, k) => out.add(i + k));
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Takes words out. A subtitle without any left is taken out too. */
export function removeWords(p: Project, id: string, gone: number[]): Project {
  const item = p.items.find((i) => i.id === id);
  if (!item?.text || !gone.length) return p;
  let n = -1;
  const words = wordsOf(item.text.content);
  if (gone.length >= words.length) return { ...p, items: p.items.filter((i) => i.id !== id) };
  const stays = words.map((_, i) => i).filter((i) => !gone.includes(i));
  let content = item.text.content.replace(/\S+/g, (w) => (gone.includes(++n) ? '' : w)).replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n+/g, '\n').trim();
  if (/^\p{Lu}/u.test(words[0]) && gone.includes(0)) content = content.replace(/^\p{L}/u, (c) => c.toUpperCase());
  const times = timesOf(item);
  return edit(p, id, (i) => ({ ...i, edited: true, text: { ...i.text!, content }, words: stays.map((k) => times[k]), sure: i.sure && stays.map((k) => i.sure![k]), strong: strongOf(i, (k) => (stays.includes(k) ? stays.indexOf(k) : undefined)) }));
}
export const removeFillers = (p: Project, ids: string[], lang = ''): [Project, number] => ids.reduce(([now, count], id) => {
  const item = now.items.find((i) => i.id === id);
  const gone = item?.text ? fillersIn(item.text.content, lang) : [];
  return [removeWords(now, id, gone), count + gone.length] as [Project, number];
}, [p, 0] as [Project, number]);

const STOP = /[.!?।…。！？]["'”’)]*$/;
/** Large letters at the start of a sentence, a stop at its end, no space before a comma. Looks at the ones around it, so a sentence over two subtitles stays one. */
export function polish(p: Project, ids: string[], lang = ''): Project {
  const chosen = new Set(ids);
  const next = new Map<string, Item>();
  for (const track of new Set(p.items.filter((i) => chosen.has(i.id)).map((i) => i.track))) {
    const all = cuesIn(p, track);
    all.forEach((item, n) => {
      if (!chosen.has(item.id)) return;
      const before = all[n - 1] && (next.get(all[n - 1].id) ?? all[n - 1]);
      const after = all[n + 1];
      const fresh = !before || STOP.test(before.text!.content) || item.at - endOf(before) > 1.2 || before.speaker !== item.speaker;
      let s = item.text!.content.replace(/[^\S\n]+/g, ' ').replace(/ +([,.!?;:।…])/g, '$1').replace(/([,;:!?])(?=\p{L})/gu, '$1 ').trim();
      s = s.replace(/([.!?…]["'”’)]*\s+)(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
      if (fresh) s = s.replace(/^(["'“‘(]*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());
      if (lang === 'en' || !lang) s = s.replace(/\bi\b(?=$|[\s,.!?;:'’])/g, 'I');
      const ends = !after || after.at - endOf(item) > 1.2 || after.speaker !== item.speaker;
      if (ends && /[\p{L}\p{N}\p{M}]["'”’)]*$/u.test(s)) s += lang === 'hi' || lang === 'mr' ? '।' : lang === 'zh' || lang === 'ja' ? '。' : '.';
      if (s !== item.text!.content) next.set(item.id, { ...withText(item, s), edited: item.edited });
    });
  }
  return next.size ? { ...p, items: p.items.map((i) => next.get(i.id) ?? i) } : p;
}

/** Limits that make subtitles easy to read. */
export const LIMITS = { cps: 20, cpl: 42, lines: 2, least: 0.8 };
export type Limits = typeof LIMITS;
/** Breaks a text at words, so no line has more letters than `most`. Its own breaks stay. */
export const wrapped = (text: string, most?: number): string[] => (!most ? text.split('\n') : text.split('\n').flatMap((line) => {
  const out = [''];
  for (const word of line.split(' ')) {
    if (out.at(-1) && out.at(-1)!.length + 1 + word.length > most) out.push(word);
    else out[out.length - 1] = out.at(-1) ? `${out.at(-1)} ${word}` : word;
  }
  return out;
}));
export interface Measured { cps: number; cpl: number; lines: number; all: number }
export function measure(item: Item): Measured {
  const lines = wrapped(item.text!.content, item.text!.wrap);
  const all = item.text!.content.replace(/\s+/g, ' ').trim().length;
  return { all, lines: lines.length, cpl: Math.max(...lines.map((l) => l.length)), cps: all / Math.max(0.1, lengthOf(item)) };
}
/** What makes it hard to read, in words. */
export const tooMuch = (m: Measured, l: Limits = LIMITS): string[] => [
  ...(m.cps > l.cps ? ['Too fast to read'] : []), ...(m.cpl > l.cpl ? ['A line is too long'] : []), ...(m.lines > l.lines ? ['Too many lines'] : []),
];

/** Time to read: longer where there is room, small holes closed, never into the next one. */
export function retime(p: Project, ids: string[], { cps, least }: Limits = LIMITS): Project {
  const chosen = new Set(ids);
  const next = new Map<string, Item>();
  for (const track of new Set(p.items.filter((i) => chosen.has(i.id)).map((i) => i.track))) {
    const all = cuesIn(p, track);
    all.forEach((item, n) => {
      if (!chosen.has(item.id)) return;
      const wall = all[n + 1]?.at ?? Infinity;
      const want = Math.max(endOf(item), item.at + Math.max(least, measure(item).all / cps));
      const end = Math.min(wall, wall - want < 0.25 ? wall : want);
      if (Math.abs(end - endOf(item)) > 1e-3) next.set(item.id, { ...item, start: 0, end: (end - item.at) * item.speed });
    });
  }
  return next.size ? { ...p, items: p.items.map((i) => next.get(i.id) ?? i) } : p;
}

/** No subtitle stays while nothing is said: it is cut at long pauses and ends soon after its last word. Needs the times of the words. */
export function removeSilence(p: Project, ids: string[], pause = 0.8): Project {
  let now = p;
  for (const id of ids) {
    let own = now.items.find((i) => i.id === id);
    while (own?.words && own.text) {
      const words = wordsOf(own.text.content);
      if (words.length !== own.words.length) break;
      // Nobody needs longer than this for one word.
      const said = (n: number) => 0.25 + words[n].length * 0.07;
      const n = own.words.findIndex((at, i, all) => i > 0 && at - all[i - 1] - said(i - 1) > pause);
      const parts: ReturnType<typeof splitBefore> = n > 0 ? splitBefore(now, own.id, n) : null;
      if (parts) now = parts[0];
      const cut = now.items.find((i) => i.id === own!.id)!;
      const last = wordsOf(cut.text!.content).length - 1;
      const end = Math.max(LIMITS.least, timesOf(cut)[last] + said(last) + 0.3);
      if (end < lengthOf(cut)) now = edit(now, cut.id, (i) => ({ ...i, start: 0, end: end * i.speed }));
      if (!parts) break;
      own = now.items.find((i) => i.id === parts[1]);
    }
  }
  return now;
}

/** Cuts long subtitles, so each has at most this many lines of this many letters. */
export function fitLines(p: Project, ids: string[], cpl: number, lines: number): Project {
  let now = p;
  for (const id of ids) {
    let own: string | null = id;
    while (own) {
      const item = now.items.find((i) => i.id === own);
      own = null;
      if (!item?.text) break;
      const rows = wrapped(item.text.content.replace(/\s+/g, ' ').trim(), cpl);
      if (rows.length <= lines) break;
      const parts = splitBefore(now, item.id, wordsOf(rows.slice(0, lines).join(' ')).length);
      if (parts) [now, own] = parts;
    }
  }
  const chosen = new Set(cueIdsFrom(p, now, ids));
  return { ...now, items: now.items.map((i) => (chosen.has(i.id) && i.text ? { ...i, text: { ...i.text, wrap: cpl } } : i)) };
}
/** The chosen ones and those that came out of them. */
const cueIdsFrom = (before: Project, after: Project, ids: string[]) => { const old = new Set(before.items.map((i) => i.id)); return after.items.filter((i) => ids.includes(i.id) || !old.has(i.id)).map((i) => i.id); };

/** The words that carry the most: long ones, numbers and names. At most one for every four words. */
export function keywordsIn(text: string): number[] {
  const words = wordsOf(text);
  const weight = (w: string, i: number) => {
    const plain = w.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    return plain.length + (/\p{N}/u.test(plain) ? 6 : 0) + (i > 0 && /^\p{Lu}/u.test(plain) && plain.length > 1 ? 4 : 0);
  };
  return words.map((w, i) => ({ i, w: weight(w, i) })).filter((x) => x.w >= 5).sort((a, b) => b.w - a.w).slice(0, Math.max(1, Math.round(words.length / 4))).map((x) => x.i).sort((a, b) => a - b);
}
export const markKeywords = (p: Project, ids: string[]): Project => ({ ...p, items: p.items.map((i) => (ids.includes(i.id) && i.text ? { ...i, strong: Object.fromEntries(keywordsIn(i.text.content).map((n) => [n, i.strong?.[n] ?? ''])) } : i)) });

/** The same change for many. What it changes loses its keyframes. */
export const styleMany = (p: Project, ids: string[], text: Partial<TextStyle>, rest: Partial<Item> = {}): Project => ({
  ...p, items: p.items.map((i) => (ids.includes(i.id) && i.text ? { ...i, ...noAuto(i, ...Object.keys(rest), ...Object.keys(text).map((k) => `text.${k}`)), ...rest, text: { ...i.text, ...text, content: i.text.content } } : i)),
});

/* ---------- Listening again ---------- */

/** Which old ones a new hearing meets: those in its part of the time. Corrected ones count apart. */
export const heardBefore = (p: Project, from: number, to: number) => {
  const there = captionsOf(p).filter((i) => i.at < to - 1e-3 && endOf(i) > from + 1e-3);
  return { all: there, edited: there.filter((i) => i.edited) };
};

/**
 * New subtitles for a part of the time. `keep`: corrected ones stay, and what was heard at their time is left out.
 * Without it the old ones go to a hidden layer, so nothing is lost.
 */
export function clearFor(p: Project, cues: Cue[], from: number, to: number, keep: boolean): [Project, Cue[]] {
  const { all, edited } = heardBefore(p, from, to);
  if (keep || !edited.length) {
    const gone = new Set(all.filter((i) => !i.edited).map((i) => i.id));
    const fits = cues.filter((c) => !edited.some((i) => i.at < (c.at + c.end) / 2 && endOf(i) > (c.at + c.end) / 2))
      .map((c) => edited.reduce((n, i) => (i.at >= c.at && i.at < n.end ? { ...n, end: i.at } : endOf(i) > n.at && i.at < n.at ? { ...n, at: endOf(i) } : n), c))
      .filter((c) => c.end - c.at >= SHORTEST);
    return [{ ...p, items: p.items.filter((i) => !gone.has(i.id)) }, fits];
  }
  const store = { ...newTrack('text', p.tracks), name: 'Subtitles before', hidden: true };
  const moved = new Set(all.map((i) => i.id));
  // They are plain texts there, so they do not count as subtitles any more.
  return [{ ...p, tracks: [...p.tracks, store], items: p.items.map((i) => (moved.has(i.id) ? { ...i, track: store.id, caption: undefined } : i)) }, cues];
}

/** Without word times they are spread again over the whole subtitle. */
export const respread = (item: Item): Item => ({ ...item, words: spread(wordsOf(item.text!.content), 0, lengthOf(item)).map((c) => c.at) });

/** The names of everyone who speaks, in the order they are first heard. */
export const speakersIn = (p: Project) => [...new Set(p.items.filter((i) => i.caption && i.speaker).sort((a, b) => a.at - b.at).map((i) => i.speaker!))];
export const renameSpeaker = (p: Project, from: string, to: string): Project => ({ ...p, items: p.items.map((i) => (i.caption && i.speaker === from ? { ...i, speaker: to.trim() || undefined } : i)) });
