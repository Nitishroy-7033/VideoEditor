// Measures everything that is heard while playing: loudness, highest point, frequencies, left and right.
import { kWeighting, Loudness } from '../model/loudness';
import { loadFile } from './effects';

export class MixMeter {
  private loudness = new Loudness();
  private spectrum: AnalyserNode | null = null;
  private sides: AnalyserNode[] = [];
  /** The highest point since the start of the playback, and of the last tenth of a second. 1 is as loud as a file can be. */
  peak = 0;
  now = 0;
  /** Something was louder than that. It stays until somebody has seen it. */
  clipped = false;

  get short() { return this.loudness.short; }
  get integrated() { return this.loudness.integrated; }

  restart() {
    this.loudness = new Loudness();
    this.peak = 0;
  }

  listen(ctx: AudioContext, mix: AudioNode) {
    this.spectrum = new AnalyserNode(ctx, { fftSize: 4096, smoothingTimeConstant: 0.75, minDecibels: -90, maxDecibels: 0 });
    mix.connect(this.spectrum);
    const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    mix.connect(split);
    this.sides = [0, 1].map((c) => { const side = new AnalyserNode(ctx, { fftSize: 2048 }); split.connect(side, c); return side; });
    loadFile(ctx, 'effects.js').then(() => {
      const node = new AudioWorkletNode(ctx, 'loud', { numberOfOutputs: 0, channelCount: 2, processorOptions: { filters: kWeighting(ctx.sampleRate) } });
      node.port.onmessage = ({ data }: MessageEvent<{ power: number; peak: number }>) => {
        this.loudness.add(data.power);
        this.now = data.peak;
        this.peak = Math.max(this.peak, data.peak);
        if (data.peak > 1) this.clipped = true;
      };
      mix.connect(node);
    }).catch(() => {}); // without it only the loudness is missing
  }

  /** How loud each frequency is, in dB from 0 Hz up to half the sample rate. Null before the first playback. */
  frequencies(): { values: Float32Array; top: number } | null {
    if (!this.spectrum) return null;
    const values = new Float32Array(this.spectrum.frequencyBinCount);
    this.spectrum.getFloatFrequencyData(values);
    return { values, top: this.spectrum.context.sampleRate / 2 };
  }

  /** The newest samples of left and right. */
  wave(): [Float32Array, Float32Array] | null {
    if (!this.sides.length) return null;
    return this.sides.map((s) => { const wave = new Float32Array(s.fftSize); s.getFloatTimeDomainData(wave); return wave; }) as [Float32Array, Float32Array];
  }
}

/** How much left and right are the same: 1 for mono, 0 for two different sounds, below 0 when they work against each other. */
export function likeness([left, right]: [Float32Array, Float32Array]): number {
  let [both, l, r] = [0, 0, 0];
  left.forEach((v, i) => { both += v * right[i]; l += v * v; r += right[i] ** 2; });
  return l + r < 1e-7 ? 1 : both / Math.sqrt(l * r + 1e-12);
}
