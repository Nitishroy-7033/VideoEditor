// The parts of a grade: after the colors of the whole clip, each part changes the colors once more, only inside its masks.
import { newMask } from './masks.ts';
import { newId, NO_ADJUST, type GradePart, type Item, type Lens, type Mask, type Project, type Stop } from './project.ts';

/** What a part has like a clip. So every color tool and the masks can work on it as if it were one. */
const VALUES = ['opacity', 'adjust', 'wheels', 'grade', 'filter', 'filterAmount', 'masks'] as const;
const isValue = (path: string) => (VALUES as readonly string[]).includes(path.split('.')[0]);
const pick = (from: Partial<Item>): Partial<Item> => Object.fromEntries(VALUES.map((k) => [k, from[k]]));
const bag = (auto: [string, Stop[]][]) => (auto.length ? Object.fromEntries(auto) : undefined);

/** The clip as one of its parts sees it: the same place and time, but with the colors, masks and keyframes of the part. */
export function lookInto(item: Item, id: string | null): Item {
  const part = id && !item.lens ? item.parts?.find((p) => p.id === id) : undefined;
  if (!part) return item;
  const start = `parts.${id}.`;
  const all = Object.entries(item.auto ?? {});
  const away = all.filter(([path]) => (isValue(path) || path.startsWith('parts.')) && !path.startsWith(start));
  const here = all.filter(([path]) => !isValue(path) && !path.startsWith('parts.'));
  const mine = all.filter(([path]) => path.startsWith(start)).map(([path, stops]): [string, Stop[]] => [path.slice(start.length), stops]);
  const lens: Lens = { id: part.id, own: pick(item), parts: item.parts!, auto: bag(away) };
  return { ...item, ...pick(part), parts: undefined, auto: bag([...here, ...mine]), lens };
}

/** Back to the clip itself, with what was changed in the part. */
export function lookOut(item: Item): Item {
  if (!item.lens) return item;
  const { lens, ...rest } = item;
  const now = Object.entries(rest.auto ?? {}).map(([path, stops]): [string, Stop[]] => [isValue(path) ? `parts.${lens.id}.${path}` : path, stops]);
  return {
    ...rest, ...lens.own, auto: bag([...Object.entries(lens.auto ?? {}), ...now]),
    parts: lens.parts.map((p) => (p.id === lens.id ? { ...p, ...pick(rest) } as GradePart : p)),
  };
}

const seen = new WeakMap<Project, Map<string, Project>>();
/** The project while a part of one clip is worked on. The same one again for the same project. */
export function projectIn(p: Project, clip: string | null, part: string | null): Project {
  const item = clip && part ? p.items.find((i) => i.id === clip) : undefined;
  if (!item?.parts?.some((o) => o.id === part)) return p;
  const known = seen.get(p) ?? new Map<string, Project>();
  seen.set(p, known);
  const key = `${clip} ${part}`;
  if (!known.has(key)) known.set(key, { ...p, items: p.items.map((i) => (i === item ? lookInto(i, part) : i)) });
  return known.get(key)!;
}
export const projectOut = (p: Project): Project => (p.items.some((i) => i.lens) ? { ...p, items: p.items.map(lookOut) } : p);

/* ---------- The list ---------- */

const EMPTY_PART = { opacity: 1, adjust: NO_ADJUST, filter: 'none', filterAmount: 1 };
/** Ways to start a part. The sky has no model that finds it: a soft line and the choice of blue do it, and both can be changed. */
export const PART_KINDS = [
  ['circle', 'Circle', 'target'], ['rect', 'Rectangle', 'square'], ['half', 'Straight line', 'height'], ['person', 'Person', 'person'], ['sky', 'Sky', 'rainbow'], ['brush', 'Brush', 'copyGrade'], ['all', 'Everywhere', 'fullscreen'],
] as const;
export type PartKind = (typeof PART_KINDS)[number][0];

/** `ratio`: width / height of the picture, so a circle is round. */
export function newPart(item: Item, kind: PartKind, ratio: number): GradePart {
  const all = item.parts ?? [];
  const title = PART_KINDS.find(([k]) => k === kind)![1];
  let name: string = title;
  for (let n = 2; all.some((p) => p.name === name); n++) name = `${title} ${n}`;
  const long = 0.5;
  const size = ratio > 1 ? { w: long / ratio, h: long } : { w: long, h: long * ratio };
  const mask = (from: Partial<Mask>) => [newMask(undefined, from)];
  const masks = kind === 'circle' ? mask({ shape: 'circle', ...size, feather: 40 })
    : kind === 'rect' ? mask({ shape: 'rect', w: 0.5, h: 0.5, feather: 20 })
    : kind === 'half' || kind === 'sky' ? mask({ shape: 'half', w: 1, h: 1, y: 0.5, feather: kind === 'sky' ? 50 : 80 })
    : kind === 'person' ? mask({ shape: 'person', w: 1, h: 1 }) : undefined;
  const sky = kind === 'sky' ? { grade: { only: { hue: 210, width: 40, soft: 40, sat: [12, 100] as [number, number], light: [15, 97] as [number, number], toHue: 0, toSat: 25, toLight: -6 } } } : {};
  return { ...EMPTY_PART, ...sky, id: newId(), name, masks };
}
export const withPart = (item: Item, part: GradePart): Pick<Item, 'parts'> => ({ parts: [...(item.parts ?? []), part] });
export const changePart = (item: Item, id: string, patch: Partial<GradePart>): Pick<Item, 'parts'> => ({ parts: item.parts?.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
export function dropPart(item: Item, id: string): Pick<Item, 'parts' | 'auto'> {
  const parts = item.parts?.filter((p) => p.id !== id);
  return { parts: parts?.length ? parts : undefined, auto: bag(Object.entries(item.auto ?? {}).filter(([path]) => !path.startsWith(`parts.${id}.`))) };
}
/** Later parts work on what the earlier ones made, so the order matters. */
export function placePart(item: Item, id: string, to: number): Pick<Item, 'parts'> {
  const moved = item.parts?.find((p) => p.id === id);
  if (!moved) return { parts: item.parts };
  const all = item.parts!.filter((p) => p !== moved);
  all.splice(Math.max(0, Math.min(all.length, to)), 0, moved);
  return { parts: all };
}
export function twinPart(item: Item, id: string): { id: string; change: Pick<Item, 'parts' | 'auto'> } | null {
  const part = item.parts?.find((p) => p.id === id);
  if (!part) return null;
  const twin = { ...structuredClone(part), id: newId(), name: `${part.name} copy` };
  const more = Object.entries(item.auto ?? {}).filter(([path]) => path.startsWith(`parts.${id}.`)).map(([path, stops]): [string, Stop[]] => [path.replace(id, twin.id), structuredClone(stops)]);
  return { id: twin.id, change: { parts: item.parts!.flatMap((p) => (p.id === id ? [p, twin] : [p])), auto: bag([...Object.entries(item.auto ?? {}), ...more]) } };
}
