/** Finds the lines of a script in what was said, and puts the last good take of each in the order of the script. Plain functions only. */
import { addCaptions, cuesOf, wordsOf, type Cue } from './captions.ts';
import { endOf, itemById, MAX_STILL, newId, newTrack, trimItem, type Item, type Project, type TextStyle } from './project.ts';
import { shotsForLines } from './shots.ts';

export interface Said { text: string; at: number; end: number }
/** A line of the script and where it was said, on the timeline. `words` has the time of each of its words. */
export interface Take { line: string; item: string; from: number; to: number; score: number; words: Said[] }

const GOOD = 0.65; // the part of a line that has to be right
const NEARLY = 0.12; // a later take wins when it is at most this much worse than the best one
const BEFORE = 0.15; // seconds kept before the first and after the last word
const AFTER = 0.3;
const TOGETHER = 0.8; // lines that were said one after the other with a shorter pause stay one clip

const plain = (word: string) => word.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** Whole sentences and lines. */
export const linesOf = (script: string) => script.split(/\n+|(?<=[.!?।…])\s+/).map((l) => l.trim()).filter((l) => plain(l));

/** All places in `said` that are like this line, by the fewest changed, missing and extra words. `at` has the place of each word of the line, or -1. */
function matches(line: string[], said: string[]): { from: number; to: number; score: number; at: number[] }[] {
  const [n, m] = [line.length, said.length];
  const cost = Array.from({ length: n + 1 }, (_, i) => new Float32Array(m + 1).fill(i));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    cost[i][j] = Math.min(cost[i - 1][j - 1] + (line[i - 1] === said[j - 1] ? 0 : 1), cost[i - 1][j] + 1, cost[i][j - 1] + 1);
  }
  const ends = Array.from({ length: m }, (_, j) => j + 1).filter((j) => 1 - cost[n][j] / n >= (n < 3 ? 1 : GOOD)).sort((a, b) => cost[n][a] - cost[n][b] || a - b);
  const out: { from: number; to: number; score: number; at: number[] }[] = [];
  for (const end of ends) {
    const at = new Array<number>(n).fill(-1);
    let [i, j] = [n, end];
    while (i > 0) {
      const same = j > 0 && line[i - 1] === said[j - 1];
      if (j > 0 && cost[i][j] === cost[i - 1][j - 1] + (same ? 0 : 1)) { if (same) at[i - 1] = j - 1; i--; j--; }
      else if (cost[i][j] === cost[i - 1][j] + 1) i--;
      else j--;
    }
    const hits = at.filter((k) => k >= 0);
    if (!hits.length) continue;
    const [from, to] = [hits[0], hits[hits.length - 1]];
    if (!out.some((o) => from <= o.to && o.from <= to)) out.push({ from, to, score: 1 - cost[n][end] / n, at });
  }
  return out;
}

/** The words of the script get the times of the words that were heard. Those between get a time between. */
function timed(words: string[], at: number[], said: Said[], from: number, to: number): Said[] {
  const starts = words.map((_, i) => (at[i] >= 0 ? said[at[i]].at : NaN));
  for (let i = 0; i < words.length; i++) {
    if (!Number.isNaN(starts[i])) continue;
    let next = i;
    while (next < words.length && Number.isNaN(starts[next])) next++;
    const a = i ? starts[i - 1] : from;
    const b = next < words.length ? starts[next] : to;
    starts[i] = a + (b - a) / (next - i + 1);
  }
  return words.map((text, i) => ({ text, at: starts[i], end: Math.max(starts[i], at[i] >= 0 ? said[at[i]].end : starts[i + 1] ?? to) }));
}

