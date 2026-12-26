/** How a video is written: which part of the project, kind of file, codec, size, sound. Plain data and functions, for the screen, the export and the tests. */
import { clamp, endOf, isVisual, itemBefore, sceneSize, SHORTEST, totalLength, ratioValue, withLinks, type Item, type Project } from './project.ts';

export type Kind = 'mp4' | 'mov' | 'mkv' | 'webm';
export type Codec = 'avc' | 'hevc' | 'vp9' | 'av1';
export type SoundCodec = 'aac' | 'opus' | 'pcm-s16';
export type Encoder = 'auto' | 'graphics' | 'processor';

export interface Output {
  /** The ready-made choice it started from. See presetOf. */
  preset: string;
  kind: Kind;
  codec: Codec;
  short: number; // pixels of the short side
  fps: number;
  quality: 'small' | 'good' | 'best';
  bits: number; // million bits a second for the picture, 0 is automatic
  constant: boolean;
  keySeconds: number; // between two key frames
  encoder: Encoder;
  sound: SoundCodec;
  soundBits: number; // thousand bits a second
  rate: 44100 | 48000;
  mono: boolean;
  /** How loud the whole video becomes, in LUFS. 0 leaves it as it is. */
  lufs: 0 | -14 | -16 | -23;
  /** No background: what no clip covers is see-through. */
  clear: boolean;
}

export const NORMAL: Output = {
  preset: 'custom', kind: 'mp4', codec: 'avc', short: 1080, fps: 30, quality: 'good', bits: 0, constant: false, keySeconds: 2, encoder: 'auto',
  sound: 'aac', soundBits: 192, rate: 48000, mono: false, lufs: 0, clear: false,
};

/** What each kind of file can hold. The first codec is the normal one. */
export const KINDS: Record<Kind, { name: string; type: string; codecs: readonly Codec[]; sounds: readonly SoundCodec[] }> = {
  mp4: { name: 'MP4', type: 'video/mp4', codecs: ['avc', 'hevc', 'vp9', 'av1'], sounds: ['aac', 'opus'] },
  mov: { name: 'MOV', type: 'video/quicktime', codecs: ['avc', 'hevc'], sounds: ['aac', 'pcm-s16'] },
  mkv: { name: 'MKV', type: 'video/x-matroska', codecs: ['avc', 'hevc', 'vp9', 'av1'], sounds: ['aac', 'opus', 'pcm-s16'] },
  webm: { name: 'WebM', type: 'video/webm', codecs: ['vp9', 'av1'], sounds: ['opus'] },
};
export const CODEC_NAME: Record<Codec, string> = { avc: 'H.264', hevc: 'H.265', vp9: 'VP9', av1: 'AV1' };
export const SOUND_NAME: Record<SoundCodec, string> = { aac: 'AAC', opus: 'Opus', 'pcm-s16': 'PCM, no loss' };
/** The encoder for AAC on most computers takes no more than 192. */
export const SOUND_BITS: Record<SoundCodec, readonly number[]> = { aac: [96, 128, 160, 192], opus: [64, 96, 128, 160, 192, 256, 320], 'pcm-s16': [] };
export const LUFS = [0, -14, -16, -23] as const;
export const SHORTS = [144, 4320] as const;
export const RATES = [1, 120] as const;

/* ---------- Ready-made choices ---------- */

export interface Preset {
  id: string; name: string; full: string;
  /** Ratios that belong to this place. The first one is offered when the project has another. */
  ratios: readonly string[];
  most?: number; // seconds
  set: Partial<Output>;
}
/** The size of the file follows the quality, so a larger picture gets more bits by itself. */
const WEB: Partial<Output> = { kind: 'mp4', codec: 'avc', short: 1080, fps: 30, quality: 'good', bits: 0, constant: false, keySeconds: 2, sound: 'aac', soundBits: 192, rate: 48000, mono: false, clear: false };
export const PRESETS: readonly Preset[] = [
  { id: 'youtube', name: 'YouTube', full: 'YouTube', ratios: ['16:9'], set: { ...WEB, quality: 'best' } },
  { id: 'shorts', name: 'Shorts', full: 'YouTube Shorts', ratios: ['9:16'], most: 180, set: WEB },
  { id: 'reel', name: 'Reel', full: 'Instagram Reel', ratios: ['9:16'], set: WEB },
  { id: 'story', name: 'Story', full: 'Instagram Story', ratios: ['9:16'], most: 60, set: WEB },
  { id: 'tiktok', name: 'TikTok', full: 'TikTok', ratios: ['9:16'], set: WEB },
  { id: 'facebook', name: 'Facebook', full: 'Facebook', ratios: ['4:5', '1:1', '16:9', '9:16'], set: WEB },
  { id: 'linkedin', name: 'LinkedIn', full: 'LinkedIn', ratios: ['16:9', '1:1', '4:5'], set: WEB },
  { id: 'custom', name: 'Custom', full: 'Custom', ratios: [], set: {} },
];

