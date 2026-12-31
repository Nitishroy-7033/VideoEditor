// Records a stream with exact times. Every picture and sound is put on the shared clock (clock.ts), so a pause is the same moment for all sources.
import { AppendOnlyStreamTarget, AudioSample, AudioSampleSource, canEncodeAudio, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSource, WebMOutputFormat, type VideoCodec } from 'mediabunny';
import { keepOnDisk, type RecordInfo, type Recording } from '../../engine/recorder';
import { isLeftOut, passed, type Clock } from './clock';
import { readSettings } from './quality';

/** In Chromium, but not yet in the types of TypeScript. */
declare class MediaStreamTrackProcessor<T> { constructor(init: { track: MediaStreamTrack; maxBufferSize?: number }); readable: ReadableStream<T> }

const STILL = 500; // ms. A screen without a change gives no pictures, so the last one is written again
const BEHIND = 12; // pictures that may wait for the encoder. More are left out, else the memory fills up
const WAIT = 500; // pieces of sound that may wait while the app is busy, about 5 seconds. The normal 0.1 second lost the start
const RESYNC = 0.04; // seconds that a sound may be off before it is put right
const DRAIN = 2000; // ms that the last pictures have to come out on a busy computer
const LAG = 200; // ms that a picture can still be on its way when the recording ends

export const canRecordExactly = () => typeof (globalThis as { MediaStreamTrackProcessor?: unknown }).MediaStreamTrackProcessor === 'function' && typeof VideoEncoder === 'function';

export interface Way { codec: VideoCodec; full: string; hardware: 'prefer-hardware' | 'prefer-software' | 'no-preference' }
/** The H.264 level that this size and speed need. */
const level = (w: number, h: number, fps: number) => { const rate = w * h * fps; return rate <= 62.7e6 * 1.02 ? '28' : rate <= 133.7e6 ? '2a' : rate <= 251e6 ? '33' : '34'; };
const known = new Map<string, Promise<Way | null>>();
/** Codec strings that fit every size up to 4K with 60 frames. */
const FULL = { hevc: 'hvc1.1.6.L153.B0', av1: 'av01.0.13M.08', vp9: 'vp09.00.51.08' } as const;
/** How this computer can record a picture of this size. The encoder of the graphics card comes first, because it leaves the processor to the other programs. A chosen codec comes before H.264, and H.264 is there when the computer does not have it. */
export function wayFor(width: number, height: number, fps: number, bits: number, encoder: 'auto' | 'processor' = 'auto', codec: 'auto' | 'hevc' | 'av1' | 'vp9' = 'auto', steady = false): Promise<Way | null> {
  const [w, h] = [width & ~1, height & ~1];
  const key = `${w} ${h} ${fps} ${bits} ${encoder} ${codec} ${steady}`;
  let way = known.get(key);
  const hardware = encoder === 'auto' ? 'prefer-hardware' : 'prefer-software';
  if (!way) known.set(key, way = (async () => {
    const ways: Way[] = [
      ...(codec === 'auto' ? [] : [{ codec, full: FULL[codec], hardware } as Way, { codec, full: FULL[codec], hardware: 'no-preference' } as Way]),
      { codec: 'avc', full: `avc1.6400${level(w, h, fps)}`, hardware },
      { codec: 'avc', full: `avc1.6400${level(w, h, fps)}`, hardware: 'no-preference' },
      { codec: 'vp9', full: FULL.vp9, hardware: 'no-preference' },
      { codec: 'vp8', full: 'vp8', hardware: 'no-preference' },
    ];
    for (const x of ways) {
      const { supported } = await VideoEncoder.isConfigSupported({ codec: x.full, width: w, height: h, framerate: fps, bitrate: bits, bitrateMode: steady ? 'constant' : 'variable', hardwareAcceleration: x.hardware }).catch(() => ({ supported: false }));
      if (supported) return x;
    }
    return null;
  })());
  return way;
}
/** The codecs that this computer can record a 1080p picture with, for the list in the settings. */
export async function codecsHere(): Promise<('auto' | 'hevc' | 'av1' | 'vp9')[]> {
  if (typeof VideoEncoder !== 'function') return ['auto'];
  const has = await Promise.all((['hevc', 'av1', 'vp9'] as const).map(async (c) => (await VideoEncoder.isConfigSupported({ codec: FULL[c], width: 1920, height: 1080, framerate: 30, bitrate: 8e6 }).catch(() => null))?.supported ? c : null));
  return ['auto', ...has.filter((c) => c !== null)];
}
export const canRecordSound = () => canEncodeAudio('opus', { numberOfChannels: 2, sampleRate: 48000, bitrate: readSettings().sound * 1000 }).catch(() => false);

