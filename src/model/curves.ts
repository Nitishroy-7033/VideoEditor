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
  return points.length === start.length && points.every((p, i) => Math.hypot(p[0] - start[i][0], p[1] - start[i][1]) < 1e-3);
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
    const i = p.findIndex((q) => q[0] > x) - 1;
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
/** Moves a point. It stays between its neighbors. The two ends of a value curve can move inwards, but not past others. */
export function movePoint(points: Point[], index: number, x: number, y: number): Point[] {
  const low = index ? points[index - 1][0] + NEAR : 0;
  const high = index < points.length - 1 ? points[index + 1][0] - NEAR : 1;
  return points.map((p, i): Point => (i === index ? [clamp(x, low, high), clamp(y, 0, 1)] : p));
}
/** Null when there is a point already. */
export function addPoint(points: Point[], x: number, y: number): Point[] | null {
  if (points.some((p) => Math.abs(p[0] - x) < NEAR * 1.5) || points.length >= 16) return null;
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

/** The curve between two others. With other points in each, both are read at all of these places. */
export function mixCurves(a: Point[], b: Point[], k: number): Point[] {
  const mix = (v: number, w: number) => v + (w - v) * k;
  if (a.length === b.length) return a.map(([x, y], i): Point => [mix(x, b[i][0]), mix(y, b[i][1])]);
  const [readA, readB] = [curveReader(a), curveReader(b)];
  const all = [...a, ...b].map((p) => p[0]).sort((v, w) => v - w);
  return all.filter((x, i) => !i || x - all[i - 1] > 1e-3).map((x): Point => [x, mix(readA(x), readB(x))]);
}
