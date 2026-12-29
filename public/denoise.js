// Takes steady noise (fan, hiss, hum) out of a sound. Runs on the audio thread, in playback and in an export.
// It learns how loud each frequency is in the quietest moments and turns that part down.
// It takes the echo of a room away too: what a room adds now is what was heard a moment ago, only quieter by a known part.
// Both in one place, because each trip to frequencies and back makes the sound late.
const N = 1024;
const HOP = N / 4;
/** The quietest moment is searched in the last one to two blocks of this many windows (2 s at 48 kHz). */
const BLOCK = 375;
/** What comes later than this many windows (48 ms) is the echo of the room. Sooner it belongs to the voice. */
/** So much of each sound goes into the echo of the room. */
const INTO = 0.05;
/** The echo is taken away more than it is guessed. */
const OVER = 3;
const LATE = Math.round((0.048 * sampleRate) / HOP);
const cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N));
const sin = Float32Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N));
const win = Float32Array.from({ length: N }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)));

function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const step = N / len;
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step];
        const s = -sin[k * step];
        const a = i + k;
        const b = a + half;
        const xr = re[b] * c - im[b] * s;
        const xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

class Channel {
  constructor() {
    this.input = new Float32Array(N);
    this.output = new Float32Array(N);
    this.power = new Float32Array(N / 2 + 1);
    this.calm = new Float32Array(N / 2 + 1); // the loudness, smoothed for longer
    this.least = new Float32Array(N / 2 + 1); // its lowest value in this block
    this.before = new Float32Array(N / 2 + 1); // and in the block before
    this.gain = new Float32Array(N / 2 + 1).fill(1);
    this.re = new Float32Array(N);
    this.im = new Float32Array(N);
    this.full = 0; // windows since the last silence, the first ones are only partly filled
    this.count = 0;
    this.past = Array.from({ length: LATE }, () => new Float32Array(N / 2 + 1)); // how loud the echo of the room was in the last windows
    this.echo = new Float32Array(N / 2 + 1);
    this.turn = 0;
  }

  /** Takes HOP new samples (already at the end of `input`) and adds one window to `output`. */
  hop(amount, room, seconds) {
    const old = this.past[this.turn];
    this.turn = (this.turn + 1) % LATE;
    const { re, im, power, calm, least, before, gain, echo } = this;
    let loud = 0;
    for (let i = 0; i < N; i++) { re[i] = this.input[i] * win[i]; im[i] = 0; loud = Math.max(loud, Math.abs(re[i])); }
    if (loud > 1e-6) {
      fft(re, im);
      const floor = 1 - 0.96 * amount;
      // A room is 60 dB quieter after `seconds`.
      const fall = 10 ** ((-6 * HOP) / sampleRate / seconds);
      const late = OVER * room * fall ** (LATE - 1);
      const quietest = (1 - 0.9 * room) ** 2;
      const fresh = ++this.full <= 4 && !this.count;
      const learn = this.full > 4;
      const turn = learn && this.count++ % BLOCK === 0;
      for (let k = 0; k <= N / 2; k++) {
        const now = re[k] * re[k] + im[k] * im[k];
        power[k] = fresh ? now : power[k] * 0.8 + now * 0.2;
        calm[k] = fresh ? now : calm[k] * 0.95 + now * 0.05;
        if (turn) { before[k] = this.count > 1 ? least[k] : calm[k]; least[k] = calm[k]; }
        else if (learn && calm[k] < least[k]) least[k] = calm[k];
        const noise = this.count ? Math.min(least[k], before[k]) : 0;
        const dry = Math.max(quietest, 1 - (late * old[k]) / Math.max(1e-12, power[k]));
        const want = Math.sqrt(Math.max(floor * floor, 1 - (3 * noise) / Math.max(1e-12, power[k])) * dry);
        old[k] = echo[k] = fall * ((1 - INTO) * echo[k] + INTO * power[k]);
        gain[k] = gain[k] * 0.4 + want * 0.6;
        re[k] *= gain[k]; im[k] *= gain[k];
        if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
      }
      // Back to sound: the same transform on the mirrored values.
      for (let i = 0; i < N; i++) im[i] = -im[i];
      fft(re, im);
      for (let i = 0; i < N; i++) this.output[i] += (re[i] / N) * win[i] * 0.5;
    } else { this.full = 0; old.fill(0); this.echo.fill(0); }
  }
}

registerProcessor('denoise', class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [
    { name: 'amount', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    { name: 'room', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    { name: 'seconds', defaultValue: 0.5, minValue: 0.1, maxValue: 3, automationRate: 'k-rate' },
  ]; }

  constructor() {
    super();
    this.channels = [];
    this.at = 0; // samples since the last window
    this.port.onmessage = () => { this.gone = true; };
  }

  process([input], [output], { amount, room, seconds }) {
    const size = output[0].length;
    output.forEach((out, c) => {
      const ch = (this.channels[c] ??= new Channel());
      const src = input[c] ?? input[0];
      for (let i = 0; i < size; i++) {
        ch.input[N - HOP + this.at + i] = src ? src[i] : 0;
        out[i] = ch.output[this.at + i];
      }
    });
    this.at += size;
    if (this.at >= HOP) {
      this.at = 0;
      for (const ch of this.channels) {
        ch.output.copyWithin(0, HOP);
        ch.output.fill(0, N - HOP);
        ch.hop(amount[0], room[0], seconds[0]);
        ch.input.copyWithin(0, HOP);
      }
    }
    return !this.gone;
  }
});
