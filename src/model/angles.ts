/** Several cameras that filmed the same: which one is seen. The layer "Camera cut" holds a clip of the seen camera for each part. */
import { clearRange } from './trims.ts';
import { endOf, keysMoved, newId, newTrack, noAuto, SHORTEST, SOUND, sourceAt, type Item, type Project, type Track } from './project.ts';

export const MOST_ANGLES = 9;
/** The layers with a camera, from the top one down. Their place in this list is the key that shows them. */
export const angleTracks = (p: Project): Track[] => p.tracks.filter((t) => t.kind === 'video' && !t.cut && t.source?.picture).slice(0, MOST_ANGLES);
export const cutTrack = (p: Project) => p.tracks.find((t) => t.cut);

/** At `at` seconds the camera of this layer comes into the picture. */
export interface Switch { at: number; track: string }

/** The layer for the cut. It lies over all cameras. */
function withCutTrack(p: Project): [Project, Track] {
  const known = cutTrack(p);
  if (known) return [p, known];
  const made: Track = { ...newTrack('video', p.tracks), name: 'Camera cut', cut: true };
  const ids = new Set(angleTracks(p).map((t) => t.id));
  const place = Math.max(0, p.tracks.findIndex((t) => ids.has(t.id)));
  return [{ ...p, tracks: [...p.tracks.slice(0, place), made, ...p.tracks.slice(place)] }, made];
}

/** What a camera has between two times, as clips without sound. The sound comes from its own layer. */
function partsOf(p: Project, track: string, from: number, to: number, goal: string): Item[] {
  return p.items.filter((i) => i.track === track && (i.type === 'video' || i.type === 'image')).flatMap((i) => {
    const [a, b] = [Math.max(from, i.at), Math.min(to, endOf(i))];
    if (b - a < SHORTEST) return [];
    return [{
      ...i, ...noAuto({ ...i, ...keysMoved(i, (k) => k + i.at - a) }, ...SOUND), id: newId(), track: goal, link: undefined, at: a, start: sourceAt(i, a - i.at), end: sourceAt(i, b - i.at),
      volume: 0, fadeIn: 0, fadeOut: 0, tIn: null, tOut: null, eq: undefined, denoise: undefined, duck: undefined, pitch: undefined, fx: undefined, plugs: undefined,
    } satisfies Item];
  });
}

const show = (p: Project, cut: string, track: string, from: number, to: number): Project => {
  const parts = partsOf(p, track, from, to, cut);
  if (!parts.length) return p;
  const free = clearRange(p, cut, from, to);
  return { ...free, items: [...free.items, ...parts] };
};

/** Turns the presses of a recording into clips. Each lasts until the next one, the last until `end`. */
export function cutAngles(p: Project, presses: Switch[], end: number): Project {
  const list = [...presses].sort((a, b) => a.at - b.at)
    // Of presses right after each other only the last counts, and the same camera again is no cut.
    .filter((s, i, all) => !all[i + 1] || all[i + 1].at - s.at >= SHORTEST).filter((s, i, all) => s.track !== all[i - 1]?.track && s.at < end);
  if (!list.length) return p;
  const [q, cut] = withCutTrack(p);
  if (cut.locked) return p;
  return list.reduce((r, s, i) => show(r, cut.id, s.track, s.at, list[i + 1]?.at ?? end), q);
}

/** The clip of the cut that is seen at this time. */
export function cutAt(p: Project, time: number): Item | undefined {
  const id = cutTrack(p)?.id;
  return id ? p.items.find((i) => i.track === id && i.at <= time + 1e-4 && endOf(i) > time + 1e-4) : undefined;
}

/** The camera that a clip of the cut shows. */
export function angleOf(p: Project, clip: Item | undefined): string | undefined {
  if (!clip) return undefined;
  const same = (i: Item) => i.media === clip.media && i.at <= clip.at + 1e-3 && endOf(i) > clip.at + 1e-3 && Math.abs(sourceAt(i, clip.at - i.at) - clip.start) < 0.05;
  return angleTracks(p).find((t) => p.items.some((i) => i.track === t.id && same(i)))?.id;
}

/**
 * Shows this camera from `time` on. What is there now is cut, and the next cut stays where it is.
 * At the very start of a clip the whole clip changes.
 */
export function switchAngle(p: Project, time: number, track: string): Project {
  const [q, cut] = withCutTrack(p);
  if (cut.locked) return p;
  const now = cutAt(q, time);
  if (now && angleOf(q, now) === track) return p;
  const from = now && time - now.at < SHORTEST ? now.at : time;
  const own = q.items.filter((i) => i.track === track && endOf(i) > from + SHORTEST);
  if (!own.some((i) => i.at <= from + 1e-3)) return p; // this camera has nothing here
  const next = Math.min(...q.items.filter((i) => i.track === cut.id && i.at > from + 1e-3).map((i) => i.at));
  const to = now ? endOf(now) : Math.min(next, Math.max(...own.map(endOf)));
  return show(q, cut.id, track, from, to);
}
