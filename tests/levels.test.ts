// The movement of the sound meters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOOR, levelPlace, moveLevel, SILENT, toDb, type LevelState } from '../src/editor/levels.ts';

const run = (from: LevelState, loud: number, seconds: number, perSecond: number) => {
  let s = from;
  for (let i = 0; i < Math.round(seconds * perSecond); i++) s = moveLevel(s, loud, 1 / perSecond);
  return s;
};

test('dB and places: silence is the floor, full is the end, louder stays inside', () => {
  assert.equal(toDb(0), FLOOR);
  assert.equal(toDb(1), 0);
  assert.equal(levelPlace(FLOOR), 0);
  assert.equal(levelPlace(-30), 0.5);
  assert.equal(levelPlace(6), 1);
});

test('it rises almost at once and falls slowly', () => {
  const loud = run(SILENT, 1, 0.1, 60);
  assert.ok(loud.level > -1);
  const later = run(loud, 0, 0.5, 60);
  assert.ok(later.level < loud.level && later.level > -20);
  assert.equal(run(loud, 0, 5, 60).level, FLOOR);
});

test('it falls the same on a slow and on a fast screen', () => {
  const from = { level: 0, hold: 0, held: 0 };
  assert.ok(Math.abs(run(from, 0, 1, 30).level - run(from, 0, 1, 144).level) < 0.01);
});

test('the line stays at the loudest moment, then falls, and never below the sound', () => {
  const from = { level: -6, hold: -6, held: 0 };
  assert.equal(run(from, 0.01, 1, 60).hold, -6);
  assert.ok(run(from, 0.01, 2.5, 60).hold < -6);
  assert.equal(run(from, 0.1, 10, 60).hold, toDb(0.1));
});

test('a long pause does not make it jump', () => {
  assert.ok(moveLevel({ level: 0, hold: 0, held: 0 }, 0, 60).level > -3);
});
