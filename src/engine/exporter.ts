// Makes one video file of a project, or of a part of it. It draws with the same code as the preview, but frame by frame and not in real time.
import {
  AudioBufferSource, CanvasSource, canEncodeAudio, canEncodeVideo, getEncodableAudioCodecs, MkvOutputFormat, MovOutputFormat, Mp4OutputFormat, Output as MediaOutput, Quality, StreamTarget, WebMOutputFormat, type VideoEncodingConfig,
} from 'mediabunny';
import { isUsed, tailOf } from '../model/audio';
import { Limiter, LoudnessMeter } from '../model/loudness';
import type { Media } from '../model/media';
import { avcCode, bitsText, CODEC_NAME, fitted, KINDS, SOUND_NAME, soundBits, videoBits, type Codec, type Encoder, type Kind, type Output, type Part, type SoundCodec } from '../model/output';
import { isReframed, shapeOf } from '../model/reframe';
import { endOf, hasColors, lengthOf, noAuto, sceneSize, sourceAt, totalLength, trackLevel, type Item, type Project } from '../model/project';
import type { SaveFile } from '../platform';
import { readyAac } from './aac';
import { canColor, isGraded } from './chroma';
import { itemsAt, type Source } from './draw';
import { findLooks, painter } from './reframe';
import { openPicture, openSound, type PictureReader, type SoundReader } from './files';
import { loadEffects } from './effects';
import { Chain, loudness, panner } from './sound';
import { stretch } from './stretch';
import { masksPending, prepare, showFrame } from './vision';

export const RATE = 48000;
export const PIECE = 10; // seconds of sound made at once
const RUN_UP = 1.5; // seconds made before a piece and thrown away, so filters and noise reduction are settled
const HELD = 6; // seconds a clip stays open after its end, because a transition may still show it
const MEASURING = 0.1; // the part of the progress for measuring how loud it is
const MOST_GAIN = 30; // decibel

/* ---------- What this device can write ---------- */

const HARDWARE: Record<Encoder, VideoEncodingConfig['hardwareAcceleration']> = { auto: 'no-preference', graphics: 'prefer-hardware', processor: 'prefer-software' };
const formatOf = (kind: Kind) =>
  (kind === 'mp4' ? new Mp4OutputFormat({ fastStart: false }) : kind === 'mov' ? new MovOutputFormat({ fastStart: false }) : kind === 'mkv' ? new MkvOutputFormat() : new WebMOutputFormat());

/** The settings of the video encoder that come closest to what was chosen. Null when nothing works for this size. */
async function pickVideo(o: Output, ratio: string): Promise<(VideoEncodingConfig & { constant: boolean }) | null> {
  const [width, height] = sceneSize(ratio, o.short);
  // See-through parts need this one codec, so then there is no other to try.
  for (const codec of new Set<Codec>([o.codec, ...(o.clear ? [] : KINDS[o.kind].codecs)])) {
    const bitrate = videoBits(ratio, { ...o, codec });
    for (const encoder of new Set<Encoder>([o.encoder, 'auto'])) {
      for (const constant of new Set([o.constant, false])) {
        const how = { quality: new Quality({ bitrate, bitrateMode: constant ? 'constant' : 'variable' }), hardwareAcceleration: HARDWARE[encoder] } as const;
        // The see-through parts are written as a second picture, so the encoder itself need not know them.
        const code = codec === 'avc' ? avcCode(o.profile, width, height, o.fps, bitrate) : undefined;
        for (const extra of code ? [{ fullCodecString: code }, {}] : [{}]) if (await canEncodeVideo(codec, { width, height, frameRate: o.fps, ...how, ...extra })) return { codec, constant, ...how, ...extra, ...(o.fast && { latencyMode: 'realtime' as const }), alpha: o.clear ? 'keep' : 'discard', keyFrameInterval: o.keySeconds };
      }
    }
  }
  return null;
}

