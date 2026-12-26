// Writes a part of a file backwards into a new file. A player cannot run backwards, so this has to be done first.
import {
  AudioBufferSink, AudioBufferSource, BufferTarget, canEncodeVideo, CanvasSink, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, VideoSample, VideoSampleSource, WebMOutputFormat, type WrappedCanvas,
} from 'mediabunny';
import type { Media } from '../model/media';
import { openInput } from './files';

export async function reverseMedia(media: Media, from: number, to: number, onProgress: (done: number) => void): Promise<File> {
  const input = await openInput(media);
  const target = new BufferTarget();
  let output: Output | null = null;
  let clear = false; // it has see-through parts, like a merged clip
  try {
    const picture = await input.getPrimaryVideoTrack();
    const sound = await input.getPrimaryAudioTrack();
    const hasPicture = !!picture && media.kind === 'video';
    if (hasPicture && !(await picture.canDecode())) throw new Error('This format cannot be turned around');

    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    const w = even(media.width);
    const h = even(media.height);
    const bitrate = Math.round(w * h * 30 * 0.2);
    clear = hasPicture && (await picture.canBeTransparent()) && (await canEncodeVideo('vp9', { width: w, height: h, bitrate }));
    output = new Output({ format: clear ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    let video: VideoSampleSource | null = null;
    if (hasPicture) {
      const codec = clear ? 'vp9' : await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h, bitrate });
      if (!codec) throw new Error('This device cannot write a video of this size');
      video = new VideoSampleSource({ codec, bitrate, keyFrameInterval: 1, alpha: clear ? 'keep' : 'discard' });
      output.addVideoTrack(video);
    }
    let audio: AudioBufferSource | null = null;
    if (sound && (await sound.canDecode())) {
      const [numberOfChannels, sampleRate] = [await sound.getNumberOfChannels(), await sound.getSampleRate()];
      const codec = await getFirstEncodableAudioCodec(clear ? ['opus', 'vorbis'] : ['aac', 'opus', 'mp3'], { numberOfChannels, sampleRate, bitrate: 192000 });
      if (codec) { audio = new AudioBufferSource({ codec, bitrate: 192000 }); output.addAudioTrack(audio); }
    }
    if (!video && !audio) throw new Error('This format cannot be turned around');
    await output.start();

    // From the end to the start in short parts, because all frames of a part are in memory together.
    const part = video ? 0.8 * Math.min(1, (1920 * 1080) / (w * h)) : 1;
    const canvases = video && new CanvasSink(picture!, { width: w, height: h, fit: 'fill', alpha: clear });
    const buffers = audio && new AudioBufferSink(sound!);
    for (let end = to; end > from + 1e-6; end -= part) {
      const start = Math.max(from, end - part);
      if (canvases) {
        const frames: WrappedCanvas[] = [];
        // The first frame may begin before this part. It belongs to the next one, unless there is none.
        for await (const f of canvases.canvases(start, end)) if (f.timestamp >= start - 1e-6 || start === from) frames.push(f);
        for (const f of frames.reverse()) {
          const until = Math.min(to, f.timestamp + f.duration);
          const sample = new VideoSample(f.canvas, { timestamp: Math.max(0, to - until), duration: Math.max(1e-3, until - Math.max(from, f.timestamp)) });
          await video!.add(sample);
          sample.close();
        }
      }
      if (buffers) {
        let out: AudioBuffer | null = null;
        for await (const { buffer, timestamp } of buffers.buffers(start, end)) {
          const rate = buffer.sampleRate;
          const first = Math.round(start * rate);
          out ??= new AudioBuffer({ length: Math.max(1, Math.round(end * rate) - first), numberOfChannels: buffer.numberOfChannels, sampleRate: rate });
          const at = Math.round(timestamp * rate) - first;
          for (let c = 0; c < out.numberOfChannels; c++) {
            const src = buffer.getChannelData(c);
            const dst = out.getChannelData(c);
            for (let i = Math.max(0, -at); i < src.length && at + i < dst.length; i++) dst[dst.length - 1 - at - i] = src[i];
          }
        }
        if (!out) {
          const rate = await sound!.getSampleRate();
          out = new AudioBuffer({ length: Math.max(1, Math.round(end * rate) - Math.round(start * rate)), numberOfChannels: await sound!.getNumberOfChannels(), sampleRate: rate });
        }
        await audio!.add(out);
      }
      onProgress((to - start) / (to - from));
    }
    await output.finalize();
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally {
    input.dispose();
  }
  const name = `${media.name.replace(/\.\w+$/, '')} (reversed)`;
  return media.kind === 'video' ? new File([target.buffer!], `${name}.${clear ? 'webm' : 'mp4'}`, { type: clear ? 'video/webm' : 'video/mp4' }) : new File([target.buffer!], `${name}.m4a`, { type: 'audio/mp4' });
}
