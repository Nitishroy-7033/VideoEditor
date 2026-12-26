// Makes one MP4 file of a project. It draws with the same code as the preview, but frame by frame and not in real time.
import { AudioBufferSource, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny';
import { tailOf } from '../model/audio';
import type { Media } from '../model/media';
import { endOf, lengthOf, sceneSize, sourceAt, totalLength, trackLevel, type Item, type Project } from '../model/project';
import type { SaveFile } from '../platform';
import { drawScene, itemsAt, type Source } from './draw';
import { openPicture, openSound, type PictureReader, type SoundReader } from './files';
import { loadEffects } from './effects';
import { Chain, loudness, panner } from './sound';
import { stretch } from './stretch';
import { prepare } from './vision';

export interface ExportOptions { short: number; fps: number; quality: 'small' | 'good' | 'best' }
export const RATE = 48000;
export const PIECE = 10; // seconds of sound made at once
const RUN_UP = 1.5; // seconds made before a piece and thrown away, so filters and noise reduction are settled
const SOUND_BITS = 192000;
const HELD = 6; // seconds a clip stays open after its end, because a transition may still show it

/** Bits for one second of picture. */
export function videoBits(p: Project, o: ExportOptions): number {
  const [w, h] = sceneSize(p.ratio, o.short);
  return Math.round(w * h * 30 * (o.fps / 30) ** 0.7 * { small: 0.05, good: 0.1, best: 0.2 }[o.quality]);
}
export const fileSize = (p: Project, o: ExportOptions) => ((videoBits(p, o) + SOUND_BITS) / 8) * totalLength(p);

export async function exportVideo(p: Project, media: Media[], o: ExportOptions, file: SaveFile, signal: AbortSignal, onProgress: (done: number) => void) {
  const files = new Map(media.filter((m) => m.url).map((m) => [m.id, m]));
  const mediaOf = (id?: string) => (id ? files.get(id) : undefined);
  await prepare(p);
  const total = totalLength(p);
  const [w, h] = sceneSize(p.ratio, o.short);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bitrate = videoBits(p, o);
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h, bitrate });
  if (!codec) throw new Error('This device cannot make a video of this size. Try a smaller one');

  const pictures = new Pictures(p, mediaOf);
  const mixer = new Mixer(p, mediaOf);
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target: new StreamTarget(new WritableStream({ write: ({ data, position }) => file.write(data, position) }), { chunked: true }),
  });
  try {
    const video = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(video, { frameRate: o.fps });
    let sound: AudioBufferSource | null = null;
    if (await mixer.open()) {
      const own = await getFirstEncodableAudioCodec(['aac', 'opus', 'mp3'], { numberOfChannels: 2, sampleRate: RATE, bitrate: SOUND_BITS });
      if (!own) throw new Error('This device cannot write the sound');
      sound = new AudioBufferSource({ codec: own, bitrate: SOUND_BITS });
      output.addAudioTrack(sound);
    }
    await output.start();

    const count = Math.max(1, Math.round(total * o.fps));
    let heard = 0; // the sound is made up to here
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      const time = Math.min(i / o.fps + 1e-4, total - 1e-3);
      if (sound && heard < total && time >= heard - 1) {
        const to = Math.min(total, heard + PIECE);
        await sound.add(await mixer.piece(heard, to));
        heard = to;
      }
      const shown = await pictures.at(time);
      drawScene(ctx, p, time, mediaOf, (item) => shown.get(item.id) ?? null);
      await video.add(i / o.fps, 1 / o.fps);
      onProgress((i + 1) / count);
    }
    signal.throwIfAborted();
    await output.finalize();
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally {
    pictures.close();
    mixer.close();
  }
}

/** The picture of every clip on screen at one time. */
export class Pictures {
  private readers = new Map<string, Promise<PictureReader>>();
  private images = new Map<string, Promise<HTMLImageElement | null>>();
  constructor(private p: Project, private mediaOf: (id?: string) => Media | undefined) {}

  async at(time: number): Promise<Map<string, Source>> {
    const out = new Map<string, Source>();
    await Promise.all(itemsAt(this.p, time).map(async ({ item, time: at }) => {
      const media = this.mediaOf(item.media);
      if (!media) return;
      if (item.type === 'image') out.set(item.id, await this.image(media));
      if (item.type !== 'video') return;
      if (!this.readers.has(item.id)) this.readers.set(item.id, openPicture(media));
      const reader = await this.readers.get(item.id)!;
      const last = Math.min(item.end, media.duration) - 0.02;
      out.set(item.id, await reader.at(Math.max(0, Math.min(last, sourceAt(item, at - item.at)))));
    }));
    for (const item of this.p.items) if (this.readers.has(item.id) && time > endOf(item) + HELD) this.drop(item.id);
    return out;
  }

  private image(media: Media) {
    let img = this.images.get(media.id);
    if (!img) {
      const el = new Image();
      el.src = media.url;
      img = el.decode().then(() => el, () => null);
      this.images.set(media.id, img);
    }
    return img;
  }

  private drop(id: string) {
    void this.readers.get(id)?.then((r) => r.close(), () => {});
    this.readers.delete(id);
  }

  close() { for (const id of [...this.readers.keys()]) this.drop(id); }
}

