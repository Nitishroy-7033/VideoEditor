import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPlain, wheelColor } from '../src/engine/chroma.ts';
import * as P from '../src/model/project.ts';

test('mixer: volume, mute and solo of a layer', () => {
  let p = P.newProject();
  const [a, b] = p.tracks.filter((t) => t.kind === 'video' || t.kind === 'audio').map((t) => t.id);
  assert.equal(P.trackLevel(p, a), 1);
  p = { ...P.updateTrack(p, a, { volume: 0.5 }), volume: 0.5 };
  assert.equal(P.trackLevel(p, a), 0.25);
  p = P.updateTrack(p, b, { solo: true });
  assert.equal(P.trackLevel(p, a), 0);
  assert.equal(P.trackLevel(p, b), 0.5);
  assert.equal(P.trackLevel(P.updateTrack(p, b, { muted: true }), b), 0);
  assert.equal(P.trackLevel(p, 'gone'), 0);
});

test('color wheel: directions, and no color in the middle', () => {
  const near = (x: number, y: number, want: number[]) => wheelColor({ x, y }).forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-9, `${v} is not ${want[i]}`));
  const side = Math.sqrt(3) / 2;
  near(1, 0, [1, -0.5, -0.5]);
  near(-0.5, side, [-0.5, -0.5, 1]);
  near(-0.5, -side, [-0.5, 1, -0.5]);
  assert.ok(isPlain(undefined) && isPlain(P.NO_WHEELS));
  assert.ok(!isPlain({ ...P.NO_WHEELS, mid: { x: 0, y: 0, light: 0.1 } }));
});

test('the clip before and after a moment, without hidden layers', () => {
  let p = P.newProject();
  const [top, low] = p.tracks.filter((t) => t.kind === 'video').map((t) => t.id);
  for (const [track, at] of [[low, 0], [low, 5], [top, 3]] as const) p = P.placeItem(p, P.newItem({ track, type: 'video', name: 'x', at, end: 2 }));
  assert.equal(P.clipBeside(p, 0, 1)?.at, 3);
  assert.equal(P.clipBeside(p, 5, -1)?.at, 3);
  assert.equal(P.clipBeside(p, 0, -1), null);
  assert.equal(P.clipBeside(P.updateTrack(p, top, { hidden: true }), 0, 1)?.at, 5);
});
