/** What viewers see and hear, as plain facts. The record view makes it from its sources, and the mixer draws it. */

/** Center of a thing in the picture, 0 to 1. `scale` 1: as large as it fits. */
export interface Place { x: number; y: number; scale: number }
export interface Crop { l: number; t: number; r: number; b: number }
/** A camera or a screen. `seen` false: open, but not in the picture, so it is there at once when it is wanted. */
export interface PictureOf { id: string; stream: MediaStream; place: Place; crop?: Crop; seen: boolean }
export interface SoundOf { id: string; stream: MediaStream; on: boolean; /** The Mute button counts for it. */ mic: boolean }
/** Something over the picture: text, or files with their addresses. */
export interface OverOf { id: string; kind: 'text' | 'image' | 'slides' | 'media' | 'sound'; place: Place; seen: boolean; text?: string; urls?: string[]; /** Width by height. */ shape?: number; seconds?: number }
/** How one scene changes into the next. `ms`: how long it takes. */
export interface SceneMove { kind: 'cut' | 'fade' | 'slide' | 'push' | 'zoom' | 'wipe'; ms: number }
/** Everything from the lowest to the top one. `moved` goes up with each change of scene, which then comes in with `move`. */
export interface Scene { color: string; pictures: PictureOf[]; sounds: SoundOf[]; overs: OverOf[]; moved?: number; move?: SceneMove }

/** One thing in the picture, for the worker. `from`: the pictures of a source, or a still. */
export interface Layer { from: string; place: Place; crop?: Crop; /** `whole`: all of it is seen in its box. `own`: as large as it is. */ fit: 'fill' | 'whole' | 'own'; shape?: number }

/** Where a picture of this shape lies, in pixels: left, top, width, height. The same rule as in the record view. */
export function boxFor(place: Place, shape: number, W: number, H: number): [number, number, number, number] {
  const r = W / H;
  const w = Math.min(1, shape / r) * place.scale * W;
  const h = Math.min(1, r / shape) * place.scale * H;
  return [place.x * W - w / 2, place.y * H - h / 2, w, h];
}
