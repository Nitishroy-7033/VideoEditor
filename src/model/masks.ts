// The masks of a clip or an effect layer: a list, worked through from the first to the last.
import { newId, noAuto, type Item, type Mask, type MaskPoint, type Stop } from './project.ts';

/** Masks with their keyframes, as they are copied. */
export interface CopiedMasks { masks: Mask[]; auto: Record<string, Stop[]> }

/** A name that no mask of the clip has: "Mask 1", then "Mask 2" and so on. */
function freeName(masks: Mask[]): string {
  let n = masks.length + 1;
  while (masks.some((m) => m.name === `Mask ${n}`)) n++;
  return `Mask ${n}`;
}
export const newMask = (masks: Mask[] | undefined, from: Partial<Mask>): Mask => ({
  shape: 'circle', x: 0.5, y: 0.5, w: 0.7, h: 0.7, turn: 0, feather: 0, invert: false, how: 'add', ...from, id: newId(), name: freeName(masks ?? []),
});
export const maskOf = (item: Item | undefined, id: string | null) => item?.masks?.find((m) => m.id === id);
/** Those that are switched on. */
export const shownMasks = (item: Pick<Item, 'masks'>): Mask[] => item.masks?.filter((m) => !m.off) ?? [];

/** An empty list is no list, so a clip without masks is the same as before it had one. */
const listOf = (masks: Mask[]) => ({ masks: masks.length ? masks : undefined });
export const withMask = (item: Item, mask: Mask): Pick<Item, 'masks'> => ({ masks: [...(item.masks ?? []), mask] });
export const changeMask = (item: Item, id: string, patch: Partial<Mask>): Pick<Item, 'masks'> => ({ masks: item.masks?.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
export const dropMask = (item: Item, id: string): Pick<Item, 'masks' | 'auto'> => ({ ...listOf((item.masks ?? []).filter((m) => m.id !== id)), ...noAuto(item, `masks.${id}`) });
export const noMasks = (item: Item): Pick<Item, 'masks' | 'auto'> => ({ masks: undefined, ...noAuto(item, 'masks') });
/** One place up or down in the list. The order matters: what is taken away can be added again after it. */
export function moveMask(item: Item, id: string, by: -1 | 1): Pick<Item, 'masks'> {
  const at = item.masks?.findIndex((m) => m.id === id) ?? -1;
  return at < 0 || !item.masks![at + by] ? { masks: item.masks } : placeMask(item, id, at + by);
}
/** To this place in the list. */
export function placeMask(item: Item, id: string, to: number): Pick<Item, 'masks'> {
  const moved = maskOf(item, id);
  if (!moved) return { masks: item.masks };
  const all = item.masks!.filter((m) => m !== moved);
  all.splice(Math.max(0, Math.min(all.length, to)), 0, moved);
  return { masks: all };
}

/** The keyframes of these masks or effects, for ones with other ids. */
export const keysFor = (list: 'masks' | 'effects', auto: Item['auto'], ids: Map<string, string>) => Object.fromEntries(Object.entries(auto ?? {}).flatMap(([path, stops]) => {
  const [top, id, ...rest] = path.split('.');
  return top === list && ids.has(id) ? [[[list, ids.get(id), ...rest].join('.'), structuredClone(stops)]] : [];
}));
export const copyMasks = (item: Item): CopiedMasks => ({ masks: structuredClone(item.masks ?? []), auto: keysFor('masks', item.auto, new Map((item.masks ?? []).map((m) => [m.id, m.id]))) });
/** The copied masks take the place of those that are there. */
export function pasteMasks(item: Item, copied: CopiedMasks): Pick<Item, 'masks' | 'auto'> {
  const ids = new Map(copied.masks.map((m) => [m.id, newId()]));
  const auto = { ...noAuto(item, 'masks').auto, ...keysFor('masks', copied.auto, ids) };
  return { ...listOf(structuredClone(copied.masks).map((m) => ({ ...m, id: ids.get(m.id)! }))), auto: Object.keys(auto).length ? auto : undefined };
}
/** A second one like it, a little beside it and right after it. */
export function twinMask(item: Item, id: string): { id: string; change: Pick<Item, 'masks' | 'auto'> } | null {
  const mask = maskOf(item, id);
  if (!mask) return null;
  const twin = { ...newMask(item.masks, { ...structuredClone(mask), x: mask.x + 0.05 }) };
  const auto = { ...item.auto, ...keysFor('masks', item.auto, new Map([[id, twin.id]])) };
  return { id: twin.id, change: { masks: item.masks!.flatMap((m) => (m.id === id ? [m, twin] : [m])), auto: Object.keys(auto).length ? auto : undefined } };
}

/* ---------- The line of a shape ---------- */

const f = (v: number) => Number(v.toFixed(5));
const through = (points: readonly (readonly [number, number])[]) => `M${points.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
const round = (n: number, inner?: number) => Array.from({ length: inner ? n * 2 : n }, (_, i) => {
  const r = inner && i % 2 ? inner : 1;
  const a = (i * (inner ? 1 : 2) * Math.PI) / n - Math.PI / 2;
  return [Math.cos(a) * r, Math.sin(a) * r] as const;
});
/** From one point to the next. With handles the line is curved: the one of a point shows forward, its mirror backward. */
export function bent(points: MaskPoint[], closed = true): string {
  if (!points.length) return '';
  const way = points.slice(closed ? 0 : 1).map((_, i) => {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a[2] && !a[3] && !b[2] && !b[3]) return `L${f(b[0])} ${f(b[1])}`;
    return `C${f(a[0] + (a[2] ?? 0))} ${f(a[1] + (a[3] ?? 0))} ${f(b[0] - (b[2] ?? 0))} ${f(b[1] - (b[3] ?? 0))} ${f(b[0])} ${f(b[1])}`;
  });
  return `M${f(points[0][0])} ${f(points[0][1])}${way.join('')}${closed ? 'Z' : ''}`;
}
/** A shape as an SVG path in a box from -1 to 1. The picture and the outline over it are both drawn from this. */
export function shapeLine({ shape, points, sides, lines }: Pick<Mask, 'shape' | 'points' | 'sides' | 'lines'>): string {
  switch (shape) {
    case 'circle': return 'M1 0A1 1 0 1 1 -1 0A1 1 0 1 1 1 0Z';
    case 'round': return 'M-.65 -1H.65A.35 .35 0 0 1 1 -.65V.65A.35 .35 0 0 1 .65 1H-.65A.35 .35 0 0 1 -1 .65V-.65A.35 .35 0 0 1 -.65 -1Z';
    case 'heart': return 'M0 1C-1.9 -.15 -.9 -1.6 0 -.6C.9 -1.6 1.9 -.15 0 1Z';
    case 'star': return through(round(5, 0.42));
    case 'polygon': return through(round(Math.round(Math.max(3, Math.min(12, sides ?? 6)))));
    case 'diamond': return 'M0 -1L1 0L0 1L-1 0Z';
    case 'radial': return shapeLine({ shape: 'circle' });
    case 'half': return 'M-20 -20H20V0H-20Z'; // everything above a line
    case 'path': return bent(points ?? []);
    case 'brush': return (lines ?? []).map((line) => `M${line.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}${line.length < 2 ? 'h.0001' : ''}`).join('');
    default: return 'M-1 -1H1V1H-1Z';
  }
}
/** A shape as points that can be moved. Null when it is not made of points. */
export function pointsOf(mask: Mask): MaskPoint[] | null {
  const k = 0.5523; // four curves that look like a circle
  switch (mask.shape) {
    case 'path': return mask.points ?? null;
    case 'circle': return [[0, -1, k, 0], [1, 0, 0, k], [0, 1, -k, 0], [-1, 0, 0, -k]];
    case 'rect': case 'round': return [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    case 'diamond': return [[0, -1], [1, 0], [0, 1], [-1, 0]];
    case 'star': return round(5, 0.42).map(([x, y]) => [x, y]);
    case 'polygon': return round(Math.round(mask.sides ?? 6)).map(([x, y]) => [x, y]);
    default: return null;
  }
}
/** Shapes that fade over their whole size: from the upper side of the box to the lower one, or from the middle to the edge. */
export const isFade = (m: Pick<Mask, 'shape'>) => m.shape === 'linear' || m.shape === 'radial';
/** Shapes without a line around them that a border could follow: painted ones, those that fade, and what is found in the picture. */
export const isLoose = (m: Pick<Mask, 'shape'>) => m.shape === 'brush' || m.shape === 'person' || isFade(m);

/** One more painted line, in places of the picture from 0 to 1, for a picture of this shape (width / height). The box grows with it while the mask was not moved or turned. */
export function withLine(mask: Mask | undefined, line: [number, number][], ratio: number, still: boolean): Pick<Mask, 'x' | 'y' | 'w' | 'h' | 'lines'> {
  const old = mask?.lines ?? [];
  const { x: mx, y: my, w: mw, h: mh, turn } = mask ?? { x: 0.5, y: 0.5, w: 1, h: 1, turn: 0 };
  const a = (turn * Math.PI) / 180;
  if (mask && (!still || turn)) {
    const inside = line.map(([x, y]): [number, number] => {
      const [dx, dy] = [(x - mx) * ratio, y - my];
      return [((dx * Math.cos(a) + dy * Math.sin(a)) / ratio / mw) * 2, ((-dx * Math.sin(a) + dy * Math.cos(a)) / mh) * 2];
    });
    return { x: mx, y: my, w: mw, h: mh, lines: [...old, inside] };
  }
  const all = [...old.map((l) => l.map(([x, y]): [number, number] => [mx + (x * mw) / 2, my + (y * mh) / 2])), line];
  const box = drawnMask(all.flat());
  return { x: box.x, y: box.y, w: box.w, h: box.h, lines: all.map((l) => l.map(([x, y]): [number, number] => [((x - box.x) / box.w) * 2, ((y - box.y) / box.h) * 2])) };
}

/** A drawn line as a mask: its box, and the points inside this box from -1 to 1. */
export function drawnMask(points: MaskPoint[]): Pick<Mask, 'x' | 'y' | 'w' | 'h'> & { points: MaskPoint[] } {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [w, h] = [Math.max(0.01, r - l), Math.max(0.01, b - t)];
  const [x, y] = [(l + r) / 2, (t + b) / 2];
  return { x, y, w, h, points: points.map(([px, py, hx, hy]) => { const at = [((px - x) / w) * 2, ((py - y) / h) * 2] as const; return hx || hy ? [...at, ((hx ?? 0) / w) * 2, ((hy ?? 0) / h) * 2] : [...at]; }) };
}
