// Writes recordings into a new file without encoding them again: with a table of contents, so jumping in them is fast, and with other times.
import { ALL_FORMATS, BlobSource, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, Mp4OutputFormat, Output, StreamTarget, WebMOutputFormat, type EncodedPacket } from 'mediabunny';

const PAGE = 8 * 1024 * 1024;

/** A file that grows as pages of blobs, which the browser keeps on the disk when they are many. Only the page that is written now is in memory. */
function pages() {
  const done: Blob[] = [];
  let open: { n: number; bytes: Uint8Array<ArrayBuffer>; size: number } | null = null;
  const close = () => { if (open) done[open.n] = new Blob([open.bytes.subarray(0, open.size)]); open = null; };
  const turn = async (n: number) => {
    if (open?.n === n) return open;
    close();
    const bytes = new Uint8Array(PAGE);
    const old = done[n];
    if (old) bytes.set(new Uint8Array(await old.arrayBuffer()));
    return (open = { n, bytes, size: old?.size ?? 0 });
  };
  return {
    async write(data: Uint8Array, position: number) {
      for (let at = 0; at < data.length;) {
        const page = await turn(Math.floor((position + at) / PAGE));
        const into = (position + at) % PAGE;
        const count = Math.min(PAGE - into, data.length - at);
        page.bytes.set(data.subarray(at, at + count), into);
        page.size = Math.max(page.size, into + count);
        at += count;
      }
    },
    blob(type: string) { close(); return new Blob(done, { type }); },
  };
}

/** Second `t` of the file becomes second `from + rate * t`. What would be before 0 is left out. */
export interface Part { blob: Blob; from: number; rate: number }

/** Puts recordings of the same kind one behind the other into one file. */
export async function remux(parts: Part[]): Promise<Blob> {
  const inputs = parts.map((p) => new Input({ source: new BlobSource(p.blob), formats: ALL_FORMATS }));
  const file = pages();
  let output: Output | undefined;
  try {
    const [video, audio] = [await inputs[0].getPrimaryVideoTrack(), await inputs[0].getPrimaryAudioTrack()];
    const [vCodec, aCodec] = [await video?.getCodec(), await audio?.getCodec()];
    const pictures = vCodec ? new EncodedVideoPacketSource(vCodec) : null;
    const sounds = aCodec ? new EncodedAudioPacketSource(aCodec) : null;
    if (!pictures && !sounds) throw new Error('This recording is empty');
    // WebM cannot hold H.264, which the encoder of a graphics card writes.
    const mp4 = vCodec === 'avc' || vCodec === 'hevc';
    output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target: new StreamTarget(new WritableStream({ write: ({ data, position }) => file.write(data, position) }), { chunked: true, chunkSize: PAGE }) });
    if (pictures) output.addVideoTrack(pictures);
    if (sounds) output.addAudioTrack(sounds);
    await output.start();
    const last = { v: -1, a: -1 };
    for (const [i, input] of inputs.entries()) {
      const { from, rate } = parts[i];
      const [v, a] = [pictures && (await input.getPrimaryVideoTrack()), sounds && (await input.getPrimaryAudioTrack())];
      const [vMeta, aMeta] = [v && { decoderConfig: (await v.getDecoderConfig())! }, a && { decoderConfig: (await a.getDecoderConfig())! }];
      const [vs, as] = [v && new EncodedPacketSink(v), a && new EncodedPacketSink(a)];
      let [vp, ap] = [await vs?.getFirstPacket() ?? null, await as?.getFirstPacket() ?? null];
      let shown = false; // a picture can begin only with a whole one
      const move = (p: EncodedPacket) => p.clone({ timestamp: from + rate * p.timestamp, duration: rate * p.duration });
      while (vp || ap) {
        // In the order of their times, so the file has to keep nothing back.
        if (vp && (!ap || vp.timestamp <= ap.timestamp)) {
          const next = move(vp);
          if (next.timestamp >= 0 && next.timestamp > last.v && (shown || next.type === 'key')) { shown = true; last.v = next.timestamp; await pictures!.add(next, vMeta!); }
          vp = await vs!.getNextPacket(vp);
        } else if (ap) {
          const next = move(ap);
          if (next.timestamp >= 0 && next.timestamp > last.a) { last.a = next.timestamp; await sounds!.add(next, aMeta!); }
          ap = await as!.getNextPacket(ap);
        }
      }
    }
    await output.finalize();
    return file.blob(mp4 ? 'video/mp4' : pictures ? 'video/webm' : 'audio/webm');
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally {
    for (const i of inputs) i.dispose();
  }
}
