import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dragKey, easeKeys, handlesOf, inPercent, inRange, numberRows } from '../src/model/keys.ts';
import { editItem, eased, newItem, newProject, posed, reverseItem, valueAt, type Ease, type Item, type Stop } from '../src/model/project.ts';
import { fixTrail, joinTrail, newTrail, spotAt, trailsTurned, weakParts, type TrailSpot } from '../src/model/trails.ts';

const stop = (at: number, value: unknown, ease: Ease = 'linear'): Stop => ({ at, value, ease });
const clip = (auto: Item['auto'], more: Partial<Item> = {}) => newItem({ type: 'video', name: 'a', track: 'v', end: 4, source: 4, auto, ...more });

test('the first handles of a point do the same as its ready movement', () => {
  for (const ease of ['smooth', 'linear', 'in', 'out', 'curve'] as Ease[]) for (let k = 0; k <= 1; k += 0.1) {
    assert.ok(Math.abs(eased({ ease }, k) - eased({ ease: 'curve', curve: handlesOf({ ease })! }, k)) < 0.002, `${ease} at ${k}`);
  }
  assert.equal(handlesOf({ ease: 'hold' }), null);
});

test('a point is dragged to another time and value, and stays between what the value can be', () => {
  const item = clip({ opacity: [stop(0, 0), stop(1, 0.5), stop(3, 1)] });
  const next = dragKey(item, { path: 'opacity', at: 1 }, 2, 0.8);
  assert.equal(next.at, 2);
  assert.deepEqual(next.item.auto!.opacity.map((s) => [s.at, s.value]), [[0, 0], [2, 0.8], [3, 1]]);
  assert.equal(dragKey(item, { path: 'opacity', at: 1 }, 1, 7).item.auto!.opacity[1].value, 1);
  assert.equal(dragKey(item, { path: 'opacity', at: 1 }, 1, -7).item.auto!.opacity[1].value, 0);
  assert.equal(inRange('x', -3, []), -3);
  assert.equal(inRange('adjust.exposure', -300, []), -100);
  assert.equal(inRange('effects.ab.amount', 300, []), 100);
});

test('only numbers have a graph, and parts of one are shown in percent', () => {
  const item = clip({ x: [stop(0, 0)], 'chroma.color': [stop(0, '#FF0000')] }, { chroma: { color: '#FF0000', amount: 1, soft: 1, spill: 1 } });
  assert.deepEqual(numberRows(item).map((r) => r.path), ['x']);
  assert.ok(inPercent('masks.ab.x') && inPercent('scale') && !inPercent('masks.ab.turn') && !inPercent('adjust.exposure'));
});

test('a changed handle changes the way between two points, not the points', () => {
  const item = clip({ x: [stop(0, 0), stop(2, 1)] });
  const next = easeKeys(item, [{ path: 'x', at: 0 }], { ease: 'curve', curve: [0, 1, 0, 1] });
  assert.deepEqual([valueAt(next, 'x', 0), valueAt(next, 'x', 2)], [0, 1]);
  assert.ok(valueAt(next, 'x', 0.5) > 0.6);
});

const mask = { id: 'm', name: 'Mask 1', how: 'add' as const, shape: 'path', x: 0.5, y: 0.5, w: 1, h: 1, turn: 0, feather: 0, invert: false };

test('the points of a mask move with keyframes, also when only one of two has a handle', () => {
  const item = clip({ 'masks.m.points': [stop(0, [[0, 0], [1, 1]]), stop(2, [[1, 0], [1, 0, 0.4, 0]])] }, { masks: [{ ...mask, points: [[0, 0], [1, 1]] }] });
  assert.deepEqual(posed(item, 1).masks![0].points!.map((p) => p.map((v) => v || 0)), [[0.5, 0, 0, 0], [1, 0.5, 0.2, 0]]);
});

test('a mask that becomes another shape loses the keyframes of its points', () => {
  const item = clip({ 'masks.m.points': [stop(0, [[0, 0], [1, 1]])], 'masks.m.x': [stop(0, 0.5)] }, { masks: [{ ...mask, points: [[0, 0], [1, 1]] }] });
  const next = editItem({ ...newProject(), items: [item] }, item.id, { masks: [{ ...mask, shape: 'circle' }] }, 1).items[0];
  assert.deepEqual(Object.keys(next.auto!), ['masks.m.x']);
});

const way = (from: number, to: number, x = 0.2, sure = 1): TrailSpot[] => Array.from({ length: Math.round((to - from) * 30) + 1 }, (_, i) => [from + i / 30, x + i * 0.01, 0.5, 0.1, 0.1, sure]);

test('a track gets a free name and knows where it is at every time', () => {
  const one = newTrail('a', [], false, way(0, 1));
  assert.equal(one.name, 'Thing 1');
  assert.equal(newTrail('b', [one], false, []).name, 'Thing 2');
  assert.equal(newTrail('b', [one], true, []).name, 'Face 1');
  assert.ok(Math.abs(spotAt(one, 0.05)![1] - 0.215) < 1e-3);
  assert.equal(spotAt(one, 3), null);
});

test('a track tells where it was lost and where it is not sure', () => {
  const t = newTrail('a', [], false, [...way(0, 1), ...way(2, 2.5, 0.2, 0.5)]);
  assert.deepEqual(weakParts(t, 0, 4).map((w) => [Math.round(w.from * 10) / 10, Math.round(w.to * 10) / 10, w.lost]), [[1, 2, true], [2, 2.5, false], [2.5, 4, true]]);
  assert.deepEqual(weakParts(newTrail('a', [], false, way(0, 1)), 0, 1), []);
  assert.deepEqual(weakParts(newTrail('a', [], false, []), 0, 1), [{ from: 0, to: 1, lost: true }]);
});

test('followed again: only what comes after the playhead is new', () => {
  const old = newTrail('a', [], false, way(0, 2));
  const next = joinTrail(old, way(0, 2, 0.6), 1);
  assert.equal(spotAt(next, 0.5)![1], spotAt(old, 0.5)![1]);
  assert.ok(Math.abs(spotAt(next, 1.5)![1] - spotAt(old, 1.5)![1] - 0.4) < 1e-3);
  assert.ok(next.spots.every((s, i) => !i || s[0] > next.spots[i - 1][0]));
});

test('a spot moved by hand takes its neighbours along, and is sure', () => {
  const old = newTrail('a', [], false, way(0, 2, 0.2, 0.5));
  const next = fixTrail(old, 1, 0.9, 0.7);
  assert.deepEqual(spotAt(next, 1)!.slice(1, 3), [0.9, 0.7]);
  assert.deepEqual(spotAt(next, 1.6), spotAt(old, 1.6));
  const part = spotAt(next, 1.25)![2];
  assert.ok(part > 0.55 && part < 0.65, String(part));
  assert.equal(next.spots.filter((s) => s[5] === 1).length, 1);
});

test('a clip that runs backward keeps its tracks at the same pictures', () => {
  const trail = newTrail('a', [], false, way(1, 2));
  assert.deepEqual(trailsTurned([trail], 4)![0].spots.map((s) => s[0]).filter((_, i, all) => !i || i === all.length - 1), [2, 3]);
  const item = clip({}, { media: 'f', trails: [trail] });
  const back = reverseItem({ ...newProject(), items: [item] }, item.id, 'other').items[0];
  assert.ok(Math.abs(spotAt(back.trails![0], 4 - 1.5)![1] - spotAt(trail, 1.5)![1]) < 1e-3);
});
