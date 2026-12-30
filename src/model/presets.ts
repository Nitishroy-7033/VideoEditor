// Parts of a clip kept with a name, to use again in any project: its look, its text style, its effects, or the whole clip.
import { newId, upgradeEffect, upgradeMask, type Item, type Stop } from './project.ts';

export type PresetKind = 'look' | 'text' | 'effects' | 'clip';

export interface Preset {
  id: string;
  kind: PresetKind;
  name: string;
  made: number;
  /** A small picture of the clip with it. */
  picture?: string;
  /** What is used. For 'clip': the whole clip, without its place on the timeline. */
  part: Partial<Item>;
  /** 'clip' only: the file of the clip, so it works in other projects too. */
  file?: { id: string; name: string; type: string; blob: Blob };
}

/** What a look is: how the clip looks and sounds, but not which file, where or how long. */
const LOOK: (keyof Item)[] = [
  'adjust', 'wheels', 'grade', 'filter', 'filterAmount', 'frame', 'crop', 'cropRatio', 'blend', 'opacity', 'flipX', 'flipY',
  'scale', 'scaleX', 'scaleY', 'x', 'y', 'turn', 'skewX', 'skewY', 'ax', 'ay', 'fit', 'chroma', 'masks', 'effects', 'effectsOff', 'person', 'smear', 'loop', 'tIn', 'tOut',
  'volume', 'fadeIn', 'fadeOut', 'eq', 'denoise', 'duck', 'duckBy', 'pitch', 'fx', 'plugs',
];
/** What a sound can take of a look. */
const SOUND: string[] = ['volume', 'fadeIn', 'fadeOut', 'eq', 'denoise', 'duck', 'duckBy', 'pitch', 'fx', 'plugs'];
const EFFECTS: (keyof Item)[] = ['filter', 'filterAmount', 'effects', 'effectsOff', 'smear', 'loop', 'tIn', 'tOut', 'person'];
/** Never part of a preset: they tie a clip to one place of one project. */
const OWN: (keyof Item)[] = ['id', 'track', 'at', 'link', 'merged', 'forward', 'caption', 'words'];

export const KIND_NAMES: Record<PresetKind, string> = { look: 'Clip look', text: 'Text style', effects: 'Effects', clip: 'Whole clip' };

/** Can this clip give this kind of preset? */
export function canKeep(item: Item, kind: PresetKind): boolean {
  if (kind === 'text') return item.type === 'text' && !!item.text;
  if (kind === 'effects') return item.type !== 'audio';
  return true;
}

const pick = (item: Item, keys: (keyof Item)[]): Partial<Item> => {
  const out: Partial<Item> = {};
  for (const k of keys) if (item[k] !== undefined) (out as Record<string, unknown>)[k] = structuredClone(item[k]);
  // Keyframes of these values come along, with their times from the start of the clip.
  const auto = Object.entries(item.auto ?? {}).filter(([path]) => keys.includes(path.split('.')[0] as keyof Item));
  if (auto.length) out.auto = Object.fromEntries(auto.map(([k, v]) => [k, structuredClone(v)])) as Record<string, Stop[]>;
  return out;
};

/** The part of a clip that a preset of this kind keeps. */
export function partOf(item: Item, kind: PresetKind): Partial<Item> {
  if (kind === 'look') return pick(item, LOOK);
  if (kind === 'effects') return pick(item, EFFECTS);
  if (kind === 'text') {
    const { content: _, ...style } = item.text!;
    return { text: structuredClone(style) as Item['text'], ...pick(item, ['opacity', 'tIn', 'tOut', 'loop']) };
  }
  const whole = structuredClone(item) as Partial<Item>;
  for (const k of OWN) delete whole[k];
  return whole;
}

export function makePreset(item: Item, kind: PresetKind, name: string, made = Date.now()): Preset {
  return { id: newId(), kind, name, made, part: partOf(item, kind) };
}

/** Can this preset be used on this clip? 'clip' presets are added, not used on a clip. */
export function fits(p: Preset, item: Item): boolean {
  if (p.kind === 'clip') return false;
  if (p.kind === 'text') return item.type === 'text';
  if (p.kind === 'effects') return item.type !== 'audio';
  return item.type === 'audio' ? Object.keys(p.part).some((k) => SOUND.includes(k)) : true;
}

/** The clip with the preset. Keyframes of what the preset sets are replaced, all others stay. */
export function usePreset(item: Item, p: Preset): Item {
  if (!fits(p, item)) return item;
  const part = upgradeEffect(upgradeMask(p.part));
  const { auto, text, ...rest } = part;
  const keys = Object.keys(part);
  // A sound takes only what belongs to sound.
  const own = item.type === 'audio' ? Object.fromEntries(Object.entries(rest).filter(([k]) => SOUND.includes(k))) : rest;
  const kept = Object.fromEntries(Object.entries(item.auto ?? {}).filter(([path]) => !keys.includes(path.split('.')[0])));
  const next: Item = { ...item, ...structuredClone(own) };
  if (text && item.text) next.text = { ...structuredClone(text), content: item.text.content };
  const all = { ...kept, ...(item.type === 'audio' ? {} : structuredClone(auto ?? {})) };
  next.auto = Object.keys(all).length ? all : undefined;
  return next;
}

/** A name that no preset of this kind has yet: "Name", then "Name 2" and so on. */
export function freeName(list: Preset[], kind: PresetKind, name: string): string {
  const taken = new Set(list.filter((p) => p.kind === kind).map((p) => p.name));
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}
