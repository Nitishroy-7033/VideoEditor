// Gradients, guide lines, the list of steps, work on several keyframes, and the action finder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addStop, colorAt, lineOf, removeColor, startGradient, toCss, type Gradient } from '../src/model/gradient.ts';
import { clearGuides, guidesOf, halfOf, setGuide, snapBy } from '../src/model/guides.ts';
import { copyKeys, deleteKeys, easeKeys, moveKeys, nameOf, pasteKeys, rowsOf } from '../src/model/keys.ts';
import { colorsOf, newItem, newProject, removeItem, setStop, splitItem, startHistory, step, undo, updateItem, type Item, type Project } from '../src/model/project.ts';
import { findActions } from '../src/model/settings.ts';
import { goToStep, stepName, stepsOf } from '../src/model/steps.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
function withClip(more = {}): [Project, string] {
  const p = newProject();
  const item = newItem({ type: 'video', name: 'a.mp4', media: 'm', track: p.tracks.find((t) => t.kind === 'video')!.id, end: 4, source: 4, ...more });
  return [{ ...p, items: [item] }, item.id];
}

test('gradient: a new color does not change the picture, and two always stay', () => {
  const g = startGradient('#000000', '#FFFFFF');
  assert.equal(colorAt(g, 50), '#808080');
  const more = addStop(g, 25)!;
  assert.equal(colorAt(more, 25), colorAt(g, 25));
  assert.equal(removeColor(more, 2).stops.length, 2);
  assert.equal(removeColor(g, 0), g);
  let full: Gradient = g;
  for (let i = 1; i < 10; i++) full = addStop(full, i * 10) ?? full;
  assert.equal(full.stops.length, 6);
  assert.equal(toCss(g), 'linear-gradient(90deg, #000000 0%, #FFFFFF 100%)');
});

test('gradient: the line reaches the corners, as in CSS', () => {
  const [x1, y1, x2, y2] = lineOf(90, 200, 100);
  near(x1, -100); near(y1, 0); near(x2, 100); near(y2, 0);
  const down = lineOf(180, 200, 100);
  near(down[1], -50); near(down[3], 50);
});

test('gradient: its colors are offered in the color picker', () => {
  const p = newProject();
  assert.deepEqual(colorsOf({ ...p, background: { kind: 'gradient', color: '#000000', gradient: startGradient('#112233', '#445566') } }), ['#112233', '#445566']);
});

test('guide lines: add, move, pull out, clear', () => {
  let p = setGuide(newProject(), 'x', null, 0.25);
  p = setGuide(p, 'y', null, 0.5);
  p = setGuide(p, 'x', 0, 0.3);
  assert.deepEqual(guidesOf(p), { x: [0.3], y: [0.5] });
  assert.equal(setGuide(p, 'x', null, -0.1), p);
  assert.deepEqual(guidesOf(setGuide(p, 'x', 0, 1.2)).x, []);
  assert.deepEqual(guidesOf(clearGuides(p)), { x: [], y: [] });
});

test('guide lines: the middle and both sides of a clip snap', () => {
  assert.equal(snapBy(0.505, 0.1, [], 0.01)?.line, 0.5);
  assert.equal(snapBy(0.405, 0.1, [], 0.01), null); // its side at the middle of the picture does not snap
  near(snapBy(0.405, 0.1, [0.3], 0.01)!.by, -0.005);
  near(snapBy(0.195, 0.1, [0.3], 0.01)!.by, 0.005);
  assert.equal(snapBy(0.7, 0.1, [0.3], 0.01), null);
  const [w, h] = halfOf(200, 100, 90);
  near(w, 50); near(h, 100);
});

test('steps: names, and going to any of them', () => {
  const [p, id] = withClip();
  assert.equal(stepName({ ...p, items: [] }, p), 'Add video');
  assert.equal(stepName(p, updateItem(p, id, { volume: 0.5 })), 'Volume');
  assert.equal(stepName(p, updateItem(p, id, { at: 2 })), 'Move clip');
  assert.equal(stepName(p, splitItem(p, id, 2)![0]), 'Split');
  assert.equal(stepName(p, removeItem(p, id)), 'Delete clip');
  assert.equal(stepName(p, setGuide(p, 'x', null, 0.5)), 'Guide line');
  let h = startHistory(p);
  for (const volume of [0.1, 0.2, 0.3]) h = step(h, updateItem(h.now, id, { volume }));
  const back = goToStep(h, 1);
  assert.equal(back.now.items[0].volume, 0.1);
  assert.deepEqual([back.past.length, back.future.length], [1, 2]);
  assert.equal(goToStep(back, 3).now, h.now);
  assert.equal(goToStep(h, 2).now, undo(h).now);
  assert.equal(goToStep(h, 9), h);
  assert.deepEqual(stepsOf(back).steps.map((s) => s.name), ['Start', 'Volume', 'Volume', 'Volume']);
  assert.equal(stepsOf(back).now, 1);
});

