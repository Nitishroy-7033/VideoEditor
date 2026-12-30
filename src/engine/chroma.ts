// Green screen and all colors of a clip: light, white balance, tone, wheels, curves, one color only, filters, LUTs, soft and sharp.
// One way for the preview, the export and the small pictures of the panels. The steps are in shaders.ts, the card in gpu.ts.
import { FILTERS } from '../data/catalog.ts';
import { bakeTables, falseTable, HUE_CURVES, LEVEL_CURVES, TABLE, type Film, type Grade, type Only, type Toning } from '../model/grade.ts';
import { brightnessOf, contrastOf, hueMatrix, LUMA, lookOf, pivotOf, SAME, STOPS, times, whiteMatrix, type Matrix } from '../model/light.ts';
import { exact, readyLook, type Lut } from '../model/lut.ts';
import { isPlugged } from '../model/plugins.ts';
import type { Adjust, Chroma, Item, Wheel, Wheels } from '../model/project';
import { CUBE, useCard, type Card, type Target, type Values } from './gpu.ts';
import { kneeOf, spaceOf, toScreen } from '../model/spaces.ts';
import { BLUR, CHOSEN, CLEAN, GLOW, GRADE, HALF, MATTE, OPEN } from './shaders.ts';

/** Where the shaders find their pictures. */
export const UNITS = { image: 0, table: 1, cube: CUBE, open: 3, around: 4, line: 5, area: 6, decode: 7, halo: 8, bloom: 9, mist: 10, cut: 11, ready: 12, wider: 13 };

/** Can this device draw colors? */
export const canColor = () => !!useCard();

/* ---------- Looks ---------- */

const looks = new Map<string, Lut>();
/** Looks from files have to be told once. The ready-made ones are there by themselves. */
export function keepLuts(list: Lut[]) { for (const l of list) looks.set(l.id, exact(l)); }
function lutOf(id: string): Lut | undefined {
  const known = looks.get(id) ?? readyLook(id);
  if (known && !isPlugged(id)) looks.set(id, known);
  return known;
}
export const hasLut = (id: string) => !!lutOf(id);

/* ---------- What a clip needs ---------- */

/** The dot of a wheel as red, green and blue. Red is at the right, and the others follow counterclockwise. */
export function wheelColor({ x, y }: Pick<Wheel, 'x' | 'y'>): [number, number, number] {
  const side = Math.sqrt(3) / 2;
  return [x, -x / 2 - y * side, -x / 2 + y * side]; // y goes down on the screen
}
/** How far each channel is moved by a wheel, for color and for light. The three ways of the wheels differ. */
const WEIGHTS = { add: [0.25, 0.35], gamma: [0.8, 1.2], gain: [0.5, 0.8] } as const;
const weightOf = (part: 'low' | 'mid' | 'high' | 'all', log?: boolean) => WEIGHTS[log || part === 'low' || part === 'all' ? 'add' : part === 'mid' ? 'gamma' : 'gain'];
/** What a wheel does to red, green and blue as three numbers. 100 is as much as its light slider at the end. */
export function wheelNumbers(w: Wheel, part: 'low' | 'mid' | 'high' | 'all', log?: boolean): [number, number, number] {
  const [color, light] = weightOf(part, log);
  return wheelColor(w).map((v) => Math.round((w.light + (v * color) / light) * 1000) / 10) as [number, number, number];
}
/** The wheel that does this to the three. As near as it can: its dot cannot leave the wheel. */
export function wheelOf(numbers: readonly number[], part: 'low' | 'mid' | 'high' | 'all', log?: boolean): Wheel {
  const [color, light] = weightOf(part, log);
  const mean = (numbers[0] + numbers[1] + numbers[2]) / 3;
  const [r, g, b] = numbers.map((v) => (((v - mean) / 100) * light) / color);
  const [x, y] = [r, (b - g) / Math.sqrt(3)];
  const far = Math.max(1, Math.hypot(x, y));
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { x: round(x / far), y: round(y / far), light: Math.max(-1, Math.min(1, round(mean / 100))) };
}
export const isPlain = (w?: Wheels) => !w || [w.low, w.mid, w.high, w.all].every((v) => !v || (!v.x && !v.y && !v.light));

