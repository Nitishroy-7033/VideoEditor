/** Steady picture: how a shaky video moves from picture to picture, and what has to be done against it. Plain numbers only. */
import type { Steady } from './project';

/** A small grey picture, 0 to 255. */
export interface Grey { w: number; h: number; data: Float32Array }
/** From one picture to the next: moved by parts of the width and height, and turned around the middle in degrees. */
export interface Step { x: number; y: number; turn: number; cut?: boolean }

export const LONG_SIDE = 320; // of the pictures that are compared
const MOST_ZOOM = 1.25;
const DEG = 180 / Math.PI;

/* ---------- The movement between two pictures ---------- */

function half({ w, h, data }: Grey): Grey {
  const [W, H] = [w >> 1, h >> 1];
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * 2 * w + x * 2;
    out[y * W + x] = (data[i] + data[i + 1] + data[i + w] + data[i + w + 1]) / 4;
  }
  return { w: W, h: H, data: out };
}
const mean = (list: ArrayLike<number>) => { let sum = 0; for (let i = 0; i < list.length; i++) sum += list[i]; return sum / Math.max(1, list.length); };

/** The whole picture at every place near `from`. Finds a large movement roughly, and tells how different the pictures still are. */
function rough(a: Grey, b: Grey, far: number, from = { x: 0, y: 0 }): { x: number; y: number; diff: number } {
  const light = mean(b.data) - mean(a.data); // a flash or a cloud is no movement
  let best = { x: 0, y: 0, diff: Infinity };
  for (let dy = from.y - far; dy <= from.y + far; dy++) for (let dx = from.x - far; dx <= from.x + far; dx++) {
    let sum = 0;
    let count = 0;
    for (let y = Math.max(0, -dy); y < Math.min(a.h, a.h - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(a.w, a.w - dx); x++) {
      sum += Math.abs(b.data[(y + dy) * a.w + x + dx] - a.data[y * a.w + x] - light);
      count++;
    }
    // Of two places that are about the same the nearer one wins, or a fence would jump from post to post.
    const diff = count ? (sum / count + 0.01) * (1 + Math.hypot(dx - from.x, dy - from.y) * 0.02) : Infinity;
    if (diff < best.diff) best = { x: dx, y: dy, diff };
  }
  return best;
}

/** A square part of a picture around a place that may lie between its pixels. False when it does not lie inside. */
function patch({ w, h, data }: Grey, x: number, y: number, r: number, out: Float32Array): boolean {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  if (ix < r || iy < r || ix + r + 1 >= w || iy + r + 1 >= h) return false;
  const [fx, fy] = [x - ix, y - iy];
  const [tl, tr, bl, br] = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  for (let v = -r, n = 0; v <= r; v++) for (let i = (iy + v) * w + ix - r, end = i + r * 2; i <= end; i++, n++) out[n] = data[i] * tl + data[i + 1] * tr + data[i + w] * bl + data[i + w + 1] * br;
  return true;
}
const [own, other, left, right, up, down] = Array.from({ length: 6 }, () => new Float32Array(19 * 19)); // used again for every part

/** Follows one small part of the picture, with parts of a pixel (Lucas and Kanade). Null when there is nothing to hold on to. */
function follow(a: Grey, b: Grey, x: number, y: number, dx: number, dy: number, r: number): [number, number] | null {
  const inside = patch(a, x, y, r, own) && patch(a, x - 1, y, r, left) && patch(a, x + 1, y, r, right) && patch(a, x, y - 1, r, up) && patch(a, x, y + 1, r, down);
  if (!inside) return null;
  const n = (r * 2 + 1) ** 2;
  let [xx, xy, yy] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const gx = (right[i] - left[i]) / 2;
    const gy = (down[i] - up[i]) / 2;
    xx += gx * gx; xy += gx * gy; yy += gy * gy;
  }
  // The weaker direction needs edges too, or the part could slide along a line.
  if ((xx + yy - Math.hypot(xx - yy, 2 * xy)) / 2 / n < 1.5) return null;
  const det = xx * yy - xy * xy;
  const [startX, startY] = [dx, dy];
  for (let round = 0; round < 10; round++) {
    if (!patch(b, x + dx, y + dy, r, other)) return null;
    let [ex, ey] = [0, 0];
    for (let i = 0; i < n; i++) {
      const d = own[i] - other[i];
      ex += (d * (right[i] - left[i])) / 2; ey += (d * (down[i] - up[i])) / 2;
    }
    const [mx, my] = [(yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det];
    dx += mx; dy += my;
    if (Math.hypot(dx - startX, dy - startY) > r) return null;
    if (Math.hypot(mx, my) < 0.01) break;
  }
  return [dx, dy];
}

interface Found { x: number; y: number; dx: number; dy: number }
/** Move, turn and size that fit these parts best: dx = tx + a x - b y, dy = ty + b x + a y. */
function fit(list: Found[]): [tx: number, ty: number, a: number, b: number] {
  const [mx, my, mdx, mdy] = (['x', 'y', 'dx', 'dy'] as const).map((k) => mean(list.map((f) => f[k])));
  let [a, b, size] = [0, 0, 0];
  for (const f of list) {
    const [x, y, dx, dy] = [f.x - mx, f.y - my, f.dx - mdx, f.dy - mdy];
    a += x * dx + y * dy; b += x * dy - y * dx; size += x * x + y * y;
  }
  a = size ? a / size : 0;
  b = size ? b / size : 0;
  return [mdx - a * mx + b * my, mdy - b * mx - a * my, a, b];
}

/**
 * How the whole picture moved from `a` to `b`. Many small parts are followed on their own, and the largest group that agrees wins,
 * so a person who walks through the picture does not count. Another scene gives `cut`.
 */
export function movement(a: Grey, b: Grey): Step {
  const [a1, b1] = [half(a), half(b)];
  const [a2, b2] = [half(a1), half(b1)];
  const first = rough(half(a2), half(b2), 6); // up to 15 % of the picture
  const start = rough(a2, b2, 1, { x: first.x * 2, y: first.y * 2 });
  const found: Found[] = [];
  const [cols, rows] = a.w >= a.h ? [9, 6] : [6, 9];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const [x, y] = [((c + 0.5) / cols) * a.w, ((r + 0.5) / rows) * a.h];
    const near = follow(a1, b1, x / 2, y / 2, start.x * 2, start.y * 2, 6);
    const exact = near && follow(a, b, x, y, near[0] * 2, near[1] * 2, 9);
    if (exact) found.push({ x: x - a.w / 2, y: y - a.h / 2, dx: exact[0], dy: exact[1] });
  }
  const still = { x: 0, y: 0, turn: 0 };
  let group: Found[] = [];
  const agrees = ([tx, ty, k, l]: ReturnType<typeof fit>, most: number) =>
    found.filter((f) => Math.hypot(tx + k * f.x - l * f.y - f.dx, ty + l * f.x + k * f.y - f.dy) < most);
  for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
    const way = fit([found[i], found[j]]);
    if (Math.abs(way[2]) > 0.2 || Math.abs(way[3]) > 0.2) continue;
    const with_ = agrees(way, 0.8);
    if (with_.length > group.length) group = with_;
  }
  if (group.length < Math.max(5, found.length * 0.3)) return start.diff > 22 ? { ...still, cut: true } : still;
  group = agrees(fit(group), 0.5).length >= 5 ? agrees(fit(group), 0.5) : group;
  const [tx, ty, k, l] = fit(group);
  return { x: tx / a.w, y: ty / a.h, turn: Math.atan2(l, 1 + k) * DEG };
}

