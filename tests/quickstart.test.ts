import assert from 'node:assert/strict';
import test from 'node:test';
import { faceKeys } from '../src/features/quickstart/frame.ts';
import { newItem } from '../src/model/project.ts';

const clip = () => newItem({ type: 'video', name: 'v', track: 't', at: 2, end: 4 });

test('a face at the right side moves the picture to the left, never past its edge', () => {
  const keys = faceKeys(clip(), [{ t: 0, x: 0.5, y: 0.5 }, { t: 4, x: 1, y: 0.5 }], 3).auto!.x;
  assert.deepEqual(keys.map((k) => k.at), [0, 2, 4]);
  assert.equal(keys[1].value, -0.5);
  assert.ok(keys.every((k) => (k.value as number) >= -0.5 && (k.value as number) <= 1.5));
});

test('a video that is not wider than the scene stays where it is', () => {
  assert.equal(faceKeys(clip(), [{ t: 0, x: 1, y: 0.5 }], 1).auto?.x, undefined);
});
