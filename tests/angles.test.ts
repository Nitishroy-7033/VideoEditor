import assert from 'node:assert/strict';
import { test } from 'node:test';
import { angleOf, angleTracks, cutAngles, cutAt, cutTrack, switchAngle } from '../src/model/angles.ts';
import { copyTrack, endOf, newItem, newProject, newTrack, startHistory, step, type Project } from '../src/model/project.ts';
import { heardOf, inHistory, roomFor, startFor, takeOriginal } from '../src/model/takes.ts';

const source = (n: string) => ({ device: `phone:${n}`, name: n, picture: true, sound: true });
/** Three cameras of 20 seconds, from second 10 on. */
function podcast(): Project {
  const p = newProject();
  const tracks = ['a', 'b', 'c'].map((id) => ({ ...newTrack('video'), id, source: source(id) }));
  return { ...p, tracks: [...tracks, { ...newTrack('audio'), id: 'mic' }], items: tracks.map((t, i) => newItem({ type: 'video', name: t.id, media: `m${t.id}`, track: t.id, at: 10, start: i, end: 20 + i, source: 40 })) };
}
const cuts = (p: Project) => p.items.filter((i) => i.track === cutTrack(p)?.id).sort((x, y) => x.at - y.at).map((i) => [i.media, i.at, endOf(i), i.start]);

test('presses while recording become clips over the cameras', () => {
  const p = cutAngles(podcast(), [{ at: 10, track: 'a' }, { at: 14, track: 'b' }, { at: 16, track: 'b' }, { at: 18, track: 'a' }, { at: 18.05, track: 'c' }], 30);
  assert.equal(p.tracks[0].cut, true);
  assert.deepEqual(angleTracks(p).map((t) => t.id), ['a', 'b', 'c']);
  assert.deepEqual(cuts(p), [['ma', 10, 14, 0], ['mb', 14, 18.05, 5], ['mc', 18.05, 30, 10.05]]);
  assert.ok(p.items.filter((i) => i.track === p.tracks[0].id).every((i) => i.volume === 0));
  assert.equal(cutAngles(podcast(), [], 30).tracks.length, 4);
});

test('a key changes the camera from the playhead to the next cut', () => {
  let p = switchAngle(podcast(), 12, 'b');
  assert.deepEqual(cuts(p), [['mb', 12, 30, 3]]);
  p = switchAngle(p, 20, 'c');
  p = switchAngle(p, 15, 'a');
  assert.deepEqual(cuts(p), [['mb', 12, 15, 3], ['ma', 15, 20, 5], ['mc', 20, 30, 12]]);
  assert.equal(angleOf(p, cutAt(p, 16)), 'a');
  assert.equal(switchAngle(p, 17, 'a'), p, 'the camera that is seen already');
  // At the start of a clip no small rest stays.
  assert.deepEqual(cuts(switchAngle(p, 15.02, 'c')), [['mb', 12, 15, 3], ['mc', 15, 20, 7], ['mc', 20, 30, 12]]);
  // Before the first cut, and where the camera has nothing.
  assert.deepEqual(cuts(switchAngle(p, 11, 'c'))[0], ['mc', 11, 12, 3]);
  assert.equal(switchAngle(p, 5, 'a'), p);
});

test('a camera that was away for a moment leaves its hole open', () => {
  const p = podcast();
  p.items = p.items.map((i) => (i.track === 'b' ? { ...i, end: 6 } : i)); // 10 to 15
  p.items.push(newItem({ type: 'video', name: 'b', media: 'mb2', track: 'b', at: 18, end: 12, source: 12 }));
  assert.deepEqual(cuts(cutAngles(p, [{ at: 12, track: 'b' }], 30)), [['mb', 12, 15, 3], ['mb2', 18, 30, 0]]);
});

test('a copied layer is not recorded too', () => {
  const p = copyTrack(podcast(), 'a');
  assert.equal(p.tracks.filter((t) => t.source?.device === 'phone:a').length, 1);
});

test('where a recording starts, and what is heard', () => {
  assert.equal(startFor(podcast(), ['a'], 30), 30);
  assert.equal(startFor(podcast(), ['a'], 5), 30);
  assert.equal(startFor(podcast(), ['mic'], 5), 5);
  const camera = { audio: false, sound: true, room: true };
  const mic = { audio: true, sound: true, room: true };
  assert.deepEqual(heardOf([camera, camera]), [true, false]);
  assert.deepEqual(heardOf([camera, mic, mic]), [false, true, true]);
  assert.deepEqual(heardOf([{ ...camera, sound: false }, camera, { audio: true, sound: true, room: false }]), [false, true, true]);
  assert.ok(roomFor(100e9, 3, 1) > 3600 && roomFor(1e9, 1, 0) === 0);
});

test('the original takes the place of the live copy', () => {
  const file = { id: 'full', name: 'Full.mp4', duration: 60 };
  let p = cutAngles(podcast(), [{ at: 14, track: 'b' }], 30);
  p = takeOriginal(p, 'mb', { from: 2, rate: 1.00003 }, file);
  const of = p.items.filter((i) => i.media === 'full');
  assert.equal(of.length, 2);
  for (const i of of) {
    assert.ok(Math.abs(endOf(i) - 30) < 1e-6, 'every cut stays');
    assert.ok(Math.abs(i.start - (2 + 1.00003 * (i.at - 10 + 1))) < 1e-6);
  }
  assert.equal(angleOf(p, cutAt(p, 20)), 'b');
  assert.equal(takeOriginal(p, 'mb', { from: 0, rate: 1 }, file), p);
  // The phone started a moment later than the copy.
  const late = takeOriginal(podcast(), 'ma', { from: -0.5, rate: 1 }, file).items[0];
  assert.deepEqual([late.at, late.start, endOf(late)], [10.5, 0, 30]);
  // Every step of the history has it.
  const h = inHistory(step(startHistory(podcast()), { ...podcast(), name: 'x' }), (q) => takeOriginal(q, 'ma', { from: 0, rate: 1 }, file));
  assert.ok([...h.past, h.now].every((q) => !q.items.some((i) => i.media === 'ma')));
});