export interface Extra {
  adjust?: Partial<Adjust>;
  grade?: Grade;
  /** Only the colors that "one color only" has chosen keep their color. `matte`: they are white and all others black. */
  show?: boolean | 'matte';
  /** What the green screen leaves: white is kept, black is gone. */
  key?: boolean;
  /** How bright each part is, in false colors. */
  grey?: boolean;
  /** One of the ready filters, and how strong it is. */
  filter?: string;
  filterAmount?: number;
  /** Pixels of the source for one pixel of a scene whose short side is 1080. So soft and sharp look the same in every size. */
  unit?: number;
  /** Another number is another grain. */
  seed?: number;
  parts?: Part[];
}
/** One more round of colors, only where `cut` is solid. `much`: how strong all of it is. */
export interface Part { wheels?: Wheels; extra: Extra; cut?(): HTMLCanvasElement; much: number }
/** Does this clip need the graphics card? */
export const isGraded = ({ wheels, adjust, grade, filter, filterAmount, parts }: Pick<Item, 'wheels' | 'adjust' | 'grade' | 'filter' | 'filterAmount'> & Pick<Partial<Item>, 'parts'>): boolean =>
  !!parts?.some((p) => !p.off && p.opacity > 0 && isGraded(p)) || !isPlain(wheels) || !!grade || Object.values(adjust).some(Boolean) || (!!filter && filter !== 'none' && filterAmount !== 0);

const lookFrom = ({ filter, filterAmount = 1 }: Extra) => lookOf(FILTERS.find((f) => f.id === filter)?.steps ?? [], filterAmount);

/** Everything that changes each color by itself, for the last step. Puts the tables it needs on the card. */
function colorsOf(card: Card, wheels: Wheels | undefined, extra: Extra): Values {
  const { adjust = {}, grade = {}, show, grey } = extra;
  const { highlights, shadows, whites, blacks, vibrance = 0, exposure = 0, brightness = 0, contrast = 0, pivot = 0, saturation = 0, hue = 0, temperature = 0, tint = 0 } = adjust;
  const wheel = (own: Wheel | undefined, make: (color: number, light: number) => number) => (own ? wheelColor(own) : [0, 0, 0]).map((v) => make(v, own?.light ?? 0));
  const added = (v: number, l: number) => 0.25 * v + 0.35 * l;
  const log = !!wheels?.log;

  const { curves, only, lut, toning } = grade;
  const table = !!(highlights || shadows || whites || blacks || curves);
  const hues = !!curves && [...HUE_CURVES, ...LEVEL_CURVES].some((k) => curves[k]);
  if (table || grey) {
    const key = grey ? 'false' : JSON.stringify([highlights, shadows, whites, blacks, curves]);
    card.table(UNITS.table, key, () => ({ w: TABLE, h: 3, data: grey ? falseTable() : bakeTables(adjust, curves)! }));
  }
  const own = lut && !lut.off && lut.amount > 0 ? lutOf(lut.id) : undefined;
  if (own?.cube) card.table(UNITS.cube, own.id, () => ({ w: own.size, h: own.size, d: own.size, data: own.data }));
  else if (own) card.table(UNITS.line, own.id, () => ({ w: own.size, h: 1, data: own.data }));
  const look = lookFrom(extra);
  const stop = 2 ** ((exposure / 100) * STOPS);
  const most = (spaceOf(grade.input)?.read(1) ?? 1) * stop;
  const { film } = grade;
  const more: Matrix = [[stop, 0, 0], [0, stop, 0], [0, 0, stop]];
  return {
    lit: temperature || tint || exposure ? 1 : 0,
    white: times(whiteMatrix(temperature, tint), more).flat(),
    bright: brightnessOf(brightness), contrast: contrastOf(contrast), pivot: pivotOf(pivot),
    saturation: 1 + saturation / 100, vibrance: vibrance / 100, hue: (hue ? hueMatrix(hue) : SAME).flat(),
    knee: grade.knee && most > 1 ? [kneeOf(grade.knee), most] : [1, 0], stop,
    film: film ? [film.contrast, film.bleach, film.fade, film.vignette].map((v) => v / 100) : [0, 0, 0, 0],
    grain: film?.grain ? [film.grain / 100, 1 + (film.grainSize / 100) * 4, (extra.seed ?? 0) % 997] : [0, 1, 0],
    logged: log ? 1 : 0,
    offset: wheel(wheels?.all, added),
    lift: wheel(wheels?.low, added),
    gamma: wheel(wheels?.mid, log ? added : (v, l) => 2 ** (0.8 * v + 1.2 * l)),
    gain: wheel(wheels?.high, log ? added : (v, l) => Math.max(0, 1 + 0.5 * v + 0.8 * l)),
    baked: table ? (hues ? 2 : 1) : 0,
    grey: grey ? 1 : 0,
    only: only ? (show === 'matte' ? 3 : show ? 2 : 1) : 0,
    ...(only && {
      ...choiceOf(only), turned: only.invert ? 1 : 0,
      to: [only.toHue / 360, only.toSat / 100, only.toLight / 100],
    }),
    ...tonesOf(toning),
    filterBy: (look?.by ?? SAME).flat(), filterAdd: look?.add ?? [0, 0, 0],
    lut: own ? (own.cube ? 2 : 1) : 0,
    ...(own && { size: own.size, amount: lut!.amount, low: own.low, high: own.high }),
  };
}