export interface Able { codecs: Codec[]; sounds: SoundCodec[]; encoders: Encoder[] }
/** The codecs that work here for this size, and which encoders can be chosen for the codec. */
export async function whatWorks(ratio: string, o: Output): Promise<Able> {
  const [width, height] = sceneSize(ratio, o.short);
  const can = (codec: Codec, encoder: Encoder) => canEncodeVideo(codec, { width, height, frameRate: o.fps, quality: new Quality({ bitrate: videoBits(ratio, { ...o, codec }) }), hardwareAcceleration: HARDWARE[encoder] });
  const those = async <T,>(list: readonly T[], ok: (x: T) => Promise<boolean>) => { const found = await Promise.all(list.map(ok)); return list.filter((_, i) => found[i]); };
  await readyAac();
  const [codecs, sounds, encoders] = await Promise.all([
    those(['avc', 'hevc', 'vp9', 'av1'] as const, (c) => can(c, 'auto')),
    // MP3 has an encoder of its own, that is loaded when it is needed.
    getEncodableAudioCodecs(['aac', 'opus', 'pcm-s16'], { numberOfChannels: 2, sampleRate: RATE, quality: new Quality({ bitrate: 128000 }) }).then((all) => [...all, 'mp3' as const]),
    those(['auto', 'graphics', 'processor'] as const, (e) => can(o.codec, e)),
  ]);
  return { codecs, sounds: sounds as SoundCodec[], encoders };
}

/* ---------- The export ---------- */

export interface Run {
  signal: AbortSignal;
  /** From 0 to 1, and the pictures that are ready. */
  onProgress(done: number, frames: number): void;
  /** Stays open for as long as the export is paused. */
  wait?(): Promise<void>;
  /** What was really used, and what did not go as chosen. */
  log?(text: string, warning?: boolean): void;
}

/** Lets the screen draw and answer. Unlike a timer it is not slowed down in a hidden window. */
const channel = new MessageChannel();
let rested: (() => void)[] = [];
channel.port1.onmessage = () => { const all = rested; rested = []; for (const done of all) done(); };
const rest = () => new Promise<void>((done) => { rested.push(done); channel.port2.postMessage(0); });

/** Left and right, or both in one. */
export function channelsOf(piece: AudioBuffer, mono: boolean): Float32Array[] {
  const [left, right] = [piece.getChannelData(0), piece.getChannelData(1)];
  return mono ? [left.map((v, i) => (v + right[i]) / 2)] : [left, right];
}

