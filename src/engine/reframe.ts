// Puts the scene into a picture of another shape, and finds what to look at.
import { ratioValue, sceneSize, totalLength, type Item, type Project } from '../model/project';
import { calm, cutsOff, drawnSize, isReframed, placeOf, regionOf, shapeOf, type Look } from '../model/reframe';
import type { Media } from '../model/media';
import type { Output } from '../model/output';
import { boxOf, drawScene, type Source } from './draw';
import { loadFaces } from './vision';

type Ctx = CanvasRenderingContext2D;
type MediaOf = (id?: string) => Media | undefined;

/** Subtitles are made for the new shape and not cut off with the scene. One that is too wide gets smaller. */
function forShape(p: Project, ratio: string, W: number, H: number): Project {
  const items = p.items.filter((i) => i.caption && i.text).map((i): Item => {
    const box = boxOf(i, undefined, W, H);
    const less = box ? Math.min(1, (W * 0.92) / box.w) : 1;
    const half = box ? Math.min(0.5, (box.w * less) / W / 2) : 0;
    return { ...i, scale: i.scale * less, x: Math.min(1 - half, Math.max(half, i.x)) };
  });
  return { ...p, ratio, items, background: { kind: 'color', color: 'transparent' } };
}

/** Draws one moment of the project in the shape of the output. Without a new shape it is just the scene. */
export function painter(ctx: Ctx, p: Project, o: Output, mediaOf: MediaOf): (time: number, sourceOf: (item: Item) => Source) => void {
  if (!isReframed(p, o)) return (time, sourceOf) => drawScene(ctx, p, time, mediaOf, sourceOf);
  const { width: W, height: H } = ctx.canvas;
  const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); [c.width, c.height] = [w, h]; return c.getContext('2d')!; };
  const scene = canvas(...drawnSize(p, o));
  const words = canvas(W, H);
  const plain: Project = { ...p, items: p.items.filter((i) => !i.caption) };
  const subtitles = forShape(p, shapeOf(p, o), W, H);
  const { width: w, height: h } = scene.canvas;
  return (time, sourceOf) => {
    drawScene(scene, plain, time, mediaOf, sourceOf);
    ctx.reset();
    if (cutsOff(o)) {
      const r = regionOf(p, o, time);
      ctx.drawImage(scene.canvas, r.x * w, r.y * h, r.w * w, r.h * h, 0, 0, W, H);
    } else {
      if (o.frame === 'color') { ctx.fillStyle = o.frameColor; ctx.fillRect(0, 0, W, H); } else if (o.frame === 'blur') {
        // The same picture behind it, so large that no edge is seen, and soft.
        const by = Math.max(W / w, H / h) * 1.12;
        ctx.filter = `blur(${Math.round(Math.min(W, H) / 28)}px) brightness(0.75)`;
        ctx.drawImage(scene.canvas, (W - w * by) / 2, (H - h * by) / 2, w * by, h * by);
        ctx.filter = 'none';
      } else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
      const at = placeOf(p, o);
      ctx.drawImage(scene.canvas, at.x * W, at.y * H, at.w * W, at.h * H);
    }
    if (!subtitles.items.length) return;
    drawScene(words, subtitles, time, mediaOf, () => null);
    ctx.drawImage(words.canvas, 0, 0);
  };
}

const EACH = 0.25; // seconds between two looks
const NEW_SCENE = 0.16; // so much of the picture is different after a cut

/**
 * Finds what to look at: the faces, else what moves, else the middle. It looks at the finished scene, so all layers count.
 * Runs once for the project and is kept with it.
 */
export async function findLooks(p: Project, media: Media[], from: number, to: number, signal: AbortSignal, onProgress: (done: number) => void): Promise<{ looks: Look[]; faces: boolean; /** In how much of the time a face was seen, 0 to 1. */ faced: number }> {
  const { Pictures } = await import('./exporter');
  const files = new Map(media.filter((m) => m.url).map((m) => [m.id, m]));
  const mediaOf = (id?: string) => (id ? files.get(id) : undefined);
  const faces = await loadFaces().catch(() => null); // without internet at the first time it still follows what moves
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = sceneSize(p.ratio, ratioValue(p.ratio) > 1 ? 270 : 360);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { width: W, height: H } = canvas;
  const pictures = new Pictures({ ...p, items: p.items.filter((i) => !i.caption) }, mediaOf);
  const plain = { ...p, items: p.items.filter((i) => !i.caption && i.type !== 'text') };
  const found: Look[] = [];
  const cuts: number[] = [];
  let was: Uint8ClampedArray | null = null;
  let faced = 0;
  let last = { x: 0.5, y: 0.5 };
  try {
    const end = Math.min(to, totalLength(p));
    for (let t = from; t < end; t += EACH) {
      signal.throwIfAborted();
      const shown = await pictures.at(t + 1e-4);
      drawScene(ctx, plain, t + 1e-4, mediaOf, (i) => shown.get(i.id) ?? null);
      const { data } = ctx.getImageData(0, 0, W, H);
      let [sum, sx, sy, all, seen] = [0, 0, 0, 0, 0];
      if (was) for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
        const i = (y * W + x) * 4;
        const d = Math.abs(data[i] - was[i]) + Math.abs(data[i + 1] - was[i + 1]) + Math.abs(data[i + 2] - was[i + 2]);
        all += d / 765;
        seen++;
        if (d > 60) { sum += d; sx += d * x; sy += d * y; }
      }
      if (was && all / seen > NEW_SCENE) { cuts.push(t); sum = 0; last = { x: 0.5, y: 0.5 }; }
      was = data;
      const boxes = faces?.detect(canvas).detections.flatMap(({ boundingBox: b }) => (b ? [b] : [])) ?? [];
      if (boxes.length) {
        faced++;
        // Large faces count more. With two people it looks between them.
        const weight = boxes.reduce((n, b) => n + b.width * b.height, 0);
        last = { x: boxes.reduce((n, b) => n + (b.originX + b.width / 2) * b.width * b.height, 0) / weight / W, y: boxes.reduce((n, b) => n + (b.originY + b.height / 2) * b.width * b.height, 0) / weight / H };
      } else if (sum > W * H * 0.4) last = { x: sx / sum / W, y: sy / sum / H };
      found.push({ t, ...last });
      onProgress(Math.min(1, (t - from) / Math.max(EACH, end - from)));
    }
  } finally { pictures.close(); }
  return { looks: calm(found, cuts), faces: faced > 0, faced: faced / Math.max(1, found.length) };
}
