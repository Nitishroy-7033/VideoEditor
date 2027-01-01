import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as S from '../src/features/silencecut/silence.ts';
import * as P from '../src/model/project.ts';

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const sound = (over: Partial<P.Item> = {}) => P.newItem({ type: 'audio', name: 's', media: 'm', end: 6, source: 6, ...over });
const video = (over: Partial<P.Item> = {}) => P.newItem({ type: 'video', name: 'v', media: 'v', end: 6, source: 6, ...over });
const put = (...items: P.Item[]) => items.reduce(P.placeItem, P.newProject());
// One second loud, one second quiet, for 6 seconds: quiet from 1 to 2, 3 to 4 and 5 to 6.
const peaks = () => Float32Array.from({ length: 600 }, (_, i) => ((i / 100) % 2 < 1 ? 0.5 : 0));

test('silence cut: the padding stays at the start and the end of each silence', () => {
  const cuts = S.silencesOf(sound({ at: 10 }), peaks(), -40, 0.5, 0.2);
  assert.equal(cuts.length, 3);
  near(cuts[0][0], 11.2); near(cuts[0][1], 11.8);
  near(cuts[1][0], 13.2); near(cuts[1][1], 13.8);
  near(cuts[2][0], 15.2); near(cuts[2][1], 16); // the end of the clip has no sound after it
  near(S.silentSeconds(cuts), 0.6 + 0.6 + 0.8);
});

test('silence cut: a silence shorter than the shortest one, or eaten by the padding, stays', () => {
  assert.equal(S.silencesOf(sound(), peaks(), -40, 1.5, 0).length, 0);
  assert.equal(S.silencesOf(sound(), peaks(), -40, 0.5, 0.48).filter(([a]) => a < 5).length, 0); // 1 s - 2 x 0.48 is too short
  assert.equal(S.silencesOf(sound(), peaks(), -60, 0.5, 0).length, 3);
  assert.equal(S.silencesOf(sound(), new Float32Array(600).fill(0.5), -40, 0.5, 0).length, 0);
});

test('silence cut: silence at the start of the clip goes from its first moment', () => {
  const quietFirst = peaks().map((_, i, all) => all[(i + 100) % 600]);
  const cuts = S.silencesOf(sound({ at: 2 }), quietFirst, -40, 0.5, 0.3);
  near(cuts[0][0], 2); near(cuts[0][1], 2.7);
});

test('silence cut, remove: every layer is cut at the same times and stays in step', () => {
  const p = put(sound({ id: 'mic' }), video({ id: 'cam' }), P.newItem({ type: 'text', id: 'title', name: 't', at: 0, end: 6 }));
  const cuts = S.silencesOf(P.itemById(p, 'mic')!, peaks(), -40, 0.5, 0.2);
  const { project, silent } = S.cutEverywhere(p, cuts, 'remove');
  assert.deepEqual(silent, []);
  const total = 6 - S.silentSeconds(cuts);
  for (const type of ['audio', 'video', 'text']) {
    const list = project.items.filter((i) => i.type === type).sort((a, b) => a.at - b.at);
    assert.equal(list.length, 3, type);
    near(list[0].at, 0);
    for (let i = 1; i < list.length; i++) near(list[i].at, P.endOf(list[i - 1]));
    near(P.endOf(list[list.length - 1]), total);
  }
  for (const i of project.items) assert.ok(P.isFree(project, i.track, i), `${i.id} lies over another clip`);
});

test('silence cut, remove: markers and chapters move with the clips, those in a silence go', () => {
  const p = { ...put(sound({ id: 'mic' })), markers: [0.5, 1.5, 4.5], chapters: [{ id: 'c', at: 4.5, title: 'End' }] };
  const { project } = S.cutEverywhere(p, [[1.2, 1.8], [3.2, 3.8]], 'remove');
  assert.deepEqual(project.markers.map((m) => +m.toFixed(3)), [0.5, 3.3]);
  near(project.chapters![0].at, 3.3);
});

test('silence cut, keep: the clips are cut and the silent parts stay in place with a mark', () => {
  const p = put(sound({ id: 'mic' }), video({ id: 'cam' }));
  const cuts: [number, number][] = [[1.2, 1.8], [3.2, 3.8]];
  const { project, silent } = S.cutEverywhere(p, cuts, 'keep');
  assert.equal(project.items.length, 2 * 5);
  assert.equal(silent.length, 4);
  assert.deepEqual(S.silentIds(project).sort(), [...silent].sort());
  for (const id of silent) {
    const i = P.itemById(project, id)!;
    assert.ok(cuts.some(([a, b]) => Math.abs(i.at - a) < 1e-6 && Math.abs(P.endOf(i) - b) < 1e-6));
  }
  near(Math.max(...project.items.map(P.endOf)), 6); // nothing moved
  // The picture and the sound of one silent part belong together, and not to the rest.
  const parts = silent.map((id) => P.itemById(project, id)!);
  for (const [a, b] of cuts) {
    const two = parts.filter((i) => Math.abs(i.at - a) < 1e-6);
    assert.equal(two.length, 2);
    assert.equal(two[0].link, two[1].link);
    assert.ok(two[0].link === undefined || project.items.filter((i) => i.link === two[0].link).length === 2);
    void b;
  }
  assert.equal(S.silentIds(S.clearSilent(project)).length, 0);
});

test('silence cut: a locked layer is left alone', () => {
  let p = put(sound({ id: 'mic' }), video({ id: 'cam' }));
  const cam = P.itemById(p, 'cam')!.track;
  p = { ...p, tracks: p.tracks.map((t) => (t.id === cam ? { ...t, locked: true } : t)) };
  const { project } = S.cutEverywhere(p, [[1.2, 1.8]], 'remove');
  assert.deepEqual(P.itemById(project, 'cam'), P.itemById(p, 'cam'));
  assert.equal(project.items.filter((i) => i.type === 'audio').length, 2);
});

test('silence cut: a clip that only touches a silence by a little is trimmed, not left across it', () => {
  // The sound ends 0.05 s inside the silence, too little for a clip of its own.
  const p = put(sound({ id: 'mic' }), sound({ id: 'short', track: '', at: 0, end: 1.25, source: 6 }));
  const { project } = S.cutEverywhere(p, [[1.2, 1.8]], 'remove');
  for (const i of project.items) assert.ok(P.isFree(project, i.track, i), `${i.id} lies over another clip`);
  assert.ok(project.items.every((i) => !(i.at < 1.2 - 1e-4 && P.endOf(i) > 1.2 + 1e-4)));
});
