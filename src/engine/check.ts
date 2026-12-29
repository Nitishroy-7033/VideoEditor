// Looks at a finished file before the export counts as done: is it whole, is it what was chosen, and can it be played.
import { ALL_FORMATS, AudioSampleSink, CustomSource, Input, VideoSampleSink } from 'mediabunny';
import { CODEC_NAME, KINDS, type Codec, type Output } from '../model/output';
import type { SaveFile } from '../platform';

export interface Wanted { output: Output; width: number; height: number; seconds: number; sound: boolean }
/** Throws when the file cannot be used. Gives what was seen, for the log. */
export async function checkFile(file: Pick<SaveFile, 'read'>, size: number, want: Wanted): Promise<{ text: string; warning?: boolean }[]> {
  if (!size) throw new Error('The finished file is empty');
  if (!file.read) return [{ text: 'The finished file was not checked, because it cannot be read here', warning: true }];
  const { read } = file;
  const input = new Input({ source: new CustomSource({ getSize: () => size, read: (from, to) => read(from, to - from) }), formats: ALL_FORMATS });
  const found: { text: string; warning?: boolean }[] = [];
  try {
    const video = await input.getPrimaryVideoTrack().catch(() => { throw new Error('The finished file cannot be opened'); });
    if (!video) throw new Error('The finished file has no picture');
    const [w, h] = [await video.getDisplayWidth(), await video.getDisplayHeight()];
    if (Math.abs(w - want.width) > 2 || Math.abs(h - want.height) > 2) throw new Error(`The finished file is ${w} x ${h}, not ${want.width} x ${want.height}`);
    const codec = await video.getCodec();
    if (codec && !KINDS[want.output.kind].codecs.includes(codec as Codec)) throw new Error(`The finished file has a codec that ${KINDS[want.output.kind].name} cannot hold`);
    const seconds = await input.computeDuration();
    if (Math.abs(seconds - want.seconds) > Math.max(0.3, 3 / want.output.fps)) throw new Error(`The finished file is ${seconds.toFixed(1)} s long, not ${want.seconds.toFixed(1)} s`);
    const sound = await input.getPrimaryAudioTrack();
    if (want.sound && !sound) throw new Error('The finished file has no sound');
    if (await video.canDecode()) {
      const sink = new VideoSampleSink(video);
      for (const at of [0, Math.max(0, want.seconds - 0.5)]) {
        const picture = await sink.getSample((await video.getFirstTimestamp()) + at);
        if (!picture) throw new Error('The finished file has pictures that cannot be shown');
        picture.close();
      }
    } else found.push({ text: 'This device cannot play this codec, so the pictures of the finished file were not looked at', warning: false });
    if (sound && (await sound.canDecode())) {
      // The first ones that come out. At the very start there may be none, because Opus leaves out its warm-up.
      let heard = false;
      for await (const some of new AudioSampleSink(sound).samples()) { some.close(); heard = true; break; }
      if (!heard) throw new Error('The finished file has sound that cannot be heard');
    }
    found.unshift({ text: `Checked: ${KINDS[want.output.kind].name}, ${CODEC_NAME[codec as Codec] ?? codec}, ${w} x ${h}, ${seconds.toFixed(2)} s, ${sound ? 'with sound' : 'no sound'}` });
    return found;
  } finally { input.dispose(); }
}
