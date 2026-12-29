// Follows a thing or a face through a video file. It looks at small grey pictures, so it is fast enough for any device.
import type { Media } from '../model/media';
import { openPicture, type Frame } from './files';
import { loadFaces } from './vision';

/** Place in the picture, 0 to 1, from its middle. */
export interface Area { x: number; y: number; w: number; h: number }
export interface Found extends Area { source: number; sure: number } // seconds in the file, and 0 to 1

const LONG = 480;
const GRID = 24; // points of the thing that are compared, each way
const REACH = 30; // pixels it can move from one look to the next
const LOST = 0.45;
const AGAIN = 0.65; // so sure it has to be to go on after it was lost
const WAIT = 15; // pictures it may be hidden
const STEP = 1 / 30;
const BLOCK = 30;

interface Grey { data: Float32Array; w: number; h: number }
let ctx: CanvasRenderingContext2D | null = null;

function shrink(frame: Frame, ratio: number): CanvasRenderingContext2D {
  ctx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const [w, h] = ratio > 1 ? [LONG, Math.round(LONG / ratio)] : [Math.round(LONG * ratio), LONG];
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) { ctx.canvas.width = w; ctx.canvas.height = h; }
  ctx.drawImage(frame, 0, 0, w, h);
  return ctx;
}
function grey(frame: Frame, ratio: number): Grey {
  const c = shrink(frame, ratio);
  const { width: w, height: h } = c.canvas;
  const { data } = c.getImageData(0, 0, w, h);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  return { data: out, w, h };
}

/** The thing as numbers with a mean of 0 and a length of 1, so light and contrast do not count. */
function look({ data, w, h }: Grey, x: number, y: number, bw: number, bh: number, out: Float32Array) {
  let sum = 0;
  for (let j = 0, n = 0; j < GRID; j++) {
    const py = Math.min(h - 1, Math.max(0, Math.round(y + (j / (GRID - 1) - 0.5) * bh)));
    for (let i = 0; i < GRID; i++, n++) {
      const px = Math.min(w - 1, Math.max(0, Math.round(x + (i / (GRID - 1) - 0.5) * bw)));
      sum += out[n] = data[py * w + px];
    }
  }
  const mean = sum / out.length;
  let len = 0;
  for (let n = 0; n < out.length; n++) { out[n] -= mean; len += out[n] ** 2; }
  len = Math.sqrt(len) || 1;
  for (let n = 0; n < out.length; n++) out[n] /= len;
}
const alike = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Looks for the thing in each new picture, starting where it was. */
function thing(first: Grey, area: Area) {
  const now = { x: area.x * first.w, y: area.y * first.h, size: 1, vx: 0, vy: 0 };
  const [bw, bh] = [Math.max(8, area.w * first.w), Math.max(8, area.h * first.h)];
  const start = new Float32Array(GRID * GRID);
  look(first, now.x, now.y, bw, bh, start);
  const known = start.slice(); // changes slowly with the thing
  const test = new Float32Array(start.length);
  let hidden = 0;
  return (g: Grey): (Area & { sure: number }) | null => {
    let best = { score: -1, x: now.x, y: now.y, size: now.size };
    const tryAt = (x: number, y: number, size: number) => {
      look(g, x, y, bw * size, bh * size, test);
      const score = Math.max(alike(test, known), alike(test, start));
      if (score > best.score) best = { score, x, y, size };
    };
    const [px, py] = [now.x + now.vx, now.y + now.vy];
    for (let dy = -REACH; dy <= REACH; dy += 3) for (let dx = -REACH; dx <= REACH; dx += 3) tryAt(px + dx, py + dy, now.size);
    const { x, y } = best;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) tryAt(x + dx, y + dy, now.size);
    const near = { ...best };
    for (const s of [0.97, 1.03]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      look(g, near.x + dx, near.y + dy, bw * near.size * s, bh * near.size * s, test);
      const score = Math.max(alike(test, known), alike(test, start)) - 0.004; // another size only when it is clearly better
      if (score > best.score) best = { score, x: near.x + dx, y: near.y + dy, size: near.size * s };
    }
    if (best.score < (hidden ? AGAIN : LOST)) { hidden++; now.vx = now.vy = 0; return null; }
    hidden = 0;
    now.vx = best.x - now.x;
    now.vy = best.y - now.y;
    Object.assign(now, { x: best.x, y: best.y, size: best.size });
    if (best.score > 0.75) {
      look(g, best.x, best.y, bw * best.size, bh * best.size, test);
      for (let i = 0; i < known.length; i++) known[i] = known[i] * 0.9 + test[i] * 0.1;
    }
    return { x: now.x / g.w, y: now.y / g.h, w: (bw * now.size) / g.w, h: (bh * now.size) / g.h, sure: Math.min(1, Math.max(0, best.score)) };
  };
}

/** Follows from `start` to both ends. `area` is what to follow, or null for the face that is nearest to the middle. */
export async function track(media: Media, from: number, to: number, start: number, area: Area | null, signal: AbortSignal, onProgress: (done: number) => void): Promise<Found[]> {
  const ratio = media.width / media.height;
  const detector = area ? null : await loadFaces();
  const reader = await openPicture(media);
  const faces = (frame: Frame): Area[] => {
    const { canvas } = shrink(frame, ratio);
    const { width, height } = canvas;
    return detector!.detect(canvas).detections.flatMap(({ boundingBox: b }) => (b ? [{ x: (b.originX + b.width / 2) / width, y: (b.originY + b.height / 2) / height, w: b.width / width, h: b.height / height }] : []));
  };
  const nearest = (all: Area[], to: Area) => all.reduce<Area | null>((a, b) => (!a || Math.hypot(b.x - to.x, b.y - to.y) < Math.hypot(a.x - to.x, a.y - to.y) ? b : a), null);
  /** What is needed of a picture: small and grey, or the faces in it. */
  const see = async (time: number) => { const frame = await reader.at(time); return frame && (detector ? faces(frame) : grey(frame, ratio)); };
  const total = Math.max(1, Math.floor((to - from) / STEP));
  let count = 0;
  try {
    const first = await see(start);
    if (!first) throw new Error('This video cannot be read');
    const begin = area ?? nearest(first as Area[], { x: 0.5, y: 0.5, w: 0, h: 0 });
    if (!begin) throw new Error('No face was found here. Move the playhead to a picture that shows one');
    const way = async (sign: 1 | -1) => {
      const out: Found[] = [];
      const step = area ? thing(first as Grey, begin) : null;
      let was: Area = begin;
      let missed = 0;
      for (let block = 0; ; block++) {
        const times = Array.from({ length: BLOCK }, (_, i) => start + sign * (block * BLOCK + i + 1) * STEP).filter((t) => t >= from - 1e-6 && t <= to + 1e-6);
        if (!times.length) return out;
        // A file is only read fast forwards. So a way back is read in short blocks, and each is used from its end.
        const seen = new Map<number, Grey | Area[] | null>();
        for (const t of [...times].sort((a, b) => a - b)) {
          signal.throwIfAborted();
          seen.set(t, await see(t));
          onProgress(Math.min(1, ++count / total));
        }
        for (const source of times) {
          const picture = seen.get(source);
          const found = !picture ? null : step ? step(picture as Grey) : nearest(picture as Area[], was);
          if (found) { was = found; missed = 0; out.push({ sure: 1, ...found, source }); } else if (++missed > WAIT) return out;
        }
      }
    };
    const after = await way(1);
    const before = await way(-1);
    return [...before.reverse(), { ...begin, source: start, sure: 1 }, ...after];
  } finally {
    reader.close();
  }
}
