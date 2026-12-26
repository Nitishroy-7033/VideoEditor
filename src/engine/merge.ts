// Makes one file of a few clips. It uses the pictures and the sound of the export, but keeps what is see-through.
import {
  AudioBufferSource, BufferTarget, canEncodeVideo, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, WebMOutputFormat,
} from 'mediabunny';
import type { Media } from '../model/media';
import { sceneSize, totalLength, type Project } from '../model/project';
import { drawScene } from './draw';
import { Mixer, Pictures } from './exporter';
import { prepare } from './vision';

const RATE = 48000;
const SOUND_BITS = 192000;
const PIECE = 10; // seconds of sound made at once

/** `clear`: the parts without a picture are see-through. Not every device can write that, then they get the color of the scene. */
export async function mergeClips(p: Project, media: Media[], o: { name: string; short: number; fps: number; color: string }, onProgress: (done: number) => void): Promise<{ file: File; clear: boolean }> {
  const files = new Map(media.filter((m) => m.url).map((m) => [m.id, m]));
  const mediaOf = (id?: string) => (id ? files.get(id) : undefined);
  await prepare(p);
  const total = totalLength(p);
  const seen = p.items.some((i) => i.type !== 'audio');
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = sceneSize(p.ratio, o.short);
  const size = { width: canvas.width, height: canvas.height, bitrate: Math.round(canvas.width * canvas.height * 30 * (o.fps / 30) ** 0.7 * 0.2) };
  const clear = seen && (await canEncodeVideo('vp9', size));
  if (!clear && p.background.kind === 'color') p = { ...p, background: { kind: 'color', color: o.color } };

  const target = new BufferTarget();
  const output = new Output({ format: clear ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const pictures = new Pictures(p, mediaOf);
  const mixer = new Mixer(p, mediaOf);
  try {
    let video: CanvasSource | null = null;
    if (seen) {
      const codec = clear ? 'vp9' : await getFirstEncodableVideoCodec(['avc', 'hevc', 'av1'], size);
      if (!codec) throw new Error('This device cannot write a video of this size');
      video = new CanvasSource(canvas, { codec, bitrate: size.bitrate, keyFrameInterval: 1, alpha: clear ? 'keep' : 'discard' });
      output.addVideoTrack(video, { frameRate: o.fps });
    }
    let sound: AudioBufferSource | null = null;
    if (await mixer.open()) {
      const codec = await getFirstEncodableAudioCodec(clear ? ['opus', 'vorbis'] : ['aac', 'opus', 'mp3'], { numberOfChannels: 2, sampleRate: RATE, bitrate: SOUND_BITS });
      if (!codec) throw new Error('This device cannot write the sound');
      sound = new AudioBufferSource({ codec, bitrate: SOUND_BITS });
      output.addAudioTrack(sound);
    }
    if (!video && !sound) throw new Error('There is nothing to hear in these clips');
    await output.start();

    const ctx = canvas.getContext('2d')!;
    // One picture more when the end is between two, so the file is never shorter than the clips.
    const count = Math.max(1, Math.ceil(total * o.fps - 1e-3));
    let heard = 0;
    const hear = async (until: number) => {
      while (sound && heard < total && heard <= until) {
        const to = Math.min(total, heard + PIECE);
        await sound.add(await mixer.piece(heard, to));
        heard = to;
        if (!video) onProgress(heard / total);
      }
    };
    for (let i = 0; video && i < count; i++) {
      const time = Math.min(i / o.fps + 1e-4, total - 1e-3);
      await hear(time + 1);
      const shown = await pictures.at(time);
      drawScene(ctx, p, time, mediaOf, (item) => shown.get(item.id) ?? null);
      await video.add(i / o.fps, 1 / o.fps);
      onProgress((i + 1) / count);
    }
    await hear(total);
    await output.finalize();
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally {
    pictures.close();
    mixer.close();
  }
  const [end, type] = clear ? ['webm', 'video/webm'] : seen ? ['mp4', 'video/mp4'] : ['m4a', 'audio/mp4'];
  return { file: new File([target.buffer!], `${o.name}.${end}`, { type }), clear };
}
