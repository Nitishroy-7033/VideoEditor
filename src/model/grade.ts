/** The colors of a clip: curves, the change of one color, the LUT, and everything together to keep it or to give it to another clip. */
import { type GradePart, clamp, hasColors, isLocked, NO_ADJUST, NO_WHEEL, NO_WHEELS, noAuto, posed, type Adjust, type Item, type Project, type ToneKey, type Wheels } from './project.ts';
import { apply, fromLight, STOPS, toLight, whiteFor, whiteMatrix, type Rgb } from './light.ts';
import { curveReader, hueReader, HUE_CURVES, isHueCurve, isIdle, isLevelCurve, LEVEL_CURVES, VALUE_CURVES, type CurveKey, type Curves, type Point } from './curves.ts';
import type { Toning } from './toning.ts';

export * from './curves.ts';
export * from './toning.ts';
import type { Film } from './film.ts';
export { FILM_LOOKS, NO_FILM, type Film } from './film.ts';

/* ---------- One color only ---------- */

/** Which color, and what happens to it. */
export interface Only {
  hue: number; // 0 to 360
  width: number; // degrees to each side, 180 is every color
  sat: [low: number, high: number]; // 0 to 100
  light: [low: number, high: number];
  soft: number; // 0 to 100
  toHue: number; // degrees
  toSat: number; // -100 to 100
  toLight: number;
  /** Everything but these colors. */
  invert?: boolean;
  /** 0 to 100: takes single dots away and fills holes, then makes the edge of the chosen area soft. */
  clean?: number;
  blur?: number;
}
export const SKIN: Only = { hue: 22, width: 16, sat: [15, 90], light: [15, 92], soft: 15, toHue: 0, toSat: 0, toLight: 0 };

/** Hue 0 to 360, saturation and light 0 to 100. The values are 0 to 255. */
export function toHsl(r: number, g: number, b: number): [number, number, number] {
  const [high, low] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [d, sum] = [high - low, (high + low) / 255];
  if (!d) return [0, 0, sum * 50];
  const h = high === r ? ((g - b) / d + 6) % 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, Math.min(100, (d / 255 / (1 - Math.abs(sum - 1))) * 100), sum * 50];
}

/** Selects colors like this one, wide enough for the light and the shade on it. */
export function onlyLike(r: number, g: number, b: number, old?: Only): Only {
  const [h, s, l] = toHsl(r, g, b).map(Math.round);
  return {
    ...(old ?? SKIN), hue: h % 360, width: s < 8 ? 180 : 20,
    sat: [Math.max(0, s - 35), Math.min(100, s + 35)], light: [Math.max(0, l - 30), Math.min(100, l + 30)],
  };
}

/** The way around the circle from one hue to another, -180 to 180. */
const turnTo = (from: number, to: number) => ((to - from + 540) % 360) - 180;
/** The choice grows, just enough to have this color too. */
export function onlyWith(only: Only, r: number, g: number, b: number): Only {
  const [h, s, l] = toHsl(r, g, b).map(Math.round);
  const grown = ([low, high]: [number, number], v: number): [number, number] => [Math.max(0, Math.min(low, v - 4)), Math.min(100, Math.max(high, v + 4))];
  const out = { ...only, sat: grown(only.sat, s), light: grown(only.light, l) };
  const way = turnTo(only.hue, h);
  // Grey has no hue. When the color is outside, the far side stays and the near one moves out to it.
  if (s >= 8 && Math.abs(way) > only.width) {
    const more = (Math.abs(way) + 4 - only.width) / 2;
    out.hue = Math.round((only.hue + Math.sign(way) * more + 360) % 360);
    out.width = Math.min(180, Math.ceil(only.width + more));
  }
  return out;
}
/** The choice loses this color. The one border moves that costs the least of the others. */
export function onlyWithout(only: Only, r: number, g: number, b: number): Only {
  const [h, s, l] = toHsl(r, g, b).map(Math.round);
  const way = turnTo(only.hue, h);
  if (Math.abs(way) > only.width || s < only.sat[0] || s > only.sat[1] || l < only.light[0] || l > only.light[1]) return only;
  const soft = Math.round(only.soft / 2) + 2; // the soft edge lies outside of the borders
  const cuts: { left: number; to: Partial<Only> }[] = [];
  if (s >= 8) {
    // The far side of the hues stays.
    const width = Math.max(1, (only.width + Math.abs(way) - soft * 1.8) / 2);
    cuts.push({ left: width / only.width, to: { width: Math.round(width), hue: Math.round((only.hue - (Math.sign(way) || 1) * (only.width - width) + 360) % 360) } });
  }
  for (const [key, v] of [['sat', s], ['light', l]] as const) {
    const [low, high] = only[key];
    const all = Math.max(1, high - low);
    if (v + soft < high) cuts.push({ left: (high - v - soft) / all, to: { [key]: [v + soft, high] } });
    if (v - soft > low) cuts.push({ left: (v - soft - low) / all, to: { [key]: [low, v - soft] } });
  }
  const best = cuts.sort((a, b) => b.left - a.left)[0];
  return best ? { ...only, ...best.to } : only;
}