/** The best take of each line. `missing` are the lines that nobody said. */
export function findTakes(p: Project, items: Item[], script: string, heard: Said[]): { takes: Take[]; missing: string[] } {
  const clips = items.map((item) => ({ item, said: heard.filter((w) => plain(w.text) && (w.at + w.end) / 2 >= item.at && (w.at + w.end) / 2 < endOf(item)) })).sort((a, b) => a.item.at - b.item.at);
  const takes: Take[] = [];
  const missing: string[] = [];
  for (const line of linesOf(script)) {
    const words = wordsOf(line).filter(plain);
    const found = clips.flatMap(({ item, said }) => matches(words.map(plain), said.map((w) => plain(w.text))).map((m) => ({ ...m, item, said })));
    const best = Math.max(0, ...found.map((f) => f.score));
    const good = found.filter((f) => f.score >= best - NEARLY).sort((a, b) => a.said[a.from].at - b.said[b.from].at).at(-1);
    if (!good) { missing.push(line); continue; }
    const { item, said } = good;
    const [first, last] = [said[good.from], said[good.to]];
    // Never into the word before or after: that belongs to another take.
    const wallL = good.from ? (said[good.from - 1].end + first.at) / 2 : item.at;
    const wallR = good.to + 1 < said.length ? (last.end + said[good.to + 1].at) / 2 : endOf(item);
    const from = Math.min(first.at, Math.max(item.at, wallL, first.at - BEFORE));
    const to = Math.max(last.end, Math.min(endOf(item), wallR, last.end + AFTER));
    takes.push({ line, item: item.id, from: Math.max(item.at, from), to: Math.min(endOf(item), to), score: good.score, words: timed(words, good.at, said, first.at, last.end) });
  }
  return { takes, missing };
}

/** A new project with only the takes, one after the other, and captions with the words of the script. The `missing` lines go on its shoot list. The project it comes from stays as it is. */
export function roughCut(p: Project, takes: Take[], look: TextStyle, y: number, most: number, missing: string[] = []): Project {
  const parts: { item: string; from: number; to: number; takes: Take[] }[] = [];
  for (const t of takes) {
    const last = parts[parts.length - 1];
    if (last && last.item === t.item && t.from >= last.to - 0.3 && t.from - last.to < TOGETHER) { last.to = t.to; last.takes.push(t); }
    else parts.push({ item: t.item, from: t.from, to: t.to, takes: [t] });
  }
  const track = { ...newTrack('video', []) };
  const items: Item[] = [];
  const cues: Cue[] = [];
  const clips: string[] = []; // the clip of each take
  let at = 0;
  for (const part of parts) {
    const whole: Item = { ...itemById(p, part.item)!, track: track.id, link: undefined, tIn: null, tOut: null };
    const alone: Project = { ...p, tracks: [track], items: [whole] };
    const cut = trimItem(trimItem(alone, whole.id, 'r', part.to), whole.id, 'l', part.from).items[0];
    const shift = at - cut.at;
    const id = newId();
    items.push({ ...cut, id, at });
    clips.push(...part.takes.map(() => id));
    for (const t of part.takes) cues.push(...cuesOf(t.words.map((w) => ({ text: w.text, at: Math.max(at, w.at + shift), end: w.end + shift })), most));
    at += endOf(cut) - cut.at;
  }
  const now = Date.now();
  const made: Project = { ...p, id: newId(), name: `${p.name} rough cut`, created: now, changed: now, tracks: [track, newTrack('audio', [track])], items, markers: [], chapters: [], range: undefined, shots: undefined };
  // What nobody said goes on the shoot list, so the phone asks for it.
  if (missing.length) made.shots = shotsForLines(made, linesOf(p.script ?? ''), takes.map((t) => t.line), clips);
  return addCaptions(made, cues.map((c) => ({ ...c, end: Math.min(c.end, at) })), look, y);
}

/** The videos in which somebody may speak: those of the lowest video layer that has any. */
export function spokenClips(p: Project): Item[] {
  for (const t of [...p.tracks].reverse()) {
    const own = p.items.filter((i) => i.track === t.id && i.type === 'video' && i.source !== MAX_STILL);
    if (t.kind === 'video' && own.length) return own;
  }
  return [];
}
