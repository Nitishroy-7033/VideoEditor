/**
 * Filters of the record view: a better voice and better colors, for the stream and for the recording.
 * Plain values only. The live mixer turns them into Web Audio nodes and a canvas filter, the recording into the settings of its clips,
 * so the clips can still be changed in the editor later.
 */
import { FILTERS } from '../../data/catalog.ts';
import type { PressKind, SoundFx } from '../../model/audio.ts';
import { apply, fromLight, LUMA, whiteMatrix, type LookKind, type Rgb } from '../../model/light.ts';
import { clamp, NO_ADJUST, type Eq, type Item, type PictureFilter, type SourceFilters, type VoiceFilter } from '../../model/project.ts';

/* ---------- Voice ---------- */

export const VOICES = [['off', 'Off'], ['clean', 'Clean'], ['warm', 'Warm'], ['radio', 'Radio'], ['room', 'Loud room']] as const;
export type VoiceKind = (typeof VOICES)[number][0];
/** The switches a preset begins with, and how strong each part is in it. `tone`: its own sound, as an equalizer in dB. */
interface Preset { noise: boolean; low: boolean; even: boolean; clear: boolean; denoise: number; gate: number; press: number; pressKind: PressKind; limit: number; tone: Eq }
const FLAT: Eq = { low: 0, mid: 0, high: 0 };
const PRESETS: Record<VoiceKind, Preset> = {
  off: { noise: false, low: false, even: false, clear: false, denoise: 0, gate: 0, press: 0, pressKind: 'voice', limit: 0, tone: FLAT },
  clean: { noise: true, low: true, even: true, clear: true, denoise: 50, gate: 0, press: 50, pressKind: 'voice', limit: 30, tone: FLAT },
  warm: { noise: true, low: true, even: true, clear: false, denoise: 40, gate: 0, press: 50, pressKind: 'voice', limit: 30, tone: { low: 3, mid: 0, high: -1 } },
  radio: { noise: true, low: true, even: true, clear: true, denoise: 50, gate: 0, press: 80, pressKind: 'strong', limit: 40, tone: { low: 4, mid: 2, high: 1 } },
  room: { noise: true, low: true, even: true, clear: false, denoise: 90, gate: 50, press: 50, pressKind: 'voice', limit: 30, tone: FLAT },
};
/** A switch that is turned on without a preset gets the strength of Clean. */
const presetOf = (v: VoiceFilter) => (v.preset === 'off' ? PRESETS.clean : PRESETS[v.preset as VoiceKind] ?? PRESETS.clean);

/** A preset with its own switches. */
export function voiceOf(kind: VoiceKind): VoiceFilter {
  const { noise, low, even, clear } = PRESETS[kind];
  return { preset: kind, noise, low, even, clear };
}
export const NO_VOICE = voiceOf('off');
/** How strong each part of a voice is, as the preset has it or as it was set. */
export const strengthOf = (v: VoiceFilter) => { const p = presetOf(v); return { denoise: v.denoise ?? p.denoise, gate: v.gate ?? p.gate, press: v.press ?? p.press, limit: v.limit ?? p.limit }; };
/** It changes nothing: no switch is on, and the preset has no sound of its own. */
export const isQuiet = (v?: VoiceFilter) => !v || (!v.noise && !v.low && !v.even && !v.clear && Object.values(presetOf(v).tone).every((d) => !d));

/** The sound settings of a clip that make this voice. The same effects play in the stream and in the editor. */
export function voiceItem(v?: VoiceFilter): Pick<Item, 'denoise' | 'eq' | 'fx'> {
  if (isQuiet(v)) return { denoise: undefined, eq: undefined, fx: undefined };
  const own = presetOf(v!);
  // What the person set wins over the preset.
  const p = { ...own, denoise: v!.denoise ?? own.denoise, gate: v!.gate ?? own.gate, press: v!.press ?? own.press, limit: v!.limit ?? own.limit };
  const fx: SoundFx = {};
  if (v!.noise && p.gate) fx.gate = p.gate;
  if (v!.low) fx.wind = 50; // takes away rumble, wind and the hum of a desk below the voice
  if (v!.even) Object.assign(fx, { press: p.press, pressKind: p.pressKind, limit: p.limit });
  if (v!.clear) fx.hiss = 30; // softer sharp S sounds
  const extra = v!.clear ? { low: 0, mid: 1, high: 2 } : FLAT;
  const eq = { low: clamp(p.tone.low + extra.low, -12, 12), mid: clamp(p.tone.mid + extra.mid, -12, 12), high: clamp(p.tone.high + extra.high, -12, 12) };
  return {
    denoise: v!.noise ? p.denoise : undefined,
    eq: eq.low || eq.mid || eq.high ? eq : undefined,
    fx: Object.keys(fx).length ? fx : undefined,
  };
}

