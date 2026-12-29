// The equalizer with points: its bands, ready-made ones, and how it changes each frequency. The formulas are those of Web Audio, so the drawn curve is what is heard.
import type { Eq } from './project.ts';

export type BandKind = 'bell' | 'low' | 'high' | 'lowcut' | 'highcut' | 'notch';
/** One point. `off` keeps it without using it. */
export interface Band { kind: BandKind; hz: number; db: number; q: number; off?: boolean }
export const BAND_KINDS = [['bell', 'Bell'], ['low', 'Low shelf'], ['high', 'High shelf'], ['lowcut', 'Cut below'], ['highcut', 'Cut above'], ['notch', 'Notch']] as const satisfies readonly (readonly [BandKind, string])[];
export const FILTER: Record<BandKind, 'peaking' | 'lowshelf' | 'highshelf' | 'highpass' | 'lowpass' | 'notch'> = { bell: 'peaking', low: 'lowshelf', high: 'highshelf', lowcut: 'highpass', highcut: 'lowpass', notch: 'notch' };
export const MOST_BANDS = 10;
export const BAND_DB = 18;
/** Only these are made louder or quieter. The others take something away. */
export const hasDb = (kind: BandKind) => kind === 'bell' || kind === 'low' || kind === 'high';
export const hasQ = (kind: BandKind) => kind !== 'low' && kind !== 'high';
/** A cut counts its Q in decibel in Web Audio. */
export const filterQ = (b: Band) => (b.kind === 'lowcut' || b.kind === 'highcut' ? 20 * Math.log10(b.q) : b.q);

/** The three sliders are filters too. */
export const SLIDERS = [['low', 'low', 160], ['mid', 'bell', 1200], ['high', 'high', 5000]] as const;

/** How much louder one point makes this frequency, in decibel. */
export function bandAt(b: Band, hz: number, rate = 48000): number {
  if (b.off || (hasDb(b.kind) && !b.db)) return 0;
  const w0 = (2 * Math.PI * Math.min(b.hz, rate / 2)) / rate;
  const [cos, sin] = [Math.cos(w0), Math.sin(w0)];
  const A = 10 ** (b.db / 40);
  const alpha = hasQ(b.kind) ? sin / (2 * b.q) : (sin / 2) * Math.SQRT2;
  const r = 2 * Math.sqrt(A) * alpha;
  const [n, d] = ({
    bell: () => [[1 + alpha * A, -2 * cos, 1 - alpha * A], [1 + alpha / A, -2 * cos, 1 - alpha / A]],
    notch: () => [[1, -2 * cos, 1], [1 + alpha, -2 * cos, 1 - alpha]],
    lowcut: () => [[(1 + cos) / 2, -(1 + cos), (1 + cos) / 2], [1 + alpha, -2 * cos, 1 - alpha]],
    highcut: () => [[(1 - cos) / 2, 1 - cos, (1 - cos) / 2], [1 + alpha, -2 * cos, 1 - alpha]],
    low: () => [[A * (A + 1 - (A - 1) * cos + r), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - r)], [A + 1 + (A - 1) * cos + r, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - r]],
    high: () => [[A * (A + 1 + (A - 1) * cos + r), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - r)], [A + 1 - (A - 1) * cos + r, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - r]],
  } satisfies Record<BandKind, () => number[][]>)[b.kind]();
  const w = (2 * Math.PI * hz) / rate;
  const size = ([a, b1, c]: number[]) => (a + b1 * Math.cos(w) + c * Math.cos(2 * w)) ** 2 + (b1 * Math.sin(w) + c * Math.sin(2 * w)) ** 2;
  return 10 * Math.log10((size(n) + 1e-15) / size(d));
}
/** Sliders and points together. */
export const eqAt = (eq: Eq | undefined, hz: number): number => !eq ? 0
  : SLIDERS.reduce((sum, [key, kind, at]) => sum + bandAt({ kind, hz: at, db: eq[key], q: 0.8 }, hz), 0) + (eq.bands ?? []).reduce((sum, b) => sum + bandAt(b, hz), 0);

/* ---------- The picture of it: 20 Hz to 20 kHz, each octave as wide as the others ---------- */

const [LOW, HIGH] = [20, 20000];
const keep = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const hzAt = (x: number) => LOW * (HIGH / LOW) ** keep(x, 0, 1);
export const placeOfHz = (hz: number) => Math.log(hz / LOW) / Math.log(HIGH / LOW);
export const dbAt = (y: number) => (keep(y, 0, 1) - 0.5) * 2 * BAND_DB;
export const placeOfDb = (db: number) => keep(0.5 + db / (2 * BAND_DB), 0, 1);

export const cleanBand = (b: Band): Band => ({ ...b, hz: Math.round(keep(b.hz, LOW, HIGH)), db: Math.round(keep(b.db, -BAND_DB, BAND_DB) * 10) / 10, q: Math.round(keep(b.q, 0.1, 20) * 100) / 100 });

const bell = (hz: number, db: number, q = 1): Band => ({ kind: 'bell', hz, db, q });
const low = (hz: number, db: number): Band => ({ kind: 'low', hz, db, q: 0.7 });
const high = (hz: number, db: number): Band => ({ kind: 'high', hz, db, q: 0.7 });
const cut = (hz: number): Band => ({ kind: 'lowcut', hz, db: 0, q: 0.7 });
export const BAND_PRESETS: { name: string; bands: Band[] }[] = [
  { name: 'Voice', bands: [cut(80), bell(300, -3), bell(3500, 3), high(10000, 2)] },
  { name: 'Podcast', bands: [cut(70), low(140, 2), bell(400, -3, 1.2), bell(4000, 2.5), high(12000, 1.5)] },
  { name: 'Music', bands: [low(90, 2.5), bell(450, -1.5), high(9000, 2.5)] },
  { name: 'Bass boost', bands: [cut(28), low(110, 7), bell(300, -1.5)] },
  { name: 'Treble boost', bands: [high(6000, 6)] },
  { name: 'Warm voice', bands: [cut(70), bell(200, 3, 0.8), bell(3000, -1), high(8000, -2.5)] },
  { name: 'Bright voice', bands: [cut(100), bell(250, -3), bell(5000, 3, 0.8), high(10000, 4)] },
  { name: 'Flat', bands: [] },
  { name: '5 bands', bands: [60, 230, 910, 3600, 14000].map((hz) => bell(hz, 0, 0.7)) },
  { name: '10 bands', bands: [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map((hz) => bell(hz, 0, 1.4)) },
];
