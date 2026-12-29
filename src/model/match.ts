/** Finds where one recording lies in another one, by comparing how the loudness goes up and down. */

/** Fast Fourier transform in place. The length has to be a power of two. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  const cos = Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n));
  const sin = Float64Array.from({ length: n / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / n));
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const [c, s] = [cos[k * step], -sin[k * step]];
        const [a, b] = [i + k, i + k + half];
        const [x, y] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c];
        re[b] = re[a] - x; im[b] = im[a] - y;
        re[a] += x; im[a] += y;
      }
    }
  }
}

/** For every lag from -b.length to a.length: the sum of a[i + lag] * b[i]. The lag 0 is at index b.length. */
function correlate(a: Float32Array, b: Float32Array): Float64Array {
  let n = 2;
  while (n < a.length + b.length + 1) n *= 2;
  // Two real signals in one transform: a is the real part, b the imaginary one.
  const [re, im] = [new Float64Array(n), new Float64Array(n)];
  re.set(a);
  im.set(b);
  fft(re, im);
  const [pr, pi] = [new Float64Array(n), new Float64Array(n)];
  for (let k = 0; k < n; k++) {
    const m = (n - k) % n;
    const [ar, ai] = [(re[k] + re[m]) / 2, (im[k] - im[m]) / 2];
    const [br, bi] = [(im[k] + im[m]) / 2, (re[m] - re[k]) / 2];
    // a times the mirrored b, and turned over once more, because the way back uses the same transform.
    pr[k] = ar * br + ai * bi;
    pi[k] = -(ai * br - ar * bi);
  }
  fft(pr, pi);
  return Float64Array.from({ length: a.length + b.length + 1 }, (_, i) => pr[(i - b.length + n) % n] / n);
}

/** Only the changes of the loudness count, not how loud the recording is as a whole. */
function changes(power: Float32Array, perSecond: number): Float32Array {
  const db = power.map((p) => Math.max(-60, 10 * Math.log10(p + 1e-9)));
  const near = Math.round(perSecond / 2);
  let sum = 0;
  const total = new Float64Array(db.length + 1);
  db.forEach((v, i) => { sum += v; total[i + 1] = sum; });
  return db.map((v, i) => {
    const [from, to] = [Math.max(0, i - near), Math.min(db.length, i + near)];
    return v - (total[to] - total[from]) / (to - from);
  });
}

export interface Match { lag: number; score: number }
/** `sure`: clearly better than every other place. */
export interface RoughMatch extends Match { sure: boolean }

/**
 * How many values the second one starts after the first one. The score goes to 1 for the same sound.
 * Null when no place is clearly better than all others. With `near`, only lags close to this one are possible.
 * With `weak`, a place that is only a little better is given too, so somebody can be asked.
 */
export function roughMatch(first: Float32Array, second: Float32Array, perSecond: number, near?: { lag: number; most: number }, weak = false): RoughMatch | null {
  const [a, b] = [changes(first, perSecond), changes(second, perSecond)];
  const most = Math.min(a.length, b.length);
  const least = Math.max(perSecond, Math.min(most * 0.5, perSecond * 8)); // so much has to lie over each other
  if (most < perSecond) return null;
  const sums = [a, b].map((list) => { const out = new Float64Array(list.length + 1); list.forEach((v, i) => { out[i + 1] = out[i] + v * v; }); return out; });
  const all = correlate(a, b);
  let best: Match = { lag: 0, score: 0 };
  const scores = new Float32Array(all.length);
  for (let i = 0; i < all.length; i++) {
    const lag = i - b.length;
    if (near && Math.abs(lag - near.lag) > near.most) continue;
    const [from, to] = [Math.max(0, lag), Math.min(a.length, lag + b.length)];
    if (to - from < least) continue;
    const power = (sums[0][to] - sums[0][from]) * (sums[1][to - lag] - sums[1][from - lag]);
    if (power <= (to - from) ** 2) continue; // changes of less than one decibel say nothing
    // A short overlap is similar by chance more easily.
    scores[i] = (all[i] / Math.sqrt(power)) * Math.min(1, 0.75 + (0.25 * (to - from)) / most);
    if (scores[i] > best.score) best = { lag, score: scores[i] };
  }
  let other = 0;
  scores.forEach((s, i) => { if (Math.abs(i - b.length - best.lag) > perSecond * 0.3) other = Math.max(other, s); });
  const sure = best.score > 0.45 && best.score > other * 1.15;
  return sure || (weak && best.score > 0.25) ? { ...best, sure } : null;
}

/** The exact lag in samples near 0, `most` to both sides. Turned over microphones match too. */
export function fineMatch(first: Float32Array, second: Float32Array, most: number): Match {
  let best: Match = { lag: 0, score: 0 };
  const length = Math.min(first.length, second.length) - 2 * most;
  for (let lag = -most; lag <= most; lag++) {
    let [fit, one, two] = [0, 1e-9, 1e-9];
    for (let i = 0; i < length; i++) {
      const [x, y] = [first[most + i + lag], second[most + i]];
      fit += x * y; one += x * x; two += y * y;
    }
    const score = Math.abs(fit) / Math.sqrt(one * two);
    if (score > best.score) best = { lag, score };
  }
  return best;
}
