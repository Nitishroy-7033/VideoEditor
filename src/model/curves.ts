/** Curves over the light or over the colors of a picture. */
import { clamp } from './project.ts';

export type Point = [x: number, y: number]; // both 0 to 1
export const VALUE_CURVES = ['all', 'red', 'green', 'blue'] as const;
export const HUE_CURVES = ['hueHue', 'hueSat', 'hueLight'] as const;
export type CurveKey = (typeof VALUE_CURVES)[number] | (typeof HUE_CURVES)[number];
/** A curve that changes nothing is not there. */
export type Curves = Partial<Record<CurveKey, Point[]>>;

export const isHueCurve = (key: CurveKey) => (HUE_CURVES as readonly string[]).includes(key);
const STRAIGHT: Point[] = [[0, 0], [1, 1]];
/** One point for each main color, so each can be moved without the others. */
const LEVEL: Point[] = [0, 1, 2, 3, 4, 5].map((i) => [i / 6, 0.5]);
export const startCurve = (key: CurveKey): Point[] => (isHueCurve(key) ? LEVEL : STRAIGHT);
/** As it was at the start. A point that was added stays, also when it lies on the line. */
export const isIdle = (key: CurveKey, points: Point[]) => {
  const start = startCurve(key);
  // As exact as numbers can be: a curve that slowly begins to bend after a keyframe is not idle any more.
  return points.length === start.length && points.every((p, i) => Math.hypot(p[0] - start[i][0], p[1] - start[i][1]) < 1e-12);
};

/** How steep the curve is at each point. It never goes higher or lower than its points (Fritsch and Carlson). */
function slopes(p: Point[]): number[] {
  const d = p.slice(1).map(([x, y], i) => (y - p[i][1]) / Math.max(1e-6, x - p[i][0]));
  return p.map((_, i) => {
    if (!d.length) return 0;
    if (i === 0) return d[0];
    if (i === p.length - 1) return d[i - 1];
    const [a, b] = [d[i - 1], d[i]];
    if (a * b <= 0) return 0;
    const [w, v] = [p[i][0] - p[i - 1][0], p[i + 1][0] - p[i][0]];
    return (3 * (w + v)) / ((2 * v + w) / a + (v + 2 * w) / b);
  });
}

/** The height of a curve. Before the first and behind the last point it is level. */
export function curveReader(points: Point[]): (x: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  const m = slopes(p);
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[p.length - 1][0]) return p[p.length - 1][1];
    let i = 0;
    while (p[i + 1][0] <= x) i++;
    const [[x0, y0], [x1, y1]] = [p[i], p[i + 1]];
    const h = x1 - x0;
    const t = (x - x0) / h;
    return (1 + 2 * t) * (1 - t) ** 2 * y0 + t * (1 - t) ** 2 * h * m[i] + t * t * (3 - 2 * t) * y1 + t * t * (t - 1) * h * m[i + 1];
  };
}

/** The colors are a circle, so a curve over them goes on where it began. */
export function hueReader(points: Point[]): (x: number) => number {
  if (!points.length) return () => 0.5;
  const p = [...points].sort((a, b) => a[0] - b[0]);
  return curveReader([...p.slice(-2).map(([x, y]): Point => [x - 1, y]), ...p, ...p.slice(0, 2).map(([x, y]): Point => [x + 1, y])]
    .filter(([x], i, all) => !i || x - all[i - 1][0] > 1e-6));
}

const NEAR = 0.01; // two points cannot come closer
const MOST = 16; // points of one curve
/** Moves a point. It stays between its neighbors. The two ends of a value curve can move inwards, but not past others. */
export function movePoint(points: Point[], index: number, x: number, y: number): Point[] {
  const low = index ? points[index - 1][0] + NEAR : 0;
  const high = index < points.length - 1 ? points[index + 1][0] - NEAR : 1;
  return points.map((p, i): Point => (i === index ? [clamp(x, low, high), clamp(y, 0, 1)] : p));
}
/** Null when there is a point already. */
export function addPoint(points: Point[], x: number, y: number): Point[] | null {
  if (points.some((p) => Math.abs(p[0] - x) < NEAR * 1.5) || points.length >= MOST) return null;
  return [...points, [clamp(x, 0, 1), clamp(y, 0, 1)] as Point].sort((a, b) => a[0] - b[0]);
}
/** The ends of a value curve stay. */
export const removePoint = (key: CurveKey, points: Point[], index: number): Point[] =>
  (!isHueCurve(key) && (index === 0 || index === points.length - 1) ? points : points.filter((_, i) => i !== index));

/** The points of a straight line y = a * x + b, cut off where it leaves the square. */
export function linePoints(a: number, b: number): Point[] {
  const from = clamp(-b / a, 0, 0.95);
  const to = clamp((1 - b) / a, from + 0.02, 1);
  return [[from, clamp(a * from + b, 0, 1)], [to, clamp(a * to + b, 0, 1)]];
}

/**
 * The curve between two others. With other points in each, both are read at all of these places.
 * The points of the longer one stay. One that only the other has is left out where it changes nothing, so a curve that is
 * made from two others again and again does not get more and more points.
 */
export function mixCurves(a: Point[], b: Point[], k: number, hue = false): Point[] {
  if (k <= 0 || k >= 1) return k <= 0 ? a : b;
  const mix = (v: number, w: number) => v + (w - v) * k;
  if (a.length === b.length) return a.map(([x, y], i): Point => [mix(x, b[i][0]), mix(y, b[i][1])]);
  const read = hue ? hueReader : curveReader;
  const [readA, readB] = [read(a), read(b)];
  const [long, short] = (a.length > b.length ? [a, b] : [b, a]).map((all) => all.map((p) => p[0]));
  const own = short.filter((x) => long.every((v) => Math.abs(x - v) > NEAR)); // a point needs room around it, to be dragged
  const all = [...long, ...own].sort((v, w) => v - w).map((x): Point => [x, mix(readA(x), readB(x))]);
  let out = all;
  for (const x of own) {
    if (!hue && (x === all[0][0] || x === all[all.length - 1][0])) continue; // the ends of a value curve are always needed
    const without = out.filter((p) => p[0] !== x);
    const now = read(without);
    if (all.every(([px, py]) => Math.abs(now(px) - py) < 0.002)) out = without;
  }
  // Still too many: the point goes that is nearest to the line between its neighbors.
  while (out.length > MOST) {
    const far = out.map(([x, y], i) => {
      if (!i || i === out.length - 1) return Infinity;
      const [[x0, y0], [x1, y1]] = [out[i - 1], out[i + 1]];
      return Math.abs(y0 + ((y1 - y0) * (x - x0)) / Math.max(1e-6, x1 - x0) - y);
    });
    out = out.filter((_, i) => i !== far.indexOf(Math.min(...far)));
  }
  return out;
}
