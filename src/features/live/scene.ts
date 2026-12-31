/** What viewers see and hear, as plain facts. The record view makes it from its sources, and the mixer draws it. */
import type { Effect, Frame, TextStyle, VoiceFilter } from '../../model/project';

/** Center of a thing in the picture, 0 to 1. `scale` 1: as large as it fits. */
export interface Place {
  x: number; y: number; scale: number;
  /** How it is seen: 0 to 1 (without it: 1), turned in degrees clockwise, mirrored. */
  opacity?: number; turn?: number; flipX?: boolean; flipY?: boolean;
  /** Round corners, a soft edge, a border and a shadow. Not for text. */
  frame?: Frame;
}
export interface Crop { l: number; t: number; r: number; b: number }
/** A camera or a screen. `seen` false: open, but not in the picture, so it is there at once when it is wanted. */
/** The colors of a picture: a CSS filter, and a color it is multiplied with for warmth, 0 to 255. */
export interface Tone { css: string; tint?: [number, number, number] }
export interface PictureOf { id: string; stream: MediaStream; place: Place; crop?: Crop; seen: boolean; tone?: Tone; effects?: Effect[] }
export interface SoundOf { id: string; stream: MediaStream; on: boolean; /** A pause can make it silent, and other sound gets quieter while it is heard. */ mic: boolean; voice?: VoiceFilter; /** Sound effects of plugins. */ plugs?: Effect[]; /** From the sound mixer, 0 to 2. Without it: 1. */ volume?: number; /** Seconds that the sound waits, so it is in line with the picture. */ delay?: number }
/** Something over the picture: text, files with their addresses, or a page of the web with a clear background. */
export interface OverOf { id: string; kind: 'text' | 'image' | 'slides' | 'media' | 'sound' | 'web'; place: Place; seen: boolean; text?: string; urls?: string[]; /** Width by height. */ shape?: number; seconds?: number; /** Of a text. */ style?: Partial<TextStyle>; /** Of a video or sound file. */ loop?: boolean; volume?: number }
/** How one scene changes into the next. `ms`: how long it takes. Kinds with a slash come from plugins. */
export interface SceneMove { kind: 'cut' | 'fade' | 'slide' | 'push' | 'zoom' | 'wipe' | `${string}/${string}`; ms: number }
/** Everything from the lowest to the top one. `moved` goes up with each change of scene, which then comes in with `move`. */
/** `duck`: every sound that is not a microphone gets quieter while a microphone is heard. */
/** Where a thing is in another output than the first layout. */
export interface ViewOf { place: Place; crop?: Crop; seen: boolean }
/** `views`: by the id of an output, and in it by the id of a thing. What is not in there is as in the thing itself. */
export interface Scene { views?: Record<string, Record<string, ViewOf>>; color: string; pictures: PictureOf[]; sounds: SoundOf[]; overs: OverOf[]; moved?: number; move?: SceneMove; duck?: boolean }

/** One thing in the picture, for the worker. `from`: the pictures of a source, or a still. */
export interface Layer { from: string; place: Place; crop?: Crop; /** `whole`: all of it is seen in its box. `own`: as large as it is. */ fit: 'fill' | 'whole' | 'own'; shape?: number; tone?: Tone; /** Worked through from the first to the last. */ effects?: Effect[] }
/** The layers of a scene, from the lowest to the top one. `words`: the picture of a text. `slide`: which picture of a slide show is on. */
export const layersFrom = (pictures: PictureOf[], overs: OverOf[], words: (id: string) => string, slide: (o: OverOf) => number): Layer[] => [
  ...pictures.filter((p) => p.seen).map((p): Layer => ({ from: p.id, place: p.place, crop: p.crop, fit: 'fill', ...(p.tone && { tone: p.tone }), ...(p.effects && { effects: p.effects }) })),
  ...overs.filter((o) => o.seen && o.kind !== 'sound').map((o): Layer => (o.kind === 'text' ? { from: words(o.id), place: o.place, fit: 'own' } : { from: o.kind === 'slides' ? `${o.id}/${slide(o)}` : o.id, place: o.place, fit: 'whole', shape: o.shape })),
];
/** One picture that is made of the scene, and encoded. */
export interface OutputOf { id: string; width: number; height: number; bits: number }
/** What is drawn now. */
export interface SceneNow { color: string; layers: Layer[] }

/** Where a picture of this shape lies, in pixels: left, top, width, height. The same rule as in the record view. */
export function boxFor(place: Place, shape: number, W: number, H: number): [number, number, number, number] {
  const r = W / H;
  const w = Math.min(1, shape / r) * place.scale * W;
  const h = Math.min(1, r / shape) * place.scale * H;
  return [place.x * W - w / 2, place.y * H - h / 2, w, h];
}

/** Which part of a picture of w by h is seen, and the box where it lies. Both as left, top, width, height in pixels. */
export function partOf({ place, crop, fit, shape }: Layer, w: number, h: number, W: number, H: number): { part: Four; box: Four } {
  if (fit === 'own') return { part: [0, 0, w, h], box: [place.x * W - w / 2, place.y * H - h / 2, w, h] };
  const c = crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const [sw, sh] = [w * (1 - c.l - c.r), h * (1 - c.t - c.b)];
  let [x, y, bw, bh] = boxFor(place, shape ?? sw / sh, W, H);
  if (fit === 'whole') { const s = Math.min(bw / w, bh / h); [x, y, bw, bh] = [x + (bw - w * s) / 2, y + (bh - h * s) / 2, w * s, h * s]; }
  return { part: [w * c.l, h * c.t, sw, sh], box: [x, y, bw, bh] };
}
export type Four = [number, number, number, number];

/** Slow at the start and the end. For a change of scene. */
export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** What a painter gets its pictures from. `mask`: where the people are in the picture of a source, when that is needed. */
export interface Pictures { get(id: string): VideoFrame | ImageBitmap | null | undefined; mask(id: string): ImageBitmap | undefined }
export interface Painter {
  canvas: OffscreenCanvas;
  kind: 'card' | 'canvas';
  /** `leaving`: the scene before, while the new one comes in. `t` goes from 0 to 1, `time` is in seconds. */
  draw(scene: SceneNow, leaving: { scene: SceneNow; move: SceneMove; t: number } | null, time: number): void;
  /** The computer took the graphics card away. */
  lost(): boolean;
  /** This source is gone. */
  drop(id: string): void;
}
