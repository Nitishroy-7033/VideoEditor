import assert from 'node:assert/strict';
import test from 'node:test';
import { SLIDES, stepTo } from '../src/features/setup/slides.ts';
import { after, FIRST, fits, goesOn, size, STEPS, timeLeft, words, type Hello, type State } from '../src/features/setup/state.ts';

const hello: Hello = { mode: 'install', auto: false, version: '0.3.0', from: '', folder: 'C:\\OneClick', fixed: false, free: 50e9, need: 1e9, desktop: true, running: false, admin: false };
const started = (h: Partial<Hello> = {}): State => after(after(FIRST, { type: 'hello', ...hello, ...h }), { type: 'started' });

test('setup: nothing happens before the window said hello', () => {
  assert.deepEqual(after(FIRST, { type: 'started' }), FIRST);
  assert.deepEqual(after(FIRST, { type: 'done' }), FIRST);
});

test('setup: the progress never goes back and never passes 100', () => {
  let s = started();
  for (const [percent, step] of [[10, 1], [40, 1], [30, 0], [140, 2]]) s = after(s, { type: 'progress', percent, step });
  assert.deepEqual([s.percent, s.step], [100, 2]);
  assert.equal(after(started(), { type: 'progress', percent: 40, step: 1 }).percent, 40);
});

test('setup: progress that comes late does not change the end', () => {
  const done = after(started(), { type: 'done' });
  assert.equal(done.step, STEPS.install.length);
  assert.equal(after(done, { type: 'progress', percent: 12, step: 0 }), done);
});

test('setup: after a problem it starts from the beginning', () => {
  const failed = after(after(started(), { type: 'progress', percent: 60, step: 2 }), { type: 'failed', problem: 'No' });
  assert.equal(words(failed, hello).failed.line, 'No');
  assert.deepEqual(after(failed, { type: 'started' }), started());
});

test('setup: a problem with a folder goes away with the next one', () => {
  const bad = after(after(FIRST, { type: 'hello', ...hello }), { type: 'folder', folder: 'C:\\Windows\\OneClick', free: 1, problem: 'Not here' });
  assert.equal(bad.problem, 'Not here');
  assert.equal(after(bad, { type: 'folder', folder: 'D:\\OneClick', free: 1, problem: '' }).problem, '');
});

test('setup: room on the disk', () => {
  assert.ok(fits(hello));
  assert.ok(!fits({ ...hello, free: 1.1e9 }), 'Windows needs some room too');
  assert.ok(fits({ ...hello, free: -1 }), 'nobody knows how much is free');
  assert.ok(fits({ ...hello, free: 0, mode: 'remove' }));
  assert.deepEqual([size(958e6), size(1.04e9), size(84.2e9)], ['958 MB', '1.0 GB', '84 GB']);
});

test('setup: the time is told only when it can be known', () => {
  assert.equal(timeLeft(3, 10), '');
  assert.equal(timeLeft(50, 1), '');
  assert.equal(timeLeft(50, 20), 'About 20 seconds left');
  assert.equal(timeLeft(10, 60), '');
  assert.equal(timeLeft(20, 60), 'About 4 minutes left');
  assert.equal(timeLeft(95, 40), 'A few seconds left');
  // Without news the bar goes on slowly, but it never tells that it is done.
  assert.equal(goesOn(50, 0), 50);
  assert.ok(goesOn(50, 30) > goesOn(50, 5) && goesOn(50, 9999) <= 56);
  assert.equal(goesOn(97, 9999), 99);
  assert.equal(goesOn(100, 5), 100);
});

test('setup: words for a new version, the same version and removing', () => {
  const s = after(FIRST, { type: 'hello', ...hello });
  assert.equal(words(s, hello).start.go, 'Install');
  assert.equal(words(s, { ...hello, mode: 'update', from: '0.2.0' }).start.go, 'Update');
  assert.equal(words(s, { ...hello, mode: 'update', from: '0.3.0' }).start.go, 'Repair');
  assert.equal(words(s, { ...hello, mode: 'remove' }).start.go, 'Remove');
});

test('setup: the slides go round in both directions', () => {
  assert.equal(stepTo(0, -1), SLIDES.length - 1);
  assert.equal(stepTo(SLIDES.length - 1, 1), 0);
  assert.equal(new Set(SLIDES.map((x) => x.id)).size, SLIDES.length);
});
