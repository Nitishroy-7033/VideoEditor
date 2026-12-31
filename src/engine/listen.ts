// Listens to files and to the mix without playing them: for pauses, matching two recordings, the loudness, and sound files.
import { AudioBufferSource, canEncodeAudio, EncodedAudioPacketSource, EncodedPacketSink, FlacOutputFormat, Mp3OutputFormat, Mp4OutputFormat, OggOutputFormat, Output, StreamTarget, WavOutputFormat, type AudioCodec, type OutputFormat } from 'mediabunny';
import { SCAN, stepTo, tailOf, usedPart, type Scan } from '../model/audio';
import { LoudnessMeter } from '../model/loudness';
import type { Heard } from '../model/enhance';
import { fft, fineMatch, roughMatch } from '../model/match';
import type { Media } from '../model/media';
import { totalLength, type Item, type Project } from '../model/project';
import type { SaveFile } from '../platform';
import { readyAac } from './aac';
import { channelsOf, Mixer, PIECE, RATE } from './exporter';
import { openInput, openSound, type SoundReader } from './files';

type Told = (done: number) => void;

/* ---------- Files ---------- */

const PART = 20; // seconds that are read at once
const scans = new Map<string, Promise<Scan | null>>();

/** The loudness of a whole file. It is measured once, and kept as long as the app is open. Null when it has no sound. */
export function scan(media: Media, onProgress?: Told): Promise<Scan | null> {
  let known = scans.get(media.id);
  if (!known) {
    known = measure(media, onProgress);
    scans.set(media.id, known);
    known.catch(() => scans.delete(media.id));
  }
  return known;
}

async function measure(media: Media, onProgress?: Told): Promise<Scan | null> {
  const reader = await openSound(media);
  if (!reader) return null;
  const length = Math.ceil(media.duration * SCAN);
  const out: Scan = { peak: new Float32Array(length), power: new Float32Array(length) };
  try {
    for (let from = 0; from < media.duration; from += PART) {
      const to = Math.min(media.duration, from + PART);
      const got = await reader.range(from, to);
      if (got) {
        const { buffer } = got;
        const rate = buffer.sampleRate;
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
        for (let i = Math.floor(from * SCAN); i < Math.min(length, Math.ceil(to * SCAN)); i++) {
          const a = Math.max(0, Math.round((i / SCAN - got.from) * rate));
          const b = Math.min(buffer.length, Math.round(((i + 1) / SCAN - got.from) * rate));
          for (const data of channels) for (let k = a; k < b; k++) {
            const v = Math.abs(data[k]);
            if (v > out.peak[i]) out.peak[i] = v;
            out.power[i] += (v * v) / Math.max(1, b - a) / channels.length;
          }
        }
      }
      onProgress?.(to / media.duration);
    }
    return out;
  } finally {
    reader.close();
  }
}

/** One channel with few samples, exactly from this second of the file on. */
async function mono(reader: SoundReader, from: number, seconds: number, rate: number): Promise<Float32Array> {
  const out = new Float32Array(Math.round(seconds * rate));
  const got = await reader.range(Math.max(0, from), from + seconds + 0.01);
  if (!got) return out;
  const { buffer } = got;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) {
      const a = Math.round((from + i / rate - got.from) * buffer.sampleRate);
      const b = Math.round((from + (i + 1) / rate - got.from) * buffer.sampleRate);
      for (let k = Math.max(0, a); k < Math.min(data.length, b); k++) out[i] += data[k] / (b - a);
    }
  }
  return out;
}

const VOICE_RATE = 24000;
const LOOK = 8192; // samples that are looked at together, about a third of a second
const LOOKS = 20;

