import assert from 'node:assert/strict';
import { test } from 'node:test';
import { giveWay, loudness, wayAsKeys } from '../src/engine/sound.ts';
import { tailOf } from '../src/model/audio.ts';
import { isChanged, plainSound } from '../src/model/enhance.ts';
import { BAND_PRESETS, bandAt, cleanBand, dbAt, eqAt, hzAt, MOST_BANDS, placeOfDb, placeOfHz } from '../src/model/eq.ts';
import type { MediaMeta } from '../src/model/media.ts';
import * as P from '../src/model/project.ts';
import { cleanSettings, DEFAULTS } from '../src/model/settings.ts';

const near = (a: number, b: number, by: number, what = '') => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
const flat = { low: 0, mid: 0, high: 0 };

test('points: each kind does its own thing', () => {
  const band = (kind: 'bell', db = 0, q = 1) => ({ kind, hz: 1000, db, q });
  near(bandAt(band('bell', 9), 1000), 9, 0.01, 'the top of a bell');
  near(bandAt(band('bell', 9), 60), 0, 0.1, 'far from a bell');
  near(bandAt(band('low' as 'bell', 6), 30), 6, 0.1, 'under a low shelf');
  near(bandAt(band('low' as 'bell', 6), 15000), 0, 0.1, 'over a low shelf');
  near(bandAt(band('high' as 'bell', -6), 18000), -6, 0.1, 'over a high shelf');
  near(bandAt(band('lowcut' as 'bell', 0, Math.SQRT1_2), 1000), -3, 0.05, 'a cut is 3 dB at its frequency');
  near(bandAt(band('lowcut' as 'bell', 0, Math.SQRT1_2), 125), -36, 1, 'and 12 dB for each octave');
  near(bandAt(band('highcut' as 'bell', 0, Math.SQRT1_2), 8000), -39, 3, 'above');
  assert.ok(bandAt(band('notch' as 'bell', 0, 5), 1000) < -60);
  assert.equal(bandAt({ ...band('bell', 9), off: true }, 1000), 0);
  assert.equal(eqAt(undefined, 500), 0);
  near(eqAt({ low: 0, mid: 6, high: 0, bands: [band('bell', 3)] }, 1200), 6 + bandAt(band('bell', 3), 1200), 0.01, 'sliders and points together');
});
test('points: the picture goes back and forth, and values stay in range', () => {
  for (const hz of [20, 440, 20000]) near(hzAt(placeOfHz(hz)), hz, 0.01);
  for (const db of [-18, 0, 7]) near(dbAt(placeOfDb(db)), db, 1e-9);
  assert.deepEqual(cleanBand({ kind: 'bell', hz: 5, db: 99, q: 0 }), { kind: 'bell', hz: 20, db: 18, q: 0.1 });
  for (const { name, bands } of BAND_PRESETS) { assert.ok(bands.length <= MOST_BANDS, name); assert.deepEqual(bands.map(cleanBand), bands, name); }
});

const clip = (over: Partial<P.Item> = {}) => P.newItem({ type: 'audio', name: 's', end: 10, source: 10, ...over });
const scene = (music: Partial<P.Item>) => {
  // A word from 4 to 5 s on its own layer, over ten seconds of music.
  const files: Record<string, number[]> = { music: Array(250).fill(0.5), voice: Array.from({ length: 250 }, (_, i) => (i >= 100 && i < 125 ? 0.5 : 0)) };
  let p = P.newProject();
  const m = clip({ media: 'music', ...music });
  p = P.placeItem(p, m);
  const v = clip({ media: 'voice' });
  p = P.placeItem(p, v);
  const [a, b] = [P.itemById(p, m.id)!, P.itemById(p, v.id)!];
  assert.notEqual(a.track, b.track);
  return { p, a, b, mediaOf: (id?: string) => ({ peaks: files[id!] }) as MediaMeta };
};
test('give way: own times, own level and one layer', () => {
  const by = { above: -20, in: 0.5, hold: 1, out: 2 };
  const { p, a, b, mediaOf } = scene({ duck: 80, duckBy: by });
  const at = (t: number, item = a) => giveWay(p, item, t, mediaOf);
  assert.equal(at(3.4), 1);
  near(at(3.75), 0.6, 0.02, 'half way down before the word');
  near(at(4), 0.2, 0.001, 'down when the word comes');
  near(at(5.9), 0.2, 0.001, 'it stays');
  near(at(6.96), 0.6, 0.03, 'half way up');
  assert.equal(at(8.1), 1);
  assert.equal(at(4.5, { ...a, duckBy: { ...by, above: -3 } }), 1, 'too quiet to count');
  near(at(4.5, { ...a, duckBy: { ...by, track: b.track } }), 0.2, 0.001, 'the voice layer');
  assert.equal(at(4.5, { ...a, duckBy: { ...by, track: a.track } }), 1, 'another layer');
  near(at(4.5, { ...a, duckBy: { ...by, track: 'gone' } }), 0.2, 0.001, 'a layer that is not there means all');
});
test('give way as keyframes sounds the same', () => {
  const { p, a, mediaOf } = scene({ volume: 0.8, duck: 80, duckBy: { above: -20, in: 0.5, hold: 1, out: 2 } });
  const keyed = wayAsKeys(p, a, mediaOf);
  assert.equal(keyed.duck, undefined);
  assert.ok(keyed.auto!.volume.length < 12, `${keyed.auto!.volume.length}`);
  for (let t = 0; t <= 10; t += 0.13) near(loudness(p, keyed, t, mediaOf), loudness(p, a, t, mediaOf), 0.03, `at ${t}`);
});
test('echo: the tail follows how much comes again', () => {
  const tail = (back?: number) => tailOf(clip({ fx: { echo: 50, gap: 0.5, back } }));
  near(tail(), 4.5, 0.01);
  assert.ok(tail(80) > 15 && tail(0) >= 0.5 && Number.isFinite(tail(0)));
});
test('compare: values that only say how are no change, new effects are', () => {
  assert.ok(!isChanged(clip({ fx: { gateAt: -30, pressRatio: 3, back: 20 } })));
  for (const fx of [{ gate: 50 }, { width: -100 }, { channels: 'mono' as const }, { flip: 'left' as const }]) assert.ok(isChanged(clip({ fx })));
  const item = clip({ eq: { ...flat, bands: BAND_PRESETS[0].bands } });
  assert.ok(isChanged(item) && !isChanged(plainSound(item)));
});
test('settings: lists of sounds keep only names', () => {
  assert.deepEqual(cleanSettings({ starSounds: ['Pop', 3, null], lastSounds: 'x' }).starSounds, ['Pop']);
  assert.deepEqual(cleanSettings({ lastSounds: 'x' }), DEFAULTS);
});
test('the sound on its own layer takes its way to give way with it', () => {
  const video = clip({ type: 'video', duck: 50, duckBy: { above: -20, in: 1, hold: 1, out: 1 } });
  const [p, id] = P.detachAudio(P.placeItem(P.newProject(), video), video.id)!;
  assert.equal(P.itemById(p, id)!.duckBy!.in, 1);
  assert.equal(P.itemById(p, video.id)!.duckBy, undefined);
});
