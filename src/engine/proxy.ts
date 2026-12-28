// Small copies of large videos, only for playback in the editor. Export, freeze frame and reverse use the real file.
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';

interface Size { width: number; height: number }
/** Videos with more pixels than Full HD get a proxy. Several at once (`stacked`) are hard work, so there those above 720p get one too. */
export const needsProxy = (m: Size & { kind: string }, stacked = false) => m.kind === 'video' && m.width * m.height > (stacked ? 1280 * 720 : 1920 * 1080);
export const PROXY_HEIGHT = 540;
/** How high the copy is. That of a Full HD video is a little sharper, because it is seen next to others that are not copies. */
export const proxyHeight = ({ width, height }: Size) => {
  if (width * height > 1920 * 1080) return PROXY_HEIGHT;
  return Math.round((height * Math.min(1, 720 / Math.min(width, height))) / 2) * 2;
};
export const proxyKey = (id: string) => `${id}.proxy`;

/** Writes a copy of this height, with the same length and sound. */
export async function makeProxy(file: Blob, height: number, onProgress: (done: number) => void): Promise<Blob> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  try {
    const conversion = await Conversion.init({
      input, output,
      video: { height, bitrate: height > PROXY_HEIGHT ? 3_000_000 : 1_500_000, keyFrameInterval: 1 },
      audio: { bitrate: 128_000 },
      showWarnings: false,
    });
    if (!conversion.isValid) throw new Error('This device cannot make a small copy of this video');
    conversion.onProgress = onProgress;
    await conversion.execute();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } finally {
    input.dispose();
  }
}