/** The frequencies of the loud and the quiet moments of the used part of a clip, spread over all of it. Null when it has no sound. */
export async function hearClip(item: Item, media: Media, onProgress: Told): Promise<Heard | null> {
  const all = await scan(media, (d) => onProgress(d * 0.7));
  if (!all) return null;
  const [from, until] = usedPart(item).map((t) => Math.round(t * SCAN));
  const power = all.power.subarray(Math.max(0, Math.min(from, until)), Math.max(from, until));
  const mean = (a: number, b: number) => { let sum = 0; for (let i = a; i < b; i++) sum += power[i]; return sum / (b - a); };
  const levels = Float32Array.from({ length: Math.floor(power.length / 5) }, (_, i) => mean(i * 5, i * 5 + 5));
  const long = Math.ceil((LOOK / VOICE_RATE) * SCAN);
  const places: { at: number; level: number }[] = [];
  for (let i = 0; i + long <= power.length; i += 10) places.push({ at: i, level: mean(i, i + long) });
  if (!places.length) return null;
  places.sort((a, b) => a.level - b.level);
  const some = (list: typeof places) => { const step = Math.max(1, list.length / LOOKS); return Array.from({ length: Math.min(LOOKS, list.length) }, (_, i) => list[Math.floor(i * step)]); };
  const reader = await openSound(media);
  if (!reader) return null;
  const window = Float64Array.from({ length: LOOK }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / LOOK));
  const weight = window.reduce((sum, v) => sum + v * v, 0) * LOOK;
  let done = 0;
  const spectrum = async (list: typeof places) => {
    const out = new Float64Array(LOOK / 2);
    for (const { at } of list) {
      const wave = await mono(reader, Math.max(0, Math.min(from, until)) / SCAN + at / SCAN, LOOK / VOICE_RATE, VOICE_RATE);
      const [re, im] = [window.map((v, i) => v * wave[i]), new Float64Array(LOOK)];
      fft(re, im);
      for (let i = 0; i < out.length; i++) out[i] += (2 * (re[i] ** 2 + im[i] ** 2)) / weight / list.length;
      onProgress(0.7 + (0.3 * ++done) / (2 * LOOKS));
    }
    return out;
  };
  try {
    const quiet = await spectrum(some(places.slice(0, Math.ceil(places.length * 0.08))));
    return { levels, quiet, loud: await spectrum(some(places.slice(Math.floor(places.length * 0.6)))), step: VOICE_RATE / LOOK };
  } finally {
    reader.close();
  }
}

/** `score`: how alike they are, 0 to 1. Not `sure`: another place fits nearly as well. */
export interface Step { by: number; score: number; sure: boolean }
/** How far the second clip has to move to be in step with the first one. Null when they do not have the same sound. Both need the same speed. `near`: they are already in step up to this many seconds. */
export async function matchClips(first: Item, firstMedia: Media, second: Item, secondMedia: Media, onProgress: Told, near?: number): Promise<Step | null> {
  const scanA = await scan(firstMedia, (d) => onProgress(d * 0.45));
  const scanB = await scan(secondMedia, (d) => onProgress(0.45 + d * 0.45));
  if (!scanA || !scanB) return null;
  const [partA, partB] = [usedPart(first), usedPart(second)];
  const cut = (s: Scan, [a, b]: [number, number]) => s.power.slice(Math.floor(a * SCAN), Math.ceil(b * SCAN));
  const [a, b] = [cut(scanA, partA), cut(scanB, partB)];
  const rough = roughMatch(a, b, SCAN, near === undefined ? undefined : { lag: Math.round((second.at - first.at) * SCAN), most: near * SCAN }, true);
  if (!rough) return null;
  // The loudest six seconds that both of them have are compared sample by sample.
  const [low, high] = [Math.max(0, rough.lag), Math.min(a.length, b.length + rough.lag)];
  const size = Math.min(6 * SCAN, high - low);
  let sum = 0;
  let [best, place] = [-1, low];
  for (let i = low; i < high; i++) {
    sum += a[i] - (i - low >= size ? a[i - size] : 0);
    if (i - low >= size - 1 && sum > best) { best = sum; place = i - size + 1; }
  }
  const inA = Math.floor(partA[0] * SCAN) / SCAN + place / SCAN;
  const inB = Math.floor(partB[0] * SCAN) / SCAN + (place - rough.lag) / SCAN;
  const rate = 8000;
  const [readA, readB] = await Promise.all([openSound(firstMedia), openSound(secondMedia)]);
  try {
    const [x, y] = await Promise.all([mono(readA!, inA, size / SCAN, rate), mono(readB!, inB, size / SCAN, rate)]);
    const fine = fineMatch(x, y, Math.round(0.03 * rate));
    onProgress(1);
    // Two very different microphones may not agree in the samples. Then the first result is good to a hundredth of a second.
    const more = fine.score > 0.15 ? fine.lag / rate : 0;
    return { by: stepTo(first, inA + more, second, inB), score: Math.min(1, Math.max(rough.score, fine.score)), sure: rough.sure };
  } finally {
    readA?.close();
    readB?.close();
  }
}

