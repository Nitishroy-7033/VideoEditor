/** Who says which subtitle, when all people are on one recording. It compares the sound of the voices. A guess, made to be corrected. */

export const VOICE_RATE = 16000;
const FRAME = 400;
const STEP = 160;
const SIZE = 512;
const BANDS = 24;
const PARTS = 13;

const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
const hertz = (m: number) => 700 * (10 ** (m / 2595) - 1);
const edges = Array.from({ length: BANDS + 2 }, (_, i) => Math.floor(((SIZE + 1) * hertz(mel(80) + (i * (mel(7600) - mel(80))) / (BANDS + 1))) / VOICE_RATE));
const windowed = Float32Array.from({ length: FRAME }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));

/** The strength of every frequency. In place, SIZE is a power of two. */
function power(re: Float32Array): Float32Array {
  const im = new Float32Array(SIZE);
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const turn = (-2 * Math.PI) / len;
    for (let i = 0; i < SIZE; i += len) for (let k = 0; k < len / 2; k++) {
      const [c, s] = [Math.cos(turn * k), Math.sin(turn * k)];
      const [a, b] = [i + k, i + k + len / 2];
      const [x, y] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c];
      re[b] = re[a] - x; im[b] = im[a] - y;
      re[a] += x; im[a] += y;
    }
  }
  return re.map((v, i) => v * v + im[i] * im[i]);
}

/** How high the voice is, or 0 when this moment has no tone. */
function pitch(data: Float32Array, at: number): number {
  let best = 0;
  let lag = 0;
  let own = 0;
  for (let i = 0; i < FRAME; i++) own += data[at + i] ** 2;
  for (let l = 40; l <= 228; l++) { // 400 to 70 Hz
    if (at + l + FRAME > data.length) break;
    let sum = 0;
    let other = 0;
    for (let i = 0; i < FRAME; i++) { sum += data[at + i] * data[at + i + l]; other += data[at + i + l] ** 2; }
    const like = sum / Math.sqrt(own * other + 1e-9);
    if (like > best) { best = like; lag = l; }
  }
  return best > 0.55 ? VOICE_RATE / lag : 0;
}

/** What a voice sounds like: numbers that are close for the same person. Null when there is too little to hear. */
export function voicePrint(data: Float32Array): number[] | null {
  const frames: number[][] = [];
  const tones: number[] = [];
  let loudest = 0;
  const loud: number[] = [];
  for (let at = 0; at + FRAME <= data.length; at += STEP) {
    let sum = 0;
    for (let i = 0; i < FRAME; i++) sum += data[at + i] ** 2;
    loud.push(sum);
    loudest = Math.max(loudest, sum);
  }
  if (loudest < 1e-4) return null;
  loud.forEach((sum, n) => {
    if (sum < loudest * 0.02) return; // a pause
    const at = n * STEP;
    const re = new Float32Array(SIZE);
    for (let i = 0; i < FRAME; i++) re[i] = (data[at + i] - 0.97 * (data[at + i - 1] ?? 0)) * windowed[i];
    const strength = power(re);
    const bands = Array.from({ length: BANDS }, (_, b) => {
      let v = 0;
      for (let k = edges[b]; k < edges[b + 2]; k++) v += strength[k] * (k < edges[b + 1] ? (k - edges[b]) / Math.max(1, edges[b + 1] - edges[b]) : (edges[b + 2] - k) / Math.max(1, edges[b + 2] - edges[b + 1]));
      return Math.log(v + 1e-8);
    });
    // Without the first part, which is only how loud it is.
    frames.push(Array.from({ length: PARTS }, (_, c) => bands.reduce((s, v, b) => s + v * Math.cos((Math.PI * (c + 1) * (b + 0.5)) / BANDS), 0) / BANDS));
    if (n % 4 === 0) { const hz = pitch(data, at); if (hz) tones.push(hz); }
  });
  if (frames.length < 12) return null;
  const mean = Array.from({ length: PARTS }, (_, c) => frames.reduce((s, f) => s + f[c], 0) / frames.length);
  tones.sort((a, b) => a - b);
  // The height of the voice tells people apart best, so it counts more. Without a tone it takes a middle one.
  return [...mean, Math.log2((tones[Math.floor(tones.length / 2)] ?? 160) / 160) * 1.5];
}

const apart = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));

/** Puts the prints into `count` groups. Gives the number of the group for each, in the order they are first heard. Those without a print get that of the one before. */
export function groupVoices(prints: (number[] | null)[], count: number): number[] {
  let groups = prints.flatMap((p, i) => (p ? [{ all: [i], middle: p }] : []));
  while (groups.length > Math.max(1, count)) {
    let best = [0, 1];
    let least = Infinity;
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      const [m, n] = [groups[a].all.length, groups[b].all.length];
      // Two large groups are joined later than two small ones, so one odd sentence does not become a person.
      const v = apart(groups[a].middle, groups[b].middle) * Math.sqrt((m * n) / (m + n));
      if (v < least) { least = v; best = [a, b]; }
    }
    const [a, b] = best.map((i) => groups[i]);
    const [m, n] = [a.all.length, b.all.length];
    const both = { all: [...a.all, ...b.all], middle: a.middle.map((v, i) => (v * m + b.middle[i] * n) / (m + n)) };
    groups = groups.flatMap((g) => (g === b ? [] : g === a ? [both] : [g]));
  }
  groups.sort((a, b) => Math.min(...a.all) - Math.min(...b.all));
  let last = 0;
  return prints.map((_, i) => { const n = groups.findIndex((g) => g.all.includes(i)); if (n >= 0) last = n; return last; });
}
