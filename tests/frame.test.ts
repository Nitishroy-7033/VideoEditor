// The corners, border and shadow of a source in the record view.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgeOf, shiftIn } from '../src/features/live/frame.ts';
import { keptLook, lookOf, placeReset, WHOLE } from '../src/features/record/places.ts';
import { NO_FRAME, type Project, type Track } from '../src/model/project.ts';

const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} is not ${b}`));
const camera = (id: string, place?: object) => ({ id, kind: 'video', source: { device: `camera:${id}`, name: id, picture: true, sound: false, place } }) as unknown as Track;
const frame = { ...NO_FRAME, round: 40 };

test('no edge when nothing is set, and numbers as in the editor when it is', () => {
  assert.equal(edgeOf(undefined), null);
  assert.equal(edgeOf(NO_FRAME), null);
  const e = edgeOf({ ...NO_FRAME, round: 100, border: 50, shadow: 40 })!;
  near(e.corners, [0.5, 0.5, 0.5, 0.5]);
  near([e.line, e.cast, e.spread], [0.05, 0.4, 0.0375]);
  near(edgeOf({ ...NO_FRAME, corners: [0, 100, 0, 20] })!.corners, [0, 0.5, 0, 0.1]);
});
test('a shadow falls the same way when the box is turned or mirrored', () => {
  near(shiftIn({}, 1, 2), [1, 2]);
  near(shiftIn({ turn: 90 }, 1, 2), [2, -1]);
  near(shiftIn({ flipX: true, flipY: true }, 1, 2), [-1, -2]);
});
test('a recorded clip gets the edge, and a new place keeps it', () => {
  const t = camera('a', { ...WHOLE, x: 0.2, frame, opacity: 0.5 });
  const p = { tracks: [t] } as Project;
  assert.deepEqual(lookOf(p, t).frame, frame);
  assert.equal('frame' in lookOf(p, camera('b', WHOLE)), false);
  assert.deepEqual(placeReset(p, t), { ...WHOLE, opacity: 0.5, frame });
  assert.equal(placeReset(p, camera('b', { ...WHOLE, x: 0.1 })), undefined);
  assert.equal(keptLook(WHOLE), undefined);
});
