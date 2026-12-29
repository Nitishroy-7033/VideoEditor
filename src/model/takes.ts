/** Recordings of several devices together: where they go, which one is heard, and the original of a phone in place of its live copy. */
import { endOf, itemById, lengthOf, SHORTEST, sourceAt, splitItem, totalLength, type History, type Item, type Project } from './project.ts';
import type { Whole } from './media.ts';

/** From the playhead on. When a clip is there on one of the layers: behind the whole video, so nothing is covered. */
export function startFor(p: Project, tracks: string[], time: number): number {
  const free = p.items.every((i) => !tracks.includes(i.track) || endOf(i) <= time + 1e-3);
  return free ? time : totalLength(p);
}

export interface Heard { audio: boolean; /** Has a sound at all. */ sound: boolean; /** Hears the room, unlike the sound of the computer. */ room: boolean }
/**
 * Which recordings are heard. Everything in the room hears the same people, and together that sounds hollow.
 * So layers for sound win over cameras, and without one only the first camera is heard. The others are muted, not removed.
 */
export function heardOf(list: Heard[]): boolean[] {
  const mics = list.some((x) => x.audio && x.room && x.sound);
  const first = list.findIndex((x) => x.room && x.sound);
  return list.map((x, i) => x.sound && (!x.room || (mics ? x.audio : i === first)));
}

/** Second `t` of the live copy is second `from + rate * t` of the original. The rate is not exactly 1, because no two clocks run the same. */
export interface Line { from: number; rate: number }

/** One live copy: where it lies, and its place in the original. `sure`: the sound said so, not only the clock. */
export interface Laid { place: number; seconds: number; line: Line; sure: boolean }
/** Where the original lies, by the longest live copy that is sure. All parts of a phone get the same answer, so its hole stays exact. */
export function wholeOf(parts: Laid[]): Whole {
  const { place, line } = parts.reduce((a, b) => ((b.sure ? 1e6 : 0) + b.seconds > (a.sure ? 1e6 : 0) + a.seconds ? b : a));
  return { zero: place - line.from / line.rate, rate: line.rate };
}
/** Second 0 of a live copy that lies at `place`, in the original. */
export const lineIn = (whole: Whole, place: number): Line => ({ from: (place - whole.zero) * whole.rate, rate: whole.rate });
/** Where a recording lies whose second `t` is second `line.from + line.rate * t` of another one. */
export const besides = (other: Whole, line: Line): Whole => ({ zero: other.zero + line.from / other.rate, rate: other.rate / line.rate });

function moved(item: Item, line: Line, file: { id: string; name: string; duration: number }): Item {
  const to = (t: number) => line.from + line.rate * t;
  let next: Item = {
    ...item, media: file.id, name: file.name, source: file.duration, start: to(item.start), end: to(item.end), speed: item.speed * line.rate,
    ramp: item.ramp?.map((r) => ({ ...r, at: to(r.at) })),
    steady: item.steady && { ...item.steady, from: to(item.steady.from), to: to(item.steady.to), at: item.steady.at.map(to) },
  };
  if (next.start < 0) next = { ...next, at: next.at - next.start / next.speed, start: 0 };
  if (next.end > file.duration) next = { ...next, end: file.duration };
  // Almost nothing of this clip is in the original. Then the live copy is better than nothing.
  return next.end - next.start < Math.min(SHORTEST, (item.end - item.start) / 2) ? item : next;
}

const KEPT = 0.75; // seconds. Less than this at an end is let go, more stays with the live picture

/** The moment at which a clip shows this second of its file. */
function momentOf(item: Item, second: number): number {
  let [low, high] = [0, lengthOf(item)];
  for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (sourceAt(item, mid) < second) low = mid; else high = mid; }
  return item.at + low;
}

/**
 * Puts the original under every clip of the live copy. Cuts, places and looks stay.
 * A phone starts a new file when one is full. Then each original covers only a part, and the clip is cut there.
 */
export function takeOriginal(p: Project, live: string, line: Line, file: { id: string; name: string; duration: number }): Project {
  const has = (i: Item): boolean => i.media === live || !!i.merged?.some(has);
  if (!p.items.some(has)) return p;
  const [first, last] = [-line.from / line.rate, (file.duration - line.from) / line.rate]; // what it covers, in seconds of the live copy
  const away = (i: Item) => i.start >= last - SHORTEST || i.end <= first + SHORTEST;
  let q = p;
  for (const { id } of p.items.filter((i) => i.media === live && !away(i))) {
    for (const [second, own] of [[first, 'after'], [last, 'before']] as const) {
      const item = itemById(q, id)!;
      if ((own === 'after' ? second - item.start : item.end - second) < KEPT || second <= item.start || second >= item.end) continue;
      const cut = splitItem(q, id, momentOf(item, second));
      if (!cut) continue;
      q = cut[0];
      if (own === 'before') continue;
      // The part behind the cut is the one that goes on, so it keeps the id for the second cut.
      const part = `${id}-live`;
      q = { ...q, items: q.items.map((i) => (i.id === id ? { ...i, id: part } : i.id === cut[1] ? { ...i, id } : i)) };
    }
  }
  const put = (i: Item): Item => {
    const next = i.merged?.some(has) ? { ...i, merged: i.merged.map(put) } : i;
    return next.media === live && !away(next) ? moved(next, line, file) : next;
  };
  return { ...q, items: q.items.map(put) };
}

/** The same change in every step of the history, so that Undo never brings the live copy back. */
export const inHistory = (h: History, fn: (p: Project) => Project): History => ({ ...h, past: h.past.map(fn), now: fn(h.now), future: h.future.map(fn) });

/** Bits a second of a live picture and of a sound. */
export const LIVE_BITS = 8e6;
export const SOUND_BITS = 160e3;
/** Seconds that still fit on the disk. A part of it stays free, because the finished files are copied once. */
export const roomFor = (free: number, pictures: number, sounds: number, bits = pictures * LIVE_BITS) => Math.max(0, free - 1e9) / 2 / (Math.max(1, bits + sounds * SOUND_BITS) / 8);
