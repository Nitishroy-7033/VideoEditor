/** Repeating movements: how many rounds of one are over. */
import { eased, valueAt, type Item, type Stop } from './project.ts';

const PARTS = 128; // of the way from one keyframe to the next
const LEAST = 0.1; // seconds for one round

/** The rounds in a small part of the way between two keyframes of the seconds, with Simpson's rule. `from` and `to` go from 0 to 1. */
function small(a: Stop, b: Stop, from: number, to: number): number {
  const rate = (k: number) => 1 / Math.max(LEAST, a.value + (b.value - a.value) * eased(a, k));
  return ((rate(from) + 4 * rate((from + to) / 2) + rate(to)) * (to - from) * (b.at - a.at)) / 6;
}

/** For each keyframe the rounds since the first one, up to every part of its way. Every drawn picture asks for it, and a list of keyframes never changes. */
const sums = new WeakMap<Stop[], number[][]>();
function sumsOf(stops: Stop[]): number[][] {
  let all = sums.get(stops);
  if (!all) {
    let sum = 0;
    all = stops.map((a, n) => (n + 1 < stops.length ? [sum, ...Array.from({ length: PARTS }, (_, i) => (sum += small(a, stops[n + 1], i / PARTS, (i + 1) / PARTS)))] : [sum]));
    sums.set(stops, all);
  }
  return all;
}

/** The rounds from the first keyframe to this moment of the clip. Below zero before it. */
function until(stops: Stop[], at: number): number {
  const next = stops.findIndex((s) => s.at > at);
  if (next === 0) return (at - stops[0].at) / Math.max(LEAST, stops[0].value);
  const n = next < 0 ? stops.length - 1 : next - 1;
  const [a, own] = [stops[n], sumsOf(stops)[n]];
  if (next < 0) return own[0] + (at - a.at) / Math.max(LEAST, a.value);
  const k = (at - a.at) / (stops[next].at - a.at);
  const part = Math.min(PARTS - 1, Math.floor(k * PARTS));
  return own[part] + small(a, stops[next], part / PARTS, k);
}

/**
 * How many rounds of its repeating movement a clip has made at this time. When the seconds for one round change, the rounds are added up:
 * the time divided by the seconds of this moment would jump back and forth.
 */
export function roundsAt(item: Item, time: number): number {
  const stops = item.auto?.['loop.seconds'];
  return stops?.length ? until(stops, time - item.at) - until(stops, 0) : (time - item.at) / Math.max(LEAST, valueAt(item, 'loop.seconds', time));
}