/* ---------- Everything together ---------- */

export interface Grade {
  curves?: Curves;
  only?: Only;
  /** A look of the library. amount: 0 to 1. */
  lut?: { id: string; amount: number; off?: boolean };
  toning?: Toning;
  /** The color space the camera wrote, by its id in spaces.ts. Without it: the usual one of the screen. */
  input?: string;
  /** How softly the highlights end, 0 to 100. It brings back light that the exposure or the camera put above white. */
  knee?: number;
  film?: Film;
}

/** Undefined when nothing is left in it, so an unchanged clip has no grade at all. */
export function cleanGrade(grade: Grade): Grade | undefined {
  const curves = Object.fromEntries(Object.entries(grade.curves ?? {}).filter(([k, p]) => p && !isIdle(k as CurveKey, p))) as Curves;
  const out = Object.fromEntries(Object.entries({ ...grade, curves: undefined }).filter(([, v]) => v !== undefined)) as Grade;
  if (Object.keys(curves).length) out.curves = curves;
  return Object.keys(out).length ? out : undefined;
}
export const withCurve = (grade: Grade | undefined, key: CurveKey, points: Point[] | undefined): Grade | undefined =>
  cleanGrade({ ...grade, curves: { ...grade?.curves, [key]: points } });

/** All colors of a clip, to use them on another one. */
export interface FullGrade { adjust: Adjust; wheels?: Wheels; grade?: Grade; filter: string; filterAmount: number; parts?: GradePart[] }
/** Values with keyframes are taken as they are at this time. */
export function gradeOf(item: Item, time: number): FullGrade {
  const { adjust, wheels, grade, filter, filterAmount, parts } = posed(item, time);
  return { adjust, wheels, grade: grade && cleanGrade(grade), filter, filterAmount, ...(parts && { parts }) };
}
/** What a clip has to change to get these colors. Its own keyframes of colors go away. */
export const gradeChange = (item: Item, g: FullGrade): Partial<Item> =>
  ({ ...noAuto(item, 'adjust', 'wheels', 'grade', 'filterAmount', 'parts'), adjust: g.adjust, wheels: g.wheels, grade: g.grade, filter: g.filter, filterAmount: g.filterAmount, parts: item.lens ? undefined : g.parts, gradeOff: undefined });
export const NO_GRADE: FullGrade = { adjust: NO_ADJUST, wheels: undefined, grade: undefined, filter: 'none', filterAmount: 1 };
/** It has a picture of its own, which can be measured. */
export const takesGrade = (item?: Item) => item?.type === 'video' || item?.type === 'image';
/** It can have every color tool. An effect layer has them for everything below it. */
export const takesAllColors = (item?: Item) => takesGrade(item) || item?.type === 'effect';
/** The same colors for all these clips. Locked ones stay as they are. Texts take only the simple ones, because the others are made for pictures. */
export const gradeClips = (p: Project, ids: string[], g: FullGrade): Project => ({
  ...p,
  items: p.items.map((i) => (ids.includes(i.id) && hasColors(i) && !isLocked(p, i) ? { ...i, ...gradeChange(i, takesAllColors(i) ? g : { ...g, wheels: undefined, grade: undefined }) } : i)),
});
/** The clip as it came out of the camera. */
export const ungraded = (item: Item): Item => ({ ...item, ...gradeChange(item, NO_GRADE) });
/** Of its colors only the choice of "one color only", with its keyframes, to look at it. */
export const onlyChosen = (item: Item): Item =>
  ({ ...ungraded(item), grade: { only: item.grade?.only, input: item.grade?.input }, ...noAuto(item, 'adjust', 'wheels', 'grade.curves', 'grade.lut', 'grade.toning', 'grade.film', 'grade.knee', 'filterAmount') });

/* ---------- Tables for the graphics card ---------- */

export const TONES: readonly ToneKey[] = ['highlights', 'shadows', 'whites', 'blacks'];
/** Values of one row. The shader mixes between them, so a steep curve has no steps. */
export const TABLE = 4096;
export const LEVEL = 0.5; // no change, in the rows for the hues

