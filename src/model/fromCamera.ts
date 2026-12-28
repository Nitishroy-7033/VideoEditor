/** Turns a Studio project of CreatorCam into a project of this app. Plain functions only. See docs/phone-link-plan.md. */
import { newId, newItem, newTrack, MAX_STILL, type Item, type Project, type TextStyle, type Track } from './project.ts';
import type { Lut } from './lut.ts';

/* ---------- What the phone sends ---------- */

type Matrix = number[]; // rows R, G, B, A of a 4x5 matrix, the last column is an offset from 0 to 255
export interface CamAdjust { brightness: number; contrast: number; saturation: number; warmth: number; tint?: number; fade?: number; red?: number; green?: number; blue?: number }
export interface CamClip {
  id: string; uri: string; kind: 'video' | 'photo'; source: number; start: number; end: number; speed: number; volume: number; fill: boolean;
  look: string; lookAmount: number; adjust: CamAdjust; transition: { kind: string; seconds: number } | null;
}
export interface CamLayer extends CamClip { at: number; layer: number; x: number; y: number; scale: number; turn: number }
export interface CamText { id: string; text: string; at: number; length: number; x: number; y: number; scale: number; turn: number; font: string; color: string; back: string | null; align: 'left' | 'center' | 'right' }
export interface CamAudio { id: string; uri: string; kind: string; title: string; source: number; at: number; start: number; end: number; volume: number; fadeIn: number; fadeOut: number; speed?: number }
export interface CamProject { id: string; name: string; ratio: string; clips: CamClip[]; layers?: CamLayer[]; texts: CamText[]; audio: CamAudio[] }
export interface CamFile { uri: string; name: string; kind: 'video' | 'photo' | 'audio'; seconds: number; width: number; height: number }
/** `matrix`: a look made by a formula. `file`: the number of a table in `luts/`. */
export interface CamLook { name: string; matrix?: Matrix | null; file?: number }
export interface CamPackage {
  format: number; app: 'creatorcam'; project: CamProject; files: CamFile[]; looks: Record<string, CamLook>;
  /** The Adjust values of each clip and layer as a matrix, by its id. The phone makes it, so both apps cannot drift apart. */
  adjusts: Record<string, Matrix>;
  /** The text of the teleprompter. */
  script?: string;
}
export const CAMERA_FORMAT = 1;

export function readCamera(json: string): CamPackage {
  const p = JSON.parse(json) as CamPackage;
  if (p.app !== 'creatorcam' || !p.project || !Array.isArray(p.project.clips) || !Array.isArray(p.files)) throw new Error('This is not a project of CreatorCam');
  if (p.format > CAMERA_FORMAT) throw new Error('This project was made by a newer CreatorCam. Update OneClick to open it');
  return { ...p, looks: p.looks ?? {}, adjusts: p.adjusts ?? {} };
}

/* ---------- Looks ---------- */

const SIZE = 33;
/** A table of CreatorCam (Lut.kt): size, lowest and highest input, then red, green, blue. Everything big endian. */
export interface CamTable { size: number; low: number[]; high: number[]; at(i: number): number }
export function readTable(bytes: Uint8Array): CamTable {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = bytes.length >= 28 ? v.getInt32(0) : 0;
  if (size < 2 || size > 65 || bytes.length < 28 + size ** 3 * 12) throw new Error('A LUT of this project is damaged');
  const three = (at: number) => [0, 1, 2].map((c) => v.getFloat32(at + c * 4));
  return { size, low: three(4), high: three(16), at: (i) => v.getFloat32(28 + i * 4) };
}

function through(table: CamTable, rgb: number[]): number[] {
  const { size, low, high, at } = table;
  const p = rgb.map((c, i) => Math.max(0, Math.min(1, (c - low[i]) / (high[i] - low[i]))) * (size - 1));
  const from = p.map((x) => Math.min(size - 2, Math.floor(x)));
  const f = p.map((x, i) => x - from[i]);
  const out = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    const step = [k & 1, (k >> 1) & 1, (k >> 2) & 1];
    const w = step.reduce((s, on, i) => s * (on ? f[i] : 1 - f[i]), 1);
    const i = (((from[2] + step[2]) * size + from[1] + step[1]) * size + from[0] + step[0]) * 3;
    for (let c = 0; c < 3; c++) out[c] += w * at(i + c);
  }
  return out;
}