const WINDOW = 20; // seconds that are compared at one place
const TRIES = [0, 30, 60, 120, 240, 480]; // a quiet place says nothing, so others are asked too
const LONG = 120; // from this length on, clocks that run differently can be noticed
const FAR = 0.0005; // no clock is this wrong

/** The second of `a` that sounds as `inB` of `b`, looked for up to `near` seconds around `inA`. Only this part of the files is read. */
async function placeNear(a: SoundReader, inA: number, b: SoundReader, inB: number, seconds: number, near: number): Promise<number | null> {
  const rate = 8000;
  const step = rate / SCAN;
  const [x, y] = await Promise.all([mono(a, inA - near, seconds + 2 * near, rate), mono(b, inB, seconds, rate)]);
  const powers = (s: Float32Array) => Float32Array.from({ length: Math.floor(s.length / step) }, (_, i) => { let sum = 0; for (let k = i * step; k < (i + 1) * step; k++) sum += s[k] * s[k]; return sum / step; });
  const loud = powers(y);
  const rough = roughMatch(powers(x), loud, SCAN, { lag: Math.round(near * SCAN), most: near * SCAN });
  if (!rough) return null;
  // The loudest four seconds are compared sample by sample.
  const size = Math.min(4 * SCAN, loud.length);
  let sum = 0;
  let [best, place] = [-1, 0];
  loud.forEach((v, i) => { sum += v - (i >= size ? loud[i - size] : 0); if (i >= size - 1 && sum > best) { best = sum; place = i - size + 1; } });
  const from = (place + rough.lag) * step;
  const fine = fineMatch(x.slice(Math.max(0, from), from + size * step), y.slice(place * step, (place + size) * step), Math.round(0.03 * rate));
  return inA - near + rough.lag / SCAN + (from >= 0 && fine.score > 0.15 ? fine.lag / rate : 0);
}

/**
 * How two recordings of the same lie on each other: second `t` of the second one is second `from + rate * t` of the first one.
 * `guess`: where it should start by the clocks, right up to `near` seconds. In long recordings the start and the end are compared, because no two
 * clocks run the same. Null when they do not have the same sound.
 */
export async function lineUp(first: Media, second: Media, guess: number, near: number): Promise<{ from: number; rate: number } | null> {
  const [a, b] = await Promise.all([openSound(first), openSound(second)]);
  try {
    if (!a || !b) return null;
    const low = Math.max(0, -guess);
    const high = Math.min(second.duration, first.duration - guess);
    const seconds = Math.min(WINDOW, high - low);
    if (seconds < 2) return null;
    const look = async (places: number[], at: (t: number) => number, reach: number): Promise<[inB: number, inA: number] | null> => {
      for (const t of places) {
        if (t < low - 1e-6 || t + seconds > high + 1e-6) continue;
        const found = await placeNear(a, at(t), b, t, seconds, reach);
        if (found !== null) return [t, found];
      }
      return null;
    };
    const start = await look(TRIES.map((t) => low + t), (t) => guess + t, near);
    if (!start) return null;
    const shift = start[1] - start[0];
    const end = high - low < LONG ? null : await look(TRIES.map((t) => high - seconds - t).filter((t) => t > start[0] + LONG / 2), (t) => shift + t, 0.3);
    const rate = end ? (end[1] - start[1]) / (end[0] - start[0]) : 1;
    const good = Math.abs(rate - 1) < FAR && Math.abs(rate - 1) * second.duration > 0.005;
    return good ? { from: start[1] - rate * start[0], rate } : { from: shift, rate: 1 };
  } finally {
    a?.close();
    b?.close();
  }
}

