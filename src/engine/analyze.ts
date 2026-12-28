// Looks at the pictures of a file, one after the other and very small: finds scene changes, and how a shaky camera moved.
import { CanvasSink } from 'mediabunny';
import type { Change } from '../model/arrange';
import type { Media } from '../model/media';
import type { Steady } from '../model/project';
import { LONG_SIDE, makeSteady, movement, type Grey, type Step } from '../model/steady';
import { readTrail, stepsOf } from '../model/turns';
import { blobOf, openInput } from './files';

type Progress = (done: number) => void;

/** Every picture between two times as pixels. `each` gets the time it starts at. `skip`: only every so many pictures. */
async function look(media: Media, from: number, to: number, long: number, onProgress: Progress, each: (data: Uint8ClampedArray, w: number, h: number, at: number) => void, most = Infinity) {
  const input = await openInput(media);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('This format cannot be looked at here');
    const scale = long / Math.max(media.width, media.height);
    const [w, h] = [media.width, media.height].map((n) => Math.max(8, Math.round((n * scale) / 8) * 8));
    const { averagePacketRate } = await track.computePacketStats(120);
    const skip = Math.max(1, Math.ceil(averagePacketRate / (most * 1.05)));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    const sink = new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 2 });
    let n = 0;
    let rest = performance.now();
    for await (const { canvas, timestamp } of sink.canvases(from, to)) {
      if (n++ % skip) continue;
      ctx.drawImage(canvas, 0, 0);
      each(ctx.getImageData(0, 0, w, h).data, w, h, timestamp);
      onProgress(Math.max(0, Math.min(1, (timestamp - from) / (to - from))));
      // The window stays usable in between.
      if (performance.now() - rest > 40) { await new Promise((go) => setTimeout(go)); rest = performance.now(); }
    }
    return skip;
  } finally {
    input.dispose();
  }
}

const BINS = 16;
interface Small { data: Uint8ClampedArray; bins: Float32Array }
/** The difference of two pictures, about 0 to 100: half of it from place to place, half of it only from how much of each color there is. */
function difference(a: Small, b: Small): number {
  let places = 0;
  for (let i = 0; i < a.data.length; i += 4) places += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  let colors = 0;
  for (let i = 0; i < a.bins.length; i++) colors += Math.abs(a.bins[i] - b.bins[i]);
  const pixels = a.data.length / 4;
  return (places / (pixels * 3) / 255) * 100 + (colors / (pixels * 6)) * 50;
}

/** How much each picture of the file differs from the one before it. */
export async function findChanges(media: Media, from: number, to: number, onProgress: Progress): Promise<Change[]> {
  const out: Change[] = [];
  let before: Small[] = []; // the last two
  await look(media, from, to, 64, onProgress, (data, _w, _h, at) => {
    const bins = new Float32Array(BINS * 3);
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) bins[c * BINS + ((data[i + c] * BINS) >> 8)]++;
    const now = { data, bins };
    if (before.length) out.push({ at, score: difference(now, before[0]), over: before[1] ? difference(now, before[1]) : Infinity });
    before = [now, before[0]].filter(Boolean);
  });
  return out;
}

/** What makes this part of the file steady. A video of CreatorCam knows how the phone moved, all others are looked at picture by picture. */
export async function findSteady(media: Media, from: number, to: number, onProgress: Progress): Promise<Steady> {
  const trail = await readTrail(await blobOf(media)).catch(() => null);
  const known = trail && stepsOf(trail, from, to);
  if (known) return makeSteady(known.steps, known.at, to, media.width / media.height);
  const steps: Step[] = [];
  const at: number[] = [];
  let before: Grey | null = null;
  const split = await look(media, from, to, LONG_SIDE, onProgress, (rgba, w, h, time) => {
    const data = new Float32Array(w * h);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11;
    const now = { w, h, data };
    steps.push(before ? movement(before, now) : { x: 0, y: 0, turn: 0 });
    at.push(time);
    before = now;
  }, 30);
  if (at.length < 3) throw new Error('The clip is too short');
  return makeSteady(steps, at, to, media.width / media.height, split);
}