const choiceOf = (only: Only): Values => ({
  which: [only.hue / 360, only.width / 360, only.soft / 100, 0],
  range: [only.sat[0] / 100, only.sat[1] / 100, only.light[0] / 100, only.light[1] / 100],
});

/** The tints as what is added to a color. It changes only the color, so how bright a part is stays. */
function tonesOf(t: Toning | undefined): Values {
  if (!t || !t.strength || !(t.dark || t.mid || t.light || t.all)) return { toned: 0 };
  const tint = (hue: number, amount: number) => {
    const c = [0, 4, 2].map((n) => Math.max(0, Math.min(1, Math.abs(((n + hue / 60) % 6) - 3) - 1)));
    const y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
    return c.map((v) => (v - y) * 0.3 * (amount / 100) * (t.strength / 100));
  };
  return {
    toned: 1, toneDark: tint(t.darkHue, t.dark), toneMid: tint(t.midHue, t.mid), toneLight: tint(t.lightHue, t.light), toneAll: tint(t.allHue, t.all),
    toneAt: [0.5 - (t.balance / 100) * 0.35, 0.05 + (t.blend / 100) * 0.45],
  };
}

/** The way from the color space of the camera. Every shader that reads the file needs it. */
function inputOf(card: Card, id: string | undefined): Values {
  const space = spaceOf(id);
  if (!space) return { incoming: 0 };
  card.table(UNITS.decode, space.id, () => {
    const data = new Float32Array(TABLE * 4);
    for (let i = 0; i < TABLE; i++) data.fill(space.read(i / (TABLE - 1)), i * 4, i * 4 + 4);
    return { w: TABLE, h: 1, data };
  });
  return { incoming: 1, gamut: toScreen(space).flat() };
}

function screenOf(c: Chroma | undefined, w: number, h: number): Values {
  if (!c) return { keyed: 0 };
  const n = parseInt(c.color.slice(1), 16);
  const edge = ((c.trim ?? 0) / 100) * 0.012 * Math.min(w, h);
  return {
    keyed: 1, key: [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255],
    near: (c.amount / 100) * 0.45, soft: 0.005 + (c.soft / 100) * 0.25, spill: c.spill / 100, trim: [edge / w, edge / h], shadow: (c.shadow ?? 0) / 100,
    made: 0, fill: 0, levels: [(c.low ?? 0) / 100, (c.high ?? 100) / 100],
  };
}

/* ---------- Soft and sharp ---------- */

const SOFTEST = 0.4; // of the scene, for each step of the slider
const SHARP_WIDE = 1; // how far sharpness looks
const SHARPEST = 1.5;
const WIDEST = 8; // a wider blur is made on a smaller picture, which looks the same and is much faster

/** The opened picture, soft. `wide` in its pixels. The result has the name. */
export function soften(card: Card, w: number, h: number, wide: number, name: string, first = 'open') {
  let from = card.target(first, w, h);
  let [cw, ch, n] = [w, h, 0];
  while (wide / 2 ** n > WIDEST && Math.min(cw, ch) > 16) {
    [cw, ch] = [Math.round(cw / 2), Math.round(ch / 2)];
    const next = card.target(`half${n++}`, cw, ch);
    card.program('half', HALF, UNITS).use();
    card.bind(UNITS.image, from);
    card.draw(next, cw, ch);
    from = next;
  }
  // Going to the small picture and back makes it a little soft already.
  const left = (s: number) => Math.sqrt(Math.max(0.05, (wide * wide - (n ? (s * s - 1) / 12 + (s * s) / 6 : 0)) / (s * s)));
  const [side, done] = [card.target(`${name}-side`, cw, ch), card.target(name, cw, ch)];
  const blur = card.program('blur', BLUR, UNITS);
  blur.use();
  blur.set({ way: [1 / cw, 0], wide: left(w / cw) });
  card.bind(UNITS.image, from);
  card.draw(side, cw, ch);
  blur.set({ way: [0, 1 / ch], wide: left(h / ch) });
  card.bind(UNITS.image, side);
  card.draw(done, cw, ch);
  return done;
}

