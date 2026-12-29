// Keeps what viewers saw. It is encoded for the stream already, so it is only written to the disk.
import { AppendOnlyStreamTarget, EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import { keepOnDisk, type Recorded, type RecordInfo } from '../../engine/recorder';
import type { FromMixer } from './mixer.worker';

type Head = Extract<FromMixer, { is: 'head' }>['config'];
type Piece = Extract<FromMixer, { is: 'piece' }>;

export function startCopy(info: RecordInfo, bad: () => void) {
  let failed = false;
  const fail = () => { if (!failed) { failed = true; bad(); } };
  const file = keepOnDisk(info, fail);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1 }), target: new AppendOnlyStreamTarget(new WritableStream({ write: (data) => { file.add(data.slice()); } })) });
  const sources = { video: new EncodedVideoPacketSource('avc'), audio: new EncodedAudioPacketSource('aac') };
  output.addVideoTrack(sources.video);
  output.addAudioTrack(sources.audio);
  const heads: Partial<Record<'video' | 'audio', Head>> = {};
  const shown = { video: false, audio: false };
  let work: Promise<unknown> = output.start();
  return {
    head(of: 'video' | 'audio', head: Head) { heads[of] ??= head; },
    add({ of, whole, time, long, data }: Piece) {
      if (failed || !heads[of] || (of === 'video' && !shown.video && !whole)) return;
      const meta = shown[of] ? undefined : { decoderConfig: heads[of] };
      shown[of] = true;
      const packet = new EncodedPacket(data, whole ? 'key' : 'delta', Math.max(0, time), long);
      work = work.then(() => (of === 'video' ? sources.video.add(packet, meta as EncodedVideoChunkMetadata) : sources.audio.add(packet, meta as EncodedAudioChunkMetadata)));
      work.catch(fail);
    },
    async finish(): Promise<Recorded | null> {
      await work.catch(() => {});
      try { await output.finalize(); } catch { await output.cancel().catch(() => {}); }
      return shown.video ? file.finish() : file.finish().then(async (r) => { await r?.forget(); return null; });
    },
  };
}
