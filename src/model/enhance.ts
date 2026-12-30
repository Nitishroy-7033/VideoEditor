// "Enhance voice" and "Remove noise": what a recording needs, judged by its loud and its quiet moments. Plain functions only.
import { noAuto, type Item } from './project.ts';
import { isUsed, SOUND_AMOUNTS, type SoundFx } from './audio.ts';

export type Strength = 'light' | 'balanced' | 'strong';
const HOW_MUCH: Record<Strength, number> = { light: 0.6, balanced: 1, strong: 1.35 };
/** LUFS of a voice after "Enhance voice". */
export const VOICE_LUFS = -16;

/** What was heard in the used part of a file. */
export interface Heard {
  /** Power of each part of 50 ms. */
  levels: Float32Array;
  /** Power for each frequency, of the loud and of the quiet moments. `step`: hertz from one value to the next. */
  loud: Float64Array;
  quiet: Float64Array;
  step: number;
}

/** How the sound was before "Enhance voice", so it can be switched off. `by`: how much louder the keyframes of the volume became. */
export interface Enhanced { how: Strength; by?: number; was: { volume: number; denoise?: number; eq?: Item['eq']; fx?: SoundFx } }

/** How much of each problem there is, 0 to 100. */
export interface Needs { voice: boolean; noise: number; hum: number; humHz: 50 | 60; wind: number; hiss: number; press: number; low: number; mid: number; high: number }

const db = (power: number) => 10 * Math.log10(power + 1e-12);
const to = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const HUMS = [1, 2, 3, 4];

/** How far the tones of a power line stand out of what is around them, in decibel. Zero when only one of them does. */
function humOf({ quiet, loud, step }: Heard, hz: number): number {
  const at = (f: number) => Math.round(f / step);
  const whole = loud.reduce((a, b) => a + b, 0);
  const over = HUMS.map((n) => {
    const mid = at(hz * n);
    const own = Math.max(...quiet.subarray(mid - 1, mid + 2));
    const around = [...quiet.subarray(at(hz * n - 24), at(hz * n - 11)), ...quiet.subarray(at(hz * n + 12), at(hz * n + 25))].sort((a, b) => a - b);
    // Too quiet to be heard next to the voice.
    return own < whole * 1e-6 ? 0 : db(own) - db(around[around.length >> 1] ?? 0);
  });
  return over.filter((v) => v > 12).length < 2 ? 0 : Math.max(...over);
}

export function needsOf(heard: Heard): Needs {
  const { levels, loud, quiet, step } = heard;
  const [fifty, sixty] = [humOf(heard, 50), humOf(heard, 60)];
  const humHz = sixty > fifty ? 60 : 50;
  const hum = Math.max(fifty, sixty);
  const isHum = (f: number) => hum > 0 && Math.abs(f - humHz * Math.round(f / humHz)) < 7 && f < humHz * 8.5;
  const sum = (from: number, until: number, value: (i: number) => number) => {
    let all = 0;
    for (let i = Math.ceil(from / step); i < Math.min(loud.length, until / step); i++) if (!isHum(i * step)) all += value(i);
    return all;
  };
  const own = (i: number) => Math.max(0, loud[i] - quiet[i]); // the voice without the noise
  const [voiced, noisy] = [sum(100, 12000, (i) => loud[i]), sum(100, 12000, (i) => quiet[i])];
  const over = db(voiced) - db(noisy);
  const speech = sum(1000, 4000, own);
  // A voice pauses between its words, and most of it lies between 120 and 4000 Hz.
  const voice = db(voiced) > -75 && over >= 6 && sum(120, 4000, own) > 0.5 * sum(100, 12000, own);

  const sorted = [...levels].map(db).filter((v) => v > db(voiced) - 25).sort((a, b) => a - b);
  const part = (k: number) => sorted[Math.floor(k * (sorted.length - 1))] ?? 0;
  const swing = part(0.95) - part(0.5);
  const [sharp, body, bright] = [db(sum(5000, 10000, own)) - db(speech), db(sum(200, 500, own)) - db(speech), db(sum(4000, 10000, own)) - db(speech)];
  const rumble = db(sum(20, 80, (i) => loud[i])) - db(voiced);
  const noise = to((45 - over) * 2, 0, 70);
  return {
    voice, humHz,
    noise: noise < 10 ? 0 : Math.round(noise),
    hum: hum ? Math.round(to(hum * 4, 50, 100)) : 0,
    wind: rumble > -12 ? 30 : 0,
    hiss: sharp > -6 ? 40 : 0,
    press: swing > 4 ? Math.round(to(25 + (swing - 4) * 4, 25, 60)) : 0,
    low: body > 14 ? -3 : 0,
    mid: body > 14 ? 2 : 0,
    high: bright < -22 ? 3 : 0,
  };
}

const most = (a: number | undefined, b: number) => Math.max(a ?? 0, b) || undefined;

/** The cleaning alone: noise, hum and wind. */
export function cleaned(item: Item, needs: Needs): Partial<Item> {
  return { denoise: most(item.denoise, needs.noise), fx: { ...item.fx, hum: most(item.fx?.hum, needs.hum), humHz: needs.hum && needs.humHz === 60 ? 60 : item.fx?.humHz, wind: most(item.fx?.wind, needs.wind) } };
}

/** The clip as it was before "Enhance voice". */
export function notEnhanced(item: Item): Item {
  if (!item.enhanced) return item;
  const { by = 1, was: { volume, denoise, eq, fx } } = item.enhanced;
  const auto = item.auto?.volume ? { ...item.auto, volume: item.auto.volume.map((s) => ({ ...s, value: s.value / by })) } : item.auto;
  return { ...item, volume, denoise, eq, fx, auto, enhanced: undefined };
}

/** The clip with everything its voice needs, but not its loudness: that is measured after this. It always starts from the sound before, so a second time does not add to the first. */
export function enhanced(item: Item, needs: Needs, how: Strength): Item {
  const old = notEnhanced(item);
  const k = HOW_MUCH[how];
  const some = (v: number) => Math.round(to(v * k, 0, 100));
  const clean = cleaned(old, { ...needs, noise: some(needs.noise), hum: needs.hum && Math.max(50, some(needs.hum)), wind: some(needs.wind) });
  const eq = !old.eq && (needs.low || needs.mid || needs.high) ? { low: needs.low * k, mid: needs.mid * k, high: needs.high * k } : old.eq;
  const fx: SoundFx = { ...clean.fx, hiss: most(old.fx?.hiss, some(needs.hiss)), press: most(old.fx?.press, some(needs.press)) };
  return { ...old, ...clean, eq, fx, enhanced: { how, was: { volume: old.volume, denoise: old.denoise, eq: old.eq, fx: old.fx } } };
}

/** Is there anything that "Before" would take away? */
export const isChanged = (item: Item) => !!(item.enhanced || item.denoise || item.pitch || item.plugs?.length || item.eq && (item.eq.low || item.eq.mid || item.eq.high || item.eq.bands?.length) || SOUND_AMOUNTS.some((k) => isUsed(item, `fx.${k}`))
  || Object.keys(item.auto ?? {}).some((path) => /^(denoise|pitch|eq|fx|plugs)\b/.test(path)));

/** The clip without any change of its sound, to compare. Its place in the mix stays: fades and giving way. */
export function plainSound(item: Item): Item {
  const old = notEnhanced(item);
  return { ...old, ...noAuto(old, 'denoise', 'pitch', 'eq', 'fx', 'plugs'), denoise: undefined, pitch: undefined, eq: undefined, fx: undefined, plugs: undefined };
}
