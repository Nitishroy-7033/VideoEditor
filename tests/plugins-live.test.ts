// Plugins on clips and in the live picture: sound effects as a list with keyframes, and the numbers behind the picture of the stream.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemFilters } from '../src/features/filters/filters.ts';
import { limitOf, plugOf, takesOf, tallestOf } from '../src/features/live/platforms.ts';
import { backOf, stepsOf } from '../src/features/live/paintMath.ts';
import { inRange, nameOf } from '../src/model/keys.ts';
import { plug, trouble } from '../src/model/plugins.ts';
import { heardPlugs, movePlug, newPlug, plugName } from '../src/model/plugs.ts';
import { detachAudio, newProject, itemById, newItem, posed, setStop, type Item } from '../src/model/project.ts';

const base = (id: string) => ({ id: `a.b/${id}`, name: id, plugin: 'a.b', pluginName: 'A', stamp: 1 });
const sounds = ['one', 'two'].map((id) => ({ ...base(id), url: `blob:${id}`, amount: 70, values: [{ key: 'hz', label: 'Speed', min: -50, max: 400, normal: 60 }] }));
const effect = (id: string, kind: string, more = {}) => ({ id, kind, amount: 50, ...more });

test('only sound effects that are here, switched on and without a mistake are heard, in their order', () => {
  plug('a.b', { sounds });
  const list = [effect('1', 'a.b/two'), effect('2', 'gone.plugin/x'), effect('3', 'a.b/one', { off: true }), effect('4', 'a.b/one')];
  assert.deepEqual(heardPlugs({ plugs: list }).map((x) => x.plug.id), ['1', '4']);
  assert.deepEqual(movePlug(list, '4', 0).map((e) => e.id), ['4', '1', '2', '3']);
  trouble('a.b/two', 'broken');
  assert.deepEqual(heardPlugs({ plugs: list }).map((x) => x.plug.id), ['4']);
  const made = newPlug('sounds', 'a.b/one') as unknown as Record<string, unknown>;
  assert.deepEqual([made.amount, made.hz], [70, 60]);
  assert.equal(plugName('sounds', 'gone.plugin/x'), 'Plugin missing: gone.plugin/x');
  plug('a.b');
});

test('a value of a sound effect has keyframes, a name and its own range', () => {
  plug('a.b', { sounds });
  const item = { ...newItem({ type: 'video', name: 'v', media: 'm', end: 4, source: 4 }), plugs: [effect('p', 'a.b/one', { hz: 0 })] } as Item;
  const moving = setStop(setStop(item, 'plugs.p.hz', item.at, 0), 'plugs.p.hz', item.at + 2, 200);
  const half = (posed(moving, item.at + 1).plugs![0] as unknown as { hz: number }).hz;
  assert.ok(half > 50 && half < 150, `${half}`);
  assert.equal(nameOf('plugs.p.hz', item), 'one speed');
  assert.equal(inRange('plugs.p.hz', -40, []), -40);
  assert.equal(inRange('plugs.p.amount', 140, []), 100);
  plug('a.b');
});

test('the sound of a clip takes its sound effects with it, and filters of a source become those of its clip', () => {
  const p = newProject();
  const track = p.tracks.find((t) => t.kind === 'video')!;
  const item = { ...newItem({ type: 'video', name: 'v', track: track.id, media: 'm', end: 4, source: 4 }), plugs: [effect('p', 'a.b/one')], effects: [effect('e', 'blur')] } as Item;
  const done = detachAudio({ ...p, items: [item] }, item.id);
  assert.ok(done);
  const sound = done[0].items.find((i) => i.id !== item.id)!;
  assert.equal(sound.plugs?.length, 1);
  assert.equal(itemById(done[0], item.id)!.plugs, undefined);
  assert.equal(itemById(done[0], item.id)!.effects?.length, 1);
  const filters = { effects: [effect('e', 'blur')], plugs: [effect('p', 'a.b/one')] };
  assert.equal(itemFilters(filters, true).effects?.length, 1);
  assert.equal(itemFilters(filters, false).effects, undefined);
  assert.equal(itemFilters(filters, false).plugs?.length, 1);
});

test('a platform of a plugin brings its limits, and works on as another platform without it', () => {
  const p = { kind: 'other' as const, server: 'rtmp://here/live' };
  assert.equal(takesOf(p), 'other');
  plug('a.b', { platforms: [{ ...base('here'), server: 'rtmp://here/live', help: '', mbit: 4, tallest: 720 }] });
  assert.equal(plugOf(p)?.name, 'here');
  assert.deepEqual([limitOf(takesOf(p)), tallestOf(takesOf(p))], [4, 720]);
  plug('a.b');
});

test('the graphics card finds the place in a layer, and knows the filters of CSS', () => {
  const at = (m: number[], x: number, y: number) => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]].map((v) => Math.round(v * 1000) / 1000);
  const box = [100, 50, 200, 100];
  const mid = { cx: 200, cy: 100 };
  assert.deepEqual(at(backOf(box, mid), 100, 50), [0, 0]);
  assert.deepEqual(at(backOf(box, mid), 300, 150), [1, 1]);
  assert.deepEqual(at(backOf(box, { ...mid, flipX: true }), 100, 50), [1, 0]);
  // Turned by 90 degrees to the right, the left top corner lies at the right top.
  assert.deepEqual(at(backOf(box, { ...mid, turn: 90 }), 250, 0), [0, 0]);
  assert.equal(stepsOf('brightness(1.1) contrast(1.2) saturate(0.5)').length, 3);
  const [[grey]] = stepsOf('grayscale(1)');
  assert.ok(Math.abs(grey[0] + grey[1] + grey[2] - 1) < 1e-6);
});
