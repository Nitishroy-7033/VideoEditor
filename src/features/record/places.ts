/** Where the sources are in the picture, and in which order their layers lie. */
import type { Frame, Item, Project, Track, TrackSource } from '../../model/project.ts';

/** Center of the source in the picture, 0 to 1. `scale` 1: as large as it fits. */
export interface Place {
  x: number; y: number; scale: number;
  /** How it is seen: 0 to 1 (without it: 1), turned in degrees clockwise, mirrored. */
  opacity?: number; turn?: number; flipX?: boolean; flipY?: boolean;
  /** Round corners, a soft edge, a border and a shadow. Not for text. */
  frame?: Frame;
}
export const WHOLE: Place = { x: 0.5, y: 0.5, scale: 1 };
export const LEAST_SCALE = 0.08;
/** What stays when a source only gets another place: its opacity, corners, border and shadow. Undefined when it has none. */
export const keptLook = ({ opacity, frame }: Place): Pick<Place, 'opacity' | 'frame'> | undefined => (opacity === undefined && !frame ? undefined : { ...(opacity !== undefined && { opacity }), ...(frame && { frame }) });

const isScreen = (s?: TrackSource) => !!s?.device.startsWith('screen:');
/** The layers with a picture that are recorded, from the top one down. */
export const pictures = (p: Project): Track[] => p.tracks.filter((t) => t.kind === 'video' && t.source?.picture && !t.cut);

/** The corner for the n-th small picture: from the right one at the bottom on, against the clock. */
export function cornerFor(n: number): Place {
  const [near, far] = [0.14, 0.86];
  return { scale: 0.24, ...[{ x: far, y: far }, { x: near, y: far }, { x: near, y: near }, { x: far, y: near }][n % 4] };
}
/** The place that a source has now. Without its own: the lowest screen, or a camera without a screen, is whole. What lies over a screen is in a corner. */
export function placeOf(p: Project, track: Track): Place {
  if (track.source?.place) return track.source.place;
  const all = pictures(p);
  const lowest = all.filter((t) => isScreen(t.source)).at(-1);
  if (!lowest || lowest.id === track.id) return WHOLE;
  return cornerFor(all.filter((t) => t.id !== lowest.id).findIndex((t) => t.id === track.id));
}

/** Screens lie under the cameras, else they would cover them, and the one that was just added over the screens before it. Other layers stay where they are. */
export function screensBelow(p: Project, added?: string): Project {
  const all = pictures(p);
  const sorted = [...all.filter((t) => !isScreen(t.source)), ...all.filter((t) => isScreen(t.source) && t.source!.device === added), ...all.filter((t) => isScreen(t.source) && t.source!.device !== added)];
  if (sorted.every((t, i) => t === all[i])) return p;
  let n = 0;
  return { ...p, tracks: p.tracks.map((t) => (all.includes(t) ? sorted[n++] : t)) };
}

export const cropped = (s?: TrackSource) => s?.crop ?? { l: 0, t: 0, r: 0, b: 0 };
/** What a recorded clip gets from its source: its place, and the part of the screen. */
export function lookOf(p: Project, track?: Track): Partial<Item> {
  if (!track?.source?.picture) return {};
  const { x, y, scale, opacity = 1, turn = 0, flipX, flipY, frame } = placeOf(p, track);
  // Only what differs from a plain clip, so a plain source gives a plain clip.
  return { x, y, scale, ...(opacity < 1 && { opacity }), ...(turn && { turn }), ...(flipX && { flipX }), ...(flipY && { flipY }), ...(frame && { frame }), ...(track.source.crop && { crop: track.source.crop }) };
}
/** Width by height of what is seen of a source. */
export const shapeOf = (s: TrackSource | undefined, width: number, height: number): [number, number] => {
  const c = cropped(s);
  return [width * (1 - c.l - c.r), height * (1 - c.t - c.b)];
};

/** A box in the picture: center and size, all from 0 to 1. */
export interface Rect { x: number; y: number; w: number; h: number }
const NEAR_EDGE = 0.012;
/** Pulls a box that is moved to the edges and the middle of the picture, and to the edges of the other boxes. */
export function snap(place: Place, w: number, h: number, others: Rect[]): Place {
  const one = (at: number, size: number, marks: number[], centers: number[]) => {
    const steps = [...(size ? marks.flatMap((m) => [m - (at - size / 2), m - (at + size / 2)]) : []), ...centers.map((m) => m - at)];
    const best = steps.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), Infinity);
    return Math.abs(best) < NEAR_EDGE ? at + best : at;
  };
  return {
    ...place,
    x: one(place.x, w, [0, 1, ...others.flatMap((o) => [o.x - o.w / 2, o.x + o.w / 2])], [0.5, ...others.map((o) => o.x)]),
    y: one(place.y, h, [0, 1, ...others.flatMap((o) => [o.y - o.h / 2, o.y + o.h / 2])], [0.5, ...others.map((o) => o.y)]),
  };
}
/** The source goes back to where it goes by itself, with the same look. */
export function placeReset(p: Project, track: Track): Place | undefined {
  const look = keptLook(placeOf(p, track));
  return look && { ...placeOf(p, { ...track, source: { ...track.source!, place: undefined } }), ...look };
}
