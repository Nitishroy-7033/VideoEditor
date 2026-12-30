// Bundles: one choice for the recording and the stream, and how the stream follows the chosen size and the platforms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyBundle, BUNDLES, bundleOf } from '../src/features/output/bundles.ts';
import { cleanLive, LIVE_NORMAL, liveLook, mbitFor } from '../src/features/live/advice.ts';
import { cleanSettings, NORMAL } from '../src/features/record/quality.ts';

test('a chosen bundle is found again, and a change makes it custom', () => {
  for (const b of BUNDLES) {
    const { record, live } = applyBundle(b.id);
    assert.equal(bundleOf(record, live), b.id);
    assert.equal(live.chosen, true);
  }
  const { record, live } = applyBundle('smooth');
  assert.equal(bundleOf({ ...record, fps: 30 }, live), 'custom');
  assert.equal(bundleOf(record, { ...live, mbit: 9 }), 'custom');
  assert.equal(bundleOf(record, { ...live, size: 1440 }), 'custom');
});

test('the normal settings are the bundle Balanced', () => {
  assert.equal(bundleOf(NORMAL, LIVE_NORMAL), 'balanced');
});

test('the stream is never larger than the strictest platform takes', () => {
  const studio = { ...LIVE_NORMAL, ...applyBundle('studio').live };
  assert.deepEqual(liveLook(studio, ['youtube']), { size: 1440, fps: 60 });
  assert.deepEqual(liveLook(studio, ['youtube', 'twitch']), { size: 1080, fps: 60 });
  assert.equal(mbitFor(studio, ['youtube']), 14);
  assert.equal(mbitFor(studio, ['youtube', 'twitch']), 6);
  assert.equal(mbitFor({ ...LIVE_NORMAL, size: 2160, fps: 30 }, ['youtube']), 20);
  assert.equal(mbitFor(LIVE_NORMAL, ['youtube']), 5);
});

test('new settings are cleaned', () => {
  const l = cleanLive({ size: 1440, fps: 60, whole: 4, encoder: 'processor', speed: 'quality' });
  assert.deepEqual([l.size, l.fps, l.whole, l.encoder, l.speed], [1440, 60, 4, 'processor', 'quality']);
  const bad = cleanLive({ size: 999, fps: 25, whole: 9, encoder: 'x', speed: 'x' });
  assert.deepEqual([bad.size, bad.fps, bad.whole, bad.encoder, bad.speed], [undefined, undefined, 2, 'auto', 'fast']);
  const r = cleanSettings({ fps: 24, codec: 'hevc', naming: 'date' });
  assert.deepEqual([r.fps, r.codec, r.naming], [24, 'hevc', 'date']);
  const wrong = cleanSettings({ fps: 25, codec: 'h266', naming: 'x' });
  assert.deepEqual([wrong.fps, wrong.codec, wrong.naming], [NORMAL.fps, 'auto', 'project']);
});
