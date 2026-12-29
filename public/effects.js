// Sound effects that Web Audio does not have. They run on the audio thread, in playback and in an export.

/** Ends when its clip is gone. Else it would run until the app is closed. */
class Effect extends AudioWorkletProcessor {
  constructor() {
    super();
    this.port.onmessage = () => { this.gone = true; };
  }
}

const RING = 8192; // samples that are kept, a power of two
const near = (buffer, at) => {
  // The value between two samples: a curve through the four around it.
  const i = Math.floor(at);
  const k = at - i;
  const [a, b, c, d] = [buffer[(i - 1) & (RING - 1)], buffer[i & (RING - 1)], buffer[(i + 1) & (RING - 1)], buffer[(i + 2) & (RING - 1)]];
  return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
};

/**
 * Another pitch at the same speed. It reads the last moments of the sound faster or slower than they come in.
 * When it gets too far away it jumps, to the place where the wave looks the most like where it was.
 */
registerProcessor('pitch', class extends Effect {
  static get parameterDescriptors() { return [{ name: 'ratio', defaultValue: 1, minValue: 0.5, maxValue: 2, automationRate: 'k-rate' }]; }

  constructor() {
    super();
    this.rings = [];
    this.mono = new Float32Array(RING);
    this.at = RING; // the next sample to write
    this.behind = 0; // how far the reading place is behind
    this.old = null; // the reading place before the jump, while both are heard
    const ms = sampleRate / 1000;
    this.blend = Math.round(8 * ms);
    this.look = Math.round(10 * ms); // the wave that is compared
    this.least = Math.round(8 * ms); // a jump has at least this length
    this.most = Math.round(26 * ms);
  }

  /** The length of a jump after which the wave goes on like before. `way`: 1 to older sound, -1 to newer. */
  jump(way) {
    const { mono, look, least, most } = this;
    const from = Math.floor(this.at - this.behind);
    const fit = (d, step) => {
      let [sum, power] = [0, 1e-9];
      for (let i = 1; i <= look; i += step) {
        const [a, b] = [mono[(from - i) & (RING - 1)], mono[(from - i - way * d) & (RING - 1)]];
        sum += a * b;
        power += b * b;
      }
      return sum / Math.sqrt(power);
    };
    let [best, found] = [-Infinity, least];
    for (let d = least; d <= most; d += 4) { const f = fit(d, 4); if (f > best) { best = f; found = d; } }
    best = -Infinity;
    const middle = found;
    for (let d = Math.max(least, middle - 4); d <= middle + 4; d++) { const f = fit(d, 2); if (f > best) { best = f; found = d; } }
    return found;
  }

  process([input], [output], { ratio: [ratio] }) {
    const size = output[0].length;
    const mask = RING - 1;
    const least = Math.max(4, (ratio - 1) * this.blend + 4); // so the old place does not run into the newest sample
    if (!this.behind) this.behind = least;
    for (let i = 0; i < size; i++) {
      const at = (this.at + i) & mask;
      let sum = 0;
      output.forEach((_, c) => {
        const ring = (this.rings[c] ??= new Float32Array(RING));
        const src = input[c] ?? input[0];
        sum += ring[at] = src ? src[i] : 0;
      });
      this.mono[at] = sum;
    }
    // One sample after the other: the reading place moves by `ratio`, the writing place by one.
    for (let i = 0; i < size; i++) {
      const now = this.at + i;
      let k = 1;
      if (this.old) { k = this.old.left / this.blend; this.old.left--; }
      const place = now - this.behind;
      for (let c = 0; c < output.length; c++) {
        const own = near(this.rings[c], place);
        output[c][i] = this.old ? own * (1 - k) + near(this.rings[c], now - this.old.behind) * k : own;
      }
      this.behind += 1 - ratio;
      // When a keyframe turns the pitch up at once, the old place would run into sound that has not come yet.
      if (this.old) { this.old.behind = Math.max(2, this.old.behind + 1 - ratio); if (this.old.left <= 0) this.old = null; }
      const [low, high] = [this.behind < least, this.behind > least + this.most * 1.2];
      if (!this.old && ((ratio > 1 && low) || (ratio < 1 && high) || (ratio === 1 && high))) {
        const before = this.at;
        this.at = now;
        const by = this.jump(ratio > 1 ? 1 : -1);
        this.at = before;
        this.old = { behind: this.behind, left: this.blend };
        this.behind = Math.max(3, this.behind + (ratio > 1 ? by : -by));
      }
    }
    this.at += size;
    if (this.at > 1e9) this.at = (this.at & mask) + RING;
    return !this.gone;
  }
});

