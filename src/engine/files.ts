// Reads pictures and sound out of a media file, frame by frame. Playback does not need this; export, freeze and reverse do.
import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input, type InputAudioTrack, type WrappedCanvas } from 'mediabunny';
import type { Media } from '../model/media';
import { jump } from './jump';

export type Frame = HTMLCanvasElement | OffscreenCanvas | HTMLVideoElement;
export interface PictureReader { at(time: number): Promise<Frame | null>; close(): void }

export const blobOf = async (media: Media) => (await fetch(media.url)).blob();
export const openInput = async (media: Media) => new Input({ source: new BlobSource(await blobOf(media)), formats: ALL_FORMATS });

/** Gives the frame at a time. Fast when the times go up. */
export async function openPicture(media: Media): Promise<PictureReader> {
  const input = await openInput(media);
  const track = await input.getPrimaryVideoTrack().catch(() => null);
  if (!track || !(await track.canDecode())) { input.dispose(); return elementReader(media); }
  const sink = new CanvasSink(track, { poolSize: 4, alpha: await track.canBeTransparent() });
  let frames: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
  let now: WrappedCanvas | null = null;
  let next: WrappedCanvas | null = null;
  const pull = async () => { const r = await frames!.next(); return r.done ? null : r.value; };
  return {
    async at(time) {
      if (!frames || !now || time < now.timestamp - 1e-3 || time > now.timestamp + 4) {
        await frames?.return();
        frames = sink.canvases(Math.max(0, time));
        now = await pull();
        // Past the last frame: the last one stays.
        if (!now) return (await sink.getCanvas(time))?.canvas ?? null;
        next = await pull();
      }
      while (next && next.timestamp <= time + 1e-4) { now = next; next = await pull(); }
      return now.canvas;
    },
    close() { void frames?.return(); input.dispose(); },
  };
}

/** For files only the browser's own player can open. Slower: it jumps to every frame. */
async function elementReader(media: Media): Promise<PictureReader> {
  const el = document.createElement('video');
  el.muted = true;
  el.preload = 'auto';
  const wait = (name: string) => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`"${media.name}" cannot be read`)), 15000);
    const done = () => { clearTimeout(timer); resolve(); };
    el.addEventListener(name, done, { once: true });
    el.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`"${media.name}" cannot be read`)); }, { once: true });
  });
  const loaded = wait('loadeddata');
  el.src = media.url;
  await loaded;
  return {
    async at(time) {
      const to = Math.min(Math.max(0, time), el.duration - 0.02);
      if (Math.abs(el.currentTime - to) > 1e-3) await jump(el, to).catch(() => { throw new Error(`"${media.name}" cannot be read`); });
      return el;
    },
    close() { el.removeAttribute('src'); el.load(); },
  };
}

export interface SoundReader { range(from: number, to: number): Promise<{ buffer: AudioBuffer; from: number } | null>; close(): void }

/** Puts pieces of sound that follow each other into one buffer. `from` is the time of its first sample. */
async function join(track: InputAudioTrack, from: number, to: number) {
  const sink = new AudioBufferSink(track);
  let out: AudioBuffer | null = null;
  let first = 0;
  for await (const { buffer, timestamp } of sink.buffers(Math.max(0, from), to)) {
    if (!out) {
      first = Math.floor(Math.max(0, from) * buffer.sampleRate);
      out = new AudioBuffer({ length: Math.max(1, Math.ceil(to * buffer.sampleRate) - first), numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
    }
    const at = Math.round(timestamp * out.sampleRate) - first;
    for (let c = 0; c < Math.min(out.numberOfChannels, buffer.numberOfChannels); c++) {
      const data = buffer.getChannelData(c);
      if (at >= out.length || at + data.length <= 0) continue;
      out.copyToChannel(at < 0 ? data.subarray(-at) : data, c, Math.max(0, at));
    }
  }
  return out && { buffer: out, from: first / out.sampleRate };
}

/** Null when the file has no sound. */
export async function openSound(media: Media): Promise<SoundReader | null> {
  const input = await openInput(media);
  const track = await input.getPrimaryAudioTrack().catch(() => null);
  if (track && (await track.canDecode())) return { range: (a, b) => join(track, a, b), close: () => input.dispose() };
  input.dispose();
  const blob = await blobOf(media);
  if (blob.size > 400e6) return null; // the whole file would have to be in memory
  try {
    const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await blob.arrayBuffer());
    return { range: async () => ({ buffer, from: 0 }), close() {} };
  } catch {
    return null;
  }
}
