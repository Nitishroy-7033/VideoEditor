import assert from 'node:assert/strict';
import { test } from 'node:test';
import { back, bentGrid, cornerPoints, FLAT, isBent, isFace, sized, through, times } from '../src/model/corners.ts';
import { uneffected } from '../src/model/effects.ts';
import { isFade, isLoose, shapeLine } from '../src/model/masks.ts';
import { editItem, newItem, newProject, posed } from '../src/model/project.ts';

const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} is not ${b}`));
const wall = [0.1, 0.2, -0.2, 0.05, 0, 0, 0.15, -0.1];

test('the four corners of the picture land where they were pulled to, and the way back is right', () => {
  const grid = bentGrid(wall)!;
  const home = [[0, 0], [1, 0], [1, 1], [0, 1]];
  cornerPoints(wall).forEach((to, i) => near(through(grid, home[i][0], home[i][1]).slice(0, 2), to));
  const [x, y] = through(grid, 0.3, 0.7);
  near(through(back(grid)!, x, y).slice(0, 2), [0.3, 0.7]);
});

test('nothing pulled is nothing bent', () => {
  near(bentGrid(FLAT)!, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  assert.ok(!isBent(undefined) && !isBent(FLAT) && isBent(wall));
});

test('corners that cross or make a dent are not taken', () => {
  assert.ok(isFace(FLAT) && isFace(wall));
  assert.ok(!isFace([1.5, 0, 0, 0, 0, 0, 0, 0]), 'crossed');
  assert.ok(!isFace([0.8, 0.8, 0, 0, 0, 0, 0, 0]), 'dent');
  assert.equal(bentGrid([0.8, 0.8, 0, 0, 0, 0, 0, 0]), null);
});

test('grids go one after the other, the right one first', () => near(through(times(sized(2, 2, 0, 0), sized(1, 1, 0.5, 0)), 1, 1).slice(0, 2), [3, 2]));

test('corners move with keyframes, also from a clip that had none', () => {
  const item = newItem({ type: 'image', name: 'a', track: 'v', end: 4, source: 4, auto: { corners: [{ at: 0, value: FLAT, ease: 'linear' }] } });
  const next = editItem({ ...newProject(), items: [item] }, item.id, { corners: wall }, 2).items[0];
  near(posed(next, 1).corners!, wall.map((v) => v / 2));
});

test('a mask that fades has an outline but no edge for a border', () => {
  for (const shape of ['linear', 'radial']) assert.ok(isFade({ shape }) && isLoose({ shape }) && shapeLine({ shape }).length > 10);
  assert.ok(!isLoose({ shape: 'circle' }));
});

test('before: a clip without its effects and their keyframes, and all else as it was', () => {
  const item = newItem({ type: 'image', name: 'a', track: 'v', end: 4, source: 4, effects: [{ id: 'e', kind: 'blur', amount: 50 }], auto: { 'effects.e.amount': [{ at: 0, value: 1, ease: 'linear' }], x: [{ at: 0, value: 0, ease: 'linear' }] } });
  const plain = uneffected(item);
  assert.deepEqual([plain.effects, Object.keys(plain.auto!)], [undefined, ['x']]);
  const none = newItem({ type: 'image', name: 'a', track: 'v', end: 4, source: 4 });
  assert.equal(uneffected(none), none);
});