test('keyframes: several move together and stay inside the clip', () => {
  const [p] = withClip({ at: 10 });
  let item = p.items[0];
  for (const [t, v] of [[10, 0], [11, 1], [12, 0.5]]) item = setStop(item, 'opacity', t, v);
  item = setStop(item, 'x', 11, 0.2);
  assert.deepEqual(rowsOf(item).map((r) => r.name), ['Position X', 'Opacity']);
  const keys = [{ path: 'opacity', at: 1 }, { path: 'x', at: 1 }];
  const moved = moveKeys(item, keys, 0.5);
  assert.deepEqual(moved.item.auto!.opacity.map((s) => s.at), [0, 1.5, 2]);
  assert.deepEqual(moved.item.auto!.x.map((s) => s.at), [1.5]);
  assert.equal(moveKeys(item, keys, 99).keys[0].at, 4);
  assert.equal(moveKeys(item, keys, -99).item.auto!.opacity.length, 2, 'the one it lands on gives way');
  assert.equal(easeKeys(item, keys, { ease: 'hold' }).auto!.opacity[1].ease, 'hold');
  assert.notEqual(easeKeys(item, keys, { ease: 'hold' }).auto!.opacity[0].ease, 'hold');
});

test('keyframes: delete keeps a value, copy and paste to another clip', () => {
  const [p] = withClip();
  let item = setStop(setStop(p.items[0], 'opacity', 1, 0.3), 'opacity', 2, 0.6);
  const both = [{ path: 'opacity', at: 1 }, { path: 'opacity', at: 2 }];
  assert.equal(deleteKeys(item, both.slice(0, 1)).auto!.opacity.length, 1);
  const none = deleteKeys(item, both);
  assert.equal(none.auto?.opacity, undefined);
  assert.ok([0.3, 0.6].includes(none.opacity));
  item = easeKeys(item, both, { ease: 'out' });
  const picture = newItem({ type: 'image', name: 'b', end: 3, source: 100 } as Partial<Item> & Pick<Item, 'type' | 'name'>);
  const other = pasteKeys(picture, [...copyKeys(item, both), { path: 'text.color', stop: { at: 0, value: '#FF0000', ease: 'smooth' } }], 0.5);
  assert.deepEqual(other.item.auto!.opacity.map((s) => [s.at, s.value, s.ease]), [[0.5, 0.3, 'out'], [1.5, 0.6, 'out']]);
  assert.equal(other.item.auto!['text.color'], undefined, 'a picture has no text color');
  assert.equal(pasteKeys(other.item, copyKeys(item, both), 2.5).keys.length, 1, 'behind the end of the clip');
  // Keyframes of a tracker are closer together than a person would set them.
  const dense = { ...item, auto: { x: [0, 1, 2, 3].map((n) => ({ at: n / 30, value: n, ease: 'linear' as const })) } };
  assert.deepEqual(deleteKeys(dense, [{ path: 'x', at: 1 / 30 }]).auto!.x.map((s) => s.value), [0, 2, 3]);
});

test('keyframes: names of the values', () => {
  assert.deepEqual(['adjust.exposure', 'masks.ab.feather', 'scale', 'frame.borderColor', 'text.size'].map((path) => nameOf(path)), ['Exposure', 'Mask soft edge', 'Size', 'Frame border color', 'Text size']);
});

test('finder: by name and by other words, the best one first', () => {
  assert.equal(findActions('split')[0].id, 'split');
  assert.equal(findActions('freeze')[0].id, 'freeze');
  assert.ok(findActions('razor').some((a) => a.id === 'split'));
  assert.equal(findActions('undo')[0].id, 'undo');
  assert.deepEqual(findActions('zzz'), []);
  assert.ok(!findActions('').some((a) => a.id === 'find'));
});