/** Turns the high part down while it is a large part of the sound, like in an S. */
registerProcessor('hiss', class extends Effect {
  static get parameterDescriptors() { return [
    { name: 'amount', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    { name: 'hz', defaultValue: 5000, minValue: 1000, maxValue: 12000, automationRate: 'k-rate' },
  ]; }

  constructor() {
    super();
    this.memory = [];
    this.high = 0;
    this.all = 0;
    this.gain = 1;
  }

  /** High pass at this frequency. */
  from(hz) {
    if (hz === this.hz) return;
    this.hz = hz;
    const w = (2 * Math.PI * hz) / sampleRate;
    const n = 1 + Math.sin(w) / Math.SQRT2;
    this.b = (1 + Math.cos(w)) / 2 / n;
    this.a1 = (-2 * Math.cos(w)) / n;
    this.a2 = (1 - Math.sin(w) / Math.SQRT2) / n;
  }

  process([input], [output], { amount: [amount], hz: [hz] }) {
    this.from(hz);
    const size = output[0].length;
    const [fast, slow] = [1 - Math.exp(-1 / (0.002 * sampleRate)), 1 - Math.exp(-1 / (0.03 * sampleRate))];
    for (let i = 0; i < size; i++) {
      let [high, all] = [0, 0];
      for (let c = 0; c < output.length; c++) {
        const src = input[c] ?? input[0];
        const x = src ? src[i] : 0;
        const m = (this.memory[c] ??= new Float64Array(3));
        const y = this.b * x + m[0];
        m[0] = -2 * this.b * x - this.a1 * y + m[1];
        m[1] = this.b * x - this.a2 * y;
        m[2] = y;
        output[c][i] = x;
        high += y * y;
        all += x * x;
      }
      this.high += (high - this.high) * fast;
      this.all += (all - this.all) * fast;
      const part = Math.sqrt(this.high / (this.all + 1e-9));
      const over = Math.max(0, Math.min(1, (part - 0.3) / 0.35));
      const want = 1 - over * amount * 0.92;
      this.gain += (want - this.gain) * (want < this.gain ? fast : slow);
      for (let c = 0; c < output.length; c++) output[c][i] -= (1 - this.gain) * this.memory[c][2];
    }
    return !this.gone;
  }
});

const decibel = (v) => 20 * Math.log10(v + 1e-9);
const values = (all) => Object.entries(all).map(([name, [defaultValue, minValue, maxValue]]) => ({ name, defaultValue, minValue, maxValue, automationRate: 'k-rate' }));
/** How far a value goes to its goal with each sample, to be nearly there after this time. */
const pace = (seconds) => 1 - Math.exp(-1 / (Math.max(seconds, 1e-4) * sampleRate));

/** Both sides are turned up and down together, by how loud the louder one is. `next` gives the change in decibel. */
class Turner extends Effect {
  constructor() {
    super();
    this.high = 0; // how loud it is now
    this.db = 0;
  }

  run([input], [output], fall, next, blend) {
    const drop = 1 - pace(fall);
    const size = output[0].length;
    for (let i = 0; i < size; i++) {
      let top = 0;
      for (const data of input) top = Math.max(top, Math.abs(data[i]));
      this.high = Math.max(top, this.high * drop);
      const gain = blend(10 ** (next(decibel(this.high)) / 20), (i + 1) / size);
      for (let c = 0; c < output.length; c++) { const src = input[c] ?? input[0]; output[c][i] = src ? src[i] * gain : 0; }
    }
    return !this.gone;
  }
}

/** A compressor with its own values. What is louder than `at` only gets louder by 1/ratio. `mix`: how much of it is heard next to the sound as it was. */
registerProcessor('press', class extends Turner {
  static get parameterDescriptors() { return values({ mix: [1, 0, 1], at: [-24, -80, 0], ratio: [4, 1, 50], knee: [6, 0, 40], in: [0.005, 0, 1], out: [0.15, 0, 5], gain: [0, -24, 36] }); }

  process(input, output, p) {
    const [at, ratio, knee, gain, mix] = [p.at[0], p.ratio[0], p.knee[0], p.gain[0], p.mix[0]];
    const [down, up] = [pace(p.in[0]), pace(p.out[0])];
    const from = this.last ?? { gain, mix };
    this.last = { gain, mix };
    return this.run(input, output, 0.02, (level) => {
      const over = level - at;
      const part = over <= -knee / 2 ? 0 : over >= knee / 2 ? over : (over + knee / 2) ** 2 / (2 * knee);
      const want = -part * (1 - 1 / ratio);
      this.db += (want - this.db) * (want < this.db ? down : up);
      return this.db;
    }, (turned, k) => {
      const m = from.mix + (mix - from.mix) * k;
      return 1 - m + m * turned * 10 ** ((from.gain + (gain - from.gain) * k) / 20);
    });
  }
});

/** Makes the pauses quieter. `slope` 0: all of them by `floor`. 1: the quieter they are, the more. */
registerProcessor('gate', class extends Turner {
  static get parameterDescriptors() { return values({ floor: [0, -80, 0], slope: [0, 0, 1], at: [-45, -90, 0], in: [0.002, 0, 1], hold: [0.1, 0, 2], out: [0.15, 0, 5] }); }

  process(input, output, p) {
    const [floor, slope, at] = [p.floor[0], p.slope[0], p.at[0]];
    const [up, down] = [pace(p.in[0]), pace(p.out[0])];
    const hold = p.hold[0] * sampleRate;
    return this.run(input, output, 0.01, (level) => {
      // Once open it closes 3 dB lower. Else it would flutter at the edge.
      if (level >= at - (this.open ? 3 : 0)) { this.open = true; this.wait = hold; } else if (!(--this.wait > 0)) this.open = false;
      const want = this.open ? 0 : slope ? Math.max(floor, Math.min(0, level - at)) : floor;
      this.db += (want - this.db) * (want > this.db ? up : down);
      return this.db;
    }, (gain) => gain);
  }
});

/** Makes the sound louder, but never lets it over `top`, normally -1 dB. It hears 3 ms ahead, so a loud moment is turned down before it comes. */
registerProcessor('limit', class extends Effect {
  static get parameterDescriptors() { return [
    { name: 'drive', defaultValue: 1, minValue: 1, maxValue: 16, automationRate: 'k-rate' },
    // 1 with keyframes: then the first 5% of the amount bring the limiter in, so it is like not there at 0.
    { name: 'top', defaultValue: -1, minValue: -24, maxValue: 0, automationRate: 'k-rate' },
    { name: 'moves', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
  ]; }

  constructor() {
    super();
    this.size = Math.round(0.003 * sampleRate);
    this.held = []; // the sound that waits
    this.need = new Float32Array(this.size).fill(1);
    this.soft = new Float32Array(this.size).fill(1);
    this.sum = this.size;
    this.at = 0;
    this.gain = 1;
  }

  process([input], [output], { drive: [drive], moves: [moves], top: [most] }) {
    const { size, need, soft } = this;
    const now = { drive, part: moves ? Math.min(1, Math.log10(drive) * (20 / 18 / 0.05)) : 1 };
    const { drive: drive0, part: part0 } = this.last ?? now; // from there in a straight line, because steps would be heard
    this.last = now;
    const back = 1 - Math.exp(-1 / (0.08 * sampleRate));
    const top = 10 ** (most / 20);
    for (let i = 0; i < output[0].length; i++) {
      const k = (i + 1) / output[0].length;
      const by = drive0 + (drive - drive0) * k;
      const part = part0 + (now.part - part0) * k;
      let peak = 0;
      for (let c = 0; c < output.length; c++) {
        const src = input[c] ?? input[0];
        const held = (this.held[c] ??= new Float32Array(size));
        const x = (src ? src[i] : 0) * by;
        held[this.at] = x;
        output[c][i] = held[(this.at + 1) % size];
        peak = Math.max(peak, Math.abs(x));
      }
      need[this.at] = peak > top ? top / peak : 1;
      let least = 1;
      for (let k = 0; k < size; k++) if (need[k] < least) least = need[k];
      this.gain = Math.min(least, this.gain + (1 - this.gain) * back);
      this.sum += this.gain - soft[this.at];
      soft[this.at] = this.gain;
      const down = 1 - part + (part * this.sum) / size;
      for (let c = 0; c < output.length; c++) output[c][i] *= down;
      this.at = (this.at + 1) % size;
    }
    // Small errors would add up over hours.
    if (this.at < 128) this.sum = soft.reduce((a, b) => a + b, 0);
    return !this.gone;
  }
});

/** Measures what is heard: ten times a second the power for the loudness (the filters come from model/loudness.ts) and the highest sample. */
registerProcessor('loud', class extends Effect {
  constructor({ processorOptions }) {
    super();
    this.filters = processorOptions.filters;
    this.memory = [];
    this.part = Math.round(sampleRate / 10);
    this.sum = 0;
    this.peak = 0;
    this.count = 0;
  }

  process([input]) {
    const [s, h] = this.filters;
    const size = input[0]?.length ?? 128;
    input.forEach((data, c) => {
      const m = (this.memory[c] ??= new Float64Array(4));
      for (let i = 0; i < size; i++) {
        const x = data[i];
        this.peak = Math.max(this.peak, Math.abs(x));
        const y = s[0] * x + m[0];
        m[0] = s[1] * x - s[3] * y + m[1];
        m[1] = s[2] * x - s[4] * y;
        const z = h[0] * y + m[2];
        m[2] = h[1] * y - h[3] * z + m[3];
        m[3] = h[2] * y - h[4] * z;
        this.sum += z * z;
      }
    });
    this.count += size;
    if (this.count >= this.part) {
      this.port.postMessage({ power: this.sum / this.count, peak: this.peak });
      this.sum = this.peak = this.count = 0;
    }
    return !this.gone;
  }
});
