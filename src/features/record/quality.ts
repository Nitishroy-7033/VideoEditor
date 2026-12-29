/** How good a recording is: what the user chooses, and the bits a second that belong to it. */

export const QUALITIES = [
  ['standard', 'Standard', 'Small files, for long recordings'],
  ['high', 'High', 'Sharp, for nearly everything'],
  ['best', 'Best', 'For small text and zooming in later. Large files'],
  ['custom', 'Custom', 'You choose the amount'],
] as const;
export type QualityId = (typeof QUALITIES)[number][0];

export const SIZES = [0, 2160, 1440, 1080, 720] as const;
export const CAMERAS = [2160, 1080, 720] as const;
export const SOUNDS = [96, 128, 192, 256, 320] as const;
export const COUNTS = [0, 3, 5, 10] as const;

export interface RecordSettings {
  quality: QualityId;
  /** Megabits a second, only for "custom". */
  mbit: number;
  fps: 30 | 60;
  /** The short side of the largest picture that is written. 0: as large as the source. */
  size: (typeof SIZES)[number];
  /** The height that a camera is asked for, when it has no choice of its own. */
  camera: (typeof CAMERAS)[number];
  /** "processor": the graphics card is left alone. */
  encoder: 'auto' | 'processor';
  /** Kilobits a second for each sound. */
  sound: (typeof SOUNDS)[number];
  /** What is done to every microphone. All off: the sound as it is. */
  noise: boolean;
  echo: boolean;
  level: boolean;
  /** The mouse pointer is seen in a recording of the screen. */
  pointer: boolean;
  /** Seconds that are counted down first. */
  countdown: (typeof COUNTS)[number];
  /** The window of the app is not seen in a recording of the screen. */
  hideApp: boolean;
  /** Sources that are moved stick to edges. */
  snap: boolean;
}
export const NORMAL: RecordSettings = { quality: 'high', mbit: 40, fps: 60, size: 0, camera: 1080, encoder: 'auto', sound: 256, noise: false, echo: false, level: false, pointer: true, countdown: 0, hideApp: true, snap: true };

const KEY = 'video-editor:record';
const FHD = 1920 * 1080;
/** At 1080p with 60 pictures a second. */
const MBIT: Record<Exclude<QualityId, 'custom'>, number> = { standard: 12, high: 25, best: 50 };
export const LEAST = 2;
export const MOST = 200;

const one = <T,>(all: readonly T[], value: unknown, normal: T): T => all.find((x) => x === value) ?? normal;
/** Makes stored settings safe to use. Whatever is missing or wrong gets its normal value. */
export function cleanSettings(raw: unknown): RecordSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof RecordSettings, unknown>>;
  return {
    quality: QUALITIES.find(([id]) => id === r.quality)?.[0] ?? NORMAL.quality,
    mbit: typeof r.mbit === 'number' && r.mbit >= LEAST && r.mbit <= MOST ? r.mbit : NORMAL.mbit,
    fps: r.fps === 30 ? 30 : 60,
    size: one(SIZES, r.size, NORMAL.size),
    camera: one(CAMERAS, r.camera, NORMAL.camera),
    encoder: r.encoder === 'processor' ? 'processor' : 'auto',
    sound: one(SOUNDS, r.sound, NORMAL.sound),
    noise: r.noise === true,
    echo: r.echo === true,
    level: r.level === true,
    pointer: r.pointer !== false,
    countdown: r.countdown === true ? 3 : one(COUNTS, r.countdown, NORMAL.countdown), // it was only on or off before
    hideApp: r.hideApp !== false,
    snap: r.snap !== false,
  };
}
let now: RecordSettings | undefined;
const listeners = new Set<() => void>();
function stored(): RecordSettings {
  try { return cleanSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return NORMAL; }
}
/** The settings now. The same object until something changes. */
export const readSettings = (): RecordSettings => (now ??= stored());
export function keepSettings(s: RecordSettings) {
  now = s;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* then only until the app is closed */ }
  listeners.forEach((tell) => tell());
}
export const onSettings = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

/** The size that is written for a picture of this size. Never larger than it is, and even, as H.264 needs it. */
export function sizeFor(width: number, height: number, short: number): [width: number, height: number] {
  const by = short ? Math.min(1, short / Math.min(width, height)) : 1;
  return [Math.round(width * by) & ~1, Math.round(height * by) & ~1];
}

/** Bits a second for a picture of this size. A larger picture needs more, but not as many times more as it has pixels. */
export function bitsFor(s: Pick<RecordSettings, 'quality' | 'mbit'>, width: number, height: number, fps: number): number {
  if (s.quality === 'custom') return s.mbit * 1e6;
  const size = Math.max(0.2, (width * height) / FHD) ** 0.8;
  return Math.round(MBIT[s.quality] * 1e6 * size * (fps > 30 ? 1 : 0.65));
}
