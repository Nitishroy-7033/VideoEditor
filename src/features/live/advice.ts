/** Which settings a live stream gets, in words that need no knowledge. Recording has its own settings, in src/features/record/quality.ts. */
import { limitOf, tallestOf, type Takes } from './platforms.ts';

export const LIVE_QUALITIES = [
  ['easy', 'Easy', 'For slow internet. 720p'],
  ['good', 'Good', 'Sharp, for nearly everything. 1080p'],
  ['smooth', 'Smooth', 'For games and fast movement. 1080p with 60 frames'],
  ['sharp', 'Sharp', 'For small text on a screen. 1080p with twice the megabits, needs fast internet'],
] as const;
export type LiveQuality = (typeof LIVE_QUALITIES)[number][0];
/** The shorter side, the frames a second, and megabits a second for each platform. */
export const LOOKS: Record<LiveQuality, { size: 720 | 1080; fps: 30 | 60; mbit: number }> = {
  easy: { size: 720, fps: 30, mbit: 3 }, good: { size: 1080, fps: 30, mbit: 5 }, smooth: { size: 1080, fps: 60, mbit: 6 }, sharp: { size: 1080, fps: 30, mbit: 10 },
};
/** Shorter sides that a stream can have. Larger than 1080 only where the platform takes it. */
export const LIVE_SIZES = [720, 1080, 1440, 2160] as const;
export type LiveSize = (typeof LIVE_SIZES)[number];
/** Megabits a second that a picture of this size needs, with 30 and with 60 frames. As the platforms advise it. */
const MBIT_OF: Record<LiveSize, [number, number]> = { 720: [3, 4.5], 1080: [5, 6], 1440: [10, 14], 2160: [20, 30] };
/** The same for a picture of any size: as the smallest of those sizes that is not smaller. */
export const mbitOf = (width: number, height: number, fps: 30 | 60, quality?: LiveQuality) => needFor(LIVE_SIZES.find((s) => s * s * 16 / 9 >= width * height * 0.99) ?? 2160, fps, quality);
/** Small text on a screen stays clear only with about twice as much. */
const needFor = (size: LiveSize, fps: 30 | 60, quality?: LiveQuality) => Math.min(MOST_MBIT, MBIT_OF[size][fps === 60 ? 1 : 0] * (quality === 'sharp' ? 2 : 1));
export const SOUND_MBIT = 0.16;
/** The internet is never quite even, so there has to be more than is sent. */
const ROOM = 1.5;
export const LEAST_MBIT = 1;
export const MOST_MBIT = 51;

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
  /** Another size or other frames than the quality has. */
  size?: LiveSize;
  fps?: 30 | 60;
  /** Seconds between two whole pictures. Most platforms ask for 2. */
  whole: 1 | 2 | 3 | 4;
  /** "processor": the graphics card is left alone. */
  encoder: 'auto' | 'processor';
  /** "fast": less delay and less work. "quality": a little sharper for the same megabits. */
  speed: 'fast' | 'quality';
  /** Seconds that the viewers see it later, so nobody can use what is on the screen at once, as in a game. */
  delay: (typeof DELAYS)[number];
  /** Seconds of "Starting soon" with a countdown before the real start. 0: none. */
  countdown: (typeof COUNTDOWNS)[number];
  /** The scene shown during the countdown, and the one after it. Without them the scene that is shown stays. */
  countFrom?: string;
  countTo?: string;
  /** The scene that the Pause button shows. */
  breakScene?: string;
  /** The microphones are muted during a pause. */
  breakMute: boolean;
}
export const DELAYS = [0, 5, 10, 20, 30, 60] as const;
export const COUNTDOWNS = [0, 30, 60, 120, 180, 300, 600] as const;
export const LIVE_NORMAL: LiveSettings = { quality: 'good', shape: 'wide', keep: 'ask', last: false, chosen: false, whole: 2, encoder: 'auto', speed: 'fast', delay: 0, countdown: 0, breakMute: true };

