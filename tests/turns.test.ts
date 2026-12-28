import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeSteady } from '../src/model/steady.ts';
// @ts-ignore: plain JavaScript
import { trailBox } from './phone.mjs';
import { readTrail, stepsOf, type Trail, type Turn } from '../src/model/turns.ts';

const DEG = Math.PI / 180;
/** Turned by an angle around one axis of the phone: x to the right, y up, z out of the screen. */
const around = (axis: 0 | 1 | 2, degrees: number): Turn['turn'] => { const q = [Math.cos((degrees * DEG) / 2), 0, 0, 0]; q[axis + 1] = Math.sin((degrees * DEG) / 2); return q as Turn['turn']; };
const trail = (turns: Turn['turn'][], more: Partial<Trail> = {}, front = false): Trail => ({ held: 0, flip: false, wide: 0.5625, tall: 1, turns: turns.map((turn, i) => ({ at: i / 30, focal: 0.8, front, turn })), ...more });
const second = (t: Trail) => stepsOf(t, 0, 2 / 30)!.steps[1];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const three = (q: Turn['turn']) => [around(0, 0), q, q];
const far = Math.tan(DEG) * 0.8; // how far one degree moves the picture, when its long side is 1

function file(t: Trail): Blob {
  const box = (kind: string, size: number) => { const b = new Uint8Array(size); new DataView(b.buffer).setUint32(0, size); [...kind].forEach((c, i) => { b[4 + i] = c.charCodeAt(0); }); return b; };
  return new Blob([box('ftyp', 24), box('mdat', 500), trailBox(t), box('moov', 100)]); // the place of a video is written behind it
}

test('the box is found between the others', async () => {
  const t = trail(three(around(1, 1)), { held: 90, flip: true }, true);
  const got = (await readTrail(file(t)))!;
  assert.deepEqual([got.held, got.flip, got.turns.length, got.turns[1].front], [90, true, 3, true]);
  assert.ok(Math.abs(got.turns[1].focal - 0.8) < 1e-6);
  assert.equal(await readTrail(new Blob([new Uint8Array(500)])), null);
  assert.equal(await readTrail(new Blob(['short'])), null);
});

test('the picture moves against the phone', () => {
  // Turned to the left (around the axis that points up): what was in the middle is now to the right.
  const left = second(trail(three(around(1, 1))));
  near(left.x, far / 0.5625); near(left.y, 0); near(left.turn, 0);
  // The top comes towards the person: the camera at the back looks up, so everything moves down.
  const up = second(trail(three(around(0, 1))));
  near(up.x, 0); near(up.y, far);
  // Rolled against the clock: the picture turns with the clock.
  near(second(trail(three(around(2, 3)))).turn, 3);
});

test('a phone on its side gives an upright video', () => {
  // Held a quarter turn with the clock, its right side points down. The world up is then its own left.
  const s = second(trail(three(around(0, 1)), { held: 90 }));
  near(Math.abs(s.x), far); near(s.y, 0);
  near(s.x, -far);
  const upsideDown = second(trail(three(around(1, 1)), { held: 180 }));
  near(upsideDown.x, -far / 0.5625);
});

test('the front camera, as others see you', () => {
  const [seen, saved] = [second(trail(three(around(1, 1)), {}, true)), second(trail(three(around(1, 1)), { flip: true }, true))];
  near(seen.x, -saved.x);
  const [a, b] = [second(trail(three(around(2, 3)), {}, true)), second(trail(three(around(2, 3)), { flip: true }, true))];
  near(a.turn, -b.turn);
});

test('a missing part is not used, and another camera starts a new scene', async () => {
  const t = trail(Array.from({ length: 90 }, () => around(0, 0)));
  assert.equal(stepsOf(t, 0, 5), null);
  assert.equal(stepsOf(t, 1, 2.5)!.steps.length > 40, true);
  t.turns[45].front = true;
  assert.equal(stepsOf(t, 0, 2.9)!.steps[45].cut, true);
  t.turns[20].fresh = true; // the recording was paused
  assert.equal((await readTrail(file(t)))!.turns[20].fresh, true);
  assert.equal(stepsOf(t, 0, 2.9)!.steps[20].cut, true);
});

test('a shake becomes steady', () => {
  const t = trail(Array.from({ length: 120 }, (_, i) => around(1, Math.sin(i * 1.9) * 0.6)));
  const { steps, at } = stepsOf(t, 0, 3.9)!;
  const fix = makeSteady(steps, at, 3.9, 9 / 16);
  let place = 0;
  const left = steps.map((s, i) => (place += s.x) + fix.x[i]).slice(20, -20);
  const before = far * 1.2 / 0.5625;
  assert.ok(Math.max(...left) - Math.min(...left) < before * 0.15);
  assert.ok(fix.zoom < 1.1);
});
