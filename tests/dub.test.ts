import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dubLines, fitSpeed, MOST_SPEED } from '../src/features/aimodels/dub.ts';

test('a line that fits is read at normal speed', () => {
  assert.deepEqual(fitSpeed(2, 3), { speed: 1, over: false });
});

test('a long line is read faster to fit its time', () => {
  const { speed, over } = fitSpeed(3.3, 3);
  assert.ok(Math.abs(speed - 1.1) < 1e-9);
  assert.equal(over, false);
});

test('a line that is much too long reaches the speed limit and is marked', () => {
  assert.deepEqual(fitSpeed(6, 3), { speed: MOST_SPEED, over: true });
});

test('dub lines skip empty text and keep the order of time', () => {
  const lines = dubLines([{ text: 'b', at: 5, end: 6 }, { text: ' ', at: 1, end: 2 }, { text: 'a', at: 2, end: 3 }]);
  assert.deepEqual(lines.map((l) => l.text), ['a', 'b']);
});
