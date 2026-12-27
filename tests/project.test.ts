// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as P from '../src/model/project.ts';

const video = (at: number, seconds = 10, track = '') => P.newItem({ type: 'video', name: 'v', media: 'm', at, end: seconds, source: seconds, track });
const base = () => {
  const p = P.newProject();
  const lane = p.tracks.filter((t) => t.kind === 'video').at(-1)!.id;
  return { p: P.placeItem(p, video(0, 10, lane)), lane };
};
const noOverlap = (p: P.Project) => p.items.every((i) => P.isFree(p, i.track, i));

test('a clip on a taken place goes to another layer', () => {
  const { p, lane } = base();
  const next = P.placeItem(p, video(5, 10, lane));
  assert.equal(next.items.length, 2);
  assert.notEqual(next.items[1].track, lane);
  assert.ok(noOverlap(next));
});
test('a dropped clip goes exactly to its place, and the clips behind it move to make room', () => {
  let { p, lane } = base();
  p = P.placeItem(p, video(12, 5, lane)); // 0-10 and 12-17
  const next = P.insertItems(p, [video(10, 4, lane)]); // needs 10-14
  const on = next.items.filter((i) => i.track === lane).sort((a, b) => a.at - b.at).map((i) => [i.at, P.endOf(i)]);
  assert.deepEqual(on, [[0, 10], [10, 14], [14, 19]]); // only 2 seconds of push were needed
  assert.ok(noOverlap(next));
});
test('a clip dropped in the middle of another cuts it, and the second part moves behind', () => {
  const { p, lane } = base(); // 0-10
  const next = P.insertItems(p, [video(4, 3, lane)]);
  const on = next.items.filter((i) => i.track === lane).sort((a, b) => a.at - b.at).map((i) => [i.at, P.endOf(i)]);
  assert.deepEqual(on, [[0, 4], [4, 7], [7, 13]]);
  assert.equal(next.items.length, 3);
  assert.ok(noOverlap(next));
});
test('a dropped clip in an empty place moves nothing', () => {
  let { p, lane } = base();
  p = P.placeItem(p, video(20, 5, lane));
  const next = P.insertItems(p, [video(12, 4, lane)]);
  assert.deepEqual(next.items.filter((i) => i.track === lane).map((i) => i.at).sort((a, b) => a - b), [0, 12, 20]);
});
test('linked clips on another layer move with the clip that makes room', () => {
  let { p, lane } = base();
  const sound = p.tracks.find((t) => t.kind === 'audio')!.id;
  p = P.placeItem(p, P.newItem({ type: 'audio', name: 'a', media: 'm', at: 0, end: 10, source: 10, track: sound }));
  p = P.linkItems(p, p.items.map((i) => i.id));
  const next = P.insertItems(p, [video(0, 3, lane)]);
  const ats = next.items.filter((i) => i.link).map((i) => i.at);
  assert.deepEqual(ats, [3, 3]);
});
test('moving a clip onto a locked layer places it as before', () => {
  let { p, lane } = base();
  p = P.updateTrack(p, lane, { locked: true });
  const next = P.insertItems(p, [video(2, 3, lane)]);
  assert.notEqual(next.items.at(-1)!.track, lane);
});
test('a new layer is made when all are full', () => {
  let { p, lane } = base();
  for (let i = 0; i < 3; i++) p = P.placeItem(p, video(0, 10, lane));
  assert.equal(p.tracks.filter((t) => t.kind === 'video').length, 4);
  assert.ok(noOverlap(p));
});
test('split keeps the total length and the place in the file, also with speed', () => {
  let { p } = base();
  p = P.setSpeed(p, p.items[0].id, 2);
  const [next, id] = P.splitItem(p, p.items[0].id, 2)!;
  const [a, b] = next.items;
  assert.equal(b.id, id);
  assert.equal(P.endOf(a), 2);
  assert.equal(b.start, 4);
  assert.equal(P.endOf(b), 5);
});
test('split of a text gives two parts with the right lengths', () => {
  let p = P.placeItem(P.newProject(), P.newItem({ type: 'text', name: 't', at: 1 }));
  p = P.splitItem(p, p.items[0].id, 2)![0];
  assert.deepEqual(p.items.map((i) => [i.at, P.lengthOf(i)]), [[1, 1], [2, 3]]);
});
test('split too close to an edge is refused', () => {
  const { p } = base();
  assert.equal(P.splitItem(p, p.items[0].id, 0.01), null);
});
test('trim stops at the file and at the neighbour', () => {
  let { p, lane } = base();
  const id = p.items[0].id;
  assert.equal(P.endOf(P.trimItem(p, id, 'r', 99).items[0]), 10);
  p = P.trimItem(p, id, 'l', 3);
  assert.equal(p.items[0].start, 3);
  assert.equal(p.items[0].at, 3);
  p = P.placeItem(P.trimItem(p, id, 'r', 6), video(7, 10, lane));
  assert.equal(P.endOf(P.trimItem(p, id, 'r', 9).items[0]), 7);
  assert.equal(P.trimItem(p, p.items[1].id, 'l', 1).items[1].at, 7); // its file has nothing before
});
test('delete can close the gap', () => {
  let { p, lane } = base();
  p = P.placeItem(p, video(10, 5, lane));
  assert.equal(P.removeItem(p, p.items[0].id).items[0].at, 10);
  assert.equal(P.removeItem(p, p.items[0].id, true).items[0].at, 0);
});
test('sound goes to its own layer and the video is muted', () => {
  const { p } = base();
  const next = P.detachAudio(p, p.items[0].id)![0];
  assert.equal(next.items[0].volume, 0);
  assert.equal(next.items[1].type, 'audio');
  assert.equal(next.items[1].volume, 1);
});
test('a locked layer does not change', () => {
  let { p, lane } = base();
  p = P.updateTrack(p, lane, { locked: true });
  const id = p.items[0].id;
  assert.equal(P.removeItem(p, id), p);
  assert.equal(P.trimItem(p, id, 'r', 4), p);
  assert.equal(P.splitItem(p, id, 4), null);
  assert.equal(P.setSpeed(p, id, 2), p);
  assert.notEqual(P.placeItem(p, video(20, 5, lane)).items[1].track, lane);
});
test('undo groups a drag into one step', () => {
  let h = P.startHistory(P.newProject('a'));
  for (const n of ['b', 'c', 'd']) h = P.step(h, { ...h.now, name: n }, 'name');
  assert.equal(h.past.length, 1);
  h = P.undo(h);
  assert.equal(h.now.name, 'a');
  assert.equal(P.redo(h).now.name, 'd');
});
test('scene size and best ratio', () => {
  assert.deepEqual(P.sceneSize('16:9'), [1280, 720]);
  assert.deepEqual(P.sceneSize('9:16'), [720, 1280]);
  assert.equal(P.ratioFor(1080, 1920), '9:16');
  assert.equal(P.ratioFor(1280, 720), '16:9');
});

