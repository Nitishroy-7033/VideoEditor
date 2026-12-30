/** Looks as a table of colors: .cube files, and some that are made by a formula. */
import { offered, plugged } from './plugins.ts';
import { newId } from './project.ts';
import { SPACES, toDisplay } from './spaces.ts';

export interface Lut {
  id: string;
  name: string;
  /** Without it: one curve for each color, `size` values long. */
  cube: boolean;
  size: number;
  /** Red, green, blue and 1 for each color, mostly 0 to 1. Red changes fastest. */
  data: Float32Array;
  /** The input that belongs to the first and to the last value. */
  low: [number, number, number];
  high: [number, number, number];
  /** Taken out of the library, but a project may still need it. */
  removed?: boolean;
  /** What an own one is for. Without it: a creative look. */
  kind?: LutKind;
}
/** creative: a look. log: from a camera to the screen. technical: other steps between two devices. */
export const LUT_KINDS = [['creative', 'Creative'], ['log', 'Log to Rec.709'], ['technical', 'Technical']] as const;
export type LutKind = (typeof LUT_KINDS)[number][0];
/** What a file is for, from its name. It can be changed later. */
export const kindFor = (name: string): LutKind => (/log|logc|braw|raw.?to/i.test(name) ? 'log' : /709|2020|p3|srgb|gamma|legal|full.?range|\bcst\b/i.test(name) ? 'technical' : 'creative');

const LARGEST = 65;
const LONGEST = 65536;
const LINE = 1024; // longer 1D tables are read in this many places

/** Reads a .cube file. The error says what is wrong with it. */
export function parseCube(text: string, name: string): Lut {
  let size = 0;
  let cube = false;
  let title = '';
  let low = [0, 0, 0];
  let high = [1, 1, 1];
  const values: number[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const three = (words: string[], line: number) => {
    const out = words.map(Number);
    if (words.length !== 3 || out.some((v) => !Number.isFinite(v))) throw new Error(`Line ${line + 1} should have three numbers`);
    return out;
  };
  lines.forEach((raw, n) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const [word, ...rest] = line.split(/\s+/);
    if (word === 'TITLE') { title = line.slice(5).trim().replace(/^"|"$/g, ''); return; }
    if (word === 'LUT_1D_SIZE' || word === 'LUT_3D_SIZE') {
      if (size) throw new Error('It has two tables in one file. Only one can be used');
      cube = word === 'LUT_3D_SIZE';
      size = Number(rest[0]);
      const most = cube ? LARGEST : LONGEST;
      if (!Number.isInteger(size) || size < 2 || size > most) throw new Error(`Its size is ${rest[0] ?? 'missing'}. It has to be 2 to ${most}`);
      return;
    }
    if (word === 'DOMAIN_MIN') { low = three(rest, n); return; }
    if (word === 'DOMAIN_MAX') { high = three(rest, n); return; }
    if (/^LUT_[13]D_INPUT_RANGE$/.test(word)) {
      const [a, b] = rest.map(Number);
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error(`Line ${n + 1} should have two numbers`);
      low = [a, a, a]; high = [b, b, b];
      return;
    }
    if (/^[A-Z_]/i.test(word) && !/^(nan|inf)/i.test(word)) return; // words of other programs
    values.push(...three([word, ...rest], n));
  });
  if (!size) throw new Error('This is not a .cube file: it does not say how large its table is');
  if (low.some((v, c) => v >= high[c])) throw new Error('Its lowest input is not below its highest');
  const want = cube ? size ** 3 : size;
  if (values.length !== want * 3) throw new Error(`It has ${values.length / 3} colors, but ${want} are needed`);
  if (!cube && size > LINE) {
    const read = (at: number, c: number) => { const i = Math.min(size - 2, Math.floor(at)); return values[i * 3 + c] + (values[i * 3 + 3 + c] - values[i * 3 + c]) * (at - i); };
    const short = Array.from({ length: LINE * 3 }, (_, i) => read((Math.floor(i / 3) / (LINE - 1)) * (size - 1), i % 3));
    values.splice(0, values.length); // one by one, because so many cannot be given to a function
    for (const v of short) values.push(v);
    size = LINE;
  }
  const called = title || name.replace(/\.cube$/i, '');
  return { id: newId(), name: called, kind: kindFor(`${called} ${name}`), cube, size, data: table(values), low: low as Lut['low'], high: high as Lut['high'] };
}

