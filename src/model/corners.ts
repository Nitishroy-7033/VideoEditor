// The four corners of a picture can be pulled apart, so it lies on a wall, a phone or a table. This is the math of it.

/** How far each corner went, in parts of the width and the height: x and y of top left, top right, bottom right, bottom left. */
export type Corners = number[];
export const FLAT: Corners = [0, 0, 0, 0, 0, 0, 0, 0];
const HOME = [0, 0, 1, 0, 1, 1, 0, 1];
/** Nine numbers, row by row. */
export type Grid = number[];

export const isBent = (c: Corners | undefined): c is Corners => c?.length === 8 && c.some((v) => Math.abs(v) > 1e-5);
/** Where the corners are, in a picture from 0 to 1. */
export const cornerPoints = (c: Corners | undefined): [number, number][] => [0, 1, 2, 3].map((i) => [HOME[i * 2] + (c?.[i * 2] ?? 0), HOME[i * 2 + 1] + (c?.[i * 2 + 1] ?? 0)]);

/** Do the corners still go around in the right order, without a dent? Only then there is a picture that looks like this. */
export function isFace(c: Corners): boolean {
  const p = cornerPoints(c);
  return p.every((b, i) => {
    const [a, d] = [p[(i + 3) % 4], p[(i + 1) % 4]];
    return (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) > 0.002;
  });
}

export const times = (a: Grid, b: Grid): Grid => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]));
/** Moves and sizes: x becomes x * sx + dx. */
export const sized = (sx: number, sy: number, dx: number, dy: number): Grid => [sx, 0, dx, 0, sy, dy, 0, 0, 1];
export function through(m: Grid, x: number, y: number): [x: number, y: number, w: number] {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w, w];
}
/** The way back. */
export function back([a, b, c, d, e, f, g, h, i]: Grid): Grid | null {
  const all = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(all) < 1e-9) return null;
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / all);
}
/** From the flat picture, 0 to 1, to where it is seen. */
export function bentGrid(corners: Corners): Grid | null {
  if (!isFace(corners)) return null;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = cornerPoints(corners);
  const [ax, ay, bx, by, sx, sy] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2, x0 - x1 + x2 - x3, y0 - y1 + y2 - y3];
  const all = ax * by - bx * ay;
  const g = (sx * by - bx * sy) / all;
  const h = (ax * sy - sx * ay) / all;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
