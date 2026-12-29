import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avcCode, cleanOutput, fitted, NORMAL, PRESETS, presetOf } from '../src/model/output.ts';
import { newProject, ratioValue } from '../src/model/project.ts';
import { calm, drawnSize, isReframed, lookAt, placeOf, regionOf, type Look } from '../src/model/reframe.ts';

const wide = { ...newProject('x'), ratio: '16:9' };
const tall = { ...NORMAL, ratio: '9:16' };

test('the part that is seen always has the new shape and stays in the scene', () => {
  for (const ratio of ['9:16', '1:1', '4:5', '21:9', '3:2']) for (const frame of ['crop', 'smart', 'manual'] as const) for (const x of [0, 30, 100]) {
    const o = { ...NORMAL, ratio, frame, frameX: x, frameY: 100 - x, frameZoom: 150 };
    const r = regionOf({ ...wide, looks: [{ t: 0, x: x / 100, y: 0.5 }] }, o, 1);
    assert.ok(Math.abs((r.w * ratioValue('16:9')) / r.h - ratioValue(ratio)) < 1e-6, `${ratio} is not stretched`);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 + 1e-9 && r.y + r.h <= 1 + 1e-9);
  }
});

test('the ways that keep everything keep its shape too', () => {
  const at = placeOf(wide, { ...tall, frame: 'blur' });
  assert.ok(Math.abs((at.w * ratioValue('9:16')) / at.h - ratioValue('16:9')) < 1e-6);
  assert.equal(at.w, 1);
});

test('the scene is drawn as fine as the finished video needs it', () => {
  assert.deepEqual(drawnSize(wide, { ...tall, frame: 'crop', short: 1080 }), [3414, 1920]);
  assert.deepEqual(drawnSize(wide, { ...tall, frame: 'fit', short: 1080 }), [1080, 608]);
  assert.ok(Math.max(...drawnSize(wide, { ...tall, frame: 'crop', short: 2160 })) <= 4096);
});

test('no other shape, no work', () => {
  assert.equal(isReframed(wide, NORMAL), false);
  assert.equal(isReframed(wide, { ...NORMAL, ratio: '16:9' }), false);
  assert.equal(isReframed(wide, tall), true);
});

test('the camera is calm, follows, and jumps at a cut', () => {
  const shaky: Look[] = Array.from({ length: 40 }, (_, i) => ({ t: i / 4, x: 0.5 + (i % 2 ? 0.02 : -0.02), y: 0.5 }));
  assert.ok(calm(shaky).every((l) => Math.abs(l.x - calm(shaky)[0].x) < 1e-9), 'small moves are left out');
  const walks: Look[] = Array.from({ length: 40 }, (_, i) => ({ t: i / 4, x: 0.2 + i * 0.015, y: 0.5 }));
  assert.ok(Math.abs(lookAt(calm(walks), 9).x - 0.74) < 0.12);
  const cut: Look[] = Array.from({ length: 20 }, (_, i) => ({ t: i / 4, x: i < 10 ? 0.2 : 0.8, y: 0.5 }));
  const path = calm(cut, [2.5]);
  assert.ok(lookAt(path, 2.4).x < 0.25 && lookAt(path, 2.51).x > 0.75);
});

test('stored choices are checked, and the code of a profile fits the size', () => {
  assert.deepEqual(cleanOutput({ ratio: '9:16', frame: 'blur', frameZoom: 9999, frameColor: 'red', subs: 'srt', profile: 'x', silent: true }), { frame: 'blur', silent: true, subs: 'srt', frameZoom: 400, ratio: '9:16' });
  assert.equal(avcCode('high', 1920, 1080, 30, 8e6), 'avc1.640028');
  assert.equal(avcCode('base', 640, 360, 30, 1e6), 'avc1.42E01E');
  assert.equal(avcCode('auto', 1920, 1080, 30, 8e6), undefined);
  assert.equal(fitted({ ...NORMAL, kind: 'webm', sound: 'mp3' }).sound, 'opus');
  for (const p of PRESETS) assert.equal(presetOf({ ...NORMAL, ...p.set, preset: p.id }).id, p.id);
});
