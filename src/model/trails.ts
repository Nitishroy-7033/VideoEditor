// The way of a thing or a face through a video, kept on the clip of that video. It can be used for other clips, masks and effects, and be put right by hand.
import type { Item } from './project.ts';

/** Seconds in the file, middle and size in the whole picture (0 to 1), and how sure it was (0 to 1). */
export type TrailSpot = [at: number, x: number, y: number, w: number, h: number, sure: number];
export interface Trail { id: string; name: string; face?: boolean; spots: TrailSpot[] }

const FRAME = 1 / 30;
const GAP = 0.2; // seconds without a spot that count as lost
const UNSURE = 0.6;
const AROUND = 0.5; // seconds before and after that go along when one spot is moved by hand

const tidy = (v: number) => Math.round(v * 1e4) / 1e4;
export const trailOf = (item: Item | undefined, id: string | null | undefined) => item?.trails?.find((t) => t.id === id);

export function newTrail(id: string, trails: Trail[] = [], face: boolean, spots: TrailSpot[]): Trail {
  const word = face ? 'Face' : 'Thing';
  const taken = new Set(trails.map((t) => t.name));
  let n = 1;
  while (taken.has(`${word} ${n}`)) n++;
  return { id, name: `${word} ${n}`, ...(face && { face }), spots: spots.map((s) => s.map(tidy) as TrailSpot) };
}

/** Where it is at a time of the file. Outside of its way: null. */
export function spotAt({ spots }: Trail, at: number): TrailSpot | null {
  if (!spots.length || at < spots[0][0] - GAP || at > spots.at(-1)![0] + GAP) return null;
  const next = spots.findIndex((s) => s[0] >= at);
  if (next <= 0) return next ? spots.at(-1)! : spots[0];
  const [a, b] = [spots[next - 1], spots[next]];
  const k = (at - a[0]) / (b[0] - a[0]);
  return a.map((v, i) => v + (b[i] - v) * k) as TrailSpot;
}

/** Times where it was not found or could be wrong, between these two times of the file. */
export function weakParts({ spots }: Trail, from: number, to: number): { from: number; to: number; lost: boolean }[] {
  const own = spots.filter((s) => s[0] >= from - FRAME && s[0] <= to + FRAME);
  if (!own.length) return [{ from, to, lost: true }];
  const out: { from: number; to: number; lost: boolean }[] = [];
  if (own[0][0] - from > GAP) out.push({ from, to: own[0][0], lost: true });
  own.forEach((s, i) => {
    const before = own[i - 1];
    if (before && s[0] - before[0] > GAP) out.push({ from: before[0], to: s[0], lost: true });
    if (s[5] >= UNSURE) return;
    const last = out.at(-1);
    if (last && !last.lost && s[0] - last.to < GAP) last.to = s[0]; else out.push({ from: s[0], to: s[0], lost: false });
  });
  const end = own.at(-1)![0];
  if (to - end > GAP) out.push({ from: end, to, lost: true });
  return out;
}

/** Followed once more from this time: what comes after it is new, and before it only what was missing. */
export function joinTrail(trail: Trail, spots: TrailSpot[], start: number): Trail {
  const old = trail.spots.filter((s) => s[0] < start - FRAME / 2);
  const before = spots.filter((s) => s[0] < start - FRAME / 2 && !old.some((o) => Math.abs(o[0] - s[0]) < GAP));
  const after = spots.filter((s) => s[0] >= start - FRAME / 2);
  return { ...trail, spots: [...old, ...before, ...after].map((s) => s.map(tidy) as TrailSpot).sort((a, b) => a[0] - b[0]) };
}

/** Moves the spot at this time to another place. Those near it go along, less and less, so the way stays smooth. */
export function fixTrail(trail: Trail, at: number, x: number, y: number): Trail {
  const now = spotAt(trail, at);
  if (!now) return trail;
  const [dx, dy] = [x - now[1], y - now[2]];
  return { ...trail, spots: trail.spots.map((s) => {
    const far = Math.abs(s[0] - at) / AROUND;
    if (far >= 1) return s;
    const k = (1 + Math.cos(far * Math.PI)) / 2;
    return [s[0], tidy(s[1] + dx * k), tidy(s[2] + dy * k), s[3], s[4], far * AROUND < FRAME * 0.6 ? 1 : s[5]];
  }) };
}

/** For a file that runs backward now. */
export const trailsTurned = (trails: Trail[] | undefined, end: number) =>
  trails?.map((t) => ({ ...t, spots: t.spots.map(([at, ...rest]): TrailSpot => [tidy(end - at), ...rest]).reverse() }));