const CLEANEST = 9; // both for a scene whose short side is 1080
const AREA_SOFTEST = 60;
/** The chosen area of "one color only" as a picture, when it is cleaned or soft. */
function areaOf(card: Card, w: number, h: number, screen: Values, only: Only, px: number) {
  const [clean, soft] = [((only.clean ?? 0) / 100) * CLEANEST * px, ((only.blur ?? 0) / 100) * AREA_SOFTEST * px];
  if (clean < 0.05 && soft < 0.05) return null;
  let area = card.target('area', w, h);
  const program = card.program('chosen', CHOSEN, UNITS);
  program.use();
  program.set({ ...screen, ...choiceOf(only) });
  card.back();
  card.draw(area, w, h);
  if (clean >= 0.05) {
    const from = soften(card, w, h, Math.max(0.6, clean), 'area-near', 'area');
    card.program('clean', CLEAN, UNITS).use();
    card.bind(UNITS.image, from);
    card.draw(area, w, h);
  }
  if (soft >= 0.05) area = soften(card, w, h, Math.max(0.6, soft), 'area-soft', 'area');
  card.bind(UNITS.area, area);
  card.back();
  return area;
}

/** How wide light spreads, for a scene whose short side is 1080. */
const SPREAD = { halo: 9, bloom: 48, mist: 14 };
/** The soft light of film and lens, made from the opened picture. False when there is none. */
function glowOf(card: Card, w: number, h: number, film: Film | undefined, px: number, stop: number): Values {
  if (!film || !(film.halation || film.bloom || film.mist)) return { glows: 0 };
  const lit = card.target('lit', w, h);
  const glow = card.program('glow', GLOW, UNITS);
  glow.use();
  glow.set({ stop });
  card.bind(UNITS.image, card.target('open', w, h));
  card.draw(lit, w, h);
  card.bind(UNITS.halo, film.halation ? soften(card, w, h, Math.max(0.6, SPREAD.halo * px), 'halo', 'lit') : lit);
  card.bind(UNITS.bloom, film.bloom ? soften(card, w, h, Math.max(0.6, SPREAD.bloom * px), 'bloom', 'lit') : lit);
  card.bind(UNITS.mist, film.mist ? soften(card, w, h, Math.max(0.6, SPREAD.mist * px), 'mist') : lit);
  card.back();
  return { glows: 1, glow: [film.halation / 100, film.bloom / 100, film.mist / 100] };
}

const MATTE_SOFTEST = 0.02; // both are parts of the shorter side
const HOLE = 0.03;
/** The green screen, with its matte made before when it is soft or holes in it are closed. */
function matteOf(card: Card, c: Chroma | undefined, w: number, h: number): Values {
  const screen = screenOf(c, w, h);
  if (!c || !(c.blur || c.fill)) return screen;
  const matte = card.target('matte', w, h);
  const program = card.program('matte', MATTE, UNITS);
  program.use();
  program.set({ ...screen, levels: [0, 1] });
  card.back();
  card.draw(matte, w, h);
  const short = Math.min(w, h);
  if (c.fill) card.bind(UNITS.wider, soften(card, w, h, HOLE * short, 'matte-wide', 'matte'));
  card.bind(UNITS.ready, c.blur ? soften(card, w, h, Math.max(0.6, (c.blur / 100) * MATTE_SOFTEST * short), 'matte-soft', 'matte') : matte);
  card.back();
  return { ...screen, made: 1, fill: (c.fill ?? 0) / 100 };
}

/* ---------- Drawing ---------- */

let room: CanvasRenderingContext2D | null = null;
/** A picture that is larger than the card can take. */
function fitted(source: TexImageSource, w: number, h: number): TexImageSource {
  room ??= document.createElement('canvas').getContext('2d')!;
  [room.canvas.width, room.canvas.height] = [w, h];
  room.drawImage(source as CanvasImageSource, 0, 0, w, h);
  return room.canvas;
}

