// The colors of a clip, calculated on the processor. Written on its own from the order in docs/editor-plan.md, so it can prove the shader.
import { curveReader, hueReader, toneCurve, toHsl, type Grade } from '../src/model/grade.ts';
import { apply, brightnessOf, contrastOf, fromLight, hueMatrix, lookOf, LUMA, pivotOf, STOPS, toLight, whiteMatrix, type LookStep, type Rgb } from '../src/model/light.ts';
import { inGamut, kneeOf, rolled, spaceOf, toScreen } from '../src/model/spaces.ts';
import type { Lut } from '../src/model/lut.ts';
import type { Adjust, Wheel, Wheels } from '../src/model/project.ts';

const hold = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => { const t = hold((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const luma = (c: Rgb) => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
const each = (c: Rgb, fn: (v: number, i: number) => number) => c.map(fn) as Rgb;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

function fromHsl(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const f = (n: number) => { const k = (((n + h * 6) % 6) + 6) % 6; return l - c / 2 + c * hold(Math.abs(k - 3) - 1); };
  return [f(0), f(4), f(2)];
}
/** Hue in turns, the others 0 to 1. */
const hsl = (c: Rgb): Rgb => { const [h, s, l] = toHsl(...(c.map((v) => hold(v) * 255) as Rgb)); return [h / 360, s / 100, l / 100]; };
function moved(c: Rgb, by: Rgb, up: number): Rgb {
  c = each(c, (v) => Math.max(v, 0));
  const over = Math.max(1, ...c);
  const [h, s, l] = hsl(each(c, (v) => v / over));
  return each(fromHsl(h + by[0], hold(s * (1 + by[1])), l + (by[2] > 0 ? 1 - l : l) * by[2] * up), (v) => v * over);
}
/** Above white and below black it goes on as steep as it ends. */
const longer = (read: (x: number) => number, step = 1 / 4095) => (x: number) =>
  (x > 1 ? read(1) + ((x - 1) * (read(1) - read(1 - step))) / step : x < 0 ? read(0) + (x * (read(step) - read(0))) / step : read(x));

function cubeAt(l: Lut, c: Rgb): Rgb {
  const at = each(c, (v, i) => hold((v - l.low[i]) / (l.high[i] - l.low[i])) * (l.size - 1));
  const from = at.map((v) => Math.min(l.size - 2, Math.floor(v)));
  const out: Rgb = [0, 0, 0];
  if (!l.cube) return each(at, (v, i) => mix(l.data[from[i] * 4 + i], l.data[from[i] * 4 + 4 + i], v - from[i]));
  for (let k = 0; k < 8; k++) {
    const on = [k & 1, (k >> 1) & 1, k >> 2];
    const w = on.reduce((s, o, i) => s * (o ? at[i] - from[i] : 1 - at[i] + from[i]), 1);
    const i = (((from[2] + on[2]) * l.size + from[1] + on[1]) * l.size + from[0] + on[0]) * 4;
    for (let n = 0; n < 3; n++) out[n] += w * l.data[i + n];
  }
  return out;
}

export interface Change { adjust?: Partial<Adjust>; wheels?: Wheels; grade?: Grade; steps?: LookStep[]; filterAmount?: number }
/** `file`: 0 to 1. `lutOf` gives the LUT of the grade. */
export function graded(file: Rgb, { adjust: a = {}, wheels: w, grade: g = {}, steps = [], filterAmount = 1 }: Change, lutOf?: (id: string) => Lut): Rgb {
  const space = spaceOf(g.input);
  if (space) file = each(inGamut(apply(toScreen(space), each(file, space.read))), fromLight);
  let part = 0;
  if (g.only) {
    const o = g.only; const s = Math.max(0.001, o.soft / 100); const [h, sat, l] = hsl(file);
    const turn = h - o.hue / 360 + 0.5; const far = Math.abs(turn - Math.floor(turn) - 0.5);
    const inside = (v: number, [low, high]: [number, number]) => smooth(low / 100 - s / 2, low / 100, v) * (1 - smooth(high / 100, high / 100 + s / 2, v));
    part = (o.width >= 180 ? 1 : 1 - smooth(o.width / 360, o.width / 360 + s / 4, far)) * inside(sat, o.sat) * inside(l, o.light);
    if (o.invert) part = 1 - part;
  }
  const stop = 2 ** (((a.exposure ?? 0) / 100) * STOPS);
  let c = each(apply(whiteMatrix(a.temperature ?? 0, a.tint ?? 0), each(file, (v) => toLight(v) * stop)), (v) => fromLight(g.knee ? rolled(v, kneeOf(g.knee), (space?.read(1) ?? 1) * stop) : v));
  const pivot = pivotOf(a.pivot ?? 0);
  c = each(c, (v) => (v * brightnessOf(a.brightness ?? 0) - pivot) * contrastOf(a.contrast ?? 0) + pivot);
  const tone = toneCurve(a);
  if (tone) c = each(c, longer(curveReader(tone)));
  const wheel = (own: Wheel | undefined) => { const { x, y, light } = own ?? { x: 0, y: 0, light: 0 }; const r = Math.sqrt(3) / 2; return { color: [x, -x / 2 - y * r, -x / 2 + y * r], light }; };
  const add = (own: Wheel | undefined) => { const p = wheel(own); return p.color.map((v) => 0.25 * v + 0.35 * p.light); };
  const [low, mid, high, all] = [w?.low, w?.mid, w?.high, w?.all];
  c = each(c, (v, i) => v + add(all)[i]);
  if (w?.log) {
    const y = luma(c); const [dark, bright] = [1 - smooth(0.15, 0.45, y), smooth(0.55, 0.85, y)];
    c = each(c, (v, i) => v + add(low)[i] * dark + add(mid)[i] * (1 - dark - bright) + add(high)[i] * bright);
  } else {
    c = each(c, (v, i) => v * Math.max(0, 1 + 0.5 * wheel(high).color[i] + 0.8 * wheel(high).light));
    c = each(c, (v, i) => v + add(low)[i] * Math.max(0, 1 - v));
    c = each(c, (v, i) => (v < 0 ? v : v ** (1 / 2 ** (0.8 * wheel(mid).color[i] + 1.2 * wheel(mid).light))));
  }
  const { curves } = g;
  if (curves) {
    const read = (k: 'all' | 'red' | 'green' | 'blue') => (curves[k] ? curveReader(curves[k]) : (x: number) => x);
    const whole = read('all');
    c = each(c, (v, i) => longer((x) => read((['red', 'green', 'blue'] as const)[i])(whole(x)))(v));
  }
  let y = luma(c); c = each(c, (v) => mix(y, v, 1 + (a.saturation ?? 0) / 100));
  const strong = hold(Math.max(...c) - Math.min(...c)); const vib = (a.vibrance ?? 0) / 100;
  y = luma(c); c = each(c, (v) => mix(y, v, 1 + vib * (1 - strong) * (vib > 0 ? 1 : 0.9)));
  c = apply(hueMatrix(a.hue ?? 0), c);
  if (curves && (['hueHue', 'hueSat', 'hueLight', 'lumSat', 'satSat', 'lumHue'] as const).some((k) => curves[k])) {
    const [h, s] = hsl(c); const has = smooth(0.02, 0.2, s);
    const by = ([curves.hueHue, curves.hueSat, curves.hueLight].map((p) => (p ? (hueReader(p)(h) - 0.5) * 2 * has : 0))) as Rgb;
    const level = (k: 'lumSat' | 'satSat' | 'lumHue', x: number) => (curves[k] ? (curveReader(curves[k])(hold(x)) - 0.5) * 2 * has : 0);
    const y = luma(c);
    c = moved(c, [(by[0] + level('lumHue', y)) / 6, by[1] + level('lumSat', y) + level('satSat', s), by[2]], 0.6);
  }
  if (part && g.only) c = moved(c, [(g.only.toHue / 360) * part, (g.only.toSat / 100) * part, (g.only.toLight / 100) * part], 0.7);
  if (g.toning) {
    const t = g.toning;
    const y = hold(luma(c));
    const [at, half] = [0.5 - (t.balance / 100) * 0.35, 0.05 + (t.blend / 100) * 0.45];
    const up = smooth(at - half, at + half, y);
    const add: Rgb = [0, 0, 0];
    for (const [hue, amount, w] of [[t.darkHue, t.dark, 1 - up], [t.midHue, t.mid, 4 * up * (1 - up)], [t.lightHue, t.light, up], [t.allHue, t.all, 1]]) {
      const color = fromHsl(hue / 360, 1, 0.5);
      for (let i = 0; i < 3; i++) add[i] += (color[i] - luma(color)) * 0.3 * (amount / 100) * w * (t.strength / 100);
    }
    c = each(c, (v, i) => v + add[i] * (0.3 + 2.8 * y * (1 - y)));
  }
  const look = lookOf(steps, filterAmount);
  if (look) c = each(apply(look.by, c), (v, i) => v + look.add[i]);
  if (g.lut && !g.lut.off) { const to = cubeAt(lutOf!(g.lut.id), c); c = each(c, (v, i) => mix(v, to[i], g.lut!.amount)); }
  if (g.film) {
    const { contrast, bleach, fade } = g.film;
    c = each(c, (v) => mix(v, hold(v) ** 2 * (3 - 2 * hold(v)), (contrast / 100) * 0.6));
    const y = hold(luma(c));
    const silver = each(c, (v) => (y < 0.5 ? 2 * v * y : 1 - 2 * (1 - v) * (1 - y)));
    c = each(c, (v, i) => mix(v, mix(luma(silver), silver[i], 0.5), bleach / 100) * (1 - 0.002 * fade) + 0.0011 * fade);
  }
  return each(c, (v) => hold(v));
}
