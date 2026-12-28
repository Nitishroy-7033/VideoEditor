// Listens to files and to the mix without playing them: for pauses, matching two recordings, the loudness, and sound files.
import { AudioBufferSource, canEncodeAudio, Mp3OutputFormat, Mp4OutputFormat, Output, StreamTarget, WavOutputFormat, type AudioCodec, type OutputFormat } from 'mediabunny';
import { SCAN, stepTo, tailOf, usedPart, type Scan } from '../model/audio';
import { LoudnessMeter } from '../model/loudness';
import { fineMatch, roughMatch } from '../model/match';
import type { Media } from '../model/media';
import { totalLength, type Item, type Project } from '../model/project';
import type { SaveFile } from '../platform';
import { Mixer, PIECE, RATE } from './exporter';
import { openSound, type SoundReader } from './files';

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

/** How far the second clip has to move to be in step with the first one. Null when they do not have the same sound. Both need the same speed. `near`: they are already in step up to this many seconds. */
export async function matchClips(first: Item, firstMedia: Media, second: Item, secondMedia: Media, onProgress: Told, near?: number): Promise<number | null> {
  const scanA = await scan(firstMedia, (d) => onProgress(d * 0.45));
  const scanB = await scan(secondMedia, (d) => onProgress(0.45 + d * 0.45));
  if (!scanA || !scanB) return null;
  const [partA, partB] = [usedPart(first), usedPart(second)];
  const cut = (s: Scan, [a, b]: [number, number]) => s.power.slice(Math.floor(a * SCAN), Math.ceil(b * SCAN));
  const [a, b] = [cut(scanA, partA), cut(scanB, partB)];
  const rough = roughMatch(a, b, SCAN, near === undefined ? undefined : { lag: Math.round((second.at - first.at) * SCAN), most: near * SCAN });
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
    return stepTo(first, inA + more, second, inB);
  } finally {
    readA?.close();
    readB?.close();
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

export type SoundKind = 'mp3' | 'wav' | 'm4a';
export type SoundQuality = 'small' | 'good' | 'best';
const KINDS: Record<SoundKind, { codec: AudioCodec; format(): OutputFormat; type: string; bits: Record<SoundQuality, number> | null }> = {
  mp3: { codec: 'mp3', format: () => new Mp3OutputFormat(), type: 'audio/mpeg', bits: { small: 96000, good: 192000, best: 320000 } },
  wav: { codec: 'pcm-s16', format: () => new WavOutputFormat(), type: 'audio/wav', bits: null },
  m4a: { codec: 'aac', format: () => new Mp4OutputFormat({ fastStart: false }), type: 'audio/mp4', bits: { small: 96000, good: 128000, best: 192000 } },
};
export const typeOf = (kind: SoundKind) => KINDS[kind].type;

/** The browser itself writes AAC on some devices only. MP3 comes with the app, WAV always works. */
export const canWriteM4a = () => canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: KINDS.m4a.bits!.good });

/** Writes the sound of a project as a file. `tail`: with the echo that is heard after its end. False when it has no sound, then nothing is written. */
export async function writeSound(p: Project, media: Media[], kind: SoundKind, quality: SoundQuality, file: SaveFile, onProgress: Told, tail = false): Promise<boolean> {
  const { codec, format, bits } = KINDS[kind];
  const total = totalLength(p);
  const end = tail ? Math.max(total, ...p.items.map((i) => total + tailOf(i))) : total;
  const mixer = new Mixer(p, mediaIn(media), end);
  try {
    if (!(await mixer.open())) return false;
    if (kind === 'mp3' && !(await canEncodeAudio('mp3'))) (await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
    const output = new Output({ format: format(), target: new StreamTarget(new WritableStream({ write: ({ data, position }) => file.write(data, position) }), { chunked: true }) });
    try {
      const sound = new AudioBufferSource(bits ? { codec, bitrate: bits[quality] } : { codec });
      output.addAudioTrack(sound);
      await output.start();
      for (let from = 0; from < end; from += PIECE) {
        const to = Math.min(end, from + PIECE);
        await sound.add(await mixer.piece(from, to));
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