/** A LUT that was stored when its colors had 8 bits, with the values of now. */
export const exact = (l: Lut): Lut => (l.data instanceof Float32Array ? l : { ...l, data: Float32Array.from(l.data as ArrayLike<number>, (v) => v / 255) });

function table(values: number[]): Float32Array {
  const out = new Float32Array((values.length / 3) * 4).fill(1);
  values.forEach((v, i) => { out[Math.floor(i / 3) * 4 + (i % 3)] = v; });
  return out;
}

/* ---------- Looks made by a formula ---------- */

type Rgb = [number, number, number];
const luma = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const each = (c: Rgb, fn: (v: number, i: number) => number) => c.map(fn) as Rgb;
const hold = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => { const t = hold((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** More contrast around the middle. The ends stay. */
const punch = (c: Rgb, by: number) => each(c, (v) => v + (smooth(0, 1, hold(v)) - v) * by);
const vivid = (c: Rgb, by: number) => { const y = luma(c); return each(c, (v) => y + (v - y) * by); };
/** Another color for the dark and for the light parts. */
const split = (c: Rgb, dark: Rgb, light: Rgb) => { const y = hold(luma(c)); const w = smooth(0.1, 0.9, y); return each(c, (v, i) => v + dark[i] * (1 - w) * Math.min(1, y * 5 + 0.25) + light[i] * w); };
/** Black becomes a dark grey and white a light one, like on printed paper. */
const paper = (c: Rgb, black: number, white: number) => each(c, (v) => black + v * (white - black));

/** Warmer with more, cooler with less than 0. */
const warm = (c: Rgb, by: number) => each(c, (v, i) => v + [by, by * 0.3, -by][i]);
/** Below 1: the middle gets brighter. */
const gamma = (c: Rgb, g: number) => each(c, (v) => hold(v) ** g);
/** The darkest parts become black. */
const crush = (c: Rgb, black: number) => each(c, (v) => hold((v - black) / (1 - black)));
/** The picture in one color, as bright as before. `by`: how much, 0 to 1. */
const tint = (c: Rgb, color: Rgb, by: number) => { const y = luma(c); const k = luma(color) || 1; return each(c, (v, i) => v + (hold((y * color[i]) / k) - v) * by); };
const grey = (c: Rgb, mix: Rgb = [0.2126, 0.7152, 0.0722]): Rgb => { const y = c[0] * mix[0] + c[1] * mix[1] + c[2] * mix[2]; return [y, y, y]; };

/** The groups of the looks, in the order they are shown. */
export const LUT_GROUPS = ['Cinematic', 'Film', 'Warm', 'Cool', 'Vintage', 'Moody', 'Black and white', 'Tints', 'Log to Rec.709', 'Technical'] as const;
export type LutGroup = (typeof LUT_GROUPS)[number];

const LOOKS: [id: string, name: string, group: LutGroup, make: (c: Rgb) => Rgb][] = [
  ['teal', 'Teal and orange', 'Cinematic', (c) => split(vivid(punch(c, 0.35), 1.12), [-0.07, 0.015, 0.06], [0.07, 0.015, -0.07])],
  ['blockbuster', 'Blockbuster', 'Cinematic', (c) => split(vivid(punch(c, 0.5), 1.05), [-0.05, 0.02, 0.07], [0.05, 0.02, -0.04])],
  ['nightcity', 'Night city', 'Cinematic', (c) => split(vivid(punch(c, 0.3), 1.15), [-0.04, 0.03, 0.08], [0.06, -0.02, 0.05])],
  ['desert', 'Desert', 'Cinematic', (c) => warm(vivid(punch(c, 0.3), 0.95), 0.06)],
  ['clean', 'Clean contrast', 'Cinematic', (c) => vivid(punch(c, 0.45), 1.08)],
  ['warmfilm', 'Warm film', 'Film', (c) => paper(split(punch(c, 0.3), [0.02, 0, -0.015], [0.05, 0.02, -0.05]), 0.03, 0.97)],
  ['coolfilm', 'Cool film', 'Film', (c) => paper(vivid(split(punch(c, 0.25), [-0.02, 0.01, 0.04], [-0.03, 0.005, 0.03]), 0.88), 0.03, 0.98)],
  ['portrait', 'Portrait film', 'Film', (c) => paper(warm(vivid(punch(c, 0.15), 0.9), 0.025), 0.02, 0.98)],
  ['slide', 'Slide film', 'Film', (c) => vivid(punch(c, 0.55), 1.3)],
  ['cross', 'Cross process', 'Film', (c) => split(vivid(punch(c, 0.4), 1.15), [0, 0.04, 0.08], [0.06, 0.05, -0.1])],
  ['golden', 'Golden hour', 'Warm', (c) => split(vivid(punch(c, 0.15), 1.1), [0.03, 0.005, -0.03], [0.09, 0.035, -0.1])],
  ['sunset', 'Sunset', 'Warm', (c) => split(vivid(c, 1.15), [0.04, -0.01, 0.02], [0.1, 0.03, -0.08])],
  ['amber', 'Amber', 'Warm', (c) => warm(punch(c, 0.2), 0.08)],
  ['peach', 'Peach skin', 'Warm', (c) => gamma(split(vivid(c, 0.95), [0.02, 0.01, 0], [0.04, 0.02, -0.01]), 0.92)],
  ['moon', 'Moonlight', 'Cool', (c) => split(vivid(each(punch(c, 0.3), (v) => v * 0.78), 0.5), [-0.03, 0, 0.07], [-0.07, -0.01, 0.1])],
  ['ice', 'Ice', 'Cool', (c) => gamma(warm(vivid(c, 0.8), -0.07), 0.9)],
  ['winter', 'Winter', 'Cool', (c) => paper(warm(vivid(punch(c, 0.2), 0.7), -0.05), 0.04, 1)],
  ['ocean', 'Ocean', 'Cool', (c) => split(vivid(c, 1.1), [-0.04, 0.02, 0.06], [-0.02, 0.03, 0.04])],
  ['faded', 'Faded print', 'Vintage', (c) => paper(vivid(split(c, [0.01, 0.01, 0.03], [0.03, 0.015, -0.02]), 0.72), 0.1, 0.93)],
  ['bleach', 'Bleached', 'Vintage', (c) => { const y = luma(c); return punch(vivid(each(c, (v) => v * 0.55 + (y < 0.5 ? 2 * v * y : 1 - 2 * (1 - v) * (1 - y)) * 0.45), 0.55), 0.4); }],
  ['sepia', 'Sepia', 'Vintage', (c) => paper(tint(c, [1, 0.82, 0.6], 0.85), 0.05, 0.95)],
  ['seventies', 'Seventies', 'Vintage', (c) => paper(split(vivid(c, 0.85), [0.02, 0.03, -0.02], [0.07, 0.03, -0.08]), 0.08, 0.94)],
  ['instant', 'Instant photo', 'Vintage', (c) => paper(split(vivid(gamma(c, 0.9), 0.8), [0, 0.03, 0.05], [0.05, 0.02, -0.04]), 0.09, 0.96)],
  ['forest', 'Dark forest', 'Moody', (c) => crush(split(vivid(c, 0.75), [-0.02, 0.03, 0.01], [0.01, 0.02, -0.02]), 0.06)],
  ['muted', 'Muted', 'Moody', (c) => paper(vivid(punch(c, 0.2), 0.55), 0.05, 0.92)],
  ['steel', 'Cold steel', 'Moody', (c) => crush(warm(vivid(punch(c, 0.35), 0.45), -0.04), 0.04)],
  ['shadow', 'Deep shadows', 'Moody', (c) => gamma(crush(vivid(c, 0.9), 0.08), 1.2)],
  ['silver', 'Silver', 'Black and white', (c) => { const y = 0.36 * c[0] + 0.52 * c[1] + 0.12 * c[2]; return punch([y, y, y], 0.6); }],
  ['hardbw', 'Hard black and white', 'Black and white', (c) => crush(punch(grey(c), 0.9), 0.05)],
  ['softbw', 'Soft black and white', 'Black and white', (c) => paper(grey(c), 0.06, 0.95)],
  ['redbw', 'Red filter', 'Black and white', (c) => punch(grey(c, [0.7, 0.3, 0]), 0.5)],
  ['white', 'White', 'Tints', (c) => paper(gamma(vivid(c, 0.75), 0.8), 0.08, 1)],
  ['blue', 'Blue', 'Tints', (c) => tint(c, [0.45, 0.7, 1], 0.5)],
  ['green', 'Green', 'Tints', (c) => tint(c, [0.55, 1, 0.55], 0.45)],
  ['red', 'Red', 'Tints', (c) => tint(c, [1, 0.45, 0.4], 0.45)],
  ['pink', 'Pink', 'Tints', (c) => tint(c, [1, 0.6, 0.8], 0.45)],
  ['purple', 'Purple', 'Tints', (c) => tint(c, [0.75, 0.5, 1], 0.45)],
  ['yellow', 'Yellow', 'Tints', (c) => tint(c, [1, 0.92, 0.5], 0.45)],
  ...SPACES.filter((s) => s.group === 'Log').map((s): (typeof LOOKS)[number] => [`log-${s.id}`, s.name, 'Log to Rec.709', (c) => toDisplay(s, c)]),
  ...SPACES.filter((s) => s.group === 'Screen').map((s): (typeof LOOKS)[number] => [`from-${s.id}`, `${s.name.split(',')[0]} to Rec.709`, 'Technical', (c) => toDisplay(s, c, 0)]),
  ['tovideo', 'Full to video range', 'Technical', (c) => each(c, (v) => (16 + v * 219) / 255)],
  ['tofull', 'Video to full range', 'Technical', (c) => each(c, (v) => hold((v * 255 - 16) / 219))],
  ['flat', 'Soft highlights', 'Technical', (c) => each(c, (v) => (v < 0.6 ? v : 0.6 + 0.35 * (1 - (1 - (v - 0.6) / 0.4) ** 1.143)))],
  ['tealtint', 'Teal', 'Tints', (c) => tint(c, [0.4, 0.9, 0.85], 0.45)],
];
const READY = 'look:';
export const isReady = (id: string) => id.startsWith(READY);
export const READY_LOOKS = LOOKS.map(([id, name, group]) => ({ id: READY + id, name, group, kind: (group === 'Log to Rec.709' ? 'log' : group === 'Technical' ? 'technical' : 'creative') as LutKind }));

/** The looks of the plugins for this workspace, by the name of the plugin. */
export const plugLooks = () => offered('looks').map((l) => ({ id: l.id, name: l.name, group: l.pluginName, kind: l.kind as LutKind }));

/** Undefined when there is none with this name. */
export function readyLook(id: string, size = 33): Lut | undefined {
  const found = LOOKS.find(([own]) => READY + own === id);
  if (!found) return plugged.looks.get(id)?.lut;
  const values: number[] = [];
  const at = (i: number) => i / (size - 1);
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) values.push(...found[3]([at(r), at(g), at(b)]));
  return { id, name: found[1], cube: true, size, data: table(values), low: [0, 0, 0], high: [1, 1, 1] };
}

/* ---------- Own looks ---------- */

/** The table of a look as the text of a .cube file, which other programs can read. */
export function cubeText(l: Lut): string {
  const f = (v: number) => v.toFixed(6);
  const lines = [`TITLE "${l.name.replace(/"/g, "'")}"`, `${l.cube ? 'LUT_3D_SIZE' : 'LUT_1D_SIZE'} ${l.size}`];
  if (l.low.some((v) => v !== 0) || l.high.some((v) => v !== 1)) lines.push(`DOMAIN_MIN ${l.low.join(' ')}`, `DOMAIN_MAX ${l.high.join(' ')}`);
  for (let i = 0; i < l.data.length; i += 4) lines.push(`${f(l.data[i])} ${f(l.data[i + 1])} ${f(l.data[i + 2])}`);
  return `${lines.join('\n')}\n`;
}

/** The size of the cube that an own look is made with. */
export const OWN_SIZE = 33;
/** A picture with every color of a cube: the slices for blue side by side. Red goes right, green goes down. */
export function cubePicture(size = OWN_SIZE): Float32Array {
  const out = new Float32Array(size ** 3 * 4);
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const i = (g * size * size + b * size + r) * 4;
    out.set([r / (size - 1), g / (size - 1), b / (size - 1), 1], i);
  }
  return out;
}
/** A look from that picture after it was changed. */
export function lutFromPicture(pixels: Float32Array, name: string, size = OWN_SIZE): Lut {
  const data = new Float32Array(size ** 3 * 4);
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const from = (g * size * size + b * size + r) * 4;
    const to = ((b * size + g) * size + r) * 4;
    data[to] = pixels[from]; data[to + 1] = pixels[from + 1]; data[to + 2] = pixels[from + 2]; data[to + 3] = 1;
  }
  return { id: newId(), name, cube: true, size, data, low: [0, 0, 0], high: [1, 1, 1] };
}