/** The four sliders are one smooth curve: each moves the place where it works most. */
export function toneCurve(a: Partial<Record<ToneKey, number>>): Point[] | null {
  const [high, low, white, black] = TONES.map((k) => clamp(a[k] ?? 0, -100, 100) / 100);
  if (!high && !low && !white && !black) return null;
  const from: Point = black < 0 ? [-black * 0.16, 0] : [0, black * 0.16];
  const to: Point = white > 0 ? [1 - white * 0.2, 1] : [1, 1 + white * 0.2];
  // A dark or light part that is pushed follows its end a little, so the curve has no corner.
  const dark: Point = [0.25, clamp(0.25 + low * 0.14 + black * 0.07, from[1] + 0.02, 0.48)];
  const light: Point = [0.75, clamp(0.75 + high * 0.14 + white * 0.08, 0.52, to[1] - 0.02)];
  return [from, dark, [0.5, 0.5], light, to];
}

/**
 * Three rows of colors, 0 to 1: the tone sliders, the curves for red, green and blue, and the curves by color
 * (hue in red, saturation in green, light in blue). The fourth value of the rows has the curves over brightness and strength,
 * in the order of LEVEL_CURVES. Null when none of them changes anything.
 */
export function bakeTables(adjust: Partial<Record<ToneKey, number>>, curves?: Curves): Float32Array | null {
  const tone = toneCurve(adjust);
  if (!tone && !curves) return null;
  const out = new Float32Array(TABLE * 3 * 4);
  const same = (x: number) => x;
  const flat = () => LEVEL;
  const toned = tone ? curveReader(tone) : same;
  const read = (key: CurveKey) => { const p = curves?.[key]; return isHueCurve(key) ? (p ? hueReader(p) : flat) : isLevelCurve(key) ? (p ? curveReader(p) : flat) : p ? curveReader(p) : same; };
  const [all, ...own] = VALUE_CURVES.map(read);
  const hues = HUE_CURVES.map(read);
  const levels = LEVEL_CURVES.map(read);
  for (let i = 0; i < TABLE; i++) {
    const x = i / (TABLE - 1);
    const [light, bent] = [toned(x), all(x)];
    // Written one by one, because with keyframes this runs for every picture.
    for (let c = 0; c < 3; c++) {
      out[i * 4 + c] = light;
      out[(TABLE + i) * 4 + c] = own[c](bent);
      out[(2 * TABLE + i) * 4 + c] = hues[c](x);
    }
    for (let n = 0; n < 3; n++) out[(n * TABLE + i) * 4 + 3] = levels[n](x);
  }
  return out;
}

/** The colors of the view that shows how bright each part is. */
export const FALSE_COLORS: { to: number; color: [number, number, number]; name?: string }[] = [
  { to: 0.02, color: [96, 32, 160], name: 'No detail' }, { to: 0.1, color: [30, 80, 210], name: 'Very dark' }, { to: 0.38, color: [70, 70, 70] },
  { to: 0.45, color: [40, 170, 70], name: 'Middle grey' }, { to: 0.52, color: [120, 120, 120] }, { to: 0.62, color: [240, 150, 170], name: 'Light skin' },
  { to: 0.9, color: [185, 185, 185] }, { to: 0.97, color: [250, 220, 40], name: 'Very bright' }, { to: 1.01, color: [235, 40, 30], name: 'Too bright' },
];
export function falseTable(): Float32Array {
  const out = new Float32Array(TABLE * 3 * 4);
  for (let i = 0; i < TABLE; i++) {
    out.set([...FALSE_COLORS.find((f) => i / (TABLE - 1) <= f.to)!.color.map((v) => v / 255), 1], (TABLE + i) * 4); // the second row
  }
  return out;
}

/* ---------- Automatic ---------- */

export interface Stats { mean: [number, number, number]; spread: [number, number, number] }
type Pixels = ArrayLike<number>; // red, green, blue, alpha

/** The middle and the spread of each color, 0 to 1. See-through pixels do not count. */
export function statsOf(data: Pixels): Stats {
  const [sum, square] = [[0, 0, 0], [0, 0, 0]];
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    n++;
    for (let c = 0; c < 3; c++) { const v = data[i + c] / 255; sum[c] += v; square[c] += v * v; }
  }
  n ||= 1;
  const mean = sum.map((s) => s / n);
  return { mean: mean as Stats['mean'], spread: square.map((s, c) => Math.sqrt(Math.max(0, s / n - mean[c] ** 2))) as Stats['spread'] };
}

/** One line y = a * x + b for each color. */
export type Lines = [a: number, b: number][];
/** Better lines, after the picture was measured with the ones of now. */
export function nearer(lines: Lines, now: Stats, want: Stats): Lines {
  return lines.map(([a, b], c) => {
    // A flat picture has no spread that could be made larger.
    const next = clamp(a * (now.spread[c] < 0.004 ? 1 : clamp(want.spread[c] / now.spread[c], 0.5, 2)), 0.35, 3);
    const k = next / a;
    return [next, clamp(b * k + want.mean[c] - now.mean[c] * k, -1.5, 1.5)];
  });
}