/* ---------- Against the movement ---------- */

/** A calm way through these places: at each one the straight line that fits best to those around it. So a slow pan stays a pan, up to its ends. */
function smooth(list: number[], wide: number): number[] {
  const reach = Math.ceil(wide * 3);
  const weight = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-(i * i) / (2 * wide * wide)));
  return list.map((_, i) => {
    let [all, d1, d2, sum, sum1] = [0, 0, 0, 0, 0];
    for (let d = Math.max(-reach, -i); d <= reach && i + d < list.length; d++) {
      const w = weight[Math.abs(d)];
      all += w; d1 += w * d; d2 += w * d * d; sum += w * list[i + d]; sum1 += w * d * list[i + d];
    }
    const det = all * d2 - d1 * d1;
    return det > 1e-6 ? (d2 * sum - d1 * sum1) / det : sum / all;
  });
}

/** How much larger a picture has to be to cover its place, when it is moved and turned like this. `ratio` is width by height. */
export function zoomFor(x: number, y: number, turn: number, ratio: number): number {
  const [cos, sin] = [Math.cos(turn / DEG), Math.sin(turn / DEG)];
  let zoom = 1;
  for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [px, py] = [(cx / 2 - x) * ratio, cy / 2 - y];
    zoom = Math.max(zoom, Math.abs(cos * px + sin * py) / (ratio / 2), Math.abs(cos * py - sin * px) / 0.5);
  }
  return zoom;
}

/**
 * From the steps between the pictures to what is done at each of them. `steps[i]` leads to the picture at `at[i]`, the first one is not used.
 * It is made as calm as possible, but the picture never gets larger than needed for a fast pan.
 */
