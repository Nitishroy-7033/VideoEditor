/** The structure of the Edit screen: several clips as one, layouts for several pictures, the anchor point, cuts at scene changes. */
import {
  clamp, copyItems, endOf, forwardItem, intoAt, isFree, isLocked, itemById, keyTimes, lengthOf, MAX_STILL, moveItems, newItem, newTrack, noAuto, placeItem, posed, ratioValue, SHORTEST, splitItems, stopAt,
  trimItem, updateItem, valuesOf, withLinks, type Item, type Project, type Stop, type Track,
} from './project.ts';
import { halfOf } from './guides.ts';

const isPicture = (i: Item) => i.type === 'video' || i.type === 'image';

/* ---------- Several clips as one ---------- */

/** Every file a clip needs, also those it had before "Reverse" and "Merge into one clip". */
export const filesOf = (item: Item): string[] =>
  [item.media, item.forward?.media, ...(item.merged ?? []).flatMap(filesOf)].filter((id): id is string => !!id);

/** The layer of the merged clip: the lowest layer with a picture. None when that one is silent, because then nothing of the others would be heard. */
function mergedTrack(p: Project, items: Item[]): Track | undefined {
  const own = p.tracks.filter((t) => items.some((i) => i.track === t.id));
  const goal = own.filter((t) => t.kind === 'video').at(-1) ?? (own.every((t) => t.kind === 'audio') ? own[0] : undefined);
  return goal?.muted || goal?.volume === 0 ? undefined : goal;
}

/** It changes what is below it, not only itself. */
export const needsScene = (i: Item) => i.type === 'effect' || valuesOf<string>(i, 'blend').some((b) => b !== 'source-over');

/**
 * Only these clips, from their first moment on, to make a file of them. The scene behind them is see-through.
 * A blurred background, an effect and a blend mode need the scene, so there it is kept when it hides nothing.
 * The layer the result goes to keeps its own volume, so that one is taken out of the sound here.
 */
export function mergeScene(p: Project, ids: string[]): Project {
  const own = p.items.filter((i) => ids.includes(i.id));
  const from = Math.min(...own.map((i) => i.at));
  const goal = mergedTrack(p, own);
  const loud = goal?.volume ?? 1;
  const to = Math.max(...own.map(endOf));
  const lowest = p.tracks.findIndex((t) => t.id === goal?.id);
  const hides = p.items.some((i) => !own.includes(i) && isPicture(i) && i.at < to && endOf(i) > from && p.tracks.findIndex((t) => t.id === i.track) > lowest);
  const needed = (goal && p.background.kind === 'blur') || own.some(needsScene);
  return {
    ...p, volume: 1, markers: [], background: needed && !hides ? p.background : { kind: 'color', color: 'transparent' },
    tracks: p.tracks.filter((t) => own.some((i) => i.track === t.id))
      .map((t) => ({ ...t, solo: false, volume: (t.volume ?? 1) / loud, pan: t.id === goal?.id ? 0 : t.pan })),
    items: own.map((i) => ({ ...i, at: i.at - from })),
  };
}

/** Puts one clip with this file in the place of all of them. They are kept in it. */
export function mergeItems(p: Project, ids: string[], file: { id: string; name: string; kind: 'video' | 'image' | 'audio'; duration: number }): [Project, string] {
  // The lowest layer first, so they find their order again when their layers are gone.
  const own = [...p.tracks].reverse().flatMap((t) => p.items.filter((i) => i.track === t.id && ids.includes(i.id)));
  const from = Math.min(...own.map((i) => i.at));
  const length = Math.max(...own.map(endOf)) - from;
  let next: Project = { ...p, items: p.items.filter((i) => !own.includes(i)) };
  let goal = mergedTrack(p, own);
  if (!goal) {
    // Only texts or effects: a new layer where they were.
    goal = newTrack(file.kind === 'audio' ? 'audio' : 'video', p.tracks);
    const top = p.tracks.findIndex((t) => own.some((i) => i.track === t.id));
    next = { ...next, tracks: [...p.tracks.slice(0, top), goal, ...p.tracks.slice(top)] };
  }
  const item = newItem({
    type: file.kind, name: file.name.replace(/\.\w+$/, ''), media: file.id, track: goal.id, at: from, end: Math.min(length, file.duration), source: file.duration,
    merged: own.map((i) => ({ ...i, at: i.at - from })),
  });
  return [placeItem(next, item), item.id];
}