test('chapters: sorted, whole seconds, never two at one time', () => {
  let p = P.newProject();
  p = P.addChapter(p, 339.4, 'Explaining flutter basic');
  p = P.addChapter(p, 12.6, 'Setup');
  p = P.addChapter(p, 13.2, 'Same second');
  assert.deepEqual(p.chapters!.map((c) => [c.at, c.title]), [[13, 'Setup'], [339, 'Explaining flutter basic']]);
  const id = p.chapters![0].id;
  assert.equal(P.updateChapter(p, id, { at: 339 }), p, 'cannot move onto another chapter');
  p = P.updateChapter(p, id, { at: 400, title: 'Wrap up' });
  assert.deepEqual(p.chapters!.map((c) => c.title), ['Explaining flutter basic', 'Wrap up']);
  p = P.removeChapter(p, id);
  assert.equal(p.chapters!.length, 1);
});

test('chapters text for YouTube', () => {
  let p = P.newProject();
  assert.equal(P.chaptersText(p), '');
  p = P.addChapter(p, 339, 'Explaining flutter basic');
  assert.equal(P.chaptersText(p), '00:00:00 Intro\n00:05:39 Explaining flutter basic');
  p = P.addChapter(p, 0, 'Start video');
  p = P.addChapter(p, 3725, '');
  assert.equal(P.chaptersText(p), '00:00:00 Start video\n00:05:39 Explaining flutter basic\n01:02:05 Untitled');
  // Only the exported part, with times from its start.
  assert.equal(P.chaptersText(p, 300, 1000), '00:00:00 Intro\n00:00:39 Explaining flutter basic');
  assert.deepEqual(P.upgrade({ ...p, chapters: undefined }).chapters, []);
});