/** What "Auto color" sets. */
export type Balance = Pick<Item, 'adjust' | 'wheels'>;
/** The middle color of a picture. Pale parts are probably grey, so they say more about the light than strong colors. */
function castOf(data: Pixels): number[] | null {
  const all = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const high = Math.max(r, g, b);
    if (data[i + 3] < 128 || high < 12 || high > 250) continue;
    const w = (1 - (high - Math.min(r, g, b)) / high) ** 2 + 0.02;
    all[0] += r * w; all[1] += g * w; all[2] += b * w;
  }
  const sum = all[0] + all[1] + all[2];
  return sum ? all.map((v) => (v * 3) / sum) : null;
}

/** The sliders for white balance that make the pale parts of a picture grey. The picture has no color changes. Null when it has no part that can tell. */
export function autoWhite(file: Pixels): { temperature: number; tint: number } | null {
  let now = { temperature: 0, tint: 0 };
  let seen = file;
  for (let round = 0; round < 6; round++) {
    const cast = castOf(seen);
    if (!cast) return round ? now : null;
    const next = whiteFor(cast.map((v) => v * 128), now); // the cast of middle grey
    // A sunset is meant to be orange, so it does not go to the end.
    now = { temperature: clamp(next.temperature, -75, 75), tint: clamp(next.tint, -75, 75) };
    const by = whiteMatrix(now.temperature, now.tint);
    seen = Array.from(file);
    for (let i = 0; i < file.length; i += 4) (seen as number[]).splice(i, 3, ...apply(by, [toLight(file[i] / 255), toLight(file[i + 1] / 255), toLight(file[i + 2] / 255)] as Rgb).map((v) => fromLight(Math.max(0, v)) * 255));
  }
  return now;
}

/**
 * Balances the light and the colors. `look` gives the pixels of the clip with these values.
 * The wrong color of a lamp makes each channel weaker or stronger as a whole. That is what the highlights wheel does, from black to white.
 * With the wheels on "log" it only works on the light parts, so there the white balance sliders are used.
 */
export function autoColor({ adjust, wheels }: Balance, look: (b: Balance) => Pixels): Balance {
  const log = !!wheels?.log;
  const high = wheels?.high ?? NO_WHEEL;
  let out: Balance = { adjust: { ...adjust, temperature: 0, tint: 0, exposure: 0 }, wheels: log || !wheels ? wheels : { ...wheels, high: { ...high, x: 0, y: 0 } } };
  const light = Array.from({ length: 256 }, () => 0);
  let [count, sum] = [0, 0];
  const plain = look(out);
  for (let i = 0; i < plain.length; i += 4) {
    if (plain[i + 3] < 128) continue;
    const y = 0.2126 * plain[i] + 0.7152 * plain[i + 1] + 0.0722 * plain[i + 2];
    light[Math.round(y)]++; count++; sum += y / 255;
  }
  if (!count) return { adjust, wheels };
  let [top, left] = [255, count * 0.02];
  while (top > 0 && left > light[top]) left -= light[top--];
  const mean = Math.max(0.01, sum / count);
  // Lighter only as far as the brightest parts allow. Darker with care: a white wall is meant to be bright.
  const by = mean < 0.45 ? Math.min(0.45 / mean, Math.max(1, 0.95 / Math.max(0.05, top / 255))) : (0.45 / mean) ** 0.6;
  out = { ...out, adjust: { ...out.adjust, exposure: Math.round(clamp((Math.log2(toLight(by * 0.45) / toLight(0.45)) / STOPS) * 100, -60, 85)) } };
  let gains = [1, 1, 1];
  for (let round = 0; round < 8; round++) {
    const cast = castOf(look(out));
    if (!cast) break;
    const [r, g, b] = cast;
    if (log) {
      // At the light of the picture, where the measured color was seen.
      const { temperature, tint } = whiteFor(cast.map((v) => v * mean * by * 255), out.adjust);
      out = { ...out, adjust: { ...out.adjust, temperature: clamp(temperature, -75, 75), tint: clamp(tint, -75, 75) } };
      continue;
    }
    gains = gains.map((v, c) => v / cast[c]);
    const middle = (gains[0] + gains[1] + gains[2]) / 3;
    gains = gains.map((v) => v / middle);
    // The place on the wheel that gives these three. See wheelColor and the gain in chroma.ts.
    const [x, y] = [(gains[0] - 1) * 2, ((gains[2] - gains[1]) * 2) / Math.sqrt(3)];
    const far = Math.max(1, Math.hypot(x, y));
    const place = { x: Math.round((x / far) * 1000) / 1000, y: Math.round((y / far) * 1000) / 1000 };
    out = { ...out, wheels: { ...(wheels ?? NO_WHEELS), high: { ...high, ...place } } };
  }
  return out;
}
