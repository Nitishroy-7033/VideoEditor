/** Changes the speed of a sound but not its pitch, as a media element does while playing. */

const GRAIN = 0.04; // seconds
const SEARCH = 0.01;

/** A speed that changes: how long the result is, and which second of the sound is heard at each moment. */
export interface Course { seconds: number; at(time: number): number }

/**
 * Takes short pieces of the sound and lays them over each other at another distance.
 * Each piece is moved a little to where it fits the last one best (WSOLA).
 */
export function stretch(channels: Float32Array[], rate: number, speed: number | Course): Float32Array[] {
  const length = channels[0]?.length ?? 0;
  if (speed === 1 || !length) return channels;
  const even = typeof speed === 'number';
  const size = Math.round((GRAIN * rate) / 2) * 2;
  const hop = size / 2;
  const seek = Math.round(SEARCH * rate);
  const total = Math.round(even ? length / speed : speed.seconds * rate);
  const out = channels.map(() => new Float32Array(total + size));
  const fade = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const mix = channels.length === 1 ? channels[0] : channels[0].map((v, i) => v + channels[1][i]);
  let last = 0; // where the piece before came from
  for (let to = 0; to < total; to += hop) {
    const ideal = Math.round(even ? to * speed : speed.at(to / rate) * rate);
    let from = ideal;
    if (to) {
      const follow = last + hop; // what would come next without a cut
      let best = -Infinity;
      for (let d = -seek; d <= seek; d += 2) {
        const at = ideal + d;
        if (at < 0 || at + hop > length || follow + hop > length) continue;
        let fit = 0;
        let power = 1e-9;
        for (let i = 0; i < hop; i += 4) { fit += mix[at + i] * mix[follow + i]; power += mix[at + i] ** 2; }
        fit /= Math.sqrt(power);
        if (fit > best) { best = fit; from = at; }
      }
    }
    last = from;
    channels.forEach((src, c) => {
      for (let i = 0; i < size; i++) {
        const v = src[from + i];
        // The very first half has nothing before it to blend with.
        if (v !== undefined) out[c][to + i] += v * (!to && i < hop ? 1 : fade[i]);
      }
    });
  }
  return out.map((o) => o.subarray(0, total));
}
