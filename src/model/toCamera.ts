/** LUTs of this app for CreatorCam. The phone reads them in ComputerLooks of Handoff.kt. */
import type { Lut } from './lut.ts';

export interface CamLut { name: string; size: number; low: number[]; high: number[]; /** Red, green and blue of each color in base64. Red changes fastest. */ rgb: string }

const SIZE = 33;

/** One curve for each color becomes a cube too, because the phone knows only cubes. */
export function forCamera(lut: Lut): CamLut {
  const size = lut.cube ? lut.size : SIZE;
  const rgb = new Uint8Array(size ** 3 * 3);
  const on = (v: number, c: number) => {
    const at = (v / (size - 1)) * (lut.size - 1);
    const from = Math.min(lut.size - 2, Math.floor(at));
    return lut.data[from * 4 + c] + (lut.data[from * 4 + 4 + c] - lut.data[from * 4 + c]) * (at - from);
  };
  let n = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++, n++) {
    for (let c = 0; c < 3; c++) rgb[n * 3 + c] = Math.round(Math.max(0, Math.min(1, lut.cube ? lut.data[n * 4 + c] : on([r, g, b][c], c))) * 255);
  }
  let text = '';
  for (let i = 0; i < rgb.length; i += 0x8000) text += String.fromCharCode(...rgb.subarray(i, i + 0x8000));
  return { name: lut.name, size, low: [...lut.low], high: [...lut.high], rgb: btoa(text) };
}

/** What the phone may ask for: the list of the LUTs, or one of them. Null for anything else. */
export function answerCamera(what: string, luts: Lut[]): unknown {
  if (what === 'luts') return luts.map((l) => ({ id: l.id, name: l.name }));
  const lut = what.startsWith('lut:') ? luts.find((l) => l.id === what.slice(4)) : undefined;
  return lut ? forCamera(lut) : null;
}
