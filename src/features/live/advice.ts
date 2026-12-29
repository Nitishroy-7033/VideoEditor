/** Which settings a live stream gets, in words that need no knowledge. Recording has its own settings, in src/features/record/quality.ts. */
import { LIMIT, type Kind } from './platforms.ts';

export const LIVE_QUALITIES = [
  ['easy', 'Easy', 'For slow internet. 720p'],
  ['good', 'Good', 'Sharp, for nearly everything. 1080p'],
  ['smooth', 'Smooth', 'For games and fast movement. 1080p with 60 frames'],
] as const;
export type LiveQuality = (typeof LIVE_QUALITIES)[number][0];
/** The shorter side, the frames a second, and megabits a second for each platform. */
export const LOOKS: Record<LiveQuality, { size: 720 | 1080; fps: 30 | 60; mbit: number }> = {
  easy: { size: 720, fps: 30, mbit: 3 }, good: { size: 1080, fps: 30, mbit: 5 }, smooth: { size: 1080, fps: 60, mbit: 6 },
};
export const SOUND_MBIT = 0.16;
/** The internet is never quite even, so there has to be more than is sent. */
const ROOM = 1.5;
export const LEAST_MBIT = 1;
export const MOST_MBIT = 12;

export interface LiveSettings {
  quality: LiveQuality;
  /** Megabits a second, when the user wants another number than the quality has. */
  mbit?: number;
  shape: 'wide' | 'tall';
  /** A recording of the stream: asked before each stream, always or never. It has every source on its own layer, and the finished picture. */
  keep: 'ask' | 'always' | 'never';
  /** What was answered the last time, for the key that starts the stream. */
  last: boolean;
  /** The quality was chosen by hand, so the check does not change it. */
  chosen: boolean;
}
export const LIVE_NORMAL: LiveSettings = { quality: 'good', shape: 'wide', keep: 'ask', last: false, chosen: false };

/** Makes stored settings safe to use. */
export function cleanLive(raw: unknown): LiveSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof LiveSettings, unknown>>;
  return {
    quality: LIVE_QUALITIES.find(([id]) => id === r.quality)?.[0] ?? LIVE_NORMAL.quality,
    ...(typeof r.mbit === 'number' && r.mbit >= LEAST_MBIT && r.mbit <= MOST_MBIT && { mbit: r.mbit }),
    shape: r.shape === 'tall' ? 'tall' : 'wide', keep: r.keep === 'always' || r.keep === 'never' ? r.keep : 'ask', last: r.last === true, chosen: r.chosen === true,
  };
}

/** What is known of this computer. `upload`: megabits a second. `speed`: pictures of 1080p that it encodes in a second. */
export interface Checked { upload: number | null; speed: number | null }
export function cleanChecked(raw: unknown): Checked | null {
  const r = raw as Partial<Checked> | null;
  const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);
  return r && typeof r === 'object' && (n(r.upload) || n(r.speed)) ? { upload: n(r.upload), speed: n(r.speed) } : null;
}

/** What is sent to each platform, after the limit of the strictest one. */
export const mbitFor = (s: Pick<LiveSettings, 'quality' | 'mbit'>, kinds: readonly Kind[]) => Math.min(s.mbit ?? LOOKS[s.quality].mbit, ...kinds.map((k) => LIMIT[k]));
/** The upload that is needed, with some room. */
export const uploadFor = (mbit: number, count: number) => (mbit + SOUND_MBIT) * Math.max(1, count) * ROOM;

const EASIER: Record<LiveQuality, LiveQuality> = { smooth: 'good', good: 'easy', easy: 'easy' };
/** Pictures a second that the computer has to manage at 1080p, with some room for the rest of its work. */
const SPEED: Record<LiveQuality, number> = { easy: 0, good: 36, smooth: 80 };
const canDo = (q: LiveQuality, c: Checked | null) => c?.speed == null || c.speed >= SPEED[q];
const canSend = (q: LiveQuality, c: Checked | null, kinds: readonly Kind[]) => c?.upload == null || c.upload >= uploadFor(mbitFor({ quality: q }, kinds), kinds.length);
const round = (n: number) => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n));

/** The best quality from `wish` on down that fits. */
export function fitting(wish: LiveQuality, c: Checked | null, kinds: readonly Kind[]): LiveQuality {
  let q = wish;
  while (q !== 'easy' && !(canDo(q, c) && canSend(q, c, kinds))) q = EASIER[q];
  return q;
}
/** What the app advises, and why. */
export function advise(c: Checked | null, kinds: readonly Kind[]): { quality: LiveQuality; why: string; enough: boolean } {
  // Without a check nothing more than the normal one is advised.
  const quality = c?.speed != null && c.upload != null ? fitting('smooth', c, kinds) : fitting('good', c, kinds);
  const enough = canSend(quality, c, kinds);
  if (c?.upload == null) return { quality, enough, why: c ? 'The internet could not be measured. This works for most people.' : 'This works for most people. Check your internet to be sure.' };
  const need = uploadFor(mbitFor({ quality }, kinds), kinds.length);
  const has = `Your internet sends ${round(c.upload)} Mbit/s, and ${kinds.length > 1 ? `${kinds.length} platforms need` : 'this needs'} about ${round(need)}.`;
  if (!enough) return { quality, enough, why: `${has} That is not enough${kinds.length > 1 ? '. Use fewer platforms' : ', so the picture may stop at times'}.` };
  if (quality !== 'smooth' && !canDo('smooth', c) && canSend('smooth', c, kinds)) return { quality, enough, why: `${has} More frames would be too much for this computer.` };
  return { quality, enough, why: has };
}

/** The part of the recording settings that live can use, and back. */
export interface RecordLike { quality: 'standard' | 'high' | 'best' | 'custom'; fps: 30 | 60 }
export function fromRecording(r: RecordLike, c: Checked | null, kinds: readonly Kind[]): { quality: LiveQuality; lowered: boolean } {
  const wish: LiveQuality = r.fps === 60 ? 'smooth' : r.quality === 'standard' ? 'easy' : 'good';
  const quality = fitting(wish, c, kinds);
  return { quality, lowered: quality !== wish };
}
export const toRecording = (q: LiveQuality): RecordLike => ({ quality: q === 'easy' ? 'standard' : 'high', fps: LOOKS[q].fps });

/* ---------- While it is live ---------- */

export interface Flow { bits: number; /** Seconds without trouble. */ calm: number }
const LEAST_PART = 0.25;
/** Once a second: less when the internet does not keep up, and slowly more again. `waiting`: seconds of the stream that are not sent yet. */
export function flow(f: Flow, waiting: number, target: number): Flow {
  if (waiting > 1.2) return f.calm < -3 || f.calm >= 0 ? { bits: Math.max(target * LEAST_PART, Math.round(f.bits * 0.7)), calm: -1 } : { ...f, calm: f.calm - 1 };
  if (waiting > 0.4) return { ...f, calm: 0 };
  const calm = Math.max(0, f.calm) + 1;
  return f.bits < target && calm >= 20 ? { bits: Math.min(target, Math.round(f.bits * 1.2)), calm: 0 } : { ...f, calm };
}
