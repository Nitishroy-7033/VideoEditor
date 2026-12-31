// Where the parts of the phone desk are: two layouts on a grid, one for a phone that stands upright and one for a phone on its side. Pure, no browser needed.
import type { DeskLayouts, DeskSet, DeskTile } from '../../platform/desktop.ts';

/** `p`: upright. `l`: on its side. */
export type Side = 'p' | 'l';
export type Tile = DeskTile;
export type Layouts = DeskLayouts;
export type TileSet = DeskSet;

/** Colors that people give to a part: tokens in tokens.css. */
export const TONES = { none: 'Normal', blue: 'Blue', green: 'Green', yellow: 'Yellow', red: 'Red', purple: 'Purple' } as const;
/** Icons that a button can get. */
export const ICONS = ['mic', 'mute', 'volume', 'camera', 'cameraOff', 'eye', 'eyeOff', 'layout', 'screen', 'webcam', 'live', 'source', 'stop', 'pause', 'play', 'chapter', 'star', 'chat', 'music', 'image', 'text', 'timer', 'web', 'phone'] as const;
/** The properties that each kind has, besides name and color. */
export const PROPS: Record<string, readonly (keyof DeskSet | 'links')[]> = {
  picture: ['fit'], status: ['clock', 'details'], scenes: ['only'], mixer: ['only', 'mutes'], chat: ['links', 'text', 'names'],
  scene: ['icon'], mute: ['icon'], show: ['icon'], pause: ['icon'], mark: ['icon'], live: ['icon', 'hold'], record: ['icon', 'hold'],
};
/** The properties of a part, with the normal value for each that is missing. */
export const setOf = (t: Tile) => ({ name: '', tone: 'none', icon: '', hold: true, text: 'normal', names: true, twitch: '', youtube: '', kick: '', clock: 'run', details: true, only: [] as string[], mutes: true, fit: 'fit', ...t.set }) as Required<DeskSet>;
/** The layout with new properties for one part. A value that is the normal one is left out, so the layout stays small. */
export function withSet(list: Tile[], id: string, change: DeskSet): Tile[] {
  const normal = setOf({ id, kind: '', x: 0, y: 0, w: 1, h: 1 });
  return list.map((t) => {
    if (t.id !== id) return t;
    const next = Object.fromEntries(Object.entries({ ...t.set, ...change }).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(normal[k as keyof DeskSet]) && v !== undefined));
    const { set: _, ...rest } = t;
    return Object.keys(next).length ? { ...rest, set: next } : rest;
  });
}
/** Another scene, sound or source for a button. */
export const withTarget = (list: Tile[], id: string, of: string | undefined): Tile[] => list.map((t) => { if (t.id !== id) return t; const { of: _, ...rest } = t; return of === undefined ? rest : { ...rest, of }; });
export const GRID: Record<Side, readonly [wide: number, high: number]> = { p: [4, 8], l: [8, 4] };

/** Every kind of part: its size when it is new. */
export const KINDS = {
  picture: [2, 2], status: [2, 1], scenes: [2, 1], scene: [1, 1], mute: [1, 1], show: [1, 1], live: [1, 1], record: [1, 1], pause: [1, 1], mark: [1, 1], mixer: [2, 2], chat: [2, 2],
} as const satisfies Record<string, readonly [number, number]>;
export type Kind = keyof typeof KINDS;
const isKind = (k: string): k is Kind => Object.hasOwn(KINDS, k);

const START: Record<Side, [Kind, number, number, number, number][]> = {
  p: [['picture', 0, 0, 4, 2], ['status', 0, 2, 4, 1], ['scenes', 0, 3, 4, 1], ['mute', 0, 4, 1, 1], ['show', 1, 4, 1, 1], ['pause', 2, 4, 1, 1], ['mark', 3, 4, 1, 1], ['mixer', 0, 5, 2, 2], ['chat', 2, 5, 2, 2], ['live', 0, 7, 2, 1], ['record', 2, 7, 2, 1]],
  l: [['picture', 0, 0, 3, 2], ['status', 0, 2, 3, 1], ['live', 0, 3, 2, 1], ['record', 2, 3, 1, 1], ['scenes', 3, 0, 3, 1], ['mute', 3, 1, 1, 1], ['show', 4, 1, 1, 1], ['mark', 5, 1, 1, 1], ['mixer', 3, 2, 3, 2], ['chat', 6, 0, 2, 4]],
};
export const startSide = (side: Side): Tile[] => START[side].map(([kind, x, y, w, h], i) => ({ id: `${side}${i}`, kind, x, y, w, h }));
export const startLayouts = (): Layouts => ({ p: startSide('p'), l: startSide('l') });

const cross = (a: Tile, b: Tile) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const between = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** What can be shown of kept layouts: parts that this version knows, inside the grid and not on top of each other. */
export function usable(raw: Layouts | null | undefined): Layouts {
  if (!raw) return startLayouts();
  const side = (s: Side) => raw[s].reduce<Tile[]>((list, t) => {
    const fits = isKind(t.kind) && t.x >= 0 && t.y >= 0 && t.w > 0 && t.h > 0 && t.x + t.w <= GRID[s][0] && t.y + t.h <= GRID[s][1];
    return fits && !list.some((o) => o.id === t.id || cross(o, t)) ? [...list, t] : list;
  }, []);
  return { p: side('p'), l: side('l') };
}

/** The place that a part would get, kept inside the grid. */
export const movedTo = (t: Tile, dx: number, dy: number, side: Side): Tile => ({ ...t, x: between(t.x + dx, 0, GRID[side][0] - t.w), y: between(t.y + dy, 0, GRID[side][1] - t.h) });
export const sizedTo = (t: Tile, dw: number, dh: number, side: Side): Tile => ({ ...t, w: between(t.w + dw, 1, GRID[side][0] - t.x), h: between(t.h + dh, 1, GRID[side][1] - t.y) });

/** The layout with this part at its new place. Two parts of one size change places. Null: there is no room. */
export function put(list: Tile[], to: Tile): Tile[] | null {
  const was = list.find((t) => t.id === to.id);
  if (!was) return null;
  const hit = list.filter((t) => cross(t, to));
  if (!hit.length) return list.map((t) => (t.id === to.id ? to : t));
  const [other] = hit;
  if (hit.length > 1 || was.w !== to.w || was.h !== to.h || other.w !== to.w || other.h !== to.h) return null;
  return list.map((t) => (t.id === to.id ? { ...to, x: other.x, y: other.y } : t.id === other.id ? { ...other, x: was.x, y: was.y } : t));
}

/** With a new part at the first free place, smaller when its own size does not fit. Null: the grid is full. */
export function add(list: Tile[], kind: Kind, side: Side, of?: string): Tile[] | null {
  const [wide, high] = GRID[side];
  const [w0, h0] = KINDS[kind];
  let n = 1;
  while (list.some((t) => t.id === `n${n}`)) n++;
  for (const [w, h] of [[w0, h0], [w0, 1], [1, 1]]) for (let y = 0; y <= high - h; y++) for (let x = 0; x <= wide - w; x++) {
    const t: Tile = { id: `n${n}`, kind, x, y, w, h, ...(of !== undefined && { of }) };
    if (!list.some((o) => cross(o, t))) return [...list, t];
  }
  return null;
}
