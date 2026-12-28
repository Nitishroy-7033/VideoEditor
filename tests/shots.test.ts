import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endOf, newItem, newProject, type Item, type Project } from '../src/model/project.ts';
import { roughCut } from '../src/model/roughCut.ts';
import { addShot, askForGaps, gapsOf, landShot, placeOf, removeShot, updateShot } from '../src/model/shots.ts';
import { TEXT } from '../src/data/catalog.ts';

const clip = (id: string, at: number, end: number, more: Partial<Item> = {}): Item => ({ ...newItem({ type: 'video', name: id, end, source: 60 }), id, at, ...more });
/** a: 0 to 4, empty, b: 6 to 9. A text lies over b. */
function film(): Project {
  const p = newProject();
  const video = p.tracks.find((t) => t.kind === 'video')!.id;
  const text = { id: 'texts', kind: 'text' as const };
  return { ...p, tracks: [{ ...p.tracks[0], ...text }, ...p.tracks], items: [clip('a', 0, 4, { track: video }), clip('b', 6, 3, { track: video }), { ...newItem({ type: 'text', name: 't', end: 2 }), id: 't', at: 6, track: 'texts' }] };
}
const at = (p: Project, id: string) => p.items.find((i) => i.id === id)!.at;

test('empty spaces are found, and each is asked for once', () => {
  const p = film();
  assert.deepEqual(gapsOf(p), [{ at: 4, seconds: 2 }]);
  const asked = askForGaps(p);
  assert.equal(asked.shots!.length, 1);
  assert.deepEqual({ ...asked.shots![0], id: 0 }, { id: 0, text: '', at: 4, after: 'a', seconds: 2 });
  assert.equal(askForGaps(asked).shots!.length, 1);
  assert.equal(removeShot(asked, asked.shots![0].id).shots!.length, 0);
});

test('a clip that is too long fills only the empty space, and nothing else moves', () => {
  const p = addShot(film(), 5, 'the sea', 's');
  const done = landShot(p, 's', clip('new', 0, 10));
  assert.equal(at(done, 'new'), 4);
  assert.equal(endOf(done.items.find((i) => i.id === 'new')!), 6);
  assert.equal(at(done, 'b'), 6);
  assert.deepEqual(done.shots, []);
  assert.equal(landShot(done, 's', clip('again', 0, 1)), done, 'a shot that is gone changes nothing');
});

test('without an empty space everything behind moves back, on all layers', () => {
  let p = film();
  p = { ...p, items: p.items.map((i) => (i.at === 6 ? { ...i, at: 4 } : i)), markers: [1, 5] };
  p = addShot(p, 3.5, 'between', 's');
  assert.deepEqual(placeOf(p, p.shots![0]), { at: 4, room: 0 });
  const done = landShot(p, 's', clip('new', 0, 2));
  assert.deepEqual([at(done, 'new'), at(done, 'b'), at(done, 't')], [4, 6, 6]);
  assert.deepEqual(done.markers, [1, 7]);
});

test('a shot follows the clip before it, and lives on when that is deleted', () => {
  const p = addShot(film(), 5, '', 's');
  const moved = { ...p, items: p.items.map((i) => (i.id === 'a' ? { ...i, end: 3 } : i)) };
  assert.deepEqual(placeOf(moved, moved.shots![0]), { at: 3, room: 3 });
  const gone = { ...p, items: p.items.filter((i) => i.id !== 'a') };
  assert.deepEqual(placeOf(gone, gone.shots![0]), { at: 4, room: 2 });
  assert.equal(updateShot(p, 's', { text: 'x' }).shots![0].text, 'x');
});

test('a shot at the end or in an empty project', () => {
  const p = addShot(film(), 50, 'end', 's');
  assert.equal(placeOf(p, p.shots![0]).at, 9);
  assert.equal(at(landShot(p, 's', clip('new', 0, 5)), 'new'), 9);
  const empty = addShot(newProject(), 0, 'first', 's');
  assert.equal(at(landShot(empty, 's', clip('new', 0, 5)), 'new'), 0);
});

test('lines that nobody said are asked for at their place, and land in the order of the script', () => {
  const base = film();
  const p: Project = { ...base, script: 'Zero. One. Two. Three. Four.' };
  const said = (line: string, item: string, from: number) => ({ line, item, from, to: from + 1, score: 1, words: [{ text: line, at: from, end: from + 0.8 }] });
  let cut = roughCut(p, [said('One.', 'a', 1), said('Four.', 'b', 7)], TEXT, 0.4, 36, ['Zero.', 'Two.', 'Three.']);
  assert.deepEqual(cut.shots!.map((s) => s.text), ['Zero.', 'Two.', 'Three.']);
  const ids = cut.shots!.map((s) => s.id);
  for (const n of [1, 2, 0]) cut = landShot(cut, ids[n], clip(`new${n}`, 0, 2));
  const film2 = cut.items.filter((i) => i.type === 'video').sort((x, y) => x.at - y.at);
  assert.deepEqual(film2.map((i) => [i.name, i.at]), [['new0', 0], ['a', 2], ['new1', 3], ['new2', 5], ['b', 7]]);
  const words = cut.items.filter((i) => i.caption).sort((x, y) => x.at - y.at);
  assert.deepEqual(words.map((i) => i.text!.content), ['Zero.', 'One.', 'Two.', 'Three.', 'Four.']);
  assert.ok(Math.abs(words[4].at - 7) < 0.01);
});
