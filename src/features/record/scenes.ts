/** Scenes, as in streaming programs: each one is a set of sources with their places, like "Starting soon", "Live", "Break" or "Ending". One click changes to another, with a movement. */
import { isPlugged } from '../../model/plugins.ts';
import { splitItem, type Item, type Project, type TextStyle, type Track } from '../../model/project.ts';
import { layExtras, type Extra, type FileOf } from './extras.ts';
import { lookOf } from './places.ts';
import { keptOf, readSetups, type Kept } from './setups.ts';

export const MOVES = [['cut', 'Cut'], ['fade', 'Fade'], ['slide', 'Slide in'], ['push', 'Push'], ['zoom', 'Zoom'], ['wipe', 'Wipe']] as const;
/** Those of plugins have a name with a slash. */
export type MoveKind = (typeof MOVES)[number][0] | `${string}/${string}`;
/** How the next scene comes in. `ms`: how long it takes. */
export interface Move { kind: MoveKind; ms: number }
export interface SceneOf { id: string; name: string; sources: Kept[]; extras: Extra[] }
export interface Scenes { list: SceneOf[]; on: string; move: Move }

export const NORMAL_MOVE: Move = { kind: 'fade', ms: 300 };
export const LONGEST_MOVE = 3000;
/** Letters in the name of a scene. */
export const LONGEST_SCENE = 40;
const KEY = 'video-editor:record-scenes';
const kinds = new Set<string>(MOVES.map(([k]) => k));
const isKept = (x: unknown): x is Kept => typeof (x as Kept | null)?.device === 'string';
const isExtra = (x: unknown): x is Extra => typeof (x as Extra | null)?.id === 'string' && !!(x as Extra).place && typeof (x as Extra).kind === 'string';

export const newScene = (id: string, name: string, from?: Partial<SceneOf>): SceneOf => ({ id, name, sources: from?.sources ?? [], extras: from?.extras ?? [] });

/** Only what makes sense is kept. There is always at least one scene, and one is chosen. */
export function cleanScenes(raw: unknown, makeId: () => string): Scenes {
  const r = (raw ?? {}) as Partial<Scenes>;
  const list = (Array.isArray(r.list) ? r.list : []).flatMap((s: Partial<SceneOf>) => (typeof s?.id === 'string' && typeof s.name === 'string'
    ? [newScene(s.id, s.name.slice(0, LONGEST_SCENE), { sources: (Array.isArray(s.sources) ? s.sources : []).filter(isKept), extras: (Array.isArray(s.extras) ? s.extras : []).filter(isExtra) })] : []));
  if (!list.length) list.push(newScene(makeId(), 'Scene'));
  const m = (r.move ?? {}) as Partial<Move>;
  const move: Move = { kind: kinds.has(m.kind as string) || isPlugged(m.kind) ? m.kind as MoveKind : NORMAL_MOVE.kind, ms: typeof m.ms === 'number' && m.ms >= 0 ? Math.min(LONGEST_MOVE, Math.round(m.ms)) : NORMAL_MOVE.ms };
  return { list, on: list.some((s) => s.id === r.on) ? r.on! : list[0].id, move };
}

/** The scenes of before, or the setups that came before scenes, which become scenes. */
export function readScenes(makeId: () => string): Scenes {
  try {
    const kept = localStorage.getItem(KEY);
    if (kept) return cleanScenes(JSON.parse(kept), makeId);
  } catch { /* begins again */ }
  const setups = readSetups().map((s) => newScene(s.id, s.name, { sources: s.sources, extras: s.texts }));
  return cleanScenes({ list: setups }, makeId);
}
/** A phone gets a new name with every connection, so it cannot be found again. */
export const keepScenes = (all: Scenes) => localStorage.setItem(KEY, JSON.stringify({ ...all, list: all.list.map((s) => ({ ...s, sources: s.sources.filter((k) => !k.device.startsWith('phone:')) })) }));

/** A source has one name in all scenes. */
export const nameSource = (list: SceneOf[], device: string, name: string): SceneOf[] =>
  list.map((s) => (s.sources.some((k) => k.device === device) ? { ...s, sources: s.sources.map((k) => (k.device === device ? { ...k, name } : k)) } : s));

/** What the record view shows now, as a scene: the sources of this scene, and what lies over them. */
export const snapshot = (tracks: Track[], extras: Extra[]) => ({ sources: tracks.filter((t) => t.source && !t.cut && !t.source.kept).map((t) => keptOf(t.source!)), extras });

/** Shows one scene. A source of another scene stays open and recorded, but is not seen. Nothing is removed, so going back loses nothing. */
export function applyScene(p: Project, scene: SceneOf): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) => {
      if (!t.source || t.cut) return t;
      const k = scene.sources.find((x) => x.device === t.source!.device);
      return { ...t, source: k ? { ...t.source, spots: undefined, ...k, kept: undefined } : { ...t.source, off: true, kept: true } };
    }),
  };
}

/** One part of a recording: until this second from its start, the sources and texts were like this. */
export interface Stretch { until: number; sources: Kept[]; extras: Extra[] }

/**
 * After a recording with changes of scene: each layer is cut where the scene changed, the parts in which it was not seen are taken out,
 * and each part gets its place of that scene. What lay over the picture is laid for each part. The files keep everything, so a cut can be undone by dragging the clip longer.
 */
export function followScenes(p: Project, from: number, to: number, stretches: Stretch[], files: FileOf[], style: TextStyle,
  /** The filters of a source in a scene, as settings of its clip. */ dress: (k: Kept, picture: boolean) => Partial<Item> = () => ({})): Project {
  const recorded = p.tracks.filter((t) => t.source && !t.cut);
  let q = p;
  // A layer is only cut where the scene changed it: seen or not, another place, or other filters.
  const stateOf = (s: Stretch, device: string) => { const k = s.sources.find((x) => x.device === device); return JSON.stringify(k && !k.off && k.only !== 'stream' ? [k.place, k.crop, k.filters] : null); };
  for (const [n, s] of stretches.slice(0, -1).entries()) {
    const b = from + s.until;
    if (b <= from || b >= to) continue;
    const changed = recorded.filter((t) => stateOf(s, t.source!.device) !== stateOf(stretches[n + 1], t.source!.device));
    for (const item of q.items.filter((i) => changed.some((t) => t.id === i.track) && i.at < b && i.at + i.end > b && i.at >= from - 0.01)) {
      const done = splitItem(q, item.id, b);
      if (done) q = done[0];
    }
  }
  const stretchAt = (time: number) => stretches.find((s) => time < from + s.until - 1e-3) ?? stretches.at(-1)!;
  const items = q.items.flatMap((i) => {
    const track = recorded.find((t) => t.id === i.track);
    if (!track || i.at < from - 0.01 || i.at >= to) return [i];
    const k = stretchAt(i.at + 0.01).sources.find((x) => x.device === track.source!.device);
    if (!k || k.off || k.only === 'stream') return [];
    return [{ ...i, ...(i.type === 'video' && lookOf(q, { ...track, source: { ...track.source!, place: k.place, crop: k.crop } })), ...dress(k, i.type === 'video') }];
  });
  q = { ...q, items };
  let start = from;
  for (const s of stretches) {
    const end = Math.min(to, from + s.until);
    if (end - start > 0.05) q = layExtras(q, s.extras, files, start, end, style);
    start = end;
  }
  return q;
}
