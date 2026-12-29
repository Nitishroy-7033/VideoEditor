import assert from 'node:assert/strict';
import { test } from 'node:test';
import { louder } from '../src/model/audio.ts';
import { enhanced, isChanged, needsOf, notEnhanced, plainSound, type Heard } from '../src/model/enhance.ts';
import { roughMatch } from '../src/model/match.ts';
import * as P from '../src/model/project.ts';

const STEP = 24000 / 8192;
const power = (db: number) => 10 ** (db / 10);
/** A voice between 150 and 4000 Hz at -30 dB for each value, over noise of this height. */
function voice(noise: number, more: (hz: number) => number = () => 0): Heard {
  const quiet = Float64Array.from({ length: 4096 }, (_, i) => power(noise) + more(i * STEP));
  const loud = quiet.map((v, i) => { const hz = i * STEP; return v + (hz > 150 && hz < 4000 ? power(-60) : hz < 10000 && hz > 150 ? power(-78) : 0); });
  return { loud, quiet, step: STEP, levels: Float32Array.from({ length: 200 }, (_, i) => (i % 4 ? power(-28 - (i % 12)) : power(-70))) };
}
const line = (hz: number) => (f: number) => ([1, 2, 3].some((n) => Math.abs(f - hz * n) < STEP / 2) ? power(-45) : 0);
const clip = (over: Partial<P.Item> = {}) => P.newItem({ type: 'audio', name: 's', media: 'm', end: 4, source: 4, ...over });

test('a clean voice gets no cleaning, a noisy one does, and the worse the more', () => {
  const [clean, some, bad] = [-120, -85, -73].map((n) => needsOf(voice(n)));
  assert.ok(clean.voice && some.voice && bad.voice);
  assert.equal(clean.noise, 0);
  assert.ok(some.noise > 10 && bad.noise > some.noise, `${some.noise}, ${bad.noise}`);
  assert.equal(clean.hum + clean.wind, 0);
});
test('hum is found, with the right power line', () => {
  for (const hz of [50, 60] as const) {
    const found = needsOf(voice(-90, line(hz)));
    assert.equal(found.humHz, hz);
    assert.ok(found.hum >= 50, `${hz}: ${found.hum}`);
  }
});
test('a sound without pauses is not taken for a voice, and silence neither', () => {
  const { quiet, loud, ...rest } = voice(-90);
  assert.equal(needsOf({ ...rest, loud, quiet: loud }).voice, false);
  assert.equal(needsOf({ ...rest, loud: new Float64Array(quiet.length), quiet: new Float64Array(quiet.length) }).voice, false);
});
test('enhance: can be done again with another strength, and be taken back', () => {
  const needs = needsOf(voice(-75, line(50)));
  const plain = clip({ volume: 0.8, fx: { echo: 20 }, auto: { volume: [{ at: 0, value: 0.5 }, { at: 1, value: 1 }] as P.Stop[] } });
  const light = enhanced(plain, needs, 'light');
  const strong = enhanced(light, needs, 'strong');
  assert.ok(strong.denoise! > light.denoise!);
  assert.deepEqual(strong, enhanced(plain, needs, 'strong'), 'the second one starts from the sound before');
  assert.equal(strong.fx!.echo, 20, 'own effects stay');
  const loud = { ...louder(strong, 1.5), enhanced: { ...strong.enhanced!, by: 1.5 } };
  const back = notEnhanced(loud);
  assert.deepEqual([back.volume, back.fx, back.denoise, back.enhanced], [0.8, { echo: 20 }, undefined, undefined]);
  back.auto!.volume.forEach((s, i) => assert.ok(Math.abs(s.value - plain.auto!.volume[i].value) < 1e-9));
});
test('before: nothing of the sound is changed, fades stay', () => {
  const item = clip({ fadeIn: 1, denoise: 40, pitch: 3, eq: { low: 1, mid: 0, high: 0 }, auto: { 'fx.echo': [{ at: 0, value: 50 }] as P.Stop[] } });
  assert.ok(isChanged(item));
  const plain = plainSound(item);
  assert.ok(!isChanged(plain));
  assert.equal(plain.fadeIn, 1);
  assert.ok(!isChanged(clip({ fx: { humHz: 60 }, eq: { low: 0, mid: 0, high: 0 } })));
});
test('the sound that is put on its own layer keeps the way back', () => {
  const video = enhanced(clip({ type: 'video' }), needsOf(voice(-75)), 'balanced');
  const [p, id] = P.detachAudio(P.placeItem(P.newProject(), video), video.id)!;
  assert.equal(P.itemById(p, id)!.enhanced!.how, 'balanced');
  assert.equal(P.itemById(p, video.id)!.enhanced, undefined);
});
test('match: a doubtful place is only given when it is asked for', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const noise = (n: number) => Float32Array.from({ length: n }, () => 0.001 + random() * 0.1);
  const [first, other] = [noise(3000), noise(1500)];
  // Half of the changes are the same, the rest is something else.
  const mixed = other.map((v, i) => (i % 5 < 2 ? first[i + 400] : v));
  assert.equal(roughMatch(first, mixed, 100), null);
  const weak = roughMatch(first, mixed, 100, undefined, true);
  assert.equal(weak?.sure, false);
  assert.equal(weak!.lag, 400);
});
