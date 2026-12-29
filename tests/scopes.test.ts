import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chroma, clipped, H, marksOf, measure, onCircle, SH, SKIN_HUE, SW, W, type Scope } from '../src/model/scopes.ts';

const picture = (at: (x: number, y: number) => number[]) => {
  const d = new Uint8ClampedArray(SW * SH * 4);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) d.set([...at(x, y), 255], (y * SW + x) * 4);
  return d;
};
/** The rows and columns that have something in one channel. */
const lit = (kind: Scope, d: Uint8ClampedArray, c = 0, zoom = 1) => {
  const px = new Uint8ClampedArray(W * H * 4);
  measure(kind, d, px, zoom);
  const out: [number, number][] = [];
  for (let i = 0; i < W * H; i++) if (px[i * 4 + c]) out.push([i % W, Math.floor(i / W)]);
  return out;
};

test('waveform: brighter is higher, and left stays left', () => {
  const now = lit('wave', picture((x) => (x < SW / 2 ? [64, 64, 64] : [191, 191, 191])));
  for (const [x, y] of now) assert.equal(y, Math.round((1 - (x < W / 2 ? 64 : 191) / 255) * (H - 1)));
  assert.equal(new Set(now.map(([x]) => x)).size, W, 'no gaps');
});

test('red, green and blue: beside each other, and over each other', () => {
  const d = picture(() => [255, 128, 0]);
  assert.deepEqual([...new Set(lit('rgb', d, 0).map(([, y]) => y))], [0]);
  assert.deepEqual([...new Set(lit('rgb', d, 2).map(([, y]) => y))], [H - 1]);
  const px = new Uint8ClampedArray(W * H * 4);
  measure('parade', d.subarray(0, SW * 4), px);
  const strongest = (x: number, y: number) => { const i = (y * W + x) * 4; return [0, 1, 2].sort((a, b) => px[i + b] - px[i + a])[0]; };
  assert.deepEqual([strongest(40, 0), strongest(W / 2 + 40, Math.round((1 - 128 / 255) * (H - 1))), strongest(W - 40, H - 1)], [0, 1, 2]);
});

test('color circle: grey is in the middle, red at the right, and skin of every tone lies on its line', () => {
  assert.deepEqual(lit('vector', picture(() => [90, 90, 90])), [[W / 2, H / 2]]);
  assert.ok(lit('vector', picture(() => [200, 0, 0]))[0][0] > W / 2 + 80);
  for (const [r, g, b] of [[224, 172, 140], [141, 85, 54], [255, 219, 190], [90, 56, 37]]) {
    const [u, v] = onCircle(r, g, b);
    const hue = (Math.atan2(v, u) * 180) / Math.PI;
    assert.ok(Math.abs(hue - SKIN_HUE) < 9, `${[r, g, b]} is at ${hue}`);
  }
  const far = (zoom: number) => lit('vector', picture(() => [140, 120, 120]), 0, zoom)[0][0] - W / 2;
  assert.ok(Math.abs(far(4) - 4 * far(1)) <= 4, 'closer');
});

test('chromaticity: white is daylight, and pure red is the corner of Rec.709', () => {
  const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.001, `${a} and ${b}`));
  near(chroma(255, 255, 255), [0.3127, 0.329]);
  near(chroma(255, 0, 0), [0.64, 0.33]);
  near(chroma(0, 255, 0), [0.3, 0.6]);
});

test('lost detail and the numbers of the scales', () => {
  const now = clipped(picture((x, y) => (y < SH / 5 ? [0, 0, 0] : y >= SH * 0.8 ? [255, 120, 0] : [90, 90, 90])));
  assert.deepEqual([now.dark, now.light], [0.2, 0.2]);
  assert.deepEqual([marksOf('ire'), marksOf('8'), marksOf('video')], [[100, 75, 50, 25, 0], [255, 191, 128, 64, 0], [940, 721, 502, 283, 64]]);
});
