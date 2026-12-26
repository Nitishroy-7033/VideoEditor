/** Looks as a table of colors: .cube files, and some that are made by a formula. */
import { newId } from './project.ts';

export interface Lut {
  id: string;
  name: string;
  /** Without it: one curve for each color, `size` values long. */
  cube: boolean;
  size: number;
  /** Red, green, blue and 255 for each color. Red changes fastest. */
  data: Uint8Array;
  /** The input that belongs to the first and to the last value. */
  low: [number, number, number];
  high: [number, number, number];
  /** Taken out of the library, but a project may still need it. */
  removed?: boolean;
}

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
  return { id: newId(), name: title || name.replace(/\.cube$/i, ''), cube, size, data: bytes(values), low: low as Lut['low'], high: high as Lut['high'] };
}

function bytes(values: number[]): Uint8Array {
  const out = new Uint8Array((values.length / 3) * 4).fill(255);
  values.forEach((v, i) => { out[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(Math.max(0, Math.min(1, v)) * 255); });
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

const LOOKS: [id: string, name: string, make: (c: Rgb) => Rgb][] = [
  ['teal', 'Teal and orange', (c) => split(vivid(punch(c, 0.35), 1.12), [-0.07, 0.015, 0.06], [0.07, 0.015, -0.07])],
  ['warmfilm', 'Warm film', (c) => paper(split(punch(c, 0.3), [0.02, 0, -0.015], [0.05, 0.02, -0.05]), 0.03, 0.97)],
  ['coolfilm', 'Cool film', (c) => paper(vivid(split(punch(c, 0.25), [-0.02, 0.01, 0.04], [-0.03, 0.005, 0.03]), 0.88), 0.03, 0.98)],
  ['faded', 'Faded print', (c) => paper(vivid(split(c, [0.01, 0.01, 0.03], [0.03, 0.015, -0.02]), 0.72), 0.1, 0.93)],
  ['bleach', 'Bleached', (c) => { const y = luma(c); return punch(vivid(each(c, (v) => v * 0.55 + (y < 0.5 ? 2 * v * y : 1 - 2 * (1 - v) * (1 - y)) * 0.45), 0.55), 0.4); }],
  ['golden', 'Golden hour', (c) => split(vivid(punch(c, 0.15), 1.1), [0.03, 0.005, -0.03], [0.09, 0.035, -0.1])],
  ['moon', 'Moonlight', (c) => split(vivid(each(punch(c, 0.3), (v) => v * 0.78), 0.5), [-0.03, 0, 0.07], [-0.07, -0.01, 0.1])],
  ['silver', 'Silver', (c) => { const y = 0.36 * c[0] + 0.52 * c[1] + 0.12 * c[2]; return punch([y, y, y], 0.6); }],
];
const READY = 'look:';
export const isReady = (id: string) => id.startsWith(READY);
export const READY_LOOKS = LOOKS.map(([id, name]) => ({ id: READY + id, name }));

/** Undefined when there is none with this name. */
export function readyLook(id: string, size = 33): Lut | undefined {
  const found = LOOKS.find(([own]) => READY + own === id);
  if (!found) return undefined;
  const values: number[] = [];
  const at = (i: number) => i / (size - 1);
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) values.push(...found[2]([at(r), at(g), at(b)]));
  return { id, name: found[1], cube: true, size, data: bytes(values), low: [0, 0, 0], high: [1, 1, 1] };
}