function drawOn(card: Card, source: TexImageSource, w: number, h: number, c: Chroma | undefined, wheels: Wheels | undefined, extra: Extra): HTMLCanvasElement {
  const s = Math.min(1, card.largest / Math.max(w, h));
  const [cw, ch] = [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
  const canvas = card.g.canvas as HTMLCanvasElement;
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  card.upload(s < 1 ? fitted(source, cw, ch) : source, cw, ch);
  const parts = extra.parts ?? [];
  // Every part works on what the one before it made, in full precision. Only the last one is rounded.
  const round = (i: number) => (i < parts.length ? card.target(i % 2 ? 'part-b' : 'part-a', cw, ch) : null);
  pass(card, round(0), cw, ch, s, c, wheels, extra);
  parts.forEach((p, i) => {
    card.from(round(i)!);
    if (p.cut) card.picture(UNITS.cut, p.cut());
    pass(card, round(i + 1), cw, ch, s, undefined, p.wheels, p.extra, p);
  });
  return canvas;
}

/** One round of all steps, on the picture that the card has. */
function pass(card: Card, to: Target | null, cw: number, ch: number, s: number, c: Chroma | undefined, wheels: Wheels | undefined, extra: Extra, part?: Part) {
  const screen = { ...matteOf(card, c, cw, ch), ...inputOf(card, extra.grade?.input) };
  const { adjust, unit = Math.min(cw, ch) / s / 1080 } = extra;
  const looking = extra.show || extra.grey || extra.key;
  const soft = looking ? 0 : Math.hypot((adjust?.blur ?? 0) * SOFTEST, lookFrom(extra)?.blur ?? 0) * unit * s;
  const sharp = looking ? 0 : ((adjust?.sharpness ?? 0) / 100) * SHARPEST;
  const film = looking ? undefined : extra.grade?.film;
  const shines = !!film && !!(film.halation || film.bloom || film.mist);
  const near = soft > 0.05 || sharp > 0 || shines;
  if (near) {
    const open = card.target('open', cw, ch);
    const program = card.program('open', OPEN, UNITS);
    program.use();
    program.set(screen);
    card.back();
    card.draw(open, cw, ch);
    // A soft picture made softer is the same as one blur that is as wide as both.
    const around = sharp ? soften(card, cw, ch, Math.hypot(soft, Math.max(0.5, SHARP_WIDE * unit * s)), 'around') : null;
    card.bind(UNITS.open, soft > 0.05 ? soften(card, cw, ch, soft, 'own') : open);
    if (around) card.bind(UNITS.around, around);
    card.back();
  }
  const glows = glowOf(card, cw, ch, film, unit * s, 2 ** (((adjust?.exposure ?? 0) / 100) * STOPS));
  const only = extra.grade?.only;
  const area = only && !extra.grey ? areaOf(card, cw, ch, screen, only, unit * s) : null;
  const grade = card.program('grade', GRADE, UNITS);
  grade.use();
  grade.set({ ...screen, picked: area ? 1 : 0, opened: near ? 1 : 0, sharp, dither: 1, matted: extra.key ? 1 : 0, stage: to ? 1 : 0, masked: part?.cut ? 1 : 0, much: part?.much ?? 1, full: [cw / (unit * s), ch / (unit * s)], ...glows, ...colorsOf(card, wheels, extra) });
  card.back();
  card.draw(to, cw, ch);
}

/** The same canvas every time: draw it before the next call. Null when there is no graphics card to use. */
export function recolor(source: TexImageSource, w: number, h: number, c?: Chroma, wheels?: Wheels, extra: Extra = {}): HTMLCanvasElement | null {
  // The computer can take the card away at any moment. Then everything is made again, once.
  for (let i = 0; i < 2; i++) {
    const card = useCard();
    if (!card) return null;
    const made = drawOn(card, source, w, h, c, wheels, extra);
    if (!card.g.isContextLost()) return made;
  }
  return null;
}

/** These colors after the grade, exact and without noise: red, green, blue and alpha as 0 to 1. Soft and sharp do nothing here. */
export function recolorTable(colors: Float32Array, w: number, h: number, wheels?: Wheels, extra: Extra = {}): Float32Array | null {
  const card = useCard();
  if (!card?.g.getExtension('EXT_color_buffer_float')) return null;
  const target = card.target('table', w, h);
  card.upload(colors, w, h);
  const grade = card.program('grade', GRADE, UNITS);
  grade.use();
  grade.set({ keyed: 0, ...inputOf(card, extra.grade?.input), picked: 0, opened: 0, sharp: 0, dither: 0, matted: 0, stage: 0, masked: 0, much: 1, glows: 0, full: [w, h], ...colorsOf(card, wheels, extra) });
  card.draw(target, w, h);
  const out = new Float32Array(w * h * 4);
  card.g.readPixels(0, 0, w, h, card.g.RGBA, card.g.FLOAT, out);
  return card.g.isContextLost() ? null : out;
}

/** The picture in the colors that show how bright each part is. */
export const inFalseColors = (picture: HTMLCanvasElement) => recolor(picture, picture.width, picture.height, undefined, undefined, { grey: true });