/* ---------- The mix ---------- */

const mediaIn = (media: Media[]) => { const files = new Map(media.filter((m) => m.url).map((m) => [m.id, m])); return (id?: string) => (id ? files.get(id) : undefined); };

/** Loudness in LUFS and the highest sample. Null when nothing can be heard. */
export async function measureMix(p: Project, media: Media[], onProgress: Told): Promise<{ lufs: number; peak: number } | null> {
  const mixer = new Mixer(p, mediaIn(media));
  const total = totalLength(p);
  try {
    if (!(await mixer.open())) return null;
    const meter = new LoudnessMeter(RATE);
    for (let from = 0; from < total; from += PIECE) {
      const to = Math.min(total, from + PIECE);
      const buffer = await mixer.piece(from, to);
      meter.add([buffer.getChannelData(0), buffer.getChannelData(1)]);
      onProgress(to / total);
    }
    const lufs = meter.loudness.integrated;
    return Number.isFinite(lufs) ? { lufs, peak: meter.peak } : null;
  } finally {
    mixer.close();
  }
}

export type SoundKind = 'mp3' | 'wav' | 'm4a' | 'flac';
/** Samples for each second, and one channel instead of two. */
export interface SoundShape { rate: 44100 | 48000; mono: boolean }
export type SoundQuality = 'small' | 'good' | 'best';
const KINDS: Record<SoundKind, { codec: AudioCodec; format(): OutputFormat; type: string; bits: Record<SoundQuality, number> | null }> = {
  mp3: { codec: 'mp3', format: () => new Mp3OutputFormat(), type: 'audio/mpeg', bits: { small: 96000, good: 192000, best: 320000 } },
  wav: { codec: 'pcm-s16', format: () => new WavOutputFormat(), type: 'audio/wav', bits: null },
  m4a: { codec: 'aac', format: () => new Mp4OutputFormat({ fastStart: false }), type: 'audio/mp4', bits: { small: 96000, good: 128000, best: 192000 } },
  flac: { codec: 'flac', format: () => new FlacOutputFormat(), type: 'audio/flac', bits: null },
};
export const typeOf = (kind: SoundKind) => KINDS[kind].type;

/** WAV always works. The encoders of the others come with the app, for devices that have none. */
export const canWriteM4a = async () => { await readyAac(); return canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: KINDS.m4a.bits!.good }); };

