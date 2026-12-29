import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fewer, followKeys, followMask, pathKeys, steady, type Spot } from '../src/model/follow.ts';
import { drawnMask } from '../src/model/masks.ts';
import { newItem, posed, type Steady } from '../src/model/project.ts';
import { steadyPoint } from '../src/model/steady.ts';

const line = (n: number): Spot[] => Array.from({ length: n }, (_, i) => ({ time: i / 30, x: 0.2 + i / 100, y: 0.5, size: 1 + i / 30 }));

test('a straight way needs only its ends, a corner stays', () => {
  assert.equal(fewer(line(30)).length, 2);
  const bent = [...line(16), ...line(15).reverse().map((s, i) => ({ ...s, time: (16 + i) / 30 }))];
  const few = fewer(bent);
  assert.equal(few.length, 3);
  assert.ok(Math.abs(few[1].x - 0.35) < 0.011);
});

test('steady takes away trembling and keeps the ends', () => {
  const shaking = line(30).map((s, i) => ({ ...s, y: 0.5 + (i % 2 ? 0.01 : -0.01) }));
  const calm = steady(shaking);
  assert.deepEqual([calm[0].x, calm.at(-1)!.x], [shaking[0].x, shaking.at(-1)!.x]);
  assert.ok(calm.slice(3, -3).every((s) => Math.abs(s.y - 0.5) < 0.002));
});

test('a clip keeps its distance to what it follows, and can grow with it', () => {
  const item = newItem({ type: 'text', name: 'T', at: 0, end: 1, x: 0.4, y: 0.3 });
  const own = { ...item, ...followKeys(item, line(31), 0, false) };
  const late = posed(own, 0.99);
  assert.ok(Math.abs(late.x - (0.4 + 0.297)) < 0.01 && Math.abs(late.y - 0.3) < 1e-6 && late.scale === 1);
  const grown = posed({ ...item, ...followKeys(item, line(31), 0, true) }, 0.99);
  assert.ok(Math.abs(grown.scale - 1.99) < 0.03);
  assert.ok(Math.abs(grown.y - (0.5 - 0.2 * 1.99)) < 0.01, 'the distance grows with it');
});

test('a mask follows with keyframes for its place, and for its size only when asked', () => {
  const item = newItem({ type: 'video', name: 'V', at: 2, end: 1, masks: [{ id: 'other', name: 'Mask 1', how: 'add', shape: 'rect', x: 0.5, y: 0.5, w: 1, h: 1, turn: 0, feather: 0, invert: false }, { id: 'm', name: 'Mask 2', how: 'both', shape: 'circle', x: 0.2, y: 0.5, w: 0.1, h: 0.2, turn: 0, feather: 0, invert: false }] });
  const spots = line(30).map((s) => ({ ...s, time: s.time + 2 }));
  const own = { ...item, ...followMask(item, 'm', spots, 2, true) };
  const [other, mask] = posed(own, 2 + 29 / 30).masks!;
  assert.equal(other.x, 0.5, 'the other mask stays');
  assert.ok(Math.abs(mask!.x - 0.49) < 0.005 && Math.abs(mask!.w - 0.1 * (1 + 29 / 30)) < 0.005);
  assert.deepEqual(Object.keys(followMask(item, 'm', spots, 2, false).auto!), ['masks.m.x', 'masks.m.y']);
});

test('a drawn line becomes a box and points inside it, and a drawn way becomes keyframes at an even speed', () => {
  const m = drawnMask([[0.2, 0.2], [0.6, 0.2], [0.4, 0.8]]);
  assert.deepEqual([m.x, m.y, m.w, m.h].map((v) => Math.round(v * 100)), [40, 50, 40, 60]);
  assert.deepEqual(m.points.map((p) => p.map(Math.round)), [[-1, -1], [1, -1], [0, 1]]);
  const item = newItem({ type: 'image', name: 'I', at: 5, end: 4 });
  const keys = pathKeys(item, [[0, 0], [0.3, 0], [0.3, 0.1]]);
  assert.deepEqual(keys.auto!.x.map((k) => Math.round(k.at * 100) / 100), [0, 3, 4]);
});

test('a place in a shaky file is found in the steady picture, and back', () => {
  const s: Steady = { strength: 100, from: 0, to: 2, zoom: 1.2, split: 1, at: [0, 1], x: [0.05, 0], y: [-0.02, 0], turn: [4, 0] };
  const there = steadyPoint(s, 0, 0.3, 0.7, 16 / 9);
  assert.ok(Math.abs(there[1] - 0.7) > 0.005);
  const back = steadyPoint(s, 0, ...there, 16 / 9, true);
  assert.ok(Math.abs(back[0] - 0.3) < 1e-9 && Math.abs(back[1] - 0.7) < 1e-9);
  assert.deepEqual(steadyPoint(undefined, 0, 0.3, 0.7, 1), [0.3, 0.7]);
});
