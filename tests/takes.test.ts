import assert from 'node:assert/strict';
import test from 'node:test';
import { newItem, newProject } from '../src/model/project.ts';
import { besides, lineIn, takeOriginal, wholeOf } from '../src/model/takes.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('all parts of one phone lie in its original by the same clock', () => {
  const whole = wholeOf([
    { place: 10, seconds: 8, line: { from: 1.2, rate: 1 }, sure: true },
    { place: 30, seconds: 60, line: { from: 21, rate: 1 }, sure: false },
  ]);
  near(whole.zero, 8.8);
  near(lineIn(whole, 10).from, 1.2);
  near(lineIn(whole, 30).from, 21.2);
});

test('an original beside another one, also when the clocks do not run the same', () => {
  const first = { zero: 5, rate: 1.0001 };
  const second = { zero: 7, rate: 0.9999 };
  // Second t of the second one is heard at zero + t / rate in the timeline, and there the first one is at (time - zero) * rate.
  const at = (t: number) => (second.zero + t / second.rate - first.zero) * first.rate;
  const line = { from: at(0), rate: at(1) - at(0) };
  const found = besides(first, line);
  near(found.zero, second.zero);
  near(found.rate, second.rate);
});

test('two files of one phone cover one live copy, and what neither has stays live', () => {
  const p = newProject('p');
  const track = p.tracks.find((t) => t.kind === 'video')!.id;
  const item = newItem({ type: 'video', name: 'live', media: 'live', track, at: 5, start: 0, end: 100, source: 100 });
  let q = takeOriginal({ ...p, items: [item] }, 'live', { from: 1, rate: 1 }, { id: 'one', name: 'one', duration: 41 });
  q = takeOriginal(q, 'live', { from: -42, rate: 1 }, { id: 'two', name: 'two', duration: 60 });
  const got = q.items.map((i) => [i.media, Math.round(i.at * 100) / 100, Math.round(i.start * 100) / 100, Math.round(i.end * 100) / 100]).sort((a, b) => Number(a[1]) - Number(b[1]));
  assert.deepEqual(got, [['one', 5, 1, 41], ['live', 45, 40, 42], ['two', 47, 0, 58]]);
});
