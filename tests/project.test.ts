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
