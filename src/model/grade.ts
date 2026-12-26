/** The colors of a clip: curves, the change of one color, the LUT, and everything together to keep it or to give it to another clip. */
import { clamp, isLocked, isVisual, NO_ADJUST, NO_WHEEL, NO_WHEELS, noAuto, posed, type Adjust, type Item, type Project, type ToneKey, type Wheels } from './project.ts';

/* ---------- Curves ---------- */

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
const isIdle = (key: CurveKey, points: Point[]) => {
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

/* ---------- Everything together ---------- */

export interface Grade {
  curves?: Curves;
  only?: Only;
  /** A look of the library. amount: 0 to 1. */
  lut?: { id: string; amount: number };
}

/** Undefined when nothing is left in it, so an unchanged clip has no grade at all. */
export function cleanGrade(grade: Grade): Grade | undefined {
  const curves = Object.fromEntries(Object.entries(grade.curves ?? {}).filter(([k, p]) => p && !isIdle(k as CurveKey, p))) as Curves;
  const out: Grade = {};
  if (Object.keys(curves).length) out.curves = curves;
  if (grade.only) out.only = grade.only;
  if (grade.lut) out.lut = grade.lut;
  return Object.keys(out).length ? out : undefined;
}
export const withCurve = (grade: Grade | undefined, key: CurveKey, points: Point[] | undefined): Grade | undefined =>
  cleanGrade({ ...grade, curves: { ...grade?.curves, [key]: points } });

/** All colors of a clip, to use them on another one. */
export interface FullGrade { adjust: Adjust; wheels?: Wheels; grade?: Grade; filter: string; filterAmount: number }
/** Values with keyframes are taken as they are at this time. */
export function gradeOf(item: Item, time: number): FullGrade {
  const { adjust, wheels, grade, filter, filterAmount } = posed(item, time);
  return { adjust, wheels, grade, filter, filterAmount };
}
/** What a clip has to change to get these colors. Its own keyframes of colors go away. */
export const gradeChange = (item: Item, g: FullGrade): Partial<Item> =>
  ({ ...noAuto(item, 'adjust', 'grade', 'filterAmount'), adjust: g.adjust, wheels: g.wheels, grade: g.grade, filter: g.filter, filterAmount: g.filterAmount });
export const NO_GRADE: FullGrade = { adjust: NO_ADJUST, wheels: undefined, grade: undefined, filter: 'none', filterAmount: 1 };
export const takesGrade = (item?: Item) => item?.type === 'video' || item?.type === 'image';
/** The same colors for all these clips. Locked ones stay as they are. Texts take only the simple ones, because the others are made for pictures. */
export const gradeClips = (p: Project, ids: string[], g: FullGrade): Project => ({
  ...p,
  items: p.items.map((i) => (ids.includes(i.id) && isVisual(i) && !isLocked(p, i) ? { ...i, ...gradeChange(i, takesGrade(i) ? g : { ...g, wheels: undefined, grade: undefined }) } : i)),
});
/** The clip as it came out of the camera. */
export const ungraded = (item: Item): Item => ({ ...item, ...gradeChange(item, NO_GRADE) });

/* ---------- Tables for the graphics card ---------- */

export const TONES: readonly ToneKey[] = ['highlights', 'shadows', 'whites', 'blacks'];
export const TABLE = 256;
export const LEVEL_BYTE = 128; // no change, in the rows for the hues
const byte = (v: number) => Math.round(clamp(v, 0, 1) * 255);
const around = (y: number) => Math.round(LEVEL_BYTE + clamp(y - 0.5, -0.5, 0.5) * 254);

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
 * Three rows of 256 colors: the tone sliders, the curves for red, green and blue, and the curves by color
 * (hue in red, saturation in green, light in blue). Null when none of them changes anything.
 */
export function bakeTables(adjust: Partial<Record<ToneKey, number>>, curves?: Curves): Uint8Array | null {
  const tone = toneCurve(adjust);
  if (!tone && !curves) return null;
  const out = new Uint8Array(TABLE * 3 * 4);
  const same = (x: number) => x;
  const flat = () => 0.5;
  const toned = tone ? curveReader(tone) : same;
  const read = (key: CurveKey) => { const p = curves?.[key]; return isHueCurve(key) ? (p ? hueReader(p) : flat) : p ? curveReader(p) : same; };
  const [all, ...own] = VALUE_CURVES.map(read);
  const hues = HUE_CURVES.map(read);
  for (let i = 0; i < TABLE; i++) {
    const x = i / (TABLE - 1);
    const row = (n: number, values: number[]) => out.set([...values, 255], (n * TABLE + i) * 4);
    row(0, Array(3).fill(byte(toned(x))));
    row(1, own.map((f) => byte(f(all(x)))));
    row(2, hues.map((f) => around(f(x))));
  }
  return out;
}

/** The colors of the view that shows how bright each part is. */
export const FALSE_COLORS: { to: number; color: [number, number, number]; name?: string }[] = [
  { to: 0.02, color: [96, 32, 160], name: 'No detail' }, { to: 0.1, color: [30, 80, 210], name: 'Very dark' }, { to: 0.38, color: [70, 70, 70] },
  { to: 0.45, color: [40, 170, 70], name: 'Middle grey' }, { to: 0.52, color: [120, 120, 120] }, { to: 0.62, color: [240, 150, 170], name: 'Light skin' },
  { to: 0.9, color: [185, 185, 185] }, { to: 0.97, color: [250, 220, 40], name: 'Very bright' }, { to: 1.01, color: [235, 40, 30], name: 'Too bright' },
];
export function falseTable(): Uint8Array {
  const out = new Uint8Array(TABLE * 3 * 4);
  for (let i = 0; i < TABLE; i++) {
    out.set([i, i, i, 255], i * 4); // the first row changes nothing
    out.set([...FALSE_COLORS.find((f) => i / (TABLE - 1) <= f.to)!.color, 255], (TABLE + i) * 4);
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
  out = { ...out, adjust: { ...out.adjust, exposure: Math.round(clamp((Math.log2(by) / 1.5) * 100, -60, 85)) } };
  let [temperature, tint] = [0, 0];
  let gains = [1, 1, 1];
  for (let round = 0; round < 8; round++) {
    const cast = castOf(look(out));
    if (!cast) break;
    const [r, g, b] = cast;
    if (log) {
      temperature = clamp(temperature + (b - r) * 45, -75, 75);
      tint = clamp(tint + (g - (r + b) / 2) * 45, -75, 75);
      out = { ...out, adjust: { ...out.adjust, temperature: Math.round(temperature), tint: Math.round(tint) } };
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