/* ---------- Picture ---------- */

/** Looks of the editor that suit a person on a camera. Their ids are those of FILTERS, so a recorded clip gets the same look. */
export const LOOKS = [['none', 'Natural'], ['beauty', 'Soft'], ['punch', 'Punchy'], ['vivid', 'Vivid'], ['fade', 'Faded'], ['mono', 'Black and white']] as const;
export const NO_PICTURE: PictureFilter = { look: 'none', brightness: 0, contrast: 0, saturation: 0, warmth: 0 };
export const isPlain = (p?: PictureFilter) => !p || (p.look === 'none' && !p.brightness && !p.contrast && !p.saturation && !p.warmth);
/** Warmth 100 is half of the strongest temperature of the editor. More turns a face orange or blue. */
const TEMPERATURE = 0.5;

/** The color settings of a clip that make this picture. */
export function pictureItem(p?: PictureFilter): Pick<Item, 'filter' | 'filterAmount' | 'adjust'> {
  // Plain gives the clip plain colors too: a part of a recording without filters must not keep those of another scene.
  if (isPlain(p)) return { filter: 'none', filterAmount: 1, adjust: { ...NO_ADJUST } };
  return {
    filter: FILTERS.some((f) => f.id === p!.look) ? p!.look : 'none',
    filterAmount: 1,
    adjust: { ...NO_ADJUST, brightness: p!.brightness, contrast: p!.contrast, saturation: p!.saturation, temperature: p!.warmth * TEMPERATURE },
  };
}

const CSS: Record<Exclude<LookKind, 'blur'>, (v: number) => string> = {
  brightness: (v) => `brightness(${v})`, contrast: (v) => `contrast(${v})`, saturate: (v) => `saturate(${v})`,
  hue: (v) => `hue-rotate(${v}deg)`, sepia: (v) => `sepia(${v})`, grey: (v) => `grayscale(${v})`,
};
const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * The picture for a canvas or a page: a CSS filter, and a color to multiply with for the warmth, from 0 to 255.
 * CSS has no white balance, so the warmth is the change of white of the editor, made as bright as before.
 */
export function cssOf(p?: PictureFilter): { css: string; tint?: Rgb } | undefined {
  if (isPlain(p)) return undefined;
  const parts = (FILTERS.find((f) => f.id === p!.look)?.steps ?? []).flatMap(([kind, , full]) => (kind === 'blur' ? [] : [CSS[kind](full)]));
  let light = 1 + p!.brightness / 200;
  let tint: Rgb | undefined;
  if (p!.warmth) {
    const white = apply(whiteMatrix(p!.warmth * TEMPERATURE, 0), [1, 1, 1]).map((v) => fromLight(clamp(v, 0, 8))) as Rgb;
    const top = Math.max(...white);
    const gains = white.map((v) => v / top) as Rgb;
    light /= gains[0] * LUMA[0] + gains[1] * LUMA[1] + gains[2] * LUMA[2];
    tint = gains.map((g) => Math.round(g * 255)) as Rgb;
  }
  if (light !== 1) parts.push(CSS.brightness(round(light)));
  if (p!.contrast) parts.push(CSS.contrast(round(1 + p!.contrast / 125)));
  if (p!.saturation) parts.push(CSS.saturate(round(1 + p!.saturation / 100)));
  return { css: parts.join(' ') || 'none', ...(tint && { tint }) };
}

/* ---------- Both ---------- */

/** All filter settings for a recorded clip. A clip without a picture gets only those of the sound. */
export function itemFilters(f: SourceFilters | undefined, picture: boolean): Partial<Item> {
  return { ...voiceItem(f?.voice), plugs: f?.plugs, ...(picture && { ...pictureItem(f?.picture), effects: f?.effects }) };
}
