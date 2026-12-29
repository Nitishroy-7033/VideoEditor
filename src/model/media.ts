// Reads an imported file: what it is, how long, how large, a film strip and a waveform.
import { jump } from '../engine/jump.ts';
import { newId } from './project.ts';
import type { Credit } from './sounds.ts';

export interface MediaMeta {
  id: string;
  name: string;
  kind: 'video' | 'image' | 'audio';
  duration: number; // 0 for an image
  width: number;
  height: number;
  /** Small pictures, evenly spread over the file. */
  frames: string[];
  /** Loudness, PEAKS_PER_SECOND values from 0 to 1 for each second. Empty means no sound was found. */
  peaks: number[];
  /** The same for the left and the right side. Only when they are different. */
  sides?: [number[], number[]];
  /** Taken out of the library, but a step back may still need it. */
  removed?: boolean;
  /** A small copy for playback is stored next to the file. */
  proxy?: boolean;
  /** The id of a sound of the starter pack or the online search, so it is not loaded twice. */
  sound?: string;
  /** Who made it, when that is somebody else. More than one for a file made from several. */
  credits?: Credit[];
  /** Recorded live from a device. */
  live?: LiveMark;
}
/**
 * Where a live recording comes from, so the original of the phone finds it. `take`: the recording of all devices together.
 * `clock`: the second of the original at which this file begins, by the clocks. `waits`: the original is still on the phone.
 * `place`: where this file began in the timeline when it was recorded. `begun`: the same by the clock of the computer alone.
 * `originals`: what took its place, where that lies, and its second 0 by the clocks alone (`zero`).
 */
export interface LiveMark { take: string; device: string; clock?: number; waits?: boolean; place?: number; begun?: number; /** Seconds of pause before it. */ skipped?: number; /** It was paused in between, so it does not lie on one line with others. */ cut?: boolean; originals?: { file: string; whole: Whole; zero?: number }[] }
/** A whole recording on the clock of the timeline: its second 0 is at `zero`, and `rate` of its seconds pass in one second. */
export interface Whole { zero: number; rate: number }
/** `proxyUrl`: the small copy, which only the playback in the editor uses. */
export interface Media extends MediaMeta { url: string; proxyUrl?: string }

export const PEAKS_PER_SECOND = 25;
const FRAME_HEIGHT = 72;

const TYPES: [RegExp, MediaMeta['kind']][] = [
  [/\.(mp4|mov|m4v|webm|mkv|ogv|avi|3gp)$/i, 'video'],
  [/\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i, 'image'],
  [/\.(mp3|wav|m4a|aac|ogg|opus|flac|weba)$/i, 'audio'],
];

export function kindOf(file: File): MediaMeta['kind'] | null {
  const type = file.type.split('/')[0];
  if (type === 'video' || type === 'image' || type === 'audio') return type;
  return TYPES.find(([re]) => re.test(file.name))?.[1] ?? null;
}

const once = (el: HTMLElement, name: string, ms = 15000) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => done(new Error('The file takes too long to open')), ms);
  const ok = () => done();
  const bad = () => done(new Error('This format cannot be played here'));
  const done = (error?: Error) => {
    clearTimeout(timer);
    el.removeEventListener(name, ok);
    el.removeEventListener('error', bad);
    if (error) reject(error); else resolve();
  };
  el.addEventListener(name, ok);
  el.addEventListener('error', bad);
});

function picture(source: CanvasImageSource, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.height = FRAME_HEIGHT;
  canvas.width = Math.max(1, Math.min(256, Math.round((FRAME_HEIGHT * width) / height)));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.7);
}

export async function readMedia(file: File, onFrames: (id: string, change: Partial<MediaMeta>) => void): Promise<Media> {
  const kind = kindOf(file);
  if (!kind) throw new Error('Only videos, pictures and sounds can be imported');
  const url = URL.createObjectURL(file);
  const base = { id: newId(), name: file.name, duration: 0, width: 0, height: 0, frames: [] as string[], peaks: [] as number[], url };
  try {
    if (kind === 'image') {
      const img = new Image();
      const loaded = once(img, 'load');
      img.src = url;
      await loaded;
      // An SVG without its own size reports 0.
      const width = img.naturalWidth || 512;
      const height = img.naturalHeight || 512;
      return { ...base, kind, width, height, frames: [picture(img, width, height)] };
    }
    const el = document.createElement('video');
    el.muted = true;
    el.preload = 'auto';
    const loaded = once(el, 'loadedmetadata');
    el.src = url;
    await loaded;
    if (!Number.isFinite(el.duration)) {
      // A recording has no length in its header. A jump far past the end makes the browser find it.
      const known = once(el, 'durationchange');
      el.currentTime = 1e7;
      while (!Number.isFinite(el.duration)) await Promise.race([known, once(el, 'durationchange')]);
    }
    const real: MediaMeta['kind'] = el.videoWidth ? 'video' : 'audio';
    if (!el.duration) throw new Error('This file is empty');
    const media: Media = { ...base, kind: real, duration: el.duration, width: el.videoWidth, height: el.videoHeight };
    void details(el, media, file, onFrames);
    return media;
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** The slow part: runs after the file is already in the library. */
async function details(el: HTMLVideoElement, media: Media, file: File, report: (id: string, change: Partial<MediaMeta>) => void) {
  if (media.kind === 'video') {
    try {
      const count = Math.min(40, Math.max(1, Math.ceil(media.duration)));
      const frames: string[] = [];
      for (let i = 0; i < count; i++) {
        await jump(el, ((i + 0.5) / count) * media.duration, 5000);
        frames.push(picture(el, media.width, media.height));
        if (i === 0) report(media.id, { frames: [...frames] });
      }
      report(media.id, { frames });
    } catch { /* the clip still plays, only without a film strip */ }
  }
  el.removeAttribute('src');
  el.load();
  // The whole file has to be in memory for this, so very large ones get no waveform.
  if (file.size > 400e6) return;
  try {
    const context = new OfflineAudioContext(1, 1, 8000);
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    const size = Math.floor(buffer.sampleRate / PEAKS_PER_SECOND);
    const read = (data: Float32Array) => {
      const peaks: number[] = [];
      for (let i = 0; i < data.length; i += size) {
        let top = 0;
        for (let k = i; k < Math.min(data.length, i + size); k++) top = Math.max(top, Math.abs(data[k]));
        peaks.push(Math.round(Math.min(1, top) * 100) / 100);
      }
      return peaks;
    };
    const left = read(buffer.getChannelData(0));
    const right = buffer.numberOfChannels > 1 ? read(buffer.getChannelData(1)) : left;
    const differ = left.some((v, i) => Math.abs(v - right[i]) > 0.02);
    report(media.id, { peaks: differ ? left.map((v, i) => Math.max(v, right[i])) : left, ...(differ && { sides: [left, right] as [number[], number[]] }) });
  } catch { /* no sound in this file */ }
}