/** The single clips again. What was cut off the merged clip is cut off them too. */
export function takeApart(p: Project, id: string): [Project, string[]] | null {
  const found = itemById(p, id);
  if (!found?.merged || isLocked(p, found)) return null;
  // Turned around, start and end count from the other side.
  const item = found.forward ? itemById(forwardItem(p, id), id)! : found;
  const parts = item.merged!.flatMap((part) => {
    const [from, to] = [Math.max(part.at, item.start), Math.min(endOf(part), item.end)];
    if (to - from < SHORTEST) return [];
    let one: Project = { ...p, tracks: p.tracks.map((t) => ({ ...t, locked: false })), items: [part] };
    if (from > part.at + 1e-3) one = trimItem(one, part.id, 'l', from);
    if (to < endOf(part) - 1e-3) one = trimItem(one, part.id, 'r', to);
    return one.items;
  });
  if (!parts.length) return null;
  const first = Math.min(...parts.map((i) => i.at));
  // Its sound on another layer was made from the same file. The clips have their own sound again.
  const sound = (i: Item) => !!i.link && i.link === found.link && i.type === 'audio' && (i.media === found.media || i.media === item.media);
  return copyItems({ ...p, items: p.items.filter((i) => i.id !== id && !sound(i)) }, parts, item.at + first - item.start);
}

/* ---------- Layouts ---------- */

export interface Cell { x: number; y: number; w: number; h: number } // parts of the scene, x and y are the left upper corner
export type Layout = 'beside' | 'above' | 'grid' | 'corner';
const SMALL = 0.3; // size of a picture in a corner
const EDGE = 0.04; // its distance from the edge, in parts of the short side

/** The places of a layout, the lowest picture first. Thirds are a hair larger, so no line shows between them. */
export function cellsOf(layout: Layout, count: number, ratio: number): Cell[] {
  const all = Array.from({ length: count }, (_, i) => i);
  const more = count === 3 ? 0.001 : 0;
  switch (layout) {
    case 'beside': return all.map((i) => ({ x: i / count - more, y: 0, w: 1 / count + more * 2, h: 1 }));
    case 'above': return all.map((i) => ({ x: 0, y: i / count - more, w: 1, h: 1 / count + more * 2 }));
    case 'grid': return count === 3
      ? [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }]
      : all.map((i) => ({ x: (i % 2) / 2, y: Math.floor(i / 2) / 2, w: 0.5, h: 0.5 }));
    case 'corner': {
      const size = count > 3 ? 0.27 : SMALL;
      const [mx, my] = [EDGE * Math.min(1, 1 / ratio), EDGE * Math.min(1, ratio)];
      return [{ x: 0, y: 0, w: 1, h: 1 }, ...all.slice(1).map((i) => ({ x: 1 - mx - size, y: 1 - i * (my + size), w: size, h: size }))];
    }
  }
}
export const layoutsFor = (count: number): Layout[] => (count < 2 || count > 4 ? [] : count === 2 ? ['beside', 'above', 'corner'] : ['beside', 'above', 'grid', 'corner']);

/** Crops a picture to the shape of a cell and puts it there. `picture` and `scene` are width by height. */
export function fillCell(cell: Cell, picture: number, scene: number): Partial<Item> {
  const shape = (cell.w * scene) / cell.h;
  const wide = picture > shape ? Math.min(0.47, (1 - shape / picture) / 2) : 0;
  const high = picture < shape ? Math.min(0.47, (1 - picture / shape) / 2) : 0;
  return {
    crop: { l: wide, r: wide, t: high, b: high }, fit: 'fit', scale: shape >= scene ? cell.w : cell.h, ...PLAIN_SHAPE,
    x: cell.x + cell.w / 2, y: cell.y + cell.h / 2, turn: 0, ax: undefined, ay: undefined,
  };
}

/**
 * Brings clips to the same time, each on its own layer, the first one lowest. Nothing is moved when they already are seen together.
 * Gives them in their order, the lowest first.
 */
