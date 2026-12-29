/** Captions: texts with a time. Reads and writes SRT, and cuts a long text into short pieces. */
import { endOf, lengthOf, newItem, newTrack, noAuto, SHORTEST, type Item, type Project, type TextStyle } from './project.ts';

/** `words`: when each word is said, in the same time as `at`. */
export interface Cue { at: number; end: number; text: string; words?: number[]; /** How sure the model was of each word. */ sure?: number[]; speaker?: string }

const STAMP = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;
const seconds = (s: string) => {
  const m = STAMP.exec(s);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : NaN;
};

/** Reads SRT, and WebVTT as well. */
export function parseSrt(source: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const n = lines.findIndex((l) => l.includes('-->'));
    if (n < 0) continue;
    const [from, to] = lines[n].split('-->');
    const at = seconds(from);
    const end = seconds(to);
    const text = lines.slice(n + 1).join('\n').replace(/<[^>]+>|\{\\[^}]*\}/g, '').trim();
    if (text && end > at) cues.push({ at, end, text });
  }
  return cues.sort((a, b) => a.at - b.at);
}

export function toSrt(cues: Cue[]): string {
  const stamp = (s: number) => {
    const ms = Math.round(s * 1000);
    const p = (n: number, size = 2) => String(Math.floor(n)).padStart(size, '0');
    return `${p(ms / 3600000)}:${p((ms / 60000) % 60)}:${p((ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  return cues.map((c, i) => `${i + 1}\n${stamp(c.at)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');
}

/** Cuts a text at its line breaks and sentences, then at words. No piece is longer than `most` letters, except one long word. */
export function cutText(text: string, most: number): string[] {
  const out: string[] = [];
  for (const part of text.split(/\n+|(?<=[.!?।…])\s+/)) {
    let line = '';
    for (const word of part.trim().split(/\s+/)) {
      if (line && line.length + 1 + word.length > most) { out.push(line); line = ''; }
      line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  return out;
}

/** Spreads pieces over a time. A longer piece is shown longer. */
export function spread(pieces: string[], from: number, to: number): Cue[] {
  const weight = (s: string) => Math.max(6, s.length);
  const all = pieces.reduce((n, s) => n + weight(s), 0);
  let at = from;
  return pieces.map((text) => {
    const end = at + ((to - from) * weight(text)) / all;
    const cue = { at, end, text };
    at = end;
    return cue;
  });
}

export const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** When each word is said, from the start of the clip. Without known times the words are spread over the clip. */
export function timesOf(item: Item): number[] {
  const words = wordsOf(item.text?.content ?? '');
  return item.words?.length === words.length ? item.words : spread(words, 0, lengthOf(item)).map((c) => c.at);
}

/** The number of the word that is said now, or -1 before the first. */
export const wordAt = (item: Item, into: number): number => timesOf(item).filter((at) => at <= into + 1e-3).length - 1;

/** Puts words that were heard together: a new caption at the end of a sentence, at a pause, or when it gets too long. */
export function cuesOf(heard: { text: string; at: number; end: number; sure?: number; speaker?: string }[], most: number): Cue[] {
  const cues: Cue[] = [];
  let open: (Cue & { words: number[] }) | null = null;
  for (const { text, at, end, sure, speaker } of heard) {
    const word = text.trim();
    if (!word) continue;
    if (open && (at - open.end > 0.7 || /[.!?।…]$/.test(open.text) || open.text.length + 1 + word.length > most || open.speaker !== speaker)) open = null;
    if (!open) cues.push((open = { at, end, text: word, words: [at], ...(sure !== undefined && { sure: [sure] }), ...(speaker && { speaker }) }));
    else { open.text += ` ${word}`; open.end = Math.max(end, at); open.words.push(at); if (sure !== undefined) open.sure?.push(sure); }
  }
  // A short caption stays a little longer, so it can be read, but never into the next one.
  cues.forEach((c, i) => { c.end = Math.min(Math.max(c.end + 0.2, c.at + 0.8), cues[i + 1]?.at ?? Infinity); });
  return cues;
}

/** The subtitles in the language that is spoken. Translations have a layer of their own, see subtitles.ts. */
export const captionsOf = (p: Project) => {
  const translated = new Set(p.tracks.filter((t) => t.from).map((t) => t.id));
  return p.items.filter((i) => i.caption && !translated.has(i.track)).sort((a, b) => a.at - b.at);
};

/** Puts captions on their own layer, in place of older ones at the same time. */
export function addCaptions(p: Project, cues: Cue[], text: TextStyle, y: number): Project {
  if (!cues.length) return p;
  const old = captionsOf(p)[0];
  const known = p.tracks.find((t) => t.id === old?.track && !t.locked);
  const track = known ?? { ...newTrack('text', p.tracks), name: 'Captions' };
  const added: Item[] = [];
  cues.forEach((c, i) => {
    // Two captions at the same time would lie on each other.
    const end = Math.min(c.end, cues[i + 1]?.at ?? Infinity);
    if (end - c.at < SHORTEST) return;
    added.push(newItem({ type: 'text', name: 'Caption', caption: true, track: track.id, at: c.at, end: end - c.at, y, text: { ...text, content: c.text }, words: c.words?.map((w) => w - c.at), ...(c.sure && { sure: c.sure }), ...(c.speaker && { speaker: c.speaker }) }));
  });
  const free = (i: Item) => i.track !== track.id || !added.some((a) => a.at < endOf(i) - 1e-4 && i.at < endOf(a) - 1e-4);
  return { ...p, tracks: known ? p.tracks : [track, ...p.tracks], items: [...p.items.filter(free), ...added] };
}

/** Gives all captions the look and the place that this one has now. Their words and times stay. Only its own keyframes stay. */
export function styleCaptions(p: Project, from: Item): Project {
  if (!from.text) return p;
  const { text, x, y, scale, turn, tIn, tOut, loop, opacity } = from;
  return { ...p, items: p.items.map((i) => (i.caption && i.text ? { ...i, ...(i.id !== from.id && noAuto(i, 'x', 'y', 'scale', 'turn', 'opacity', 'loop', 'text')), x, y, scale, turn, tIn, tOut, loop, opacity, text: { ...text, content: i.text.content } } : i)) };
}
