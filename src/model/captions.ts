/** Captions: texts with a time. Reads and writes SRT, and cuts a long text into short pieces. */
import { endOf, newItem, newTrack, SHORTEST, type Item, type Project, type TextStyle } from './project.ts';

export interface Cue { at: number; end: number; text: string }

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

export const captionsOf = (p: Project) => p.items.filter((i) => i.caption).sort((a, b) => a.at - b.at);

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
    added.push(newItem({ type: 'text', name: 'Caption', caption: true, track: track.id, at: c.at, end: end - c.at, y, text: { ...text, content: c.text } }));
  });
  const free = (i: Item) => i.track !== track.id || !added.some((a) => a.at < endOf(i) - 1e-4 && i.at < endOf(a) - 1e-4);
  return { ...p, tracks: known ? p.tracks : [track, ...p.tracks], items: [...p.items.filter(free), ...added] };
}

/** Gives all captions the look and the place of this one. Their words and times stay. */
export function styleCaptions(p: Project, from: Item): Project {
  if (!from.text) return p;
  const { text, x, y, scale, turn, tIn, tOut, loop, opacity } = from;
  return { ...p, items: p.items.map((i) => (i.caption && i.text ? { ...i, x, y, scale, turn, tIn, tOut, loop, opacity, text: { ...text, content: i.text.content } } : i)) };
}
