// AI noise removal as Web Audio nodes: RNNoise (fast, part of the app) and DeepFilterNet3 (best, downloaded once).
// Both work at 48 kHz. Used for the sound of clips (engine/effects.ts) and for microphones (editor/sources.ts).
import { loadRnnoise, RnnoiseWorkletNode } from '@sapphi-red/web-noise-suppressor';
import rnWorklet from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnWasm from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnSimd from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
// Only the small worklet of DeepFilterNet is part of the app. Its model (34 MB) is downloaded on the first use.
import dfWorklet from './deepfilter.worklet.ts?worker&url';
import { needModel } from './ask';
import { DEEPFILTER_WASM, modelInfo } from './models';
import { modelFile } from './store';

export type NoiseAi = 'ai' | 'best';
export const NOISE_NAMES: Record<'filter' | NoiseAi, string> = { filter: 'Filter', ai: 'AI fast', best: 'AI best' };

const binaries = new Map<NoiseAi, Promise<ArrayBuffer | WebAssembly.Module>>();
const known = new Map<NoiseAi, ArrayBuffer | WebAssembly.Module>();
function binaryOf(kind: NoiseAi) {
  let p = binaries.get(kind);
  if (!p) {
    p = kind === 'ai'
      ? loadRnnoise({ url: rnWasm, simdUrl: rnSimd })
      : (async () => {
        let bytes: Uint8Array | null = null;
        await needModel('deepfilter', async (onProgress) => { bytes = await modelFile('deepfilter', 'df_bg.wasm', DEEPFILTER_WASM, onProgress, undefined, modelInfo('deepfilter').mb * 1e6); });
        return WebAssembly.compile(bytes! as BufferSource);
      })();
    p = p.then((b) => { known.set(kind, b); return b; }, (e) => { binaries.delete(kind); throw e; });
    binaries.set(kind, p);
  }
  return p;
}

/** Makes sure that the model is there, for example before it is chosen. The first time of "best" asks to download. */
export const prepareNoiseAi = (kind: NoiseAi) => binaryOf(kind).then(() => {});

const added = new WeakMap<BaseAudioContext, Map<NoiseAi, Promise<void>>>();
/** Loads the model and its worklet into a sound context. */
export function loadNoiseAi(ctx: BaseAudioContext, kind: NoiseAi): Promise<void> {
  const all = added.get(ctx) ?? new Map<NoiseAi, Promise<void>>();
  added.set(ctx, all);
  let p = all.get(kind);
  if (!p) {
    p = Promise.all([binaryOf(kind), ctx.audioWorklet.addModule(kind === 'ai' ? rnWorklet : dfWorklet)]).then(() => {});
    p.catch(() => all.delete(kind));
    all.set(kind, p);
  }
  return p;
}

/** One node that takes the noise out. `loadNoiseAi` must be done for this context. */
export function noiseNode(ctx: BaseAudioContext, kind: NoiseAi): { node: AudioNode; stop(): void } {
  const binary = known.get(kind);
  if (!binary) throw new Error('The noise model is not loaded');
  if (kind === 'ai') {
    const node = new RnnoiseWorkletNode(ctx as AudioContext, { maxChannels: 2, wasmBinary: binary as ArrayBuffer });
    return { node, stop: () => { node.disconnect(); node.destroy(); } };
  }
  const node = new AudioWorkletNode(ctx, 'deepfilternet-processor', {
    numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
    processorOptions: { wasmModule: binary, attenuationLimit: 100 },
  });
  return { node, stop: () => { node.port.postMessage({ type: 'setEnabled', value: false }); node.disconnect(); } };
}

/** A microphone without noise: the same stream, with its sound through the model. Stopping its sound stops the microphone. */
export async function cleanStream(stream: MediaStream, kind: NoiseAi): Promise<MediaStream> {
  if (!stream.getAudioTracks().length) return stream;
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  await loadNoiseAi(ctx, kind);
  const source = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  const { node, stop } = noiseNode(ctx, kind);
  const out = ctx.createMediaStreamDestination();
  source.connect(node).connect(out);
  const [track] = out.stream.getAudioTracks();
  const end = track.stop.bind(track);
  track.stop = () => { end(); stop(); source.disconnect(); stream.getAudioTracks().forEach((t) => t.stop()); void ctx.close(); };
  stream.getAudioTracks()[0].addEventListener('ended', () => track.stop());
  return new MediaStream([...stream.getVideoTracks(), track]);
}
