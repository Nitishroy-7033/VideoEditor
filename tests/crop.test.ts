import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cropShape, fitRatio, NO_CROP, setSide } from '../src/model/crop.ts';
import * as P from '../src/model/project.ts';

const near = (a: number, b: number, d = 1e-3) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);
const WIDE = 16 / 9;

test('crop: a kept shape is the largest one in the middle', () => {
  const c = fitRatio(NO_CROP, 1, WIDE);
  near(cropShape(c, WIDE), 1);
  near(c.l, c.r); near(c.t, 0); near(c.b, 0);
  const tall = fitRatio(NO_CROP, 9 / 16, WIDE);
  near(cropShape(tall, WIDE), 9 / 16);
});

test('crop: linked sides move together', () => {
  const c = setSide(NO_CROP, 'l', 0.2, { link: true });
  assert.deepEqual([c.l, c.r, c.t, c.b], [0.2, 0.2, 0, 0]);
});

test('crop: one side never takes the whole picture', () => {
  const c = setSide({ l: 0, t: 0, r: 0.5, b: 0 }, 'l', 0.9);
  near(1 - c.l - c.r, 0.05);
});

test('crop: with a kept shape the other direction follows, around its middle', () => {
  const start = fitRatio(NO_CROP, 1, WIDE);
  const c = setSide(start, 'l', start.l + 0.1, { ratio: 1, picture: WIDE });
  near(cropShape(c, WIDE), 1);
  near(c.t, c.b);
  near(c.r, start.r);
});

test('crop: a kept shape stops when the other direction has no more room', () => {
  const c = setSide(fitRatio(NO_CROP, 1, WIDE), 'l', 0, { ratio: 1, picture: WIDE });
  near(cropShape(c, WIDE), 1);
  near(c.t + c.b, 0);
});

test('frame: only a used frame changes the picture, and its values have keyframes', () => {
  assert.equal(P.hasFrame(undefined), false);
  assert.equal(P.hasFrame(P.NO_FRAME), false);
  assert.equal(P.hasFrame({ ...P.NO_FRAME, corners: [0, 10, 0, 0] }), true);
  let item = P.newItem({ type: 'video', name: 'v', media: 'm', at: 0, start: 0, end: 4, source: 4, track: 't' });
  item = { ...item, frame: { ...P.NO_FRAME, round: 0 } };
  item = P.setStop(item, 'frame.round', 0);
  item = { ...item, frame: { ...item.frame!, round: 40 } };
  item = P.setStop(item, 'frame.round', 2);
  near(P.posed(item, 1).frame!.round, 20, 1);
});
