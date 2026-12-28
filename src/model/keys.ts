// Work on several keyframes of a clip at once: move, delete, copy, paste, and how they go on. Used by the panel "Keyframes".
import { clamp, KEY_NEAR, lengthOf, removeStop, setStop, type Item, type Stop } from './project.ts';

/** One keyframe: the value it belongs to and its time from the start of the clip. */
export interface Key { path: string; at: number }
/** Keyframes that were copied. The first of them is at 0. */
export type Copied = { path: string; stop: Stop }[];

export const same = (a: Key, b: Key) => a.path === b.path && Math.abs(a.at - b.at) < 1e-6;
export const isIn = (keys: readonly Key[], key: Key) => keys.some((k) => same(k, key));

const NAMES: Record<string, string> = {
  x: 'Position X', y: 'Position Y', scale: 'Size', turn: 'Turn', ax: 'Anchor X', ay: 'Anchor Y', fit: 'Fit', flipX: 'Flip sideways', flipY: 'Flip upside down', blend: 'Blend mode',
  eq: 'Equalizer', denoise: 'Less noise', duck: 'Quieter under others', smear: 'Motion blur', cropRatio: 'Crop shape', filterAmount: 'Filter strength',
  'text.colorAlpha': 'Text opacity', 'text.back': 'Text box color', 'text.textCase': 'Text case', 'text.rest.color': 'Next lines color', 'text.rest.size': 'Next lines size',
  'crop.l': 'Crop left', 'crop.r': 'Crop right', 'crop.t': 'Crop top', 'crop.b': 'Crop bottom', 'mask.w': 'Mask width', 'mask.h': 'Mask height',
};
/** Groups whose name says nothing new, as "Adjust" before "Exposure". */
const SILENT = new Set(['adjust', 'fx']);
/** The name of a value as people know it. `mask.feather` becomes "Mask feather". */
export function nameOf(path: string): string {
  if (NAMES[path]) return NAMES[path];
  const parts = path.split('.').filter((p, i, all) => !(i === 0 && all.length > 1 && SILENT.has(p)));
  const words = parts.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Place and size first, everything else by name. */
const FIRST = ['x', 'y', 'scale', 'turn', 'opacity', 'volume'];
const rank = (path: string) => { const i = FIRST.indexOf(path); return i < 0 ? FIRST.length : i; };
/** Every value with keyframes and those that lie inside the clip. A trim can leave some outside. */
export function rowsOf(item: Item): { path: string; name: string; stops: Stop[] }[] {
  const long = lengthOf(item);
  return Object.entries(item.auto ?? {})
    .map(([path, stops]) => ({ path, name: nameOf(path), stops: stops.filter((s) => s.at > -KEY_NEAR && s.at < long + KEY_NEAR) }))
    .sort((a, b) => rank(a.path) - rank(b.path) || a.name.localeCompare(b.name));
}
export const allKeys = (item: Item): Key[] => rowsOf(item).flatMap((r) => r.stops.map((s) => ({ path: r.path, at: s.at })));

/** Moves them all by the same time, as far as the first and the last can go. One that is already there gives way. */
export function moveKeys(item: Item, keys: readonly Key[], by: number): { item: Item; keys: Key[] } {
  if (!keys.length || !item.auto) return { item, keys: [...keys] };
  const times = keys.map((k) => k.at);
  const step = clamp(by, Math.min(0, -Math.min(...times)), Math.max(0, lengthOf(item) - Math.max(...times)));
  const auto = Object.fromEntries(Object.entries(item.auto).map(([path, stops]) => {
    if (!keys.some((k) => k.path === path)) return [path, stops];
    const moved = stops.filter((s) => isIn(keys, { path, at: s.at })).map((s) => ({ ...s, at: s.at + step }));
    const others = stops.filter((s) => !isIn(keys, { path, at: s.at }) && !moved.some((m) => Math.abs(m.at - s.at) < KEY_NEAR));
    return [path, [...others, ...moved].sort((a, b) => a.at - b.at)];
  }));
  return { item: { ...item, auto }, keys: keys.map((k) => ({ ...k, at: k.at + step })) };
}

/** A value that loses its last keyframe keeps what it was there. */
export function deleteKeys(item: Item, keys: readonly Key[]): Item {
  return [...new Set(keys.map((k) => k.path))].reduce((i, path) => {
    const left = i.auto?.[path]?.filter((s) => !isIn(keys, { path, at: s.at }));
    if (!left) return i;
    return left.length ? { ...i, auto: { ...i.auto, [path]: left } } : removeStop(i, path, i.at + keys.find((k) => k.path === path)!.at, true);
  }, item);
}

export function copyKeys(item: Item, keys: readonly Key[]): Copied {
  const first = Math.min(...keys.map((k) => k.at));
  return keys.flatMap(({ path, at }) => { const stop = item.auto?.[path]?.find((s) => Math.abs(s.at - at) < 1e-6); return stop ? [{ path, stop: { ...stop, at: at - first } }] : []; });
}

/** Is the part of the clip there that this value belongs to? A color of a text has no place in a video. */
const fits = (item: Item, path: string) => {
  const [top, ...rest] = path.split('.');
  if (item.auto?.[path] || !rest.length) return true;
  return ['adjust', 'eq', 'fx', 'frame', 'wheels', 'grade', 'crop'].includes(top) || !!item[top as keyof Item];
};
/** Puts them in with the first one at this time of the clip. What would lie behind the end of the clip, or has no place in it, is left out. */
export function pasteKeys(item: Item, copied: Copied, at: number): { item: Item; keys: Key[] } {
  const long = lengthOf(item);
  const usable = copied.filter((c) => fits(item, c.path) && at + c.stop.at <= long + 1e-6);
  const next = usable.reduce((i, { path, stop }) => {
    const put = setStop(i, path, i.at + at + stop.at, stop.value);
    const here = put.auto![path];
    return { ...put, auto: { ...put.auto, [path]: here.map((s) => (Math.abs(s.at - (at + stop.at)) < KEY_NEAR ? { ...s, at: at + stop.at, ease: stop.ease, ...(stop.curve && { curve: stop.curve }) } : s)) } };
  }, item);
  return { item: next, keys: usable.map((c) => ({ path: c.path, at: at + c.stop.at })) };
}

/** How the chosen ones go on to the next. */
export const easeKeys = (item: Item, keys: readonly Key[], change: Partial<Pick<Stop, 'ease' | 'curve'>>): Item => ({
  ...item, auto: item.auto && Object.fromEntries(Object.entries(item.auto).map(([path, stops]) => [path, stops.map((s) => (isIn(keys, { path, at: s.at }) ? { ...s, ...change } : s))])),
});
