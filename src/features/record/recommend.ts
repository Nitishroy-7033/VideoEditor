// Which settings fit this computer. Only rules, without a browser, so they can be tested. What the computer can do is measured in system.ts.
import { roomFor } from '../../model/takes.ts';
import { bitsFor, sizeFor, type RecordSettings } from './quality.ts';

export interface SystemFacts {
  processor: string;
  graphics: string;
  cores: number;
  /** Bytes. 0: unknown. */
  memory: number;
  /** How much of the processor other programs use, from 0 to 1. Null: unknown. */
  busy: number | null;
  battery: boolean;
  /** Bytes. Null: unknown. */
  free: number | null;
  /** The encoder that was tried, and how many pixels a second it wrote. */
  encoder: { card: boolean; pixels: number } | null;
  screens: { width: number; height: number }[];
}
/** A picture that will be recorded. */
export interface Shape { camera: boolean; width: number; height: number }
export const ADVISED = ['size', 'fps', 'quality', 'encoder', 'camera', 'sound'] as const;
export type Advised = Pick<RecordSettings, (typeof ADVISED)[number]>;
export interface Advice { settings: Advised; why: Record<keyof Advised, string>; /** What the user can do to get more. */ notes: string[] }

const SPARE = 1.5; // the encoder has to be this many times faster than needed, because a computer is not always as free as in the test
const HOUR = 3600;
const BUSY = 0.75;
/** From the best to the easiest. Movement matters before size only where the picture is larger than Full HD. */
const STEPS = [[0, 60, 1080], [1440, 60, 1080], [1080, 60, 1080], [1080, 60, 720], [1080, 30, 1080], [1080, 30, 720], [720, 30, 720]] as const;

/** `shapes`: the sources that are chosen. Without any: the largest screen. */
export function recommend(facts: SystemFacts, shapes: Shape[], sounds: number): Advice {
  const largest = [...facts.screens].sort((a, b) => b.width * b.height - a.width * a.height)[0] ?? { width: 1920, height: 1080 };
  const all = shapes.length ? shapes : [{ camera: false, ...largest }];
  const sized = (short: number, camera: number, fps: number) => all.map((s) => ({ size: s.camera ? sizeFor((camera * 16) / 9, camera, short) : sizeFor(s.width, s.height, short), fps: s.camera ? Math.min(30, fps) : fps }));
  const needs = (list: ReturnType<typeof sized>) => list.reduce((sum, { size: [w, h], fps }) => sum + w * h * fps, 0);
  const can = facts.encoder?.pixels ?? 0;
  const [size, fps, camera] = STEPS.find(([s, f, c]) => needs(sized(s, c, f)) * SPARE <= can) ?? STEPS[STEPS.length - 1];
  const list = sized(size, camera, fps);

  const room = (quality: 'standard' | 'high' | 'best') => (facts.free === null ? Infinity : roomFor(facts.free, list.length, Math.max(1, sounds), list.reduce((sum, { size: [w, h], fps: f }) => sum + bitsFor({ quality, mbit: 1 }, w, h, f), 0)));
  const card = !!facts.encoder?.card;
  const easy = needs(list) * SPARE * 2 <= can;
  const quality = card && easy && facts.free !== null && room('best') >= 10 * HOUR ? 'best' : room('high') >= HOUR * 1.5 ? 'high' : 'standard';
  const hours = room(quality) / HOUR;
  const fits = !Number.isFinite(hours) ? '' : hours >= 2 ? `About ${Math.floor(hours)} hours fit on the disk` : `About ${Math.max(0, Math.floor(hours * 60))} minutes fit on the disk`;
  const times = can / needs(list);
  const speed = !can ? 'No fast encoder was found, so the easiest settings are used' : times >= 1 ? `The encoder is ${times >= 10 ? 'more than 10' : (Math.floor(times * 10) / 10).toFixed(1)} times faster than this needs` : 'The encoder is slow, so these are the easiest settings';

  const notes: string[] = [];
  if (facts.busy !== null && facts.busy > BUSY) notes.push(`Other programs use ${Math.round(facts.busy * 100)}% of the processor now. Close some and check again, then more may be possible.`);
  if (facts.encoder && !facts.encoder.card) notes.push('The graphics card cannot write videos now, so the processor does it. A new graphics driver can help.');
  if (facts.battery) notes.push('The computer runs on its battery, which can make it slower. Plug in the charger for a long recording.');
  if (Number.isFinite(hours) && hours < 1) notes.push('The disk is nearly full. Make space before a long recording.');
  if (times < 1) notes.push('Record fewer sources at once, or pictures can be left out.');
  return {
    settings: { size, fps, camera, quality, encoder: 'auto', sound: quality === 'standard' ? 128 : 256 },
    why: {
      size: size === 0 ? 'Every source is written in its real size, so text stays sharp' : 'Smaller than the source, so this computer keeps up',
      fps: speed,
      camera: camera === 1080 ? 'Full HD is enough for a camera' : 'A smaller camera picture leaves more for the screen',
      quality: fits || 'A good choice for nearly everything',
      encoder: card ? 'The graphics card does the work, so other programs stay fast' : 'The graphics card is used when it can, else the processor',
      sound: quality === 'standard' ? 'Good for voices, in smaller files' : 'No difference to the original can be heard',
    },
    notes,
  };
}