/** The ready-made choice, for as long as nothing of it was changed. */
export function presetOf(o: Output): Preset {
  const own = PRESETS.find((x) => x.id === o.preset);
  return own && Object.entries(own.set).every(([k, v]) => o[k as keyof Output] === v) ? own : PRESETS.at(-1)!;
}
/** The ratio this place wants, when the project has one that does not fit. */
export const wantedRatio = (p: Project, preset: Preset): string | null => (!preset.ratios.length || preset.ratios.includes(p.ratio) ? null : preset.ratios[0]);

/* ---------- Checking ---------- */

/** Takes what is usable from stored choices. Size, frames and quality are kept in the settings themselves. */
export function cleanOutput(raw: unknown): Partial<Output> {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lists: Record<string, readonly unknown[]> = {
    preset: PRESETS.map((x) => x.id), kind: Object.keys(KINDS), codec: Object.keys(CODEC_NAME), encoder: ['auto', 'graphics', 'processor'],
    sound: Object.keys(SOUND_NAME), soundBits: SOUND_BITS.opus, rate: [44100, 48000], lufs: LUFS, constant: [true, false], mono: [true, false], clear: [true, false],
  };
  const out: Record<string, unknown> = {};
  for (const [key, list] of Object.entries(lists)) if (list.includes(from[key])) out[key] = from[key];
  for (const [key, low, high] of [['bits', 0, 400], ['keySeconds', 0.5, 10]] as const) if (Number.isFinite(from[key])) out[key] = clamp(from[key] as number, low, high);
  return out as Partial<Output>;
}

/** Codec and sound that this kind of file can hold. What was chosen stays stored, so it is back with the other kind. */
export function fitted(o: Output): Output {
  const { codecs, sounds } = KINDS[o.kind];
  const codec = codecs.includes(o.codec) ? o.codec : codecs[0];
  const sound = sounds.includes(o.sound) ? o.sound : sounds[0];
  const soundBits = SOUND_BITS[sound].reduce((best, b) => (Math.abs(b - o.soundBits) < Math.abs(best - o.soundBits) ? b : best), SOUND_BITS[sound][0] ?? o.soundBits);
  return { ...o, codec, sound, soundBits, short: Math.round(o.short / 2) * 2, rate: sound === 'opus' ? 48000 : o.rate, clear: o.clear && canClear(o.kind, codec) };
}
/** Only this pair keeps see-through parts and can be opened by others. */
export const canClear = (kind: Kind, codec: Codec) => kind === 'webm' && codec === 'vp9';

export interface StoredOutput { exportShort: number; exportFps: number; exportQuality: Output['quality']; output: Partial<Output> }
export const outputOf = (s: StoredOutput): Output => fitted({ ...NORMAL, ...s.output, short: s.exportShort, fps: s.exportFps, quality: s.exportQuality });
/** The other way: a change of the choices as a change of the settings. */
export function storedOutput(s: StoredOutput, { short, fps, quality, ...rest }: Partial<Output>): Partial<StoredOutput> {
  return {
    ...(short !== undefined && { exportShort: short }), ...(fps !== undefined && { exportFps: fps }), ...(quality !== undefined && { exportQuality: quality }),
    ...(Object.keys(rest).length && { output: { ...s.output, ...rest } }),
  };
}

/* ---------- Size of the file ---------- */

/** Newer codecs need fewer bits for the same picture. */
const NEED: Record<Codec, number> = { avc: 1, hevc: 0.65, vp9: 0.7, av1: 0.55 };
/** Bits for one second of picture. */
export function videoBits(ratio: string, o: Output, own = o.bits): number {
  if (own) return Math.round(own * 1e6);
  const [w, h] = sceneSize(ratio, o.short);
  return Math.round(w * h * 30 * (o.fps / 30) ** 0.7 * { small: 0.05, good: 0.1, best: 0.2 }[o.quality] * NEED[o.codec]);
}
export const soundBits = (o: Output) => (o.sound === 'pcm-s16' ? o.rate * 16 * (o.mono ? 1 : 2) : o.soundBits * 1000);
/** About as many bytes as the file can get. */
export const fileSize = (ratio: string, o: Output, seconds: number) => ((videoBits(ratio, o) + soundBits(o)) / 8) * seconds;

