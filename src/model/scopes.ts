/** What the scopes measure. Pure numbers, so a test can check them. The panel is in editor/scopes.tsx. */
import { LUMA, toLight } from './light.ts';

export const SCOPES = [['wave', 'Brightness'], ['rgb', 'Red, green, blue together'], ['parade', 'Red, green, blue'], ['bars', 'Histogram'], ['vector', 'Color circle'], ['cie', 'Color range (CIE)']] as const;
export type Scope = (typeof SCOPES)[number][0];
/** The picture that is measured, and the drawing. */
export const [SW, SH] = [240, 135];
export const [W, H] = [480, 256];
/** The middle and the radius of the color circle. */
export const RADIUS = H / 2 - 6;

/** The hue of skin, of everyone: only how strong and how light it is differs. In degrees on the circle. */
export const SKIN_HUE = 20;
/** Where a color is on the circle: red to the right, like the wheels. 1 is as strong as a color can be. */
export const onCircle = (r: number, g: number, b: number): [number, number] => [(r - (g + b) / 2) / 255, (((g - b) * Math.sqrt(3)) / 2) / 255];

/* ---------- The horseshoe of all colors ---------- */

/** The edge of what an eye can see, from 460 to 700 nanometers, as x and y. */
export const EDGE: readonly (readonly [number, number])[] = [
  [0.1741, 0.005], [0.1714, 0.0051], [0.1644, 0.0109], [0.151, 0.0227], [0.1355, 0.0399], [0.1241, 0.0578], [0.1096, 0.0868], [0.0913, 0.1327], [0.0687, 0.2007], [0.0454, 0.295], [0.0235, 0.4127], [0.0082, 0.5384], [0.0039, 0.6548], [0.0139, 0.7502],
  [0.0389, 0.812], [0.0743, 0.8338], [0.1142, 0.8262], [0.1547, 0.8059], [0.2296, 0.7543], [0.3016, 0.6923], [0.3731, 0.6245], [0.4441, 0.5547], [0.5125, 0.4866], [0.5752, 0.4242], [0.627, 0.3725], [0.6658, 0.334], [0.6915, 0.3083], [0.7347, 0.2653],
];
const TO_XYZ = [[0.4123908, 0.3575843, 0.1804808], [0.212639, 0.7151687, 0.0721923], [0.0193308, 0.1191948, 0.9505322]];
export function chroma(r: number, g: number, b: number): [number, number] {
  const c = [toLight(r / 255), toLight(g / 255), toLight(b / 255)];
  const [x, y, z] = TO_XYZ.map((row) => row[0] * c[0] + row[1] * c[1] + row[2] * c[2]);
  const all = x + y + z;
  return all < 1e-5 ? [0.3127, 0.329] : [x / all, y / all];
}
/** A place of the horseshoe on the drawing. Both ways are as long, so its shape is right. */
export const onSheet = ([x, y]: readonly [number, number]): [number, number] => [W / 2 + (x - 0.37) * (H / 0.92), H - 8 - y * (H / 0.92)];

/* ---------- Measuring ---------- */

/** `zoom`: of the two that show colors, how much closer. */
export function measure(kind: Scope, data: ArrayLike<number>, px: Uint8ClampedArray, zoom = 1) {
  px.fill(0);
  const dot = (x: number, y: number, c: number, by: number) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    px[i + c] = Math.min(255, px[i + c] + by);
    px[i + 3] = 255;
  };
  const up = (v: number) => (1 - v / 255) * (H - 1);
  if (kind === 'bars') {
    const count = [0, 1, 2].map(() => new Float32Array(W));
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) count[c][Math.round((data[i + c] / 255) * (W - 1))]++;
    // Fewer values than columns: the empty ones between them are filled from their neighbors.
    const soft = count.map((a) => a.map((_, x) => (a[x - 1] ?? 0) + a[x] * 2 + (a[x + 1] ?? 0)));
    // One flat color would press everything else down, so the highest columns are cut.
    const most = Math.max(1, soft.flatMap((a) => [...a]).sort((a, b) => b - a)[12] * 1.05);
    soft.forEach((a, c) => a.forEach((n, x) => { for (let y = H - 1; y >= H - Math.min(1, n / most) * (H - 4); y--) dot(x, y, c, 190); }));
    return;
  }
  const wide = W / SW;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % SW;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (kind === 'wave') {
      const y = up(LUMA[0] * r + LUMA[1] * g + LUMA[2] * b);
      for (let c = 0; c < 3; c++) for (let s = 0; s < wide; s++) dot(x * wide + s, y, c, 48);
    } else if (kind === 'rgb') {
      [r, g, b].forEach((v, c) => { for (let s = 0; s < wide; s++) dot(x * wide + s, up(v), c, 70); });
    } else if (kind === 'parade') {
      [r, g, b].forEach((v, c) => { const at = ((x / SW + c) / 3) * W; for (let o = 0; o < 3; o++) dot(at, up(v), o, o === c ? 85 : 24); });
    } else {
      let at: [number, number];
      if (kind === 'cie') { const [px1, py1] = onSheet(chroma(r, g, b)); const [mx, my] = onSheet([0.3127, 0.329]); at = zoom === 1 ? [px1, py1] : [W / 2 + (px1 - mx) * zoom, H / 2 + (py1 - my) * zoom]; }
      else { const [u, v] = onCircle(r, g, b); at = [W / 2 + u * RADIUS * zoom, H / 2 - v * RADIUS * zoom]; }
      [r, g, b].forEach((value, c) => dot(at[0], at[1], c, 30 + value / 3));
    }
  }
}

/** How much of the picture has lost its detail: black in all channels, or white in at least one. 0 to 1. */
export function clipped(data: ArrayLike<number>): { dark: number; light: number } {
  let [dark, light] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) <= 1) dark++;
    if (Math.max(data[i], data[i + 1], data[i + 2]) >= 254) light++;
  }
  const all = data.length / 4 || 1;
  return { dark: dark / all, light: light / all };
}

/** The numbers beside the scopes that show brightness. */
export const SCALES = [['ire', 'Percent (IRE)'], ['8', '8 bit'], ['10', '10 bit'], ['video', 'Video range, 10 bit']] as const;
export type Scale = (typeof SCALES)[number][0];
export const marksOf = (scale: Scale): number[] => [1, 0.75, 0.5, 0.25, 0].map((v) => Math.round(scale === 'ire' ? v * 100 : scale === '8' ? v * 255 : scale === '10' ? v * 1023 : 64 + v * 876));