/** Puts the times of a device on `performance.now()`. The fastest way from the device to here is the best measure. */
function toHere() {
  let ahead = Infinity;
  return (micro: number) => { const now = performance.now(); ahead = Math.min(ahead, now - micro / 1000); return micro / 1000 + ahead; };
}

export interface Exact {
  clock(): Clock;
  /** Null for a source that has only sound. */
  way: Way | null;
  bits: number;
  fps: number;
  /** The picture is made this large. Without it: as it comes. */
  size?: [width: number, height: number];
  /** The second of the recording that is second 0 of the file. Without it: now. */
  from?: number;
  /** Seconds between two whole pictures. */
  whole?: number;
  /** The same bits all the time. */
  steady?: boolean;
}

/** The same as `startRecording`, with exact times. Its second 0 is `from`, on the clock of the recording. */
export function startExact(stream: MediaStream, about: Omit<RecordInfo, 'type' | 'sound'>, { clock, way, bits, fps, size, from, whole = 2, steady }: Exact, ended?: (why?: string) => void): Recording {
  const video = way ? stream.getVideoTracks()[0] : undefined;
  const audio = stream.getAudioTracks()[0];
  const mp4 = way?.codec === 'avc' || way?.codec === 'hevc' || way?.codec === 'av1';
  const info: RecordInfo = { ...about, sound: !!audio, type: video ? (mp4 ? 'video/mp4' : 'video/webm') : 'audio/webm' };
  const begun = performance.now();
  const zero = from ?? passed(clock(), begun);
  const at = (here: number) => passed(clock(), here) - zero;

  let over = false;
  let until = Infinity; // when it was stopped. What came in before that is still written, also when it waited in line
  let wanted = false;
  let told = false;
  let failure = '';
  const fail = (why: string) => { failure ||= why; if (!wanted && !told) { told = true; ended?.(failure); } over = true; };
  const file = keepOnDisk(info, () => fail('The disk is full or was removed'));
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1 }) : new WebMOutputFormat({ appendOnly: true }),
    target: new AppendOnlyStreamTarget(new WritableStream({ write: (data) => { file.add(data.slice()); } })),
  });
  const pictures = video && new VideoSampleSource({ codec: way!.codec, fullCodecString: way!.full, quality: new Quality({ bitrate: bits, bitrateMode: steady ? 'constant' : 'variable' }), hardwareAcceleration: way!.hardware, latencyMode: mp4 ? 'quality' : 'realtime', keyFrameInterval: whole, sizeChangeBehavior: 'contain', ...(size && { transform: { width: size[0], height: size[1] } }) });
  const sounds = audio && new AudioSampleSource({ codec: 'opus', quality: new Quality({ bitrate: readSettings().sound * 1000 }) });
  if (pictures) output.addVideoTrack(pictures, { frameRate: undefined });
  if (sounds) output.addAudioTrack(sounds);
  const ready = output.start();
  // Everything goes in one after the other for each kind, and an error of the encoder ends the recording with a message.
  const line = () => {
    let last: Promise<unknown> = ready;
    let waiting = 0;
    return {
      get waiting() { return waiting; },
      put(work: () => Promise<void>, always?: () => void) {
        waiting++;
        last = last.then(() => (failure ? undefined : work())).catch(() => fail('This computer cannot encode it')).finally(() => { waiting--; always?.(); });
      },
      done: () => last,
    };
  };
  const [pictureLine, soundLine] = [line(), line()];
  let soundReader: ReadableStreamDefaultReader<AudioData> | undefined;
  let hearing: Promise<void> | undefined;
  const reading: Promise<void>[] = [];

  /* ---------- Pictures ---------- */

  let lastShown: VideoFrame | null = null;
  let lastAt = -1;
  let lastCame = 0;
  let lost = 0;
  const write = (frame: VideoFrame, second: number) => {
    // The first picture stands from the start on, also when the device needed a moment.
    const t = lastAt < 0 ? 0 : second;
    if (t <= lastAt) return;
    lastAt = t;
    // The size of a picture for H.264 has to be even.
    const { x, y, width, height } = frame.visibleRect!;
    const copy = new VideoFrame(frame, { timestamp: Math.round(t * 1e6), visibleRect: { x, y, width: width & ~1, height: height & ~1 } });
    const sample = new VideoSample(copy);
    pictureLine.put(() => pictures!.add(sample), () => sample.close());
  };
  const again = () => {
    const now = performance.now();
    if (!lastShown || over || isLeftOut(clock(), now) || now - lastCame < STILL) return;
    lastCame = now;
    write(lastShown, at(now));
  };
  const beat = video && setInterval(again, STILL / 2);
  let seeing: Promise<void> | undefined;
  if (video) reading.push(seeing = (async () => {
    const reader = new MediaStreamTrackProcessor<VideoFrame>({ track: video, maxBufferSize: 4 }).readable.getReader();
    const here = toHere();
    const least = 0.75 / fps;
    for (;;) {
      const { value: frame, done } = await reader.read();
      if (done || !frame) break;
      if (over) { frame.close(); if (wanted) break; continue; }
      const moment = here(frame.timestamp);
      if (moment >= until) { frame.close(); break; } // the first one after the stop. No more are asked for, see `finish`
      if (isLeftOut(clock(), moment)) { // the newest one is kept, because it is what a still screen shows after the pause
        lastShown?.close();
        lastShown = frame;
        continue;
      }
      const second = at(moment);
      const soon = lastAt >= 0 && second - lastAt < least;
      if (!soon && pictureLine.waiting < BEHIND) { write(frame, second); lastCame = performance.now(); } else if (!soon) lost++;
      lastShown?.close();
      lastShown = frame;
    }
  })());

  /* ---------- Sound ---------- */

  if (audio) reading.push(hearing = (async () => {
    const reader = new MediaStreamTrackProcessor<AudioData>({ track: audio, maxBufferSize: WAIT }).readable.getReader();
    soundReader = reader;
    const here = toHere();
    let next = 0; // where the sound that is written ends, in seconds
    let was = true; // the last piece was left out, so the next one is put exactly where it belongs
    while (!over) {
      const { value: data, done } = await reader.read();
      if (done || !data) break;
      const moment = here(data.timestamp);
      if (moment >= until) { data.close(); break; }
      if (over || isLeftOut(clock(), moment)) { data.close(); was = true; continue; }
      let sample = new AudioSample(data);
      const { sampleRate: rate, numberOfChannels: channels } = sample;
      const should = Math.max(0, at(moment));
      const off = should - next;
      // Pieces follow each other without a hole. Only when the clock of the device ran away, or after a pause, silence is put in or a bit is left out.
      if (off > (was ? 1 / rate : RESYNC)) {
        const count = Math.round(off * rate);
        const quiet = new AudioSample({ data: new Float32Array(count * channels), format: 'f32', numberOfChannels: channels, sampleRate: rate, timestamp: next });
        next += count / rate;
        soundLine.put(() => sounds!.add(quiet), () => quiet.close());
      } else if (off < -(was ? 1 / rate : RESYNC)) {
        const cut = Math.round(-off * rate);
        if (cut >= sample.numberOfFrames) { sample.close(); continue; }
        const rest = sample.trim(cut, sample.numberOfFrames);
        sample.close();
        sample = rest;
      }
      was = false;
      sample.setTimestamp(next);
      next += sample.numberOfFrames / rate;
      const piece = sample;
      soundLine.put(() => sounds!.add(piece), () => piece.close());
    }
  })());

  // It ends by itself when the device goes away.
  void Promise.all(reading).then(() => { if (!wanted && !told) { told = true; over = true; ended?.(failure || undefined); } }, () => fail('The device cannot be read'));

  let ending: ReturnType<Recording['stop']> | undefined;
  const finish = async () => {
    wanted = true;
    const now = until = performance.now();
    // Pictures that are still on their way belong to it, but nothing after this moment. The track ends only when no picture is asked for any more:
    // Chromium loses one that comes in just then without closing it. A still screen sends none, so this has a limit.
    if (seeing) await Promise.race([seeing, new Promise((done) => setTimeout(done, LAG))]).catch(() => {});
    clearInterval(beat);
    video?.stop(); // on a busy computer the pictures that still wait come out. The sound goes on until a piece from after the stop
    await Promise.race([Promise.all(reading), new Promise((done) => setTimeout(done, DRAIN))]).catch(() => {});
    over = true;
    // Not the pictures: those that wait in a reader would be thrown away without being closed. They come out by themselves, because their track has ended.
    if (soundReader) { void soundReader.cancel().catch(() => {}); await hearing?.catch(() => {}); }
    if (lastShown) {
      if (!isLeftOut(clock(), now) && !failure) write(lastShown, at(now)); // so the picture is as long as the sound
      (lastShown as VideoFrame).close();
      lastShown = null;
    }
    await Promise.all([pictureLine.done(), soundLine.done()]);
    try { await output.finalize(); } catch { await output.cancel().catch(() => {}); }
    return file.finish();
  };
  return { info, begun, running: () => !over, lost: () => lost, stop: () => (ending ??= finish()) };
}
