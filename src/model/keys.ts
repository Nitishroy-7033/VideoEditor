// Work on several keyframes of a clip at once: move, delete, copy, paste, and how they go on. Used by the panel "Keyframes".
import { effectName, effectOf, infoOf } from './effects.ts';
import { maskOf } from './masks.ts';
import { plugInfo, plugName } from './plugs.ts';
import { clamp, CURVE, KEY_NEAR, lengthOf, removeStop, setStop, type Curve, type Item, type Stop } from './project.ts';

/** One keyframe: the value it belongs to and its time from the start of the clip. */
export interface Key { path: string; at: number }
/** Keyframes that were copied. The first of them is at 0. */
export type Copied = { path: string; stop: Stop }[];

export const same = (a: Key, b: Key) => a.path === b.path && Math.abs(a.at - b.at) < 1e-6;
export const isIn = (keys: readonly Key[], key: Key) => keys.some((k) => same(k, key));

const NAMES: Record<string, string> = {
  x: 'Position X', y: 'Position Y', scale: 'Size', scaleX: 'Width', scaleY: 'Height', turn: 'Turn', skewX: 'Slant sideways', skewY: 'Slant up', ax: 'Anchor X', ay: 'Anchor Y', fit: 'Fit', flipX: 'Flip sideways', flipY: 'Flip upside down', blend: 'Blend mode',
  'eq.bands': 'Equalizer points', 'fx.press': 'Compressor', 'fx.pressAt': 'Compressor from', 'fx.pressRatio': 'Compressor ratio', 'fx.pressKnee': 'Compressor knee', 'fx.pressIn': 'Compressor attack', 'fx.pressOut': 'Compressor release', 'fx.pressGain': 'Compressor gain',
  'fx.limitTop': 'Limiter ceiling', 'fx.hissHz': 'Sharp S from', 'fx.room': 'Less room echo', 'fx.roomFor': 'Room echo length', 'fx.gateAt': 'Gate opens at', 'fx.gateIn': 'Gate attack', 'fx.gateHold': 'Gate hold', 'fx.gateOut': 'Gate release', 'fx.back': 'Echo again', 'fx.excite': 'Exciter',
  'adjust.pivot': 'Contrast pivot', 'grade.curves.all': 'Curve', 'grade.curves.red': 'Red curve', 'grade.curves.green': 'Green curve', 'grade.curves.blue': 'Blue curve', 'grade.curves.hueHue': 'Hue curve', 'grade.curves.hueSat': 'Saturation curve', 'grade.curves.hueLight': 'Light curve',
  'grade.curves.lumSat': 'Strength by brightness', 'grade.curves.satSat': 'Strength by strength', 'grade.curves.lumHue': 'Hue by brightness', 'grade.lut.amount': 'LUT strength', 'wheels.low': 'Shadows wheel', 'wheels.mid': 'Midtones wheel', 'wheels.high': 'Highlights wheel', 'wheels.all': 'Everything wheel',
  eq: 'Equalizer', denoise: 'Less noise', duck: 'Quieter under others', smear: 'Motion blur', cropRatio: 'Crop shape', filterAmount: 'Filter strength',
  'text.colorAlpha': 'Text opacity', 'text.back': 'Text box color', 'text.textCase': 'Text case', 'text.rest.color': 'Next lines color', 'text.rest.size': 'Next lines size',
  corners: 'Perspective', 'shape.w': 'Shape width', 'shape.h': 'Shape height', 'shape.color': 'Shape color', 'shape.gradient': 'Shape gradient', 'shape.line': 'Shape line width', 'shape.lineColor': 'Shape line color', 'shape.round': 'Shape corners', 'shape.sides': 'Shape sides', 'shape.inner': 'Shape inner corners', 'crop.l': 'Crop left', 'crop.r': 'Crop right', 'crop.t': 'Crop top', 'crop.b': 'Crop bottom', 'masks.points': 'Mask points', 'masks.w': 'Mask width', 'masks.h': 'Mask height', 'masks.grow': 'Mask edge', 'masks.feather': 'Mask soft edge', 'masks.invert': 'Mask outside',
};
/** Groups whose name says nothing new, as "Adjust" before "Exposure". */
const SILENT = new Set(['adjust', 'fx']);
/** The name of a value as people know it. `frame.borderColor` becomes "Frame border color". With several masks, `item` tells which one it is. */
export function nameOf(path: string, item?: Item): string {
  const [top, id, value] = path.split('.');
  if (top === 'parts' && value) return `${item?.parts?.find((p) => p.id === id)?.name ?? 'Part'}: ${nameOf(path.split('.').slice(2).join('.'))}`;
  if (top === 'masks' && value) {
    const name = nameOf(`masks.${value}`).replace(/^Masks/, 'Mask');
    const mask = item && item.masks && item.masks.length > 1 && maskOf(item, id);
    return mask ? name.replace(/^Mask/, mask.name) : name;
  }
  if (top === 'effects' && value) {
    const effect = effectOf(item, id);
    const label = infoOf(effect?.kind)?.values?.find((v) => v.key === value)?.label ?? (value === 'amount' ? 'Strength' : value);
    return `${effect ? effectName(effect.kind) : 'Effect'} ${label.toLowerCase()}`;
  }
  if (top === 'plugs' && value) {
    const plug = item?.plugs?.find((e) => e.id === id);
    const label = (plug && plugInfo('sounds', plug.kind)?.values?.find((v) => v.key === value)?.label) ?? (value === 'amount' ? 'Strength' : value);
    return `${plug ? plugName('sounds', plug.kind) : 'Sound effect'} ${label.toLowerCase()}`;
  }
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
    .map(([path, stops]) => ({ path, name: nameOf(path, item), stops: stops.filter((s) => s.at > -KEY_NEAR && s.at < long + KEY_NEAR) }))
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
  if (top === 'masks') return !!maskOf(item, rest[0]);
  if (top === 'effects') return !!effectOf(item, rest[0]);
  if (top === 'plugs') return !!item.plugs?.some((e) => e.id === rest[0]);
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

/* ---------- The graph of a value ---------- */

/** The handles that do the same as a ready movement, so a change of them starts where it was. Null when it jumps. */
export function handlesOf(stop: Pick<Stop, 'ease' | 'curve'>): Curve | null {
  const [a, b] = [1 / 3, 2 / 3];
  switch (stop.ease) {
    case 'hold': return null;
    case 'curve': return stop.curve ?? CURVE;
    case 'linear': return [a, a, b, b];
    case 'in': return [a, 0, b, 0];
    case 'out': return [a, 1, b, 1];
    default: return [a, 0, b, 1];
  }
}
/** The values that can be drawn as a line: numbers, no colors and no choices. */
export const numberRows = (item: Item) => rowsOf(item).filter((r) => r.stops.length && r.stops.every((s) => typeof s.value === 'number'));

const LAST = (path: string) => path.split('.').pop()!;
/** Is this value kept as a part of 1 and shown in percent? */
export const inPercent = (path: string) => /^(x|y|ax|ay|scale|scaleX|scaleY|opacity|volume)$|^crop\.|^masks\.[^.]+\.(x|y|w|h)$|^effects\.[^.]+\.(x|y)$/.test(path);
export const isFree = (path: string) => /^(x|y|turn|angle|skewX|skewY)$/.test(LAST(path)); // a place or a turn: every number is fine
/** Keeps a dragged value where the sliders of the panels also stop. */
export function inRange(path: string, value: number, stops: readonly Stop[]): number {
  if (isFree(path)) return value;
  const top = path.split('.')[0];
  if (top === 'plugs') return LAST(path) === 'amount' ? clamp(value, 0, 100) : value; // the sound effect itself knows its limits
  const both = ['adjust', 'wheels', 'grade'].includes(top) || stops.some((s) => s.value < 0);
  const most = path === 'opacity' || top === 'crop' ? 1 : path === 'volume' ? 2 : ['adjust', 'chroma', 'effects', 'filterAmount', 'smear'].includes(top) || /^masks\..*\.(feather|opacity|grow)$/.test(path) ? 100 : Infinity;
  return clamp(value, both ? (most === 100 ? -100 : -Infinity) : 0, most);
}
/** One keyframe at another time and with another value. */
export function dragKey(item: Item, key: Key, at: number, value: number): { item: Item; at: number } {
  const moved = moveKeys(item, [key], at - key.at);
  const to = moved.keys[0].at;
  const stops = moved.item.auto?.[key.path] ?? [];
  return { at: to, item: { ...moved.item, auto: { ...moved.item.auto, [key.path]: stops.map((s) => (Math.abs(s.at - to) < 1e-6 ? { ...s, value: inRange(key.path, value, stops) } : s)) } } };
}