/** All sounds of the project, mixed piece by piece. */
export class Mixer {
  private readers = new Map<string, SoundReader>();
  private slow = new Map<string, AudioBuffer | null>(); // clips with another speed or pitch, by item
  private items: Item[];
  /** `end`: where the file ends. An echo that is still heard there fades out quickly. */
  constructor(private p: Project, private mediaOf: (id?: string) => Media | undefined, private end = totalLength(p)) {
    this.items = p.items.filter((i) => (i.type === 'audio' || i.type === 'video') && (i.volume > 0 || i.auto?.volume) && trackLevel(p, i.track) > 0);
  }

  /** False when there is nothing to hear. */
  async open(): Promise<boolean> {
    for (const id of new Set(this.items.map((i) => i.media))) {
      const media = this.mediaOf(id);
      const reader = media && (await openSound(media));
      if (reader) this.readers.set(id!, reader);
    }
    this.items = this.items.filter((i) => this.readers.has(i.media!));
    return this.items.length > 0;
  }

  async piece(from: number, to: number): Promise<AudioBuffer> {
    // The echo and reverb of sound before this piece are still heard in it, so that sound is made again.
    const base = Math.max(0, from - Math.max(RUN_UP, ...this.items.filter((i) => i.at < from && endOf(i) + tailOf(i) > from).map(tailOf)));
    const ctx = new OfflineAudioContext(2, Math.ceil((to - base) * RATE), RATE);
    const now = this.items.filter((i) => i.at < to && endOf(i) > base);
    await loadEffects(ctx, now);
    for (const id of this.slow.keys()) if (!now.some((i) => i.id === id)) this.slow.delete(id);
    for (const item of now) {
      const a = Math.max(base, item.at);
      const b = Math.min(to, endOf(item));
      const source = ctx.createBufferSource();
      let offset: number;
      if (item.speed === 1 && !item.ramp && !item.pitch) {
        const start = item.start + a - item.at;
        const got = await this.readers.get(item.media!)!.range(start, start + b - a + 0.05);
        if (!got) continue;
        source.buffer = got.buffer;
        offset = start - got.from;
      } else {
        if (!this.slow.has(item.id)) this.slow.set(item.id, await this.changed(item));
        source.buffer = this.slow.get(item.id)!;
        if (!source.buffer) continue;
        offset = a - item.at;
      }
      const side = panner(ctx, this.p.tracks.find((t) => t.id === item.track)?.pan);
      side.connect(ctx.destination);
      const chain = new Chain(ctx, side, base);
      chain.set({ ...item, pitch: undefined }); // that is already done
      const steps = Math.max(2, Math.ceil((b - a) * 50) + 1);
      const curve = Float32Array.from({ length: steps }, (_, i) => loudness(this.p, item, a + ((b - a) * i) / (steps - 1), this.mediaOf));
      chain.gain.gain.setValueCurveAtTime(curve, a - base, b - a);
      source.connect(chain.input);
      source.start(a - base, Math.max(0, offset), b - a);
    }
    const mixed = await ctx.startRendering();
    const skip = Math.round((from - base) * RATE);
    const out = new AudioBuffer({ length: Math.max(1, Math.round(to * RATE) - Math.round(from * RATE)), numberOfChannels: 2, sampleRate: RATE });
    for (const c of [0, 1]) out.copyToChannel(mixed.getChannelData(c).subarray(skip, skip + out.length), c);
    if (now.some((i) => tailOf(i) && endOf(i) + tailOf(i) > this.end)) {
      const last = Math.round((this.end - from) * RATE); // the first sample behind the end
      const soft = 0.05 * RATE;
      for (const c of [0, 1]) {
        const data = out.getChannelData(c);
        for (let i = Math.max(0, last - soft); i < data.length; i++) data[i] *= Math.max(0, (last - i) / soft);
      }
    }
    return out;
  }

  /** The whole clip at its own speed and pitch. */
  private async changed(item: Item): Promise<AudioBuffer | null> {
    const got = await this.readers.get(item.media!)!.range(item.start, item.end);
    if (!got) return null;
    const { buffer } = got;
    const cut = [Math.round((item.start - got.from) * buffer.sampleRate), Math.round((item.end - got.from) * buffer.sampleRate)];
    const parts = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).subarray(...cut));
    const done = stretch(parts, buffer.sampleRate, item.ramp ? { seconds: lengthOf(item), at: (t) => sourceAt(item, t) - item.start } : item.speed);
    if (!done[0]?.length) return null;
    const out = new AudioBuffer({ length: done[0].length, numberOfChannels: done.length, sampleRate: buffer.sampleRate });
    done.forEach((data, c) => out.copyToChannel(data as Float32Array<ArrayBuffer>, c));
    if (!item.pitch) return out;
    // The pitch is made for the whole clip at once. Between two pieces the wave would not fit.
    const ctx = new OfflineAudioContext(out.numberOfChannels, out.length, out.sampleRate);
    const plain: Item = { ...item, denoise: undefined, fx: undefined, eq: undefined };
    await loadEffects(ctx, [plain]);
    const chain = new Chain(ctx, ctx.destination);
    chain.set(plain);
    const source = new AudioBufferSourceNode(ctx, { buffer: out });
    source.connect(chain.input);
    source.start();
    return ctx.startRendering();
  }

  close() { for (const r of this.readers.values()) r.close(); }
}
