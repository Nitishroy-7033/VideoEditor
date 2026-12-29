/** The numbers behind the colors: light, white balance and the ready filters. The shader and the tests use the same ones. */

export type Rgb = [number, number, number];
/** Three rows of three, for red, green and blue. */
export type Matrix = [Rgb, Rgb, Rgb];
/** A change of color that is one matrix and something added. */
export interface Affine { by: Matrix; add: Rgb }

export const LUMA: Rgb = [0.2126, 0.7152, 0.0722];
export const SAME: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** From the values of a picture to real light, where twice the number is twice the light. */
export const toLight = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** The other way round. Also for light above white. */
export const fromLight = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export const times = (a: Matrix, b: Matrix): Matrix => a.map((row) => [0, 1, 2].map((c) => row[0] * b[0][c] + row[1] * b[1][c] + row[2] * b[2][c])) as Matrix;
export const apply = (m: Matrix, [r, g, b]: Rgb): Rgb => m.map((row) => row[0] * r + row[1] * g + row[2] * b) as Rgb;
export function inverse([[a, b, c], [d, e, f], [g, h, i]]: Matrix): Matrix {
  const [x, y, z] = [e * i - f * h, f * g - d * i, d * h - e * g];
  const k = 1 / (a * x + b * y + c * z);
  return [[x * k, (c * h - b * i) * k, (b * f - c * e) * k], [y * k, (a * i - c * g) * k, (c * d - a * f) * k], [z * k, (b * g - a * h) * k, (a * e - b * d) * k]];
}

/* ---------- Exposure, contrast ---------- */

/** What the slider for exposure does at 100, in stops of a camera. Each stop is twice the light. */
export const STOPS = 3;
/** Middle grey, 18% of the light. Contrast turns around it, so it stays as bright as it is. */
export const PIVOT = fromLight(0.18);
/** The value that contrast turns around, for the slider from -100 to 100. */
export const pivotOf = (v: number) => PIVOT + v / 250;
export const contrastOf = (v: number) => 1 + v / 125;
export const brightnessOf = (v: number) => 1 + v / 200;

/* ---------- White balance ---------- */

const TO_XYZ: Matrix = [[0.4123908, 0.3575843, 0.1804808], [0.212639, 0.7151687, 0.0721923], [0.0193308, 0.1191948, 0.9505322]];
/** How the eye gets used to another light (Bradford). */
const CONES: Matrix = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
const TO_CONES = times(CONES, TO_XYZ);
const FROM_CONES = inverse(TO_CONES);

const DAY = 6500; // kelvin
const RANGE = 2.6; // 2500 K at the blue end, 16900 K at the orange end
const GREENEST = 0.04; // how far tint goes from the color of a glowing body
/** The light that the slider for temperature takes away. A picture made in blue light gets warmer. */
export const kelvinOf = (temperature: number) => DAY * RANGE ** (temperature / 100);
/** The value of the slider for this many kelvin. */
export const temperatureOf = (kelvin: number) => (100 * Math.log(kelvin / DAY)) / Math.log(RANGE);

/** The color of a glowing body, as u and v of CIE 1960 (Krystek). */
function glow(t: number): [number, number] {
  return [
    (0.860117757 + 1.54118254e-4 * t + 1.28641212e-7 * t * t) / (1 + 8.42420235e-4 * t + 7.08145163e-7 * t * t),
    (0.317398726 + 4.22806245e-5 * t + 4.20481691e-8 * t * t) / (1 - 2.89741816e-5 * t + 1.61456053e-7 * t * t),
  ];
}
/** This light as the three cones of the eye see it. */
function lamp(temperature: number, tint: number): Rgb {
  const t = kelvinOf(temperature);
  const [[u0, v0], [u1, v1]] = [glow(t), glow(t * 1.01)];
  const far = Math.hypot(u1 - u0, v1 - v0);
  const by = (tint / 100) * GREENEST;
  const [u, v] = [u0 + ((v1 - v0) / far) * by, v0 - ((u1 - u0) / far) * by]; // straight away from the line, to green
  const [x, y] = [(3 * u) / (2 * u - 8 * v + 4), (2 * v) / (2 * u - 8 * v + 4)];
  return apply(CONES, [x / y, 1, (1 - x - y) / y]);
}
const PLAIN = lamp(0, 0);

/** White balance for real light: what was white under the light of the sliders becomes white. */
export function whiteMatrix(temperature: number, tint: number): Matrix {
  if (!temperature && !tint) return SAME;
  const from = lamp(temperature, tint);
  const m = times(FROM_CONES, TO_CONES.map((row, i) => row.map((v) => (v * PLAIN[i]) / from[i])) as Matrix);
  const [r, g, b] = apply(m, [1, 1, 1]);
  const light = r * LUMA[0] + g * LUMA[1] + b * LUMA[2]; // grey stays as bright as it is
  return m.map((row) => row.map((v) => v / light)) as Matrix;
}