const apply = (m: Matrix, c: number[]) => [0, 1, 2].map((r) => m[r * 5] * c[0] + m[r * 5 + 1] * c[1] + m[r * 5 + 2] * c[2] + m[r * 5 + 4] / 255);

/** A look, a table, or the Adjust values as one LUT of this app. */
export function bakeLook(name: string, change: (rgb: number[]) => number[]): Lut {
  const data = new Uint8Array(SIZE ** 3 * 4).fill(255);
  let i = 0;
  for (let b = 0; b < SIZE; b++) for (let g = 0; g < SIZE; g++) for (let r = 0; r < SIZE; r++, i += 4) {
    change([r / (SIZE - 1), g / (SIZE - 1), b / (SIZE - 1)]).forEach((v, c) => { data[i + c] = Math.round(Math.max(0, Math.min(1, v)) * 255); });
  }
  return { id: newId(), name, cube: true, size: SIZE, data, low: [0, 0, 0], high: [1, 1, 1] };
}

/* ---------- The project ---------- */

const FONT: Record<string, string> = { serif: 'Georgia', monospace: 'Courier New', cursive: 'Comic Sans MS', 'sans-serif-condensed': 'Arial' };
const SHAPE: Record<string, number> = { '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1, '4:5': 4 / 5 };
const LETTER = 0.55; // width of a normal letter, in parts of its size

/** The phone breaks long lines by itself, this app does not. */
export function broken(text: string, ratio: string): string {
  const shape = SHAPE[ratio] ?? 16 / 9;
  const most = Math.max(6, Math.floor((0.9 * Math.max(1, shape)) / (0.08 * LETTER)));
  return text.split('\n').flatMap((line) => {
    const lines = [''];
    for (const word of line.split(' ')) {
      const last = lines[lines.length - 1];
      if (last && last.length + 1 + word.length > most) lines.push(word); else lines[lines.length - 1] = last ? `${last} ${word}` : word;
    }
    return lines;
  }).join('\n');
}

const lengthOfClip = (c: { start: number; end: number; speed?: number }) => (c.end - c.start) / (c.speed ?? 1);
const HOW: Record<string, string> = { white: 'flash', slide: 'left', zoom: 'zoom' };

/**
 * `ids`: the media id in this app for each address on the phone. `tables`: the tables of `luts/`, by their number.
 * A look with its Adjust values becomes one LUT, because then the picture is the same as on the phone.
 */
export function fromCamera(pack: CamPackage, ids: Map<string, string>, tables: CamTable[]): { project: Project; luts: Lut[] } {
  const cam = pack.project;
  const now = Date.now();
  const nameOf = new Map(pack.files.map((f) => [f.uri, f.name]));
  const tracks: Track[] = [];
  const add = (kind: Track['kind']) => { const t = newTrack(kind, tracks); tracks.push(t); return t.id; };
  const items: Item[] = [];
  const luts = new Map<string, Lut>();

  const gradeOf = (c: CamClip): Pick<Item, 'grade'> => {
    const look = pack.looks[c.look];
    const table = look?.file !== undefined ? tables[look.file] : undefined;
    const matrix = look?.matrix ?? undefined;
    const adjust = pack.adjusts[c.id];
    const seen = (table || matrix) && c.lookAmount > 0;
    if (!seen && !adjust) return {};
    const full = (rgb: number[]) => (table ? through(table, rgb) : matrix ? apply(matrix, rgb) : rgb);
    // Without Adjust values the strength stays a slider. With them it is part of the table.
    const key = adjust ? `${seen ? `${c.look}|${c.lookAmount}` : ''}|${adjust.join()}` : c.look;
    let lut = luts.get(key);
    if (!lut) {
      lut = adjust
        ? bakeLook(seen ? `${look.name} (adjusted)` : 'CreatorCam colors', (rgb) => { const to = seen ? full(rgb) : rgb; return apply(adjust, rgb.map((v, i) => v + (to[i] - v) * c.lookAmount)); })
        : bakeLook(look.name, full);
      luts.set(key, lut);
    }
    return { grade: { lut: { id: lut.id, amount: adjust ? 1 : c.lookAmount } } };
  };

  const picture = (c: CamClip, track: string, at: number, more: Partial<Item> = {}): Item => {
    const photo = c.kind === 'photo';
    return newItem({
      type: photo ? 'image' : 'video', name: nameOf.get(c.uri) ?? 'Clip', media: ids.get(c.uri), track, at,
      start: photo ? 0 : c.start, end: photo ? lengthOfClip(c) : c.end, source: photo ? MAX_STILL : c.source,
      speed: photo ? 1 : c.speed, volume: c.volume, fit: c.fill ? 'fill' : 'fit', ...gradeOf(c), ...more,
    });
  };

  // From the top layer to the lowest one.
  const rowsOf = <T extends { at: number }>(list: T[], end: (t: T) => number): T[][] => {
    const rows: T[][] = [];
    for (const t of [...list].sort((a, b) => a.at - b.at)) {
      const row = rows.find((r) => end(r[r.length - 1]) <= t.at + 1e-6);
      if (row) row.push(t); else rows.push([t]);
    }
    return rows;
  };

  const texts = cam.texts.filter((t) => t.text.trim());
  for (const row of rowsOf(texts, (t) => t.at + t.length).reverse()) {
    const track = add('text');
    for (const t of row) {
      const text: TextStyle = {
        content: broken(t.text, cam.ratio), font: FONT[t.font] ?? 'Segoe UI', size: 86.4, spacing: 0, height: 1.2, weight: 700, align: t.align, textCase: 'none',
        color: t.color, colorAlpha: 100, back: t.back, border: null, borderWidth: 4, shadow: '#000000', shadowAlpha: t.back ? 0 : 60,
      };
      items.push(newItem({ type: 'text', name: t.text.split('\n')[0].slice(0, 40), track, at: t.at, end: t.length, x: t.x, y: t.y, scale: t.scale, turn: t.turn, text }));
    }
  }
  const layers = cam.layers ?? [];
  for (const n of [...new Set(layers.map((l) => l.layer))].sort((a, b) => b - a)) {
    const track = add('video');
    for (const l of layers.filter((x) => x.layer === n)) items.push(picture(l, track, l.at, { x: l.x, y: l.y, scale: l.scale, turn: l.turn }));
  }
  const main = add('video');
  let at = 0;
  let before: Item | null = null;
  for (const c of cam.clips) {
    const item: Item = picture(c, main, at);
    const change = before && c.transition;
    if (change?.kind === 'black') {
      // The picture goes to black and comes back. A tIn here would mix the two clips, so the new one gets keyframes.
      const half = change.seconds / 2;
      before!.tOut = { kind: 'fade', seconds: Math.min(half, lengthOfClip(before!)) };
      const up = Math.min(half, lengthOfClip(c));
      item.auto = { opacity: [{ at: 0, value: 0, ease: 'linear' }, { at: up, value: 1, ease: 'linear' }] };
    } else if (change) item.tIn = { kind: HOW[change.kind] ?? 'fade', seconds: Math.min(change.seconds, lengthOfClip(c)) };
    items.push(item);
    before = item;
    at += lengthOfClip(c);
  }
  const total = at;

  for (const row of rowsOf(cam.audio.filter((a) => a.at < total - 0.05), (a) => a.at + lengthOfClip(a))) {
    const track = add('audio');
    for (const a of row) {
      const speed = a.speed ?? 1;
      // What would sound after the last picture is not in the video of the phone either.
      const end = Math.min(a.end, a.start + (total - a.at) * speed);
      items.push(newItem({ type: 'audio', name: a.title || nameOf.get(a.uri) || 'Sound', media: ids.get(a.uri), track, at: a.at, start: a.start, end, source: a.source, speed, volume: a.volume, fadeIn: a.fadeIn, fadeOut: end < a.end ? 0 : a.fadeOut }));
    }
  }
  if (!tracks.some((t) => t.kind === 'audio')) add('audio');

  return {
    project: { id: newId(), name: cam.name, created: now, changed: now, ratio: cam.ratio, background: { kind: 'color', color: '#000000' }, tracks, items, markers: [], chapters: [], ...(pack.script?.trim() ? { script: pack.script } : {}) },
    luts: [...luts.values()],
  };
}
