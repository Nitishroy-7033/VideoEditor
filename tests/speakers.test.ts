import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCAN, type Scan } from '../src/model/audio.ts';
import { newItem, newProject, newTrack, type Project } from '../src/model/project.ts';
import { EVERYONE, followSpeakers, levelsOf, LOOKS, speakersOf, whyNot, type Speaker } from '../src/model/speakers.ts';

let seed = 5;
const noise = () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * 2 - 1; };
type Turn = [who: number, from: number, to: number];
/** The microphones of people at one table. Each hears its own person 10 decibel louder than the others. `gain`: how loud each one is set. */
const table = (seconds: number, turns: Turn[], gain: number[], apart = 10): Float32Array[] => gain.map((g, mic) => Float32Array.from({ length: seconds * LOOKS }, (_, k) => {
  const at = k / LOOKS;
  const now = turns.filter(([, a, b]) => at >= a && at < b).map(([who]) => (who === mic ? -25 : -25 - apart));
  return g + noise() * 1.5 + Math.max(-60, ...now);
}));
const people = (levels: (Float32Array | null)[], there = (_i: number, _at: number) => true): Speaker[] => levels.map((l, i) => ({ track: 'abcd'[i], levels: l, there: (at) => there(i, at) }));
const shots = (all: Speaker[], shortest = 2) => followSpeakers(all, 0, shortest)?.map((s) => [s.track, Math.round(s.at)]);

test('the camera follows the person who speaks', () => {
  const turns: Turn[] = [[0, 0, 10], [1, 10, 18], [2, 19, 30], [0, 30, 40]];
  const row = [['a', 0], ['b', 10], ['c', 19], ['a', 30]];
  const near = (got: unknown, want = row) => {
    const list = got as [string, number][];
    assert.deepEqual(list.map((s) => s[0]), want.map((s) => s[0]));
    list.forEach((s, i) => assert.ok(Math.abs(s[1] - (want[i][1] as number)) <= 1, `${s} for ${want[i]}`));
  };
  near(shots(people(table(40, turns, [0, 0, 0]))));
  near(shots(people(table(40, turns, [12, 0, -9]))), row); // one microphone is much louder than the others
});

test('a short word of another person is no cut, and no shot is too short', () => {
  const turns: Turn[] = [[0, 0, 8], [1, 8, 8.5], [0, 8.5, 20], [1, 20, 21.2], [0, 21.2, 30], [1, 30, 40]];
  assert.deepEqual(shots(people(table(40, turns, [0, 5]))), [['a', 0], ['b', 30]]);
  const quick: Turn[] = Array.from({ length: 40 }, (_, i) => [i % 2, i, i + 1]);
  const all = followSpeakers(people(table(40, quick, [0, 0])), 0, 3)!;
  assert.ok(all.every((s, i) => !i || s.at - all[i - 1].at > 2.99));
});

test('somebody who only listens is not shown', () => {
  assert.deepEqual(shots(people(table(30, [[0, 0, 12], [0, 13, 30]], [0, 0]))), [['a', 0]]);
});

test('the camera of everyone is seen while two people speak', () => {
  const turns: Turn[] = [[0, 0, 10], [0, 10, 16], [1, 10, 16], [1, 16, 30]];
  const row = shots(people([...table(30, turns, [0, 6]), null]))!;
  assert.deepEqual(row.map((s) => s[0]), ['a', 'c', 'b']);
  assert.deepEqual(shots(people(table(30, turns, [0, 6])))!.map((s) => s[0]), ['a', 'b']);
});

test('a camera without a picture is not shown', () => {
  const turns: Turn[] = [[0, 0, 10], [1, 10, 30], [0, 30, 40]];
  assert.deepEqual(shots(people(table(40, turns, [0, 0]), (i, at) => i !== 1 || at < 10 || at > 20))!.map((s) => s[0]), ['a', 'b', 'a']);
});

test('nothing is guessed when the microphones do not tell it', () => {
  const same = table(30, [[0, 0, 10], [1, 15, 25]], [0, 0], 0);
  assert.equal(shots(people(same)), undefined);
  assert.equal(shots(people(table(30, [], [0, 0]))), undefined);
  assert.equal(shots(people([same[0], null])), undefined);
});

test('an hour is ready in a moment', () => {
  const turns: Turn[] = Array.from({ length: 360 }, (_, i) => [i % 4, i * 10, i * 10 + 9]);
  const all = people(table(3600, turns, [0, 3, -4, 6]));
  const start = performance.now();
  assert.equal(followSpeakers(all, 0, 2)!.length, 360);
  assert.ok(performance.now() - start < 3000);
});

test('the loudness is read where the clip is on the timeline', () => {
  const power = new Float32Array(20 * SCAN).fill(1e-6);
  power.fill(0.01, 10 * SCAN, 12 * SCAN);
  const scans = new Map<string, Scan | null>([['m', { peak: power, power }]]);
  const levels = levelsOf([newItem({ type: 'audio', name: 'm', media: 'm', track: 'a', at: 5, start: 8, end: 14, source: 20 })], scans, 4, 14);
  assert.equal(levels.length, 100);
  assert.ok(Number.isNaN(levels[5]) && Number.isNaN(levels[75]));
  assert.ok(Math.abs(levels[40] + 20) < 0.1 && levels[20] < -55 && levels[60] < -55);
});

test('what is missing is told', () => {
  const source = { device: 'x', name: 'x', picture: true, sound: true };
  const base = newProject();
  const p = (voices: (string | undefined)[]): Project => ({
    ...base, tracks: [...voices.map((voice, i) => ({ ...newTrack('video'), id: `t${i}`, source, voice })), { ...newTrack('audio'), id: 'mic' }],
    items: [...voices.map((_, i) => newItem({ type: 'video', name: 'v', media: `m${i}`, track: `t${i}`, at: 0, start: 0, end: 10, source: 10 })), newItem({ type: 'audio', name: 's', media: 's', track: 'mic', at: 0, start: 0, end: 10, source: 10 })],
  });
  assert.equal(whyNot(p([undefined, undefined])), null);
  assert.equal(whyNot(p([undefined, 'mic', EVERYONE])), null);
  assert.match(whyNot(p([undefined]))!, /two cameras/);
  assert.match(whyNot(p([undefined, EVERYONE]))!, /two people/);
  assert.match(whyNot(p(['mic', 'mic']))!, /same microphone/);
  assert.match(whyNot(p([undefined, 'gone']))!, /no recording/);
  assert.deepEqual(speakersOf(p([undefined, EVERYONE]), new Map()).map((s) => !!s.levels), [true, false]);
});