export async function exportVideo(part: Part, media: Media[], wish: Output, file: Pick<SaveFile, 'write'>, run: Run) {
  const o = fitted(wish);
  const { from, to } = part;
  let p: Project = o.clear ? { ...part.project, background: { kind: 'color', color: 'transparent' } } : part.project;
  const log = run.log ?? (() => {});
  const files = new Map(media.filter((m) => m.url).map((m) => [m.id, m]));
  const mediaOf = (id?: string) => (id ? files.get(id) : undefined);
  await prepare(p);
  const lost = new Set(p.items.filter((i) => i.media && !files.has(i.media) && i.at < to && endOf(i) > from).map((i) => i.name));
  if (lost.size) log(`Missing, so not in the video: ${[...lost].join(', ')}`, true);

  const colored = (i: Item) => !!i.chroma || (!i.gradeOff && isGraded(i)) || Object.keys(i.auto ?? {}).some((path) => (i.gradeOff ? /^chroma/ : /^(adjust|wheels|grade|filter|chroma|parts)/).test(path));
  if (!canColor() && p.items.some((i) => hasColors(i) && colored(i))) throw new Error('The graphics card of this device cannot make the colors of this project');

  const total = to - from;
  const ratio = shapeOf(p, o);
  if (isReframed(p, o) && o.frame === 'smart' && !p.looks?.length) {
    log('Looking for the people and what moves');
    const { looks, faces } = await findLooks(p, media, from, to, run.signal, () => {});
    log(faces ? 'It follows the faces' : 'No face was found, so it follows what moves');
    p = { ...p, looks };
  }
  const [w, h] = sceneSize(ratio, o.short);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const kind = KINDS[o.kind];

  const paint = painter(ctx, p, o, mediaOf);
  const found = await pickVideo(o, ratio);
  if (!found) throw new Error('This device cannot make a video of this size. Try a smaller one');
  const { constant, ...how } = found;
  if (how.codec !== o.codec) log(`${CODEC_NAME[o.codec]} cannot be made here in this size, so ${CODEC_NAME[how.codec as Codec]} was used`, true);
  else if (how.hardwareAcceleration !== HARDWARE[o.encoder]) log('The chosen encoder cannot make this video, so another one was used', true);
  if (constant !== o.constant) log('Always the same number of bits is not possible here, so it changes as needed', true);

  const pictures = new Pictures(p, mediaOf);
  const mixer = new Mixer(p, mediaOf, to);
  const output = new MediaOutput({
    format: formatOf(o.kind),
    target: new StreamTarget(new WritableStream({ write: ({ data, position }) => file.write(data, position) }), { chunked: true }),
  });
  const next = async () => { await run.wait?.(); run.signal.throwIfAborted(); };
  try {
    log(`${kind.name}, ${w} x ${h}, ${o.fps} frames a second, ${bitsText(videoBits(ratio, { ...o, codec: how.codec as Codec }))} ${constant ? 'constant' : 'variable'}, key frame every ${o.keySeconds} s${o.clear ? ', no background' : ''}`);
    const video = new CanvasSource(canvas, { ...how, onEncoderConfig: (c) => log(`Video codec: ${CODEC_NAME[how.codec as Codec]} (${c.codec}), encoder: ${c.hardwareAcceleration === 'prefer-hardware' ? 'graphics card' : c.hardwareAcceleration === 'prefer-software' ? 'processor' : 'automatic'}`) });
    output.addVideoTrack(video, { frameRate: o.fps });
    let sound: AudioBufferSource | null = null;
    let level: Limiter | null = null;
    let before = 0; // of the progress
    if (!o.silent && (await mixer.open())) {
      await readyAac();
      if (o.sound === 'mp3' && !(await canEncodeAudio('mp3'))) (await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
      const channels = o.mono ? 1 : 2;
      let own: SoundCodec | null = null;
      let quality: Quality;
      for (const codec of new Set([o.sound, ...kind.sounds])) {
        quality = new Quality({ bitrate: soundBits(fitted({ ...o, sound: codec })) });
        if (await canEncodeAudio(codec, { numberOfChannels: channels, sampleRate: codec === 'opus' ? RATE : o.rate, quality })) { own = codec; break; }
      }
      if (!own) throw new Error('This device cannot write the sound');
      const used = own;
      if (own !== o.sound) log(`${SOUND_NAME[o.sound]} cannot be made here, so ${SOUND_NAME[own]} was used`, true);
      const rate = own === 'opus' ? RATE : o.rate;
      sound = new AudioBufferSource({
        codec: own, ...(own !== 'pcm-s16' && { quality: quality! }), ...(rate !== RATE && { transform: { sampleRate: rate } }),
        onEncoderConfig: (c) => log(`Sound codec: ${SOUND_NAME[used]} (${c.codec}), ${c.sampleRate} Hz, ${c.numberOfChannels === 1 ? 'mono' : 'stereo'}`),
      });
      output.addAudioTrack(sound);
      if (o.lufs) {
        const meter = new LoudnessMeter(RATE);
        for (let at = from; at < to; at += PIECE) {
          await next();
          meter.add(channelsOf(await mixer.piece(at, Math.min(to, at + PIECE)), o.mono));
          run.onProgress(MEASURING * Math.min(1, (at + PIECE - from) / total), 0);
        }
        before = MEASURING;
        const now = meter.lufs;
        const by = Math.min(MOST_GAIN, o.lufs - now);
        if (Number.isFinite(now)) { level = new Limiter(RATE, 10 ** (by / 20)); log(`Loudness: ${now.toFixed(1)} LUFS, changed by ${by.toFixed(1)} dB for ${o.lufs} LUFS`); }
        else log('Loudness: there is nothing to hear, so nothing was changed', true);
      }
    } else log(o.silent ? 'Without sound, as chosen' : 'No sound in this part');
    const withSound = !!sound;
    await output.start();

    const hear = async (data: Float32Array[]) => {
      if (!data[0].length) return;
      const buffer = new AudioBuffer({ length: data[0].length, numberOfChannels: data.length, sampleRate: RATE });
      data.forEach((d, c) => buffer.copyToChannel(d as Float32Array<ArrayBuffer>, c));
      await sound!.add(buffer);
    };
    const count = Math.max(1, Math.round(total * o.fps));
    let heard = from; // the sound is made up to here
    let rests = performance.now();
    for (let i = 0; i < count; i++) {
      await next();
      const time = Math.min(from + i / o.fps + 1e-4, to - 1e-3);
      if (sound && heard < to && time >= heard - 1) {
        const until = Math.min(to, heard + PIECE);
        const data = channelsOf(await mixer.piece(heard, until), o.mono);
        await hear(level ? level.push(data) : data);
        heard = until;
        if (level && heard >= to) await hear(level.flush());
      }
      const shown = await pictures.at(time);
      showFrame(time);
      paint(time, (item) => shown.get(item.id) ?? null);
      // The best way of finding people needs a moment for each frame: the frame is drawn again with its own mask.
      for (let again = 0; again < 3 && (await masksPending()); again++) paint(time, (item) => shown.get(item.id) ?? null);
      await video.add(i / o.fps, 1 / o.fps);
      run.onProgress(before + ((1 - before) * (i + 1)) / count, i + 1);
      // The editor is used at the same time, so it gets a turn many times a second.
      if (performance.now() - rests > 12) { await rest(); rests = performance.now(); }
    }
    run.signal.throwIfAborted();
    await output.finalize();
    return { width: w, height: h, seconds: count / o.fps, sound: withSound };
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
    this.items = p.items.filter((i) => (i.type === 'audio' || i.type === 'video') && isUsed(i, 'volume') && trackLevel(p, i.track) > 0);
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
      let run = 1;
      // So little faster or slower, as for a clock that runs differently, nobody hears a change of the pitch.
      if (Math.abs(item.speed - 1) < 0.001 && !item.ramp && !isUsed(item, 'pitch')) {
        run = item.speed;
        const start = item.start + (a - item.at) * run;
        const got = await this.readers.get(item.media!)!.range(start, start + (b - a) * run + 0.05);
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
      chain.run({ ...item, pitch: undefined, ...noAuto(item, 'pitch') }, base, to); // the pitch is already done
      const steps = Math.max(2, Math.ceil((b - a) * 50) + 1);
      const curve = Float32Array.from({ length: steps }, (_, i) => loudness(this.p, item, a + ((b - a) * i) / (steps - 1), this.mediaOf));
      chain.gain.gain.setValueCurveAtTime(curve, a - base, b - a);
      source.connect(chain.input);
      if (run !== 1) source.playbackRate.value = run;
      source.start(a - base, Math.max(0, offset), (b - a) * run);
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
    if (!isUsed(item, 'pitch')) return out;
    // The pitch is made for the whole clip at once. Between two pieces the wave would not fit.
    const ctx = new OfflineAudioContext(out.numberOfChannels, out.length, out.sampleRate);
    const plain: Item = { ...item, denoise: undefined, fx: undefined, plugs: undefined, eq: undefined, auto: item.auto?.pitch && { pitch: item.auto.pitch } };
    await loadEffects(ctx, [plain]);
    const chain = new Chain(ctx, ctx.destination, item.at);
    chain.run(plain, item.at, endOf(item));
    const source = new AudioBufferSourceNode(ctx, { buffer: out });
    source.connect(chain.input);
    source.start();
    return ctx.startRendering();
  }

  close() { for (const r of this.readers.values()) r.close(); }
}
