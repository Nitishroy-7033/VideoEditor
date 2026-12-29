/**
 * The color spaces a camera can write, and the way from them to the colors of the screen (Rec.709).
 * Every formula is from the paper of its maker. Real light: 0.18 is middle grey, 1 is white paper, and more is brighter than that.
 */
import { apply, fromLight, inverse, LUMA, times, toLight, type Matrix, type Rgb } from './light.ts';

const ten = (v: number) => 10 ** v;
type Points = readonly [number, number, number, number, number, number];
/** Where red, green and blue lie. All of them have the white of daylight (D65). */
const P: Record<string, Points> = {
  rec709: [0.64, 0.33, 0.3, 0.6, 0.15, 0.06],
  p3: [0.68, 0.32, 0.265, 0.69, 0.15, 0.06],
  rec2020: [0.708, 0.292, 0.17, 0.797, 0.131, 0.046],
  sgamut3: [0.73, 0.28, 0.14, 0.855, 0.1, -0.05],
  sgamut3cine: [0.766, 0.275, 0.225, 0.8, 0.089, -0.087],
  vgamut: [0.73, 0.28, 0.165, 0.84, 0.1, -0.03],
  cinema: [0.74, 0.27, 0.17, 1.14, 0.08, -0.1],
  arri3: [0.684, 0.313, 0.221, 0.848, 0.0861, -0.102],
  dgamut: [0.71, 0.31, 0.21, 0.88, 0.09, -0.08],
};
const WHITE: Rgb = [0.3127 / 0.329, 1, (1 - 0.3127 - 0.329) / 0.329];
function toXyz([rx, ry, gx, gy, bx, by]: Points): Matrix {
  const m: Matrix = [[rx / ry, gx / gy, bx / by], [1, 1, 1], [(1 - rx - ry) / ry, (1 - gx - gy) / gy, (1 - bx - by) / by]];
  const s = apply(inverse(m), WHITE);
  return m.map((row) => row.map((v, i) => v * s[i])) as Matrix;
}
const FROM_XYZ = inverse(toXyz(P.rec709));

const slog3 = (x: number) => (x >= 171.2102946929 / 1023 ? ten((x * 1023 - 420) / 261.5) * 0.19 - 0.01 : ((x * 1023 - 95) * 0.01125) / (171.2102946929 - 95));
const clog3 = (x: number) => 0.9 * (x < 0.097465473 ? -(ten((0.12783901 - x) / 0.36726845) - 1) / 14.98325 : x <= 0.15277891 ? (x - 0.12512219) / 1.9754798 : (ten((x - 0.12240537) / 0.36726845) - 1) / 14.98325);
const vlog = (x: number) => (x < 0.181 ? (x - 0.125) / 5.6 : ten((x - 0.598206) / 0.241514) - 0.00873);
const logc3 = (x: number) => (x > 5.367655 * 0.010591 + 0.092809 ? (ten((x - 0.385537) / 0.24719) - 0.052272) / 5.555556 : (x - 0.092809) / 5.367655);
const flog2 = (x: number) => (x >= 0.100686685370811 ? (ten((x - 0.384316) / 0.245281) - 0.064829) / 5.555556 : (x - 0.092864) / 8.799461);
const nlog = (x: number) => (x >= 452 / 1023 ? Math.exp((x * 1023 - 619) / 150) : ((x * 1023) / 650) ** 3 - 0.0075);
const dlog = (x: number) => (x <= 0.14 ? (x - 0.0929) / 6.025 : (ten(3.89616 * x - 2.27752) - 0.0108) / 0.9892);
function apple(x: number) {
  const [low, cut, c] = [-0.05641088, 0.01, 47.28711236];
  return x >= c * (cut - low) ** 2 ? 2 ** ((x - 0.69336945) / 0.08550479) - 0.00964052 : Math.sqrt(Math.max(0, x) / c) + low;
}
/** Paper white of HDR has 203 nits. That is 1 here. */
const PAPER = 203;
function hlg(x: number) {
  const scene = x <= 0.5 ? (x * x) / 3 : (Math.exp((x - 0.55991073) / 0.17883277) + 0.28466892) / 12;
  return (1000 * Math.max(0, scene) ** 1.2) / PAPER;
}
function pq(x: number) {
  const p = Math.max(0, x) ** (1 / 78.84375);
  return (10000 * (Math.max(0, p - 0.8359375) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125)) / PAPER;
}

