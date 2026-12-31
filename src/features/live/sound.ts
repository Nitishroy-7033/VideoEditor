// The sound of the stream as AAC, the only one that every platform takes. Linux has no encoder for it, so there the one of the app is used.
export interface SoundLine { encode(data: AudioData): void; flush(): Promise<unknown>; close(): void }

const RATE = 48000;

export async function soundLine(bitrate: number, out: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void, fail: () => void): Promise<SoundLine> {
  const config = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate };
  if ((await AudioEncoder.isConfigSupported(config).catch(() => null))?.supported) {
    const own = new AudioEncoder({ output: out, error: fail });
    own.configure(config);
    return { encode: (data) => own.encode(data), flush: () => own.flush(), close: () => { if (own.state !== 'closed') own.close(); } };
  }
  const [{ AudioSample, AudioSampleSource, Mp4OutputFormat, NullTarget, Output }, { readyAac }] = await Promise.all([import('mediabunny'), import('../../engine/aac')]);
  await readyAac();
  // The file goes nowhere. Only the pieces are taken, on their way into it.
  const file = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented' }), target: new NullTarget() });
  const source = new AudioSampleSource({ codec: 'aac', bitrate, onEncodedPacket: (packet, meta) => out(packet.toEncodedAudioChunk(), meta) });
  file.addAudioTrack(source);
  await file.start();
  let line: Promise<unknown> = Promise.resolve();
  let over = false;
  return {
    encode(data) {
      const sample = new AudioSample(data.clone());
      line = line.then(() => (over ? undefined : source.add(sample))).catch(() => { if (!over) { over = true; fail(); } }).finally(() => sample.close());
    },
    flush: () => line.then(() => (over ? undefined : file.finalize())),
    close() { over = true; if (file.state === 'started') void file.cancel().catch(() => {}); },
  };
}