/** Makes stored settings safe to use. */
export function cleanLive(raw: unknown): LiveSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof LiveSettings, unknown>>;
  return {
    quality: LIVE_QUALITIES.find(([id]) => id === r.quality)?.[0] ?? LIVE_NORMAL.quality,
    ...(typeof r.mbit === 'number' && r.mbit >= LEAST_MBIT && r.mbit <= MOST_MBIT && { mbit: r.mbit }),
    shape: r.shape === 'tall' ? 'tall' : 'wide', keep: r.keep === 'always' || r.keep === 'never' ? r.keep : 'ask', last: r.last === true, chosen: r.chosen === true,
    ...(LIVE_SIZES.includes(r.size as LiveSize) && { size: r.size as LiveSize }),
    ...((r.fps === 30 || r.fps === 60) && { fps: r.fps }),
    whole: r.whole === 1 || r.whole === 3 || r.whole === 4 ? r.whole : 2,
    encoder: r.encoder === 'processor' ? 'processor' : 'auto',
    speed: r.speed === 'quality' ? 'quality' : 'fast',
    delay: DELAYS.find((d) => d === r.delay) ?? 0,
    countdown: COUNTDOWNS.find((c) => c === r.countdown) ?? 0,
    ...(typeof r.countFrom === 'string' && { countFrom: r.countFrom.slice(0, 100) }),
    ...(typeof r.countTo === 'string' && { countTo: r.countTo.slice(0, 100) }),
    ...(typeof r.breakScene === 'string' && { breakScene: r.breakScene.slice(0, 100) }),
    breakMute: r.breakMute !== false,
  };
}

/** What is known of this computer. `upload`: megabits a second. `speed`: pictures of 1080p that it encodes in a second. */
export interface Checked { upload: number | null; speed: number | null }
export function cleanChecked(raw: unknown): Checked | null {
  const r = raw as Partial<Checked> | null;
  const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);
  return r && typeof r === 'object' && (n(r.upload) || n(r.speed)) ? { upload: n(r.upload), speed: n(r.speed) } : null;
}

/** The size and frames that are sent: those of the quality, or those chosen, but never larger than the strictest platform takes. */
export function liveLook(s: Pick<LiveSettings, 'quality' | 'size' | 'fps'>, kinds: readonly Takes[]): { size: LiveSize; fps: 30 | 60 } {
  const wish = s.size ?? LOOKS[s.quality].size;
  return { size: LIVE_SIZES.filter((x) => x <= Math.min(wish, ...kinds.map((k) => tallestOf(k)))).at(-1) ?? 720, fps: s.fps ?? LOOKS[s.quality].fps };
}
/** What is sent to each platform, after the limit of the strictest one. Without a number of its own: what the size and frames need. */
export function mbitFor(s: Pick<LiveSettings, 'quality' | 'mbit' | 'size' | 'fps'>, kinds: readonly Takes[]): number {
  const look = liveLook(s, kinds);
  return Math.min(s.mbit ?? needFor(look.size, look.fps, s.quality), ...kinds.map((k) => limitOf(k)));
}
/** The upload that is needed, with some room. */
export const uploadFor = (mbit: number, count: number) => (mbit + SOUND_MBIT) * Math.max(1, count) * ROOM;

const EASIER: Record<LiveQuality, LiveQuality> = { sharp: 'good', smooth: 'good', good: 'easy', easy: 'easy' };
/** Pictures a second that the computer has to manage at 1080p, with some room for the rest of its work. */
const SPEED: Record<LiveQuality, number> = { easy: 0, good: 36, smooth: 80, sharp: 36 };
const canDo = (q: LiveQuality, c: Checked | null) => c?.speed == null || c.speed >= SPEED[q];
const canSend = (q: LiveQuality, c: Checked | null, kinds: readonly Takes[]) => c?.upload == null || c.upload >= uploadFor(mbitFor({ quality: q }, kinds), kinds.length);
const round = (n: number) => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n));

/** The best quality from `wish` on down that fits. */
export function fitting(wish: LiveQuality, c: Checked | null, kinds: readonly Takes[]): LiveQuality {
  let q = wish;
  while (q !== 'easy' && !(canDo(q, c) && canSend(q, c, kinds))) q = EASIER[q];
  return q;
}
/** What the app advises, and why. */
export function advise(c: Checked | null, kinds: readonly Takes[]): { quality: LiveQuality; why: string; enough: boolean } {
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
export interface RecordLike { quality: 'standard' | 'high' | 'best' | 'custom'; fps: 24 | 30 | 50 | 60 }
export function fromRecording(r: RecordLike, c: Checked | null, kinds: readonly Takes[]): { quality: LiveQuality; lowered: boolean } {
  const wish: LiveQuality = r.fps >= 50 ? 'smooth' : r.quality === 'standard' ? 'easy' : r.quality === 'best' ? 'sharp' : 'good';
  const quality = fitting(wish, c, kinds);
  return { quality, lowered: quality !== wish };
}
export const toRecording = (q: LiveQuality): RecordLike => ({ quality: q === 'easy' ? 'standard' : q === 'sharp' ? 'best' : 'high', fps: LOOKS[q].fps });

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