export function together(p: Project, ids: string[]): [Project, string[]] {
  const layer = (i: Item) => -p.tracks.findIndex((t) => t.id === i.track);
  const own = p.items.filter((i) => ids.includes(i.id)).sort((a, b) => layer(a) - layer(b));
  const apart = new Set(own.map((i) => i.track)).size === own.length;
  if (apart && Math.max(...own.map((i) => i.at)) < Math.min(...own.map(endOf)) - SHORTEST) return [p, own.map((i) => i.id)];
  own.sort((a, b) => a.at - b.at || layer(a) - layer(b));
  const at = own[0].at;
  let next: Project = { ...p, items: p.items.filter((i) => !own.includes(i)) };
  let below = -1; // the layer of the clip before
  for (const i of own) {
    const moved = { ...i, at };
    const free = (t: Track) => t.kind === 'video' && !t.locked && !t.hidden && isFree(next, t.id, moved);
    let place = next.tracks.findIndex((t) => t.id === i.track);
    if (below >= 0 || !free(next.tracks[place])) {
      const top = below >= 0 ? below : place;
      place = next.tracks.map((t, n) => n < top && free(t)).lastIndexOf(true);
      if (place < 0) {
        place = top;
        next = { ...next, tracks: [...next.tracks.slice(0, top), newTrack('video', next.tracks), ...next.tracks.slice(top)] };
      }
    }
    next = { ...next, items: [...next.items, { ...moved, track: next.tracks[place].id }] };
    below = place;
    // Its sound on another layer comes along.
    const linked = withLinks(p, [i.id]).filter((id) => !ids.includes(id));
    if (linked.length && at !== i.at) next = moveItems(next, linked, at - i.at);
  }
  return [next, own.map((i) => i.id)];
}

/** Shows two to four pictures at the same time. */
export function layoutItems(p: Project, ids: string[], layout: Layout, ratioOf: (item: Item) => number): Project {
  const pictures = p.items.filter((i) => ids.includes(i.id) && isPicture(i) && !isLocked(p, i));
  if (!layoutsFor(pictures.length).includes(layout)) return p;
  const [next, order] = together(p, pictures.map((i) => i.id));
  const scene = ratioValue(p.ratio);
  const cells = cellsOf(layout, order.length, scene);
  return order.reduce((q, id, n) => { const item = itemById(q, id)!; return updateItem(q, id, { ...fillCell(cells[n], ratioOf(item), scene), ...noAuto(item, 'x', 'y', 'scale', 'scaleX', 'scaleY', 'turn', 'skewX', 'skewY', 'crop', 'fit') }); }, next);
}

/** Small, in a corner of the scene. -1 is left and top, 1 is right and bottom. */
export function toCorner(item: Item, side: -1 | 1, up: -1 | 1, picture: number, scene: number): Partial<Item> {
  const shape = (picture * Math.max(0.05, 1 - item.crop.l - item.crop.r)) / Math.max(0.05, 1 - item.crop.t - item.crop.b);
  const scale = item.scale <= 0.6 ? item.scale : SMALL; // one that is small already keeps its size
  const [w, h] = [scale * Math.min(1, shape / scene), scale * Math.min(1, scene / shape)];
  const [mx, my] = [EDGE * Math.min(1, 1 / scene), EDGE * Math.min(1, scene)];
  return { x: 0.5 + side * (0.5 - mx - w / 2), y: 0.5 + up * (0.5 - my - h / 2), scale, turn: 0, fit: 'fit', ax: undefined, ay: undefined, ...PLAIN_SHAPE, ...noAuto(item, 'x', 'y', 'scale', 'scaleX', 'scaleY', 'turn', 'skewX', 'skewY', 'fit') };
}

/* ---------- Anchor point ---------- */

/** Neither slanted nor with a width and height of its own. */
export const PLAIN_SHAPE: Partial<Item> = { scaleX: undefined, scaleY: undefined, skewX: undefined, skewY: undefined };
const RAD = Math.PI / 180;
/** What turn and slant do with a point, as a, b, c, d of a matrix: x becomes a * x + c * y, and y becomes b * x + d * y. */
export function axesOf({ turn, skewX = 0, skewY = 0 }: { turn: number; skewX?: number; skewY?: number }): [number, number, number, number] {
  const [cos, sin, kx, ky] = [Math.cos(turn * RAD), Math.sin(turn * RAD), Math.tan(skewX * RAD), Math.tan(skewY * RAD)];
  return [cos - sin * ky, sin + cos * ky, cos * kx - sin, sin * kx + cos];
}

/** From the anchor point to the middle of the picture. `w` and `h` are its size on the scene; the result has the same unit. */
export function toMiddle(item: Pick<Item, 'ax' | 'ay' | 'skewX' | 'skewY'>, w: number, h: number, turn: number): [number, number] {
  const [dx, dy] = [(0.5 - (item.ax ?? 0.5)) * w, (0.5 - (item.ay ?? 0.5)) * h];
  const [a, b, c, d] = axesOf({ turn, skewX: item.skewX, skewY: item.skewY });
  return [a * dx + c * dy, b * dx + d * dy];
}