/* ---------- The part of the project ---------- */

export interface Range { from: number; to: number }

/** The chosen part, as far as the project still is that long. Null means everything. */
export function rangeOf(p: Project): Range | null {
  if (!p.range) return null;
  const from = Math.max(0, p.range.from);
  const to = Math.min(p.range.to, totalLength(p));
  return to - from >= SHORTEST - 1e-6 ? { from, to } : null;
}

/** Moves one end. A drag stops at the other end. With `jump` (the keys) the other end goes away when it is on the wrong side. */
export function setRange(p: Project, side: 'from' | 'to', time: number, jump = false): Project {
  const total = totalLength(p);
  if (total < SHORTEST) return p;
  let { from, to } = rangeOf(p) ?? { from: 0, to: total };
  if (side === 'from') {
    if (jump && to - time < SHORTEST) to = total;
    from = clamp(time, 0, to - SHORTEST);
  } else {
    if (jump && time - from < SHORTEST) from = 0;
    to = clamp(time, from + SHORTEST, total);
  }
  return { ...p, range: { from, to } };
}
export const clearRange = (p: Project): Project => (p.range ? { ...p, range: undefined } : p);

export type What = 'all' | 'clips' | 'range';
/** One file: this project from here to there. */
export interface Part extends Range { name: string; project: Project }

/** The clips that can be a video of their own. */
export const ownClips = (p: Project, ids: string[]): Item[] => p.items.filter((i) => ids.includes(i.id) && isVisual(i)).sort((a, b) => a.at - b.at);

/** Only this clip and the sound that is linked to it, as it looks in the scene. */
export function clipPart(p: Project, item: Item): Part {
  const sound = withLinks(p, [item.id]);
  // The clip before it is not there, so there is nothing to blend with.
  const alone = itemBefore(p, item) ? { ...item, tIn: null } : item;
  const items = p.items.filter((i) => i.id === item.id || (i.type === 'audio' && sound.includes(i.id))).map((i) => (i.id === item.id ? alone : i));
  const own = new Set(items.map((i) => i.track));
  // Another layer that is heard alone, or a hidden one, must not make this file empty.
  const tracks = p.tracks.map((t) => (own.has(t.id) ? { ...t, hidden: false } : t.solo ? { ...t, solo: undefined } : t));
  const name = (item.text?.content.trim().split('\n')[0] || item.name.replace(/\.\w{2,4}$/, '')).slice(0, 40).trim();
  return { name: `${p.name} - ${name}`, project: { ...p, tracks, items, range: undefined }, from: item.at, to: endOf(item) };
}

/** The files to make. Every one gets its own name. */
export function partsOf(p: Project, what: What, ids: string[]): Part[] {
  const parts = what === 'clips' ? ownClips(p, ids).map((i) => clipPart(p, i)) : [{ name: p.name, project: p, ...((what === 'range' && rangeOf(p)) || { from: 0, to: totalLength(p) }) }];
  const used = new Map<string, number>();
  return parts.filter((x) => x.to > x.from).map((x) => {
    const n = (used.get(x.name.toLowerCase()) ?? 0) + 1;
    used.set(x.name.toLowerCase(), n);
    return n > 1 ? { ...x, name: `${x.name} ${n}` } : x;
  });
}

/* ---------- Words ---------- */

export const spanText = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(Math.round(s) / 60)} min ${Math.round(s) % 60} s`);
export const sizeText = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e7 ? `${Math.round(n / 1e6)} MB` : n >= 1e5 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
export const bitsText = (n: number) => `${n >= 1e7 ? Math.round(n / 1e6) : (n / 1e6).toFixed(1)} Mbit/s`;

/** For the own size: the short side when one side of the picture gets this length. */
export function shortFor(ratio: string, side: 'width' | 'height', pixels: number): number {
  const r = ratioValue(ratio);
  const short = side === 'width' ? (r >= 1 ? pixels / r : pixels) : r >= 1 ? pixels : pixels * r;
  return clamp(Math.round(short / 2) * 2, ...SHORTS);
}
