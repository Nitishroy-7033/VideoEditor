import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHAPES } from '../src/data/catalog.ts';
import { nameOf } from '../src/model/keys.ts';
import { mattesOf } from '../src/model/matte.ts';
import { colorsOf, editItem, MAX_STILL, newItem, newProject, posed, type Item, type Project } from '../src/model/project.ts';
import { outlineOf, readyShape, SHAPE_KINDS, type Shape, type ShapeKind } from '../src/model/shapes.ts';

const EMPTY = newProject();
/** The corners and handles of a path, as places. */
const reach = (d: string) => {
  const all: [number, number][] = [];
  let at: [number, number] = [0, 0];
  for (const [, c, rest] of d.matchAll(/([MLHVAQCZ])([^MLHVAQCZ]*)/g)) {
    const v = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (c === 'H') at = [v[0], at[1]]; else if (c === 'V') at = [at[0], v[0]]; else if (v.length) at = [v[v.length - 2], v[v.length - 1]]; else continue;
    all.push(at);
  }
  return all;
};

test('every shape of the library but the background stays a shape, and lies in its box', () => {
  assert.equal(readyShape('Background', '#FF0000'), undefined);
  for (const { name } of SHAPES.slice(1)) {
    const s = readyShape(name, '#FF0000')!;
    assert.ok(s, name);
    assert.ok(s.fill || s.line > 0, `${name} can be seen`);
    for (const [x, y] of reach(outlineOf(s, 300, 200))) assert.ok(x > -0.01 && x < 300.01 && y > -0.01 && y < 200.01, `${name}: ${x}, ${y}`);
  }
});

test('shapes made of corners fill their whole box', () => {
  const s = readyShape('Star', '#FF0000')!;
  for (const kind of ['rect', 'polygon', 'star', 'arrow'] as ShapeKind[]) for (const sides of [3, 5, 8]) {
    const all = reach(outlineOf({ ...s, kind, sides }, 300, 200));
    const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
    assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(Math.round), [0, 300, 0, 200], `${kind} ${sides}`);
  }
});

test('values out of range do not break a shape', () => {
  const s = readyShape('Rounded', '#FF0000')!;
  for (const kind of Object.keys(SHAPE_KINDS) as ShapeKind[]) for (const more of [{ round: 500, sides: 1, inner: 0 }, { round: -5, sides: 900, inner: 200 }] as Partial<Shape>[]) assert.doesNotMatch(outlineOf({ ...s, kind, ...more }, 40, 10), /NaN|Infinity/);
});

const shape = () => newItem({ type: 'image', name: 'Star', track: 'v', end: 5, source: MAX_STILL, shape: readyShape('Star', '#FF0000') });

test('size and color of a shape can have keyframes', () => {
  const item = { ...shape(), auto: { 'shape.w': [{ at: 0, value: 100, ease: 'linear' as const }, { at: 2, value: 300, ease: 'linear' as const }], 'shape.color': [{ at: 0, value: '#000000', ease: 'linear' as const }, { at: 2, value: '#FFFFFF', ease: 'linear' as const }] } };
  assert.equal(posed(item, 1).shape!.w, 200);
  assert.equal(posed(item, 1).shape!.color, '#808080');
  const p = { ...newProject(), items: [item] };
  assert.equal(editItem(p, item.id, { shape: { ...posed(item, 1).shape!, w: 500 } }, 1).items[0].auto!['shape.w'].length, 3);
  assert.equal(nameOf('shape.w', item), 'Shape width');
});

test('the colors of a shape are colors of the project, but not those that do not show', () => {
  const one = shape();
  assert.deepEqual(colorsOf({ ...EMPTY, background: { kind: 'blur', color: '#000000' }, items: [one] }), ['#FF0000']);
});

const project = (items: Item[]): Project => ({ ...EMPTY, tracks: ['a', 'b', 'c'].map((id) => ({ ...EMPTY.tracks[0], id })), items });
const on = (id: string, track: string, matte?: Item['matte']) => ({ ...shape(), id, track, matte });
const pairs = (items: Item[]) => [...mattesOf(project(items), items)].map(([id, by]) => [id, by.id]);

test('a layer matte takes the next clip above or below, also over an empty layer', () => {
  const [up, down] = [{ from: 'above', by: 'alpha' }, { from: 'below', by: 'light' }] as const;
  assert.deepEqual(pairs([on('1', 'a'), on('2', 'b', up)]), [['2', '1']]);
  assert.deepEqual(pairs([on('1', 'a'), on('3', 'c', up)]), [['3', '1']]);
  assert.deepEqual(pairs([on('1', 'a'), on('2', 'b'), on('3', 'c', up)]), [['3', '2']]);
  assert.deepEqual(pairs([on('1', 'a', down), on('2', 'b')]), [['1', '2']]);
});

test('without a neighbour, or when two want each other, no clip gets lost', () => {
  const [up, down] = [{ from: 'above', by: 'alpha' }, { from: 'below', by: 'alpha' }] as const;
  assert.deepEqual(pairs([on('1', 'a', up)]), []);
  assert.equal(pairs([on('1', 'a', down), on('2', 'b', up)]).length, 1);
});
