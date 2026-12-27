// Turns the way of a tracked thing into keyframes. They are normal keyframes, so everything can be changed afterwards.
import { clamp, endOf, type Item, type Stop } from './project.ts';

/** Where the thing is at a time of the project. x and y are 0 to 1 of the scene, `size` is 1 at the start. */
export interface Spot { time: number; x: number; y: number; size: number }

/** Takes away the trembling of a detector: each place becomes the average of its neighbours. */
export function steady(spots: Spot[], reach = 3): Spot[] {
  return spots.map((s, i) => {
    const n = Math.min(reach, i, spots.length - 1 - i); // as many on both sides, so nothing lags behind
    const near = spots.slice(i - n, i + n + 1);
    const mean = (key: 'x' | 'y' | 'size') => near.reduce((sum, v) => sum + v[key], 0) / near.length;
    return { time: s.time, x: mean('x'), y: mean('y'), size: mean('size') };
  });
}

/** Leaves out the points that lie on a straight way between their neighbours. */
export function fewer(spots: Spot[], most = 0.0025): Spot[] {
  if (spots.length < 3) return spots;
  const [a, b] = [spots[0], spots.at(-1)!];
  let [far, at] = [0, 0];
  for (let i = 1; i < spots.length - 1; i++) {
    const s = spots[i];
    const k = (s.time - a.time) / (b.time - a.time);
    const off = Math.max(Math.abs(s.x - a.x - (b.x - a.x) * k), Math.abs(s.y - a.y - (b.y - a.y) * k), Math.abs(s.size - a.size - (b.size - a.size) * k) / 6);
    if (off > far) [far, at] = [off, i];
  }
  return far <= most ? [a, b] : [...fewer(spots.slice(0, at + 1), most).slice(0, -1), ...fewer(spots.slice(at), most)];
}

const stopsOf = (spots: Spot[], from: number, value: (s: Spot) => number): Stop[] => spots.map((s) => ({ at: s.time - from, value: value(s), ease: 'linear' }));

/** The item keeps its distance to the thing, as it is at `now`. With `grow` it also gets larger and smaller with it. */
export function followKeys(item: Item, spots: Spot[], now: number, grow: boolean): Pick<Item, 'auto'> {
  const here = spots.reduce((a, b) => (Math.abs(b.time - now) < Math.abs(a.time - now) ? b : a));
  const [dx, dy] = [item.x - here.x, item.y - here.y];
  const few = fewer(spots.filter((s) => s.time >= item.at - 1e-3 && s.time <= endOf(item) + 1e-3));
  const size = (s: Spot) => (grow ? s.size / here.size : 1);
  const stops = (value: (s: Spot) => number) => stopsOf(few, item.at, value);
  return { auto: {
    ...item.auto, x: stops((s) => clamp(s.x + dx * size(s), -0.5, 1.5)), y: stops((s) => clamp(s.y + dy * size(s), -0.5, 1.5)),
    ...(grow && { scale: stops((s) => item.scale * size(s)) }),
  } };
}

/** The same for the mask of the clip. The spots are places in its own picture here. */
export function followMask(item: Item, spots: Spot[], now: number, grow: boolean): Partial<Item> {
  if (!item.mask) return {};
  const here = spots.reduce((a, b) => (Math.abs(b.time - now) < Math.abs(a.time - now) ? b : a));
  const { x, y, w, h } = item.mask;
  const few = fewer(spots);
  const stops = (value: (s: Spot) => number) => stopsOf(few, item.at, value);
  return { auto: { ...item.auto, 'mask.x': stops((s) => x + s.x - here.x), 'mask.y': stops((s) => y + s.y - here.y), ...(grow && { 'mask.w': stops((s) => (w * s.size) / here.size), 'mask.h': stops((s) => (h * s.size) / here.size) }) } };
}

/** A drawn line as a mask: its box, and the points inside this box from -1 to 1. */
export function drawnMask(points: [number, number][]): { x: number; y: number; w: number; h: number; points: [number, number][] } {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [w, h] = [Math.max(0.01, r - l), Math.max(0.01, b - t)];
  const [x, y] = [(l + r) / 2, (t + b) / 2];
  return { x, y, w, h, points: points.map(([px, py]) => [((px - x) / w) * 2, ((py - y) / h) * 2]) };
}

/** A way drawn in the scene as keyframes over the whole clip, at an even speed. */
export function pathKeys(item: Item, points: [number, number][]): Pick<Item, 'auto'> {
  const far = [0];
  for (let i = 1; i < points.length; i++) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = endOf(item) - item.at;
  const spots = points.map(([x, y], i) => ({ time: (far[i] / (far.at(-1) || 1)) * length, x, y, size: 1 }));
  const few = fewer(spots, 0.004);
  return { auto: { ...item.auto, x: stopsOf(few, 0, (s) => s.x), y: stopsOf(few, 0, (s) => s.y) } };
}
