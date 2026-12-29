import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAIN_SHAPE, setAnchor, toMiddle } from '../src/model/arrange.ts';
import { halfOf } from '../src/model/guides.ts';
import { nameOf } from '../src/model/keys.ts';
import { bent, changeMask, copyMasks, drawnMask, dropMask, moveMask, newMask, noMasks, pasteMasks, pointsOf, shapeLine, twinMask, withMask } from '../src/model/masks.ts';
import * as P from '../src/model/project.ts';

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const clip = (more: Partial<P.Item> = {}) => P.newItem({ type: 'image', name: 'i', media: 'm', end: 4, ...more });
const two = () => { const a = clip(); const b = { ...a, ...withMask(a, newMask(a.masks, { shape: 'circle' })) }; return { ...b, ...withMask(b, newMask(b.masks, { shape: 'rect', how: 'sub' })) }; };

test('a project with the one mask of before gets a list, with its keyframes', () => {
  const old = { ...clip(), mask: { shape: 'heart', x: 0.4, y: 0.5, w: 0.3, h: 0.3, turn: 0, feather: 10, invert: true }, auto: { 'mask.x': [{ at: 0, value: 0.1, ease: 'linear' }, { at: 2, value: 0.5, ease: 'linear' }], scale: [{ at: 0, value: 1, ease: 'linear' }] } };
  const now = P.upgradeItem(old as unknown as P.Item);
  assert.equal(now.masks!.length, 1);
  assert.deepEqual([now.masks![0].shape, now.masks![0].how, now.masks![0].feather, now.masks![0].invert, 'mask' in now], ['heart', 'add', 10, true, false]);
  near(P.posed(now, 1).masks![0].x, 0.3);
  assert.ok(now.auto!.scale);
  assert.deepEqual(P.upgradeItem(now), now, 'twice changes nothing');
});

test('the keyframes of a mask stay with it when the list changes', () => {
  let item: P.Item = two();
  const [a, b] = item.masks!;
  item = P.setStop(P.setStop(item, `masks.${b.id}.x`, 0, 0.2), `masks.${b.id}.x`, 2, 0.6);
  near(P.posed(item, 1).masks![1].x, 0.4);
  item = { ...item, ...moveMask(item, b.id, -1) };
  assert.deepEqual(item.masks!.map((m) => m.id), [b.id, a.id]);
  near(P.posed(item, 1).masks![0].x, 0.4);
  near(P.posed(item, 1).masks![1].x, 0.5);
  assert.deepEqual(moveMask(item, b.id, -1).masks, item.masks, 'the first cannot go up');
  assert.equal(nameOf(`masks.${b.id}.x`, item), 'Mask 2 x');
  // A change at the playhead sets a keyframe of this mask only.
  let p = P.placeItem(P.newProject(), item);
  const id = p.items[0].id;
  p = P.editItem(p, id, changeMask(P.posed(p.items[0], 1), b.id, { x: 0.9 }), 1);
  assert.deepEqual(p.items[0].auto![`masks.${b.id}.x`].map((s) => s.value), [0.2, 0.9, 0.6]);
  assert.deepEqual(Object.keys(p.items[0].auto!), [`masks.${b.id}.x`]);
  item = { ...item, ...dropMask(item, b.id) };
  assert.deepEqual([item.masks!.length, item.auto], [1, undefined]);
  assert.equal({ ...item, ...dropMask(item, a.id) }.masks, undefined, 'no empty list');
  assert.equal(noMasks(item).masks, undefined);
});

test('copied and doubled masks have ids of their own and bring their keyframes', () => {
  let item: P.Item = two();
  const [a] = item.masks!;
  item = P.setStop(P.setStop(item, `masks.${a.id}.turn`, 0, 0), `masks.${a.id}.turn`, 2, 90);
  const other = P.setStop(clip(), 'scale', 0, 1);
  const pasted: P.Item = { ...other, ...pasteMasks(other, copyMasks(item)) };
  assert.equal(pasted.masks!.length, 2);
  assert.ok(pasted.masks!.every((m) => !item.masks!.some((o) => o.id === m.id)));
  assert.ok(pasted.auto!.scale);
  near(P.posed(pasted, 1).masks![0].turn, 45);
  const twin = twinMask(item, a.id)!;
  const both: P.Item = { ...item, ...twin.change };
  assert.deepEqual(both.masks!.map((m) => m.name), ['Mask 1', 'Mask 3', 'Mask 2']);
  near(P.posed(both, 1).masks![1].turn, 45);
});

test('the line of a shape: corners, curves and points', () => {
  assert.equal(bent([[0, 0], [1, 0], [0, 1]]), 'M0 0L1 0L0 1L0 0Z');
  assert.equal(bent([[0, 0, 0.5, 0], [1, 1]]), 'M0 0C0.5 0 1 1 1 1C1 1 -0.5 0 0 0Z');
  for (const shape of ['circle', 'rect', 'round', 'heart', 'star', 'polygon', 'diamond', 'half']) assert.match(shapeLine({ shape }), /^M[-\d. A-Z]+Z$/, shape);
  assert.equal(pointsOf(newMask([], { shape: 'polygon', sides: 5 }))!.length, 5);
  assert.equal(pointsOf(newMask([], { shape: 'heart' })), null);
  const m = drawnMask([[0.2, 0.2, 0.1, 0], [0.6, 0.2], [0.4, 0.8]]);
  near(m.points[0][2]!, 0.5);
  assert.equal(m.points[1].length, 2);
});

test('a slanted box needs more room', () => {
  near(halfOf(100, 50, 0)[0], 50);
  near(halfOf(100, 50, 0, 45)[0], 75);
});

test('another anchor point does not move a slanted picture', () => {
  const item = clip({ scale: 0.5, scaleX: 1.5, skewX: 20, turn: 40 });
  const middle = (i: P.Item) => { const [dx, dy] = toMiddle(i, 800 * 0.5 * 1.5, 600 * 0.5, i.turn); return [i.x * 1920 + dx, i.y * 1080 + dy]; };
  const next = { ...item, ...setAnchor(item, 0, 1, [800, 600, 1920, 1080]) };
  middle(item).forEach((v, i) => near(middle(next)[i], v, 1e-3));
  assert.deepEqual(Object.keys(PLAIN_SHAPE), ['scaleX', 'scaleY', 'skewX', 'skewY']);
});
