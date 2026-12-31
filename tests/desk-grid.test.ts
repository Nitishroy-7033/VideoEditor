// Where the parts of the phone desk can be.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { add, GRID, setOf, withSet, withTarget, KINDS, movedTo, put, sizedTo, startLayouts, startSide, usable, type Kind, type Side, type Tile } from '../src/features/desk/grid.ts';

const { cleanLayouts } = createRequire(import.meta.url)('../electron/desk.cjs');
const tile = (id: string, x: number, y: number, w = 1, h = 1, kind = 'mark'): Tile => ({ id, kind, x, y, w, h });

test('the start layouts fill the grid, and the computer takes them', () => {
  const start = startLayouts();
  assert.deepEqual(usable(null), start);
  assert.deepEqual(usable(start), start, 'nothing lies on something else');
  assert.deepEqual(cleanLayouts(start), start);
  for (const s of ['p', 'l'] as Side[]) assert.equal(start[s].reduce((n, t) => n + t.w * t.h, 0), GRID[s][0] * GRID[s][1], s);
});

test('a part moves to free places, changes places with one of its size, and does not push others', () => {
  const list = [tile('a', 0, 0), tile('b', 1, 0), tile('c', 2, 0, 2, 2)];
  assert.deepEqual(put(list, { ...list[0], y: 3 })!.find((t) => t.id === 'a'), tile('a', 0, 3));
  const swapped = put(list, { ...list[0], x: 1 })!;
  assert.deepEqual([swapped[0].x, swapped[1].x], [1, 0]);
  assert.equal(put(list, { ...list[0], x: 2 }), null);
  assert.equal(put(list, { ...list[0], w: 2 }), null, 'growing over another part');
  assert.equal(put(list, tile('z', 0, 5)), null);
  assert.equal(list[0].x, 0, 'the old layout stays as it was');
});

test('parts stay inside the grid', () => {
  assert.deepEqual(movedTo(tile('a', 0, 0, 2, 2), 9, 9, 'p'), tile('a', 2, 6, 2, 2));
  assert.deepEqual(movedTo(tile('a', 0, 0, 2, 2), -9, 9, 'l'), tile('a', 0, 2, 2, 2));
  assert.deepEqual(sizedTo(tile('a', 3, 3), 9, 9, 'l'), tile('a', 3, 3, 5, 1));
  assert.deepEqual(sizedTo(tile('a', 3, 3), -9, -9, 'l'), tile('a', 3, 3));
});

test('a new part takes the first free place, gets smaller when it has to, and does not come when all is full', () => {
  assert.equal(add(startSide('p'), 'mark', 'p'), null);
  const list = add([], 'mute', 'p', 'Mic')!;
  assert.deepEqual(list, [{ ...tile('n1', 0, 0, 1, 1, 'mute'), of: 'Mic' }]);
  const small = add(startSide('p').filter((t) => t.kind !== 'mark'), 'chat', 'p')!.at(-1)!;
  assert.deepEqual([small.x, small.y, small.w, small.h], [3, 4, 1, 1]);
  let all: Tile[] = [];
  for (const kind of Object.keys(KINDS) as Kind[]) all = add(all, kind, 'l') ?? all;
  assert.equal(usable({ p: [], l: all }).l.length, all.length);
  assert.equal(new Set(all.map((t) => t.id)).size, all.length);
});

test('parts that are unknown, outside or on top of others are not shown', () => {
  const p = [tile('a', 0, 0), tile('b', 0, 0), tile('a', 1, 0), tile('c', 3, 0, 2, 1), tile('d', 2, 0, 1, 1, 'toString'), tile('e', 2, 2)];
  assert.deepEqual(usable({ p, l: [] }).p.map((t) => t.id), ['a', 'e']);
});

test('properties keep only what differs from the normal values, and the computer cleans them', () => {
  const list = [tile('a', 0, 0, 2, 2, 'chat')];
  const named = withSet(list, 'a', { name: 'Fans', text: 'large' });
  assert.deepEqual(named[0].set, { name: 'Fans', text: 'large' });
  assert.equal(setOf(named[0]).names, true);
  const back = withSet(named, 'a', { name: '', text: 'normal' });
  assert.equal(back[0].set, undefined);
  assert.equal(withTarget(withTarget(list, 'a', 'Mic'), 'a', undefined)[0].of, undefined);
  const raw = { p: [{ ...tile('a', 0, 0), set: { name: 'x'.repeat(41), tone: 'red', clock: 'never', only: ['Mic'], hold: 'yes', icon: '<b>' } }], l: [] };
  assert.deepEqual(cleanLayouts(raw).p[0].set, { tone: 'red', only: ['Mic'] });
  const links = { p: [{ ...tile('a', 0, 0), set: { youtube: '75WklKHRYcE', twitch: 'bad name!', kick: 'xqc' } }], l: [] };
  assert.deepEqual(cleanLayouts(links).p[0].set, { youtube: '75WklKHRYcE', kick: 'xqc' });
});