const WAY = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'turn', 'skewX', 'skewY'] as const;
/** Another anchor point, with the picture where it is. `w` and `h` are its size at 100 % and without a width or height of its own, for a scene of W x H. */
export function setAnchor(item: Item, ax: number, ay: number, [w, h, W, H]: [number, number, number, number]): Partial<Item> {
  const next = { ax: clamp(ax, 0, 1), ay: clamp(ay, 0, 1) };
  const moved = <T extends Pick<Item, 'x' | 'y' | 'scale' | 'scaleX' | 'scaleY' | 'turn' | 'skewX' | 'skewY'>>(k: T) => {
    const [a, b] = [item, next].map(({ ax, ay }) => toMiddle({ ax, ay, skewX: k.skewX, skewY: k.skewY }, w * k.scale * (k.scaleX ?? 1), h * k.scale * (k.scaleY ?? 1), k.turn));
    return { ...k, x: k.x + (a[0] - b[0]) / W, y: k.y + (a[1] - b[1]) / H };
  };
  const { x, y } = moved(item);
  const plain = next.ax === 0.5 && next.ay === 0.5;
  // While the size or the turn changes, the way to the middle does too. So the place gets a keyframe at each of theirs.
  const times = keyTimes(item, WAY);
  const place = (key: 'x' | 'y') => times.map((at): Stop => {
    const time = item.at + at;
    return { ...WAY.map((path) => stopAt(item, path, time)).find(Boolean)!, at, value: moved(posed(item, time))[key] };
  });
  return { ax: plain ? undefined : next.ax, ay: plain ? undefined : next.ay, x, y, ...(times.length && { auto: { ...item.auto, x: place('x'), y: place('y') } }) };
}

/* ---------- Scene changes ---------- */

/** How different a picture of the file is from the one before it, and from the one before that. About 0 to 100. */
export interface Change { at: number; score: number; over: number }
const NEAR = 8; // pictures on each side that tell what is normal here
const CLOSEST = 0.25; // seconds between two cuts

/** The moments with a hard cut: much more different than the pictures around it. `sense` goes from 0 to 100. */
export function cutsOf(list: Change[], sense = 50): number[] {
  const k = sense / 100;
  const least = 28 * (3 / 28) ** k;
  const times = 8 * (1.6 / 8) ** k;
  const cuts: Change[] = [];
  list.forEach((c, i) => {
    const around = [...list.slice(Math.max(0, i - NEAR), i), ...list.slice(i + 1, i + 1 + NEAR)];
    const normal = around.reduce((sum, o) => sum + o.score, 0) / Math.max(1, around.length);
    if (c.score < least || c.score < normal * times) return;
    // A single bright picture is a flash: the ones around it are alike.
    if (c.over < c.score * 0.4 || (list[i + 1]?.over ?? Infinity) < c.score * 0.4) return;
    const last = cuts.at(-1);
    if (last && c.at - last.at < CLOSEST) { if (c.score > last.score) cuts[cuts.length - 1] = c; } else cuts.push(c);
  });
  return cuts.map((c) => c.at);
}

/** Cuts a clip, and what is linked to it, at these places of its file. */
export function cutAt(p: Project, id: string, places: number[]): [Project, number] {
  let count = 0;
  // From the end: the first part keeps its id.
  for (const place of [...places].sort((a, b) => b - a)) {
    const item = itemById(p, id);
    if (!item || item.source === MAX_STILL) break;
    const into = intoAt(item, place);
    if (into < SHORTEST || lengthOf(item) - into < SHORTEST) continue;
    const [next, made] = splitItems(p, [id], item.at + into);
    if (made.length) { p = next; count++; }
  }
  return [p, count];
}

export type Side = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
/** Puts a clip at an edge or in the middle of the scene. `box`: how it is drawn now, in pixels of a scene of W by H. A turned clip touches the edge with its corner. */
export function placed(item: { x: number; y: number }, box: { x: number; y: number; w: number; h: number; turn: number; skewX?: number; skewY?: number }, W: number, H: number, side: Side): { x?: number; y?: number } {
  const [halfW, halfH] = halfOf(box.w, box.h, box.turn, box.skewX, box.skewY);
  const across = side === 'left' || side === 'center' || side === 'right';
  const [size, half, now] = across ? [W, halfW, box.x] : [H, halfH, box.y];
  const to = side === 'left' || side === 'top' ? half : side === 'right' || side === 'bottom' ? size - half : size / 2;
  // The anchor point moves as far as the picture does.
  return across ? { x: item.x + (to - now) / W } : { y: item.y + (to - now) / H };
}
