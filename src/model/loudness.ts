/** How loud a sound is for the ear, measured like streaming services do (ITU-R BS.1770), and how it is brought to a goal. Works on plain numbers. */

type Channels = readonly ArrayLike<number>[];

/** A filter with the memory of its last two values. */
class Biquad {
  private a = 0;
  private b = 0;
  private by: readonly number[];
  constructor(...by: [b0: number, b1: number, b2: number, a1: number, a2: number]) { this.by = by; }
  run(x: number): number {
    const { by } = this;
    const y = by[0] * x + this.a;
    this.a = by[1] * x - by[3] * y + this.b;
    this.b = by[2] * x - by[4] * y;
    return y;
  }
}

/** The K weighting: high sounds count more, very deep ones hardly. */
function weighting(rate: number): [Biquad, Biquad] {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate);
  let q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  let n = 1 + k / q + k * k;
  const shelf = new Biquad((vh + (vb * k) / q + k * k) / n, (2 * (k * k - vh)) / n, (vh - (vb * k) / q + k * k) / n, (2 * (k * k - 1)) / n, (1 - k / q + k * k) / n);
  k = Math.tan((Math.PI * 38.13547087602444) / rate);
  q = 0.5003270373238773;
  n = 1 + k / q + k * k;
  return [shelf, new Biquad(1, -2, 1, (2 * (k * k - 1)) / n, (1 - k / q + k * k) / n)];
}

const toLufs = (power: number) => -0.691 + 10 * Math.log10(power);
const toPower = (lufs: number) => 10 ** ((lufs + 0.691) / 10);

/** Takes the sound piece by piece. Quiet parts and pauses do not count. */
export class LoudnessMeter {
  /** The highest value, 1 is full. */
  peak = 0;
  private filters: [Biquad, Biquad][];
  private hop: number;
  private hops: number[] = []; // power of each tenth of a second
  private sum = 0;
  private filled = 0;
  constructor(rate: number, channels: number) {
    this.filters = Array.from({ length: channels }, () => weighting(rate));
    this.hop = Math.round(rate / 10);
  }

  push(data: Channels) {
    const length = data[0]?.length ?? 0;
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < this.filters.length; c++) {
        const x = data[c][i];
        const size = Math.abs(x);
        if (size > this.peak) this.peak = size;
        const [shelf, low] = this.filters[c];
        const y = low.run(shelf.run(x));
        this.sum += y * y;
      }
      if (++this.filled === this.hop) { this.hops.push(this.sum / this.hop); this.sum = this.filled = 0; }
    }
  }

  /** Loudness of everything so far, in LUFS. -Infinity when nothing can be heard. */
  lufs(): number {
    const { hops } = this;
    // Blocks of 0.4 seconds, a new one every 0.1 seconds. A very short sound is one block.
    let blocks = hops.slice(3).map((_, i) => (hops[i] + hops[i + 1] + hops[i + 2] + hops[i + 3]) / 4);
    if (!blocks.length) blocks = [(hops.reduce((a, b) => a + b, 0) * this.hop + this.sum) / Math.max(1, hops.length * this.hop + this.filled)];
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const loud = blocks.filter((b) => b > toPower(-70));
    if (!loud.length) return -Infinity;
    const gate = Math.max(mean(loud) / 10, toPower(-70)); // 10 LU below the middle
    return toLufs(mean(loud.filter((b) => b > gate)));
  }
}

export function measureLoudness(data: Channels, rate: number): { lufs: number; peak: number } {
  const meter = new LoudnessMeter(rate, data.length);
  meter.push(data);
  return { lufs: meter.lufs(), peak: meter.peak };
}

const CEILING = 10 ** (-1 / 20); // 1 dB below full

/** Makes a sound louder or quieter. Peaks that would be too loud are turned down softly, starting a moment before them. */
export class Limiter {
  private held: Float32Array[] = []; // got, but not given back yet: it looks this far ahead
  private look: number;
  private rise: number;
  private env = 1;
  private last: Float64Array; // the middle of these is the volume, so it changes without a click
  private place = 0;
  private sum: number;
  private gain: number;
  constructor(rate: number, gain: number) {
    this.gain = gain;
    this.look = Math.round(rate * 0.005);
    this.rise = 1 / (rate * 0.2);
    this.last = new Float64Array(this.look).fill(1);
    this.sum = this.look;
  }

  /** The first answer is a little shorter than the sound, `flush` gives the rest. */
  push(data: Channels): Float32Array[] {
    const { look, gain } = this;
    const all = data.map((d, c) => {
      const old = this.held[c] ?? new Float32Array(0);
      const out = new Float32Array(old.length + d.length);
      out.set(old);
      for (let i = 0; i < d.length; i++) out[old.length + i] = d[i] * gain;
      return out;
    });
    const length = all[0].length;
    const ready = Math.max(0, length - look);
    const wanted = new Float64Array(length);
    for (let i = 0; i < length; i++) {
      let top = 0;
      for (const a of all) top = Math.max(top, Math.abs(a[i]));
      wanted[i] = top > CEILING ? CEILING / top : 1;
    }
    // The lowest volume of the next moments, kept in a list that only goes up.
    const queue: number[] = [];
    let first = 0;
    let next = 0;
    const out = all.map(() => new Float32Array(ready));
    for (let i = 0; i < ready; i++) {
      for (; next < i + look; next++) {
        while (queue.length > first && wanted[queue[queue.length - 1]] >= wanted[next]) queue.pop();
        queue.push(next);
      }
      while (queue[first] < i) first++;
      this.env = Math.min(wanted[queue[first]], this.env + this.rise);
      this.sum += this.env - this.last[this.place];
      this.last[this.place] = this.env;
      this.place = (this.place + 1) % look;
      const volume = Math.min(1, this.sum / look);
      for (let c = 0; c < all.length; c++) out[c][i] = all[c][i] * volume;
    }
    this.held = all.map((a) => a.slice(ready));
    return out;
  }

  flush(): Float32Array[] {
    const size = this.held[0]?.length ?? 0;
    const rest = this.push(this.held.map(() => new Float32Array(this.look)));
    return rest.map((r) => r.slice(0, size));
  }
}
