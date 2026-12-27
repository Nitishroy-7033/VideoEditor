import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as P from '../src/model/project.ts';
import { clearRange, rippleTrim, rollEdit, slideItem, slipItem } from '../src/model/trims.ts';

/** A clip of `seconds` that shows `start` to `end` of a file that is `source` long. */
const clip = (at: number, start: number, end: number, track: string, source = 20) => P.newItem({ type: 'video', name: 'v', media: 'm', at, start, end, source, track });
/** Three clips side by side: 0-4, 4-8, 8-12, each showing 5-9 of a 20 second file. */
function row() {
  let p = P.newProject();
  const lane = p.tracks.filter((t) => t.kind === 'video').at(-1)!.id;
  const items = [clip(0, 5, 9, lane), clip(4, 5, 9, lane), clip(8, 5, 9, lane)];
  for (const i of items) p = P.placeItem(p, i);
  return { p, lane, ids: items.map((i) => i.id) };
}
const spans = (p: P.Project, lane: string) => p.items.filter((i) => i.track === lane).sort((a, b) => a.at - b.at).map((i) => [+i.at.toFixed(3), +P.endOf(i).toFixed(3)]);
const noOverlap = (p: P.Project) => p.items.every((i) => P.isFree(p, i.track, i));

test('ripple on the right side moves the clips after it', () => {
  const { p, lane, ids } = row();
  assert.deepEqual(spans(rippleTrim(p, ids[0], 'r', 6), lane), [[0, 6], [6, 10], [10, 14]]);
  assert.deepEqual(spans(rippleTrim(p, ids[0], 'r', 2), lane), [[0, 2], [2, 6], [6, 10]]);
  // It stops at the end of the file: 9 + 11 = 20 seconds.
  assert.deepEqual(spans(rippleTrim(p, ids[0], 'r', 50), lane), [[0, 15], [15, 19], [19, 23]]);
});

test('ripple on the left side keeps the start and shows a later part', () => {
  const { p, lane, ids } = row();
  const next = rippleTrim(p, ids[1], 'l', 5); // one second less
  assert.deepEqual(spans(next, lane), [[0, 4], [4, 7], [7, 11]]);
  assert.equal(P.itemById(next, ids[1])!.start, 6);
  const longer = rippleTrim(p, ids[1], 'l', 0); // four seconds more, the file starts at 5 seconds before
  assert.equal(P.itemById(longer, ids[1])!.start, 1);
  assert.deepEqual(spans(longer, lane), [[0, 4], [4, 12], [12, 16]]);
  assert.ok(noOverlap(longer));
});

test('roll moves the cut between two clips, and the layer keeps its length', () => {
  const { p, lane, ids } = row();
  const next = rollEdit(p, ids[0], 'r', 5);
  assert.deepEqual(spans(next, lane), [[0, 5], [5, 8], [8, 12]]);
  assert.equal(P.itemById(next, ids[1])!.start, 6);
  const back = rollEdit(p, ids[1], 'l', 3);
  assert.deepEqual(spans(back, lane), [[0, 3], [3, 8], [8, 12]]);
  assert.equal(P.itemById(back, ids[1])!.start, 4);
  // The second clip can show at most 5 seconds more of its start.
  assert.deepEqual(spans(rollEdit(p, ids[0], 'r', -10), lane)[1], [0.1, 8]);
});

test('slip shows another part of the file, and stays in place', () => {
  const { p, lane, ids } = row();
  const next = slipItem(p, ids[1], 2);
  const i = P.itemById(next, ids[1])!;
  assert.deepEqual([i.start, i.end], [3, 7]);
  assert.deepEqual(spans(next, lane), spans(p, lane));
  const far = P.itemById(slipItem(p, ids[1], -100), ids[1])!;
  assert.deepEqual([far.start, far.end], [16, 20]);
});

test('slide moves a clip between its neighbours, which change their length', () => {
  const { p, lane, ids } = row();
  const next = slideItem(p, ids[1], 1);
  assert.deepEqual(spans(next, lane), [[0, 5], [5, 9], [9, 12]]);
  const mid = P.itemById(next, ids[1])!;
  assert.deepEqual([mid.start, mid.end], [5, 9]); // shows the same
  assert.equal(P.itemById(next, ids[2])!.start, 6);
  assert.deepEqual(spans(slideItem(p, ids[1], -1), lane), [[0, 3], [3, 7], [7, 12]]);
  assert.ok(noOverlap(slideItem(p, ids[1], 100)));
});

test('clear range cuts clips that reach in and takes out what is inside', () => {
  const { p, lane } = row();
  const next = clearRange(p, lane, 3, 9);
  assert.deepEqual(spans(next, lane), [[0, 3], [9, 12]]);
});
