import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EFFECT_GROUPS, EFFECTS } from '../src/data/catalog.ts';
import { changeEffect, changeKind, copyEffects, dropEffect, layerName, moveEffect, newEffect, noEffects, normalOf, pasteEffects, resetEffect, shownEffects, twinEffect, withEffect } from '../src/model/effects.ts';
import { nameOf } from '../src/model/keys.ts';
import * as P from '../src/model/project.ts';

const line = (from: number, to: number): P.Stop[] => [{ at: 0, value: from, ease: 'linear' }, { at: 2, value: to, ease: 'linear' }];
const clip = (kinds: string[], more: Partial<P.Item> = {}) => P.newItem({ type: 'video', name: 'c', end: 4, effects: kinds.map((k) => ({ ...newEffect(k), id: k })), ...more });
const kinds = (i: Pick<P.Item, 'effects'>) => i.effects?.map((e) => e.kind);

test('every effect has a group, and every number of it has a start inside its range', () => {
  assert.equal(new Set(EFFECTS.map((e) => e.id)).size, EFFECTS.length);
  for (const e of EFFECTS) {
    assert.ok(EFFECT_GROUPS.includes(e.group), e.id);
    for (const v of e.values ?? []) {
      const n = v.normal * (v.part ? 100 : 1);
      assert.ok(n >= v.min && n <= v.max, `${e.id} ${v.key}`);
      assert.equal(newEffect(e.id)[v.key], v.normal);
    }
  }
});

test('an old effect becomes the first of the list, with its keyframes and its place', () => {
  const old = { ...P.newItem({ type: 'effect', name: 'Lens flare', end: 3 }), effect: { kind: 'flare', amount: 70 }, auto: { 'effect.x': line(0, 1), opacity: line(0, 1) } };
  const now = P.upgradeItem(old as unknown as P.Item);
  assert.deepEqual(now.effects, [{ id: 'first', kind: 'flare', amount: 70, x: 0.3, y: 0.25 }]);
  assert.ok(!('effect' in now));
  assert.deepEqual(Object.keys(now.auto!), ['effects.first.x', 'opacity']);
  assert.equal(P.posed(now, 1).effects![0].x, 0.5);
  assert.deepEqual(P.upgradeItem(now), now);
});

test('add, order, reset, take away: the keyframes go with their effect', () => {
  let i = clip(['blur', 'twirl', 'glow'], { auto: { 'effects.twirl.angle': line(0, 90), 'effects.twirl.size': line(0, 1), 'effects.blur.amount': line(0, 100) } });
  i = { ...i, ...moveEffect(i, 'glow', 0) };
  assert.deepEqual(kinds(i), ['glow', 'blur', 'twirl']);
  i = { ...i, ...moveEffect(i, 'glow', 9) };
  assert.deepEqual(kinds(i), ['blur', 'twirl', 'glow']);
  i = { ...i, ...changeEffect(i, 'twirl', { size: 0.9 }) };
  i = { ...i, ...resetEffect(i, 'twirl') };
  assert.equal(i.effects![1].size, normalOf('twirl').size);
  assert.deepEqual(Object.keys(i.auto!), ['effects.blur.amount']);
  i = { ...i, ...dropEffect(i, 'blur') };
  assert.deepEqual([kinds(i), i.auto], [['twirl', 'glow'], undefined]);
  i = { ...i, ...noEffects(i) };
  assert.deepEqual([i.effects, i.effectsOff], [undefined, undefined]);
});

test('a second one like it has its own keyframes, and pasted ones come after those that are there', () => {
  const i = clip(['flare'], { auto: { 'effects.flare.x': line(0, 1) } });
  const twin = twinEffect(i, 'flare')!;
  assert.deepEqual(Object.keys(twin.change.auto!), ['effects.flare.x', `effects.${twin.id}.x`]);
  const other = clip(['blur'], { auto: { x: line(0, 1) } });
  const got = { ...other, ...pasteEffects(other, copyEffects(i)) };
  assert.deepEqual(kinds(got), ['blur', 'flare']);
  const id = got.effects![1].id;
  assert.notEqual(id, 'flare');
  assert.deepEqual(Object.keys(got.auto!), ['x', `effects.${id}.x`]);
});

test('another kind keeps the strength and the place, and loses numbers it does not have', () => {
  const i = clip(['twirl'], { auto: { 'effects.twirl.size': line(0, 1), 'effects.twirl.x': line(0, 1) } });
  const set = { ...i, ...changeEffect(i, 'twirl', { amount: -40, x: 0.2 }) };
  const now = { ...set, ...changeKind(set, 'twirl', 'flare') };
  assert.deepEqual(now.effects, [{ id: 'twirl', kind: 'flare', off: undefined, amount: 0, x: 0.2, y: 0.5 }]);
  assert.deepEqual(Object.keys(now.auto!), ['effects.twirl.x']);
});

test('switched off ones are not drawn', () => {
  const i = clip(['blur', 'glow']);
  assert.equal(shownEffects({ ...i, ...changeEffect(i, 'blur', { off: true }) }).length, 1);
  assert.equal(shownEffects({ ...i, effectsOff: true }).length, 0);
});

test('an effect layer is named after its effects until it has a name of its own', () => {
  const layer = P.newItem({ type: 'effect', name: layerName(undefined), end: 3 });
  const one = { ...layer, ...withEffect(layer, newEffect('blur')) };
  assert.equal(one.name, 'Blur');
  const two = { ...one, ...withEffect(one, newEffect('glow')) };
  assert.equal(two.name, 'Blur + 1');
  assert.equal(withEffect({ ...one, name: 'Mine' }, newEffect('glow')).name, 'Mine');
  assert.equal(withEffect(P.newItem({ type: 'video', name: 'Blur', end: 1 }), newEffect('glow')).name, 'Blur');
});

test('keyframes of an effect: names, and a change at the playhead writes one', () => {
  const i = clip(['ripple'], { id: 'c', auto: { 'effects.ripple.size': line(0.1, 0.3) } });
  assert.equal(nameOf('effects.ripple.size', i), 'Ripple wave width');
  assert.equal(nameOf('effects.ripple.amount', i), 'Ripple strength');
  const p = { ...P.newProject('p'), items: [i] };
  const now = P.editItem(p, 'c', changeEffect(P.posed(i, 1), 'ripple', { size: 0.5 }), 1).items[0];
  assert.deepEqual(now.auto!['effects.ripple.size'].map((s) => s.at), [0, 1, 2]);
  assert.equal(P.editItem(p, 'c', dropEffect(i, 'ripple'), 1).items[0].auto, undefined);
});
