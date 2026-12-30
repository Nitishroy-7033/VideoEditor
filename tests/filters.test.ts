import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cssOf, isPlain, isQuiet, itemFilters, NO_PICTURE, voiceItem, voiceOf } from '../src/features/filters/filters.ts';

test('a voice preset turns into the sound settings of a clip', () => {
  const clean = voiceItem(voiceOf('clean'));
  assert.equal(clean.denoise, 50);
  assert.equal(clean.fx?.wind, 50);
  assert.equal(clean.fx?.press, 50);
  assert.equal(clean.fx?.hiss, 30);
  assert.deepEqual(clean.eq, { low: 0, mid: 1, high: 2 });
  assert.deepEqual(voiceItem(voiceOf('off')), { denoise: undefined, eq: undefined, fx: undefined });
});

test('a switch works without a preset, and a switched off preset with a tone still counts', () => {
  assert.equal(voiceItem({ ...voiceOf('off'), noise: true }).denoise, 50);
  assert.ok(isQuiet(voiceOf('off')));
  assert.ok(!isQuiet({ ...voiceOf('warm'), noise: false, low: false, even: false, clear: false }));
});

test('colors become a CSS filter for the stream and settings for the clip', () => {
  assert.equal(cssOf(NO_PICTURE), undefined);
  assert.ok(isPlain(NO_PICTURE));
  const look = cssOf({ ...NO_PICTURE, look: 'punch', contrast: 25 })!;
  assert.equal(look.css, 'contrast(1.45) saturate(1.35) contrast(1.2)');
  assert.equal(look.tint, undefined);
  const warm = cssOf({ ...NO_PICTURE, warmth: 60 })!;
  assert.ok(warm.tint![0] > warm.tint![2], 'warm has more red than blue');
  assert.match(warm.css, /^brightness\(/);
  const clip = itemFilters({ picture: { ...NO_PICTURE, look: 'mono', warmth: 40 } }, true);
  assert.equal(clip.filter, 'mono');
  assert.equal(clip.adjust?.temperature, 20);
  assert.equal(itemFilters({ picture: { ...NO_PICTURE, look: 'mono' } }, false).filter, undefined);
  // A scene without filters takes away the colors that the clip got from another scene.
  assert.deepEqual([itemFilters(undefined, true).filter, itemFilters(undefined, true).adjust?.temperature], ['none', 0]);
});