/** Writes the sound of a project as a file. `tail`: with the echo that is heard after its end. False when it has no sound, then nothing is written. */
export async function writeSound(p: Project, media: Media[], kind: SoundKind, quality: SoundQuality, file: SaveFile, onProgress: Told, tail = false, { rate, mono: one }: SoundShape = { rate: RATE, mono: false }): Promise<boolean> {
  const { codec, format, bits } = KINDS[kind];
  const total = totalLength(p);
  const end = tail ? Math.max(total, ...p.items.map((i) => total + tailOf(i))) : total;
  const mixer = new Mixer(p, mediaIn(media), end);
  try {
    if (!(await mixer.open())) return false;
    if (kind === 'm4a') await readyAac();
    if (kind === 'mp3' && !(await canEncodeAudio('mp3'))) (await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
    if (kind === 'flac' && !(await canEncodeAudio('flac'))) (await import('@mediabunny/flac-encoder')).registerFlacEncoder();
    const output = new Output({ format: format(), target: new StreamTarget(new WritableStream({ write: ({ data, position }) => file.write(data, position) }), { chunked: true }) });
    try {
      const sound = new AudioBufferSource({ codec, ...(bits && { bitrate: bits[quality] }), ...(rate !== RATE && { transform: { sampleRate: rate } }) });
      output.addAudioTrack(sound);
      await output.start();
      for (let from = 0; from < end; from += PIECE) {
        const to = Math.min(end, from + PIECE);
        const piece = await mixer.piece(from, to);
        if (one) {
          const single = new AudioBuffer({ length: piece.length, numberOfChannels: 1, sampleRate: RATE });
          single.copyToChannel(channelsOf(piece, true)[0] as Float32Array<ArrayBuffer>, 0);
          await sound.add(single);
        } else await sound.add(piece);
        onProgress(to / end);
      }
      await output.finalize();
      return true;
    } catch (e) {
      if (output.state !== 'finalized') await output.cancel().catch(() => {});
      throw e;
    }
  } finally {
    mixer.close();
  }
}

/** The files that can hold a sound as it is, without writing it again. */
const AS_IT_IS: Partial<Record<AudioCodec, { end: string; type: string; format(): OutputFormat }>> = {
  aac: { end: 'm4a', type: 'audio/mp4', format: () => new Mp4OutputFormat({ fastStart: false }) },
  mp3: { end: 'mp3', type: 'audio/mpeg', format: () => new Mp3OutputFormat() },
  flac: { end: 'flac', type: 'audio/flac', format: () => new FlacOutputFormat() },
  opus: { end: 'ogg', type: 'audio/ogg', format: () => new OggOutputFormat() },
  vorbis: { end: 'ogg', type: 'audio/ogg', format: () => new OggOutputFormat() },
  'pcm-s16': { end: 'wav', type: 'audio/wav', format: () => new WavOutputFormat() },
  'pcm-s24': { end: 'wav', type: 'audio/wav', format: () => new WavOutputFormat() },
  'pcm-f32': { end: 'wav', type: 'audio/wav', format: () => new WavOutputFormat() },
};

/** The kind of file for the sound of this file as it is. Null when it cannot be copied. */
export async function copyKind(media: Media): Promise<{ end: string; type: string } | null> {
  const input = await openInput(media);
  try {
    const codec = await (await input.getPrimaryAudioTrack())?.getCodec();
    return (codec && AS_IT_IS[codec]) || null;
  } finally {
    input.dispose();
  }
}

/** Copies the sound of a part of a file without losing anything. It starts and ends at the nearest packet, a few hundredths of a second away at most. */
export async function copySound(media: Media, [from, until]: [number, number], file: SaveFile, onProgress: Told): Promise<boolean> {
  const input = await openInput(media);
  try {
    const track = await input.getPrimaryAudioTrack();
    const codec = await track?.getCodec();
    const kind = codec && AS_IT_IS[codec];
    if (!track || !codec || !kind) return false;
    const sink = new EncodedPacketSink(track);
    let packet = (await sink.getPacket(from)) ?? (await sink.getFirstPacket());
    if (!packet) return false;
    const output = new Output({ format: kind.format(), target: new StreamTarget(new WritableStream({ write: ({ data, position }) => file.write(data, position) }), { chunked: true }) });
    try {
      const sound = new EncodedAudioPacketSource(codec);
      output.addAudioTrack(sound);
      await output.start();
      const first = packet.timestamp;
      const decoderConfig = (await track.getDecoderConfig()) ?? undefined;
      for (; packet && packet.timestamp < until - 1e-4; packet = await sink.getNextPacket(packet)) {
        await sound.add(packet.clone({ timestamp: packet.timestamp - first }), { decoderConfig });
        onProgress(Math.max(0, Math.min(1, (packet.timestamp - from) / (until - from))));
      }
      await output.finalize();
      return true;
    } catch (e) {
      if (output.state !== 'finalized') await output.cancel().catch(() => {});
      throw e;
    }
  } finally {
    input.dispose();
  }
}
