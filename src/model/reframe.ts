/** A video in another shape than the project: what part of the scene is seen, and where it is put. Plain functions, for the preview, the export and the tests. */
import { clamp, ratioValue, sceneSize, type Project } from './project.ts';
import type { Output } from './output.ts';

/** Where the thing to look at is, in parts of the scene, `t` seconds after the start of the project. */
export interface Look { t: number; x: number; y: number }
/** A part of the scene, 0 to 1. */
export interface Region { x: number; y: number; w: number; h: number }

export const shapeOf = (p: Pick<Project, 'ratio'>, o: Pick<Output, 'ratio'>) => o.ratio || p.ratio;
/** Another shape, or less than the whole scene. */
export const isReframed = (p: Pick<Project, 'ratio'>, o: Output) => !!o.ratio && (Math.abs(ratioValue(o.ratio) - ratioValue(p.ratio)) > 1e-3 || (o.frame === 'manual' && o.frameZoom > 100));
/** Does this way cut something off? The others show the whole scene. */
export const cutsOff = (o: Pick<Output, 'frame'>) => o.frame === 'crop' || o.frame === 'smart' || o.frame === 'manual';

/** Between two looks it moves evenly. A jump is two looks right after each other. */
export function lookAt(path: readonly Look[] | undefined, t: number): { x: number; y: number } {
  if (!path?.length) return { x: 0.5, y: 0.5 };
  let n = path.findIndex((l) => l.t > t);
  if (n === 0) return path[0];
  if (n < 0) return path[path.length - 1];
  const [a, b] = [path[n - 1], path[n]];
  const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** The part of the scene that is seen, for the ways that cut something off. It never leaves the scene and never changes its shape. */
export function regionOf(p: Project, o: Output, t: number): Region {
  const by = ratioValue(shapeOf(p, o)) / ratioValue(p.ratio);
  const zoom = o.frame === 'manual' ? Math.max(1, o.frameZoom / 100) : 1;
  const [w, h] = [Math.min(1, by) / zoom, Math.min(1, 1 / by) / zoom];
  const at = o.frame === 'smart' ? lookAt(p.looks, t) : o.frame === 'manual' ? { x: o.frameX / 100, y: o.frameY / 100 } : { x: 0.5, y: 0.5 };
  return { x: clamp(at.x - w / 2, 0, 1 - w), y: clamp(at.y - h / 2, 0, 1 - h), w, h };
}

/** Where the whole scene is put in the new picture, for the ways that keep all of it. In parts of that picture. */
export function placeOf(p: Project, o: Output): Region {
  const by = ratioValue(shapeOf(p, o)) / ratioValue(p.ratio);
  const [w, h] = [Math.min(1, 1 / by), Math.min(1, by)];
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** How large the scene is drawn, so that what is seen of it has as many pixels as the finished video. */
export function drawnSize(p: Project, o: Output, most = 4096): [number, number] {
  const [W, H] = sceneSize(shapeOf(p, o), o.short);
  const part = cutsOff(o) ? regionOf(p, o, 0) : null;
  const place = placeOf(p, o);
  const w = part ? W / part.w : W * place.w;
  const h = part ? H / part.h : H * place.h;
  const less = Math.min(1, most / Math.max(w, h));
  return [Math.max(2, Math.round((w * less) / 2) * 2), Math.max(2, Math.round((h * less) / 2) * 2)];
}

/** Makes a quiet camera out of what was found: it stays while the thing moves only a little, then follows softly. `cuts`: where a new scene begins, there it jumps. */
export function calm(found: readonly Look[], cuts: readonly number[] = [], still = 0.06): Look[] {
  const out: Look[] = [];
  const ends = [...cuts, Infinity];
  let from = -Infinity;
  for (const end of ends) {
    const part = found.filter((l) => l.t >= from - 1e-6 && l.t < end - 1e-6);
    from = end;
    if (!part.length) continue;
    // The middle of the looks around each one, so one wrong look does not move the camera.
    const mid = (k: 'x' | 'y', i: number) => { const near = part.slice(Math.max(0, i - 2), i + 3).map((l) => l[k]).sort((a, b) => a - b); return near[Math.floor(near.length / 2)]; };
    let now = { x: mid('x', 0), y: mid('y', 0) };
    const made: Look[] = [];
    part.forEach((l, i) => {
      const [x, y] = [mid('x', i), mid('y', i)];
      // It moves only as far as the thing has left the quiet middle.
      const step = (want: number, is: number) => (Math.abs(want - is) <= still ? is : is + (want - is - Math.sign(want - is) * still) * 0.5);
      now = { x: step(x, now.x), y: step(y, now.y) };
      made.push({ t: l.t, ...now });
    });
    if (out.length) out.push({ ...out[out.length - 1], t: Math.max(out[out.length - 1].t, made[0].t - 1e-3) });
    // Looks on a straight line are not needed.
    out.push(...made.filter((l, i) => i === 0 || i === made.length - 1 || Math.abs(made[i - 1].x + made[i + 1].x - 2 * l.x) + Math.abs(made[i - 1].y + made[i + 1].y - 2 * l.y) > 1e-4));
  }
  return out;
}
