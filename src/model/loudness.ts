/** Loudness as TV and the video sites measure it: ITU-R BS.1770, in LUFS. Plain numbers only, so it works everywhere. */

/** One filter: y = b0 x + b1 x1 + b2 x2 - a1 y1 - a2 y2. */
export type Biquad = [b0: number, b1: number, b2: number, a1: number, a2: number];

/** The K-weighting: a head makes high tones louder, and very low ones are hardly heard. For any sample rate. */
export function kWeighting(rate: number): [Biquad, Biquad] {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate);
  let q = 0.7071752369554196;
  const high = 10 ** (3.999843853973347 / 20);
  const band = high ** 0.4996667741545416;
  let n = 1 + k / q + k * k;
  const shelf: Biquad = [(high + (band * k) / q + k * k) / n, (2 * (k * k - high)) / n, (high - (band * k) / q + k * k) / n, (2 * (k * k - 1)) / n, (1 - k / q + k * k) / n];
  k = Math.tan((Math.PI * 38.13547087602444) / rate);
  q = 0.5003270373238773;
  n = 1 + k / q + k * k;
  return [shelf, [1, -2, 1, (2 * (k * k - 1)) / n, (1 - k / q + k * k) / n]];
}

const lufs = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/** Collects the power of parts of 100 ms, and tells the loudness of all of them or of the last ones. */
export class Loudness {
  private parts: number[] = []; // the last three seconds
  private blocks: number[] = []; // 400 ms each, a new one every 100 ms. Silent ones never count, so they are not kept

  add(power: number) {
    this.parts.push(power);
    if (this.parts.length > 30) this.parts.shift();
    const block = mean(this.parts.slice(-4));
    if (this.parts.length >= 4 && lufs(block) > -70) this.blocks.push(block);
  }
  /** Of the last three seconds. */
  get short() { return this.parts.length ? lufs(mean(this.parts)) : -Infinity; }
  /** Of everything so far, without the silent and the much quieter parts. */
  get integrated() {
    if (!this.blocks.length) return -Infinity;
    const gate = lufs(mean(this.blocks)) - 10;
    return lufs(mean(this.blocks.filter((p) => lufs(p) > gate)));
  }
}

/** Measures sound that comes in pieces of any length. */
export class LoudnessMeter {
  private filters: Biquad[];
  private memory: Float64Array[] = [];
  private part: number;
  private sum = 0;
  private count = 0;
  readonly loudness = new Loudness();
  /** The highest sample, 1 is as loud as a file can be. */
  peak = 0;

  constructor(rate: number) {
    this.filters = kWeighting(rate);
    this.part = Math.round(rate / 10);
  }

  add(channels: Float32Array[]) {
    const [s, h] = this.filters;
    const length = channels[0]?.length ?? 0;
    for (let from = 0; from < length;) {
      const to = Math.min(length, from + this.part - this.count);
      channels.forEach((data, c) => {
        const m = (this.memory[c] ??= new Float64Array(4));
        let [a1, a2, b1, b2] = m;
        for (let i = from; i < to; i++) {
          const x = data[i];
          if (Math.abs(x) > this.peak) this.peak = Math.abs(x);
          const y = s[0] * x + a1;
          a1 = s[1] * x - s[3] * y + a2;
          a2 = s[2] * x - s[4] * y;
          const z = h[0] * y + b1;
          b1 = h[1] * y - h[3] * z + b2;
          b2 = h[2] * y - h[4] * z;
          this.sum += z * z;
        }
        m.set([a1, a2, b1, b2]);
      });
      this.count += to - from;
      from = to;
      if (this.count === this.part) { this.loudness.add(this.sum / this.part); this.sum = 0; this.count = 0; }
    }
  }
}