export interface Space { id: string; name: string; group: 'Log' | 'HDR' | 'Screen'; read(code: number): number; points: Points }
export const SPACES: readonly Space[] = [
  { id: 'slog3cine', name: 'Sony S-Log3, S-Gamut3.Cine', group: 'Log', read: slog3, points: P.sgamut3cine },
  { id: 'slog3', name: 'Sony S-Log3, S-Gamut3', group: 'Log', read: slog3, points: P.sgamut3 },
  { id: 'clog3', name: 'Canon Log 3, Cinema Gamut', group: 'Log', read: clog3, points: P.cinema },
  { id: 'vlog', name: 'Panasonic V-Log', group: 'Log', read: vlog, points: P.vgamut },
  { id: 'logc3', name: 'ARRI LogC3 (EI 800)', group: 'Log', read: logc3, points: P.arri3 },
  { id: 'apple', name: 'Apple Log', group: 'Log', read: apple, points: P.rec2020 },
  { id: 'flog2', name: 'Fujifilm F-Log2', group: 'Log', read: flog2, points: P.rec2020 },
  { id: 'nlog', name: 'Nikon N-Log', group: 'Log', read: nlog, points: P.rec2020 },
  { id: 'dlog', name: 'DJI D-Log', group: 'Log', read: dlog, points: P.dgamut },
  { id: 'hlg', name: 'HLG, Rec.2020', group: 'HDR', read: hlg, points: P.rec2020 },
  { id: 'pq', name: 'PQ (HDR10), Rec.2020', group: 'HDR', read: pq, points: P.rec2020 },
  { id: 'p3', name: 'Display P3', group: 'Screen', read: toLight, points: P.p3 },
  { id: 'rec2020', name: 'Rec.2020, normal brightness', group: 'Screen', read: (x) => Math.max(0, x) ** 2.4, points: P.rec2020 },
];
export const spaceOf = (id: string | undefined) => (id ? SPACES.find((s) => s.id === id) : undefined);
/** Real light in the colors of this space, as real light in the colors of the screen. */
export const toScreen = (s: Space): Matrix => times(FROM_XYZ, toXyz(s.points));

/** A color that the screen cannot show moves to grey, just far enough. How bright it is stays. */
export function inGamut(c: Rgb): Rgb {
  const least = Math.min(...c);
  if (least >= 0) return c;
  const y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
  return y <= 0 ? [0, 0, 0] : c.map((v) => y + ((v - y) * y) / (y - least)) as Rgb;
}

/** Where the soft end of the light begins, for the slider from 0 to 100. 1: there is none. */
export const kneeOf = (v: number) => 1 - (0.6 * v) / 100;
/** Light above `knee` is pressed together, so `most` becomes white and nothing above paper white is cut off. */
export function rolled(v: number, knee: number, most: number): number {
  if (v <= knee || most <= 1 || knee >= 1) return v;
  const [t, w] = [(v - knee) / (1 - knee), (most - knee) / (1 - knee)];
  return knee + ((1 - knee) * t * (1 + t / (w * w))) / (1 + t);
}
/** The strongest highlight roll-off that is usual for log, as the slider has it. */
export const LOG_KNEE = 70;

/** One color of a file as the screen should show it, 0 to 1. The same steps as on the graphics card. */
export function toDisplay(s: Space, code: Rgb, soft = LOG_KNEE): Rgb {
  const light = inGamut(apply(toScreen(s), code.map(s.read) as Rgb));
  return light.map((v) => Math.max(0, Math.min(1, fromLight(rolled(v, kneeOf(soft), s.read(1)))))) as Rgb;
}