export function makeSteady(steps: Step[], at: number[], to: number, ratio: number, split = 1): Steady {
  const parts: number[][] = [];
  steps.forEach((s, i) => { if (!i || s.cut) parts.push([]); parts[parts.length - 1].push(i); }); // each scene for itself
  const perSecond = at.length > 1 ? (at.length - 1) / (at[at.length - 1] - at[0]) : 30;
  let fixes: Step[] = [];
  let zoom = Infinity;
  for (const seconds of [1.2, 0.8, 0.5, 0.3, 0.2]) {
    fixes = parts.flatMap((part) => {
      const way = (['x', 'y', 'turn'] as const).map((k) => {
        let sum = 0;
        const list = part.map((i, n) => (sum += n ? steps[i][k] : 0));
        return smooth(list, Math.max(0.5, seconds * perSecond)).map((v, n) => v - list[n]);
      });
      return part.map((_, n) => ({ x: way[0][n], y: way[1][n], turn: way[2][n] }));
    });
    zoom = fixes.reduce((most, f) => Math.max(most, zoomFor(f.x, f.y, f.turn, ratio)), 1);
    if (zoom <= MOST_ZOOM) break;
  }
  // A very wild place is only made calmer, not still.
  fixes = fixes.map((f) => {
    const need = zoomFor(f.x, f.y, f.turn, ratio);
    const k = need > MOST_ZOOM ? (MOST_ZOOM - 1) / (need - 1) : 1;
    return { x: f.x * k, y: f.y * k, turn: f.turn * k };
  });
  const tidy = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;
  return {
    strength: 100, from: at[0] ?? 0, to, split, zoom: tidy(Math.min(MOST_ZOOM, zoom) + 0.006, 4), // a hair more, for what is in between
    at: at.map((t) => tidy(t, 4)), x: fixes.map((f) => tidy(f.x, 5)), y: fixes.map((f) => tidy(f.y, 5)), turn: fixes.map((f) => tidy(f.turn, 4)),
  };
}

/** What has to be done with the picture of the file at this time. Null when nothing has to. */
export function steadyAt(s: Steady | undefined, time: number): (Step & { zoom: number }) | null {
  if (!s || s.off || !s.strength || !s.at.length) return null;
  const t = time + 1e-3;
  let [low, high] = [0, s.at.length - 1];
  while (low < high) { const mid = (low + high + 1) >> 1; if (s.at[mid] <= t) low = mid; else high = mid - 1; }
  const next = Math.min(low + 1, s.at.length - 1);
  // A picture stays until the next one, and so does its correction. Only pictures that were not looked at are in between.
  const gap = s.at[next] - s.at[low];
  const k = gap > 0 ? Math.max(0, Math.floor(((t - s.at[low]) / gap) * s.split) / s.split) : 0;
  const amount = s.strength / 100;
  const value = (list: number[]) => (list[low] + (list[next] - list[low]) * k) * amount;
  return { x: value(s.x), y: value(s.y), turn: value(s.turn), zoom: 1 + (s.zoom - 1) * amount };
}

/** Where a place in the picture of the file, 0 to 1, is after the correction. `ratio` is its width by its height. `back`: the other way round. */
export function steadyPoint(s: Steady | undefined, time: number, x: number, y: number, ratio: number, back = false): [number, number] {
  const fix = steadyAt(s, time);
  if (!fix) return [x, y];
  const a = (fix.turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  if (back) {
    const [dx, dy] = [(x - 0.5 - fix.x) * ratio, y - 0.5 - fix.y];
    return [0.5 + (dx * cos + dy * sin) / fix.zoom / ratio, 0.5 + (dy * cos - dx * sin) / fix.zoom];
  }
  const [dx, dy] = [(x - 0.5) * ratio * fix.zoom, (y - 0.5) * fix.zoom];
  return [0.5 + fix.x + (dx * cos - dy * sin) / ratio, 0.5 + fix.y + dx * sin + dy * cos];
}

/** For a still picture of this moment. */
export function steadyStill(s: Steady | undefined, time: number): Steady | undefined {
  const now = steadyAt(s, time);
  return s && now ? { strength: 100, from: 0, to: 3600, zoom: now.zoom, split: 1, at: [0], x: [now.x], y: [now.y], turn: [now.turn] } : undefined;
}

/** For a file that is turned around: what was at `end` is at 0. */
export function steadyTurned(s: Steady | undefined, end: number): Steady | undefined {
  if (!s) return undefined;
  const until = s.at.map((t, i) => t + ((s.at[i + 1] ?? s.to) - t) / s.split);
  return { ...s, from: end - s.to, to: end - s.from, at: until.map((t) => end - t).reverse(), x: [...s.x].reverse(), y: [...s.y].reverse(), turn: [...s.turn].reverse() };
}
