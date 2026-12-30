// Finds people and faces in a picture. The models are part of the app, so nothing is loaded from outside.
import type { FaceDetector, ImageSegmenter } from '@mediapipe/tasks-vision';
import { plugged } from '../model/plugins';
import type { Project } from '../model/project';

const model = (name: string) => new URL(`models/${name}.tflite`, document.baseURI).href;

async function start() {
  const [vision, loader, binary] = await Promise.all([
    import('@mediapipe/tasks-vision'), import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'), import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
  ]);
  return { vision, files: { wasmLoaderPath: loader.default, wasmBinaryPath: binary.default } };
}
/** Runs once. After a failure it can be tried again. */
function once<T>(make: () => Promise<T>) {
  let job: Promise<T> | null = null;
  return () => (job ??= make().catch((e) => { job = null; throw e; }));
}

let people: ImageSegmenter | null = null;
export const loadPeople = once(async () => {
  const { vision, files } = await start();
  people = await vision.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: model('person'), delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
});
export const loadFaces = once(async (): Promise<FaceDetector> => {
  const { vision, files } = await start();
  return vision.FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: model('face'), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.4 });
});

export const needsPeople = (p: Project) => !people && p.items.some((i) => i.person || i.effects?.some((e) => !e.off && plugged.effects.get(e.kind)?.people) || [i, ...(i.parts ?? [])].some((v) => v.masks?.some((m) => m.shape === 'person')));
/** Everything that has to be there before this project can be drawn. */
export const prepare = async (p: Project) => { if (needsPeople(p)) await loadPeople(); };

const SIDE = 256; // the size the model works with
const canvasOf = (side: number) => { const c = document.createElement('canvas'); c.width = c.height = side; return c.getContext('2d', { willReadFrequently: true })!; };
let small: CanvasRenderingContext2D | null = null;
let mask: CanvasRenderingContext2D | null = null;
/** `sure`: how sure the model is of a person, for each pixel. */
let last: { source: TexImageSource; time: number; edge: number; sure: Float32Array } | null = null;

/** A small see-through picture: solid where a person is. Null while the model is loading. `edge` 0 to 1 is how soft it ends. */
export function personMask(source: TexImageSource & CanvasImageSource, edge: number): HTMLCanvasElement | null {
  if (!people) return null;
  // Only a player tells which frame it shows. The canvases of an export are used again for other frames.
  const time = source instanceof HTMLVideoElement ? source.currentTime : source instanceof HTMLImageElement ? 0 : NaN;
  const known = last?.source === source && last.time === time ? last : null;
  if (known?.edge === edge && mask) return mask.canvas;
  small ??= canvasOf(SIDE);
  mask ??= canvasOf(SIDE);
  // With keyframes the edge of a still picture changes all the time. The person in it is found only once.
  const sure = known?.sure ?? findPeople(people, source, small);
  const out = mask.createImageData(SIDE, SIDE);
  const wide = 0.08 + edge * 0.42;
  for (let i = 0; i < sure.length; i++) {
    const k = Math.min(1, Math.max(0, (sure[i] - 0.5 + wide) / (2 * wide)));
    out.data[i * 4 + 3] = 255 * k * k * (3 - 2 * k);
  }
  mask.putImageData(out, 0, 0);
  last = { source, time, edge, sure };
  return mask.canvas;
}
function findPeople(model: ImageSegmenter, source: CanvasImageSource, small: CanvasRenderingContext2D): Float32Array {
  small.drawImage(source, 0, 0, SIDE, SIDE);
  const found = model.segment(small.canvas);
  const sure = found.confidenceMasks![0].getAsFloat32Array().slice(); // a copy, because the memory of the model is used again
  found.close();
  return sure;
}