/** The sliders with which this color, which is seen with the ones of now, becomes grey. Values 0 to 255. */
export function whiteFor(seen: ArrayLike<number>, now: { temperature: number; tint: number }): { temperature: number; tint: number } {
  const light = apply(inverse(whiteMatrix(now.temperature, now.tint)), [0, 1, 2].map((i) => toLight(seen[i] / 255)) as Rgb);
  const off = (t: number, g: number) => {
    const c = apply(whiteMatrix(t, g), light);
    const mean = Math.max(1e-6, (c[0] + c[1] + c[2]) / 3);
    return c.reduce((sum, v) => sum + (v / mean - 1) ** 2, 0);
  };
  let best = [now.temperature, now.tint];
  let least = off(best[0], best[1]);
  for (let step = 32; step > 0.2;) {
    let better = false;
    for (const [dt, dg] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const next = [best[0] + dt * step, best[1] + dg * step].map((v) => Math.max(-100, Math.min(100, v)));
      const far = off(next[0], next[1]);
      if (far < least - 1e-12) { best = next; least = far; better = true; }
    }
    if (!better) step /= 2;
  }
  return { temperature: Math.round(best[0] * 10) / 10, tint: Math.round(best[1] * 10) / 10 };
}
/** How much color is left in a color after this white balance: 0 is grey, 1 is as strong as a color can be. Values 0 to 255. */
export function castLeft(file: ArrayLike<number>, now: { temperature: number; tint: number }): number {
  const c = apply(whiteMatrix(now.temperature, now.tint), [0, 1, 2].map((i) => toLight(file[i] / 255)) as Rgb).map((v) => fromLight(Math.max(0, v)));
  return (Math.max(...c) - Math.min(...c)) / Math.max(1e-6, ...c);
}

/** As bright as a clean white is. A little below the end, so the parts around it keep their detail. */
export const WHITE = 0.95;
/** White balance and exposure with which this color of the file becomes white. `light` tells how bright it is with these values, 0 to 1. */
export function whitePoint(file: ArrayLike<number>, light: (now: { temperature: number; tint: number; exposure: number }) => number) {
  const white = whiteFor(file, { temperature: 0, tint: 0 });
  let [low, high] = [-100, 100];
  if (light({ ...white, exposure: low }) > WHITE || light({ ...white, exposure: high }) < WHITE) {
    // Contrast or another slider keeps it from there. So only the file counts.
    const c = [0, 1, 2].map((i) => toLight(file[i] / 255)) as Rgb;
    low = high = (Math.log2(toLight(WHITE) / Math.max(1e-6, c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2])) / STOPS) * 100;
  }
  for (let i = 0; i < 12 && high > low; i++) {
    const middle = (low + high) / 2;
    if (light({ ...white, exposure: middle }) < WHITE) low = middle; else high = middle;
  }
  return { ...white, exposure: Math.round(Math.max(-100, Math.min(100, (low + high) / 2)) * 10) / 10 };
}

/* ---------- Hue and the ready filters ---------- */

const greyed = (k: number): Matrix => SAME.map((row) => row.map((v, c) => v * k + LUMA[c] * (1 - k))) as Matrix;
/** Turns the colors around grey. How bright they are stays. */
export function hueMatrix(degrees: number): Matrix {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const [r, g, b] = LUMA;
  const turn: Matrix = [[-r, -g, 1 - b], [0.143, 0.14, -0.283], [-(1 - r), g, b]];
  return SAME.map((row, i) => row.map((v, c) => LUMA[c] + cos * (v - LUMA[c]) + sin * turn[i][c])) as Matrix;
}
const SEPIA: Matrix = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]];

/** One step of a filter: what it does, the value that changes nothing, the value at full strength. */
export type LookKind = 'brightness' | 'contrast' | 'saturate' | 'hue' | 'sepia' | 'grey' | 'blur';
export type LookStep = [kind: LookKind, none: number, full: number];

/** All steps of a filter as one change of color. `blur` is for a scene whose short side is 1080. Null when nothing changes. */
export function lookOf(steps: LookStep[], amount: number): (Affine & { blur: number }) | null {
  if (!steps.length || !amount) return null;
  let [by, add, blur]: [Matrix, Rgb, number] = [SAME, [0, 0, 0], 0];
  for (const [kind, none, full] of steps) {
    const v = none + (full - none) * amount;
    if (kind === 'blur') { blur = v; continue; }
    const m = kind === 'saturate' ? greyed(v) : kind === 'grey' ? greyed(1 - v) : kind === 'hue' ? hueMatrix(v)
      : kind === 'sepia' ? SAME.map((row, i) => row.map((s, c) => s + (SEPIA[i][c] - s) * v)) as Matrix
        : SAME.map((row) => row.map((s) => s * v)) as Matrix;
    by = times(m, by);
    add = apply(m, add);
    if (kind === 'contrast') add = add.map((a) => a + PIVOT * (1 - v)) as Rgb;
  }
  return { by, add, blur };
}
