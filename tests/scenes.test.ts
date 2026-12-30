import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newItem, newProject, type Project, type Track } from '../src/model/project.ts';
import { labelOf } from '../src/features/record/extras.ts';
import { applyScene, cleanScenes, followScenes, nameSource, newScene } from '../src/features/record/scenes.ts';
import { cleanMixerView, uprightFor } from '../src/features/record/mixerView.ts';

const STYLE = { content: '' } as never;
let n = 0;
const id = () => `id${++n}`;

function withSources(): Project {
  const p = newProject();
  const cam: Track = { id: 'cam', kind: 'video', name: 'Camera', locked: false, hidden: false, muted: false, source: { device: 'camera:1', name: 'Camera', picture: true, sound: false } };
  const scr: Track = { id: 'scr', kind: 'video', name: 'Screen', locked: false, hidden: false, muted: false, source: { device: 'screen:1', name: 'Screen', picture: true, sound: false } };
  return { ...p, tracks: [cam, scr] };
}

test('scenes: broken data becomes one scene, and the movement stays in its limits', () => {
  const s = cleanScenes({ list: [{ id: 1 }], move: { kind: 'spin', ms: 99999 } }, id);
  assert.equal(s.list.length, 1);
  assert.equal(s.list[0].name, 'Scene');
  assert.equal(s.on, s.list[0].id);
  assert.deepEqual(s.move, { kind: 'fade', ms: 3000 });
  const kept = cleanScenes({ list: [{ id: 'a', name: 'Live', sources: [{ device: 'x' }, 5], extras: [] }, { id: 'b', name: 'Break' }], on: 'b', move: { kind: 'wipe', ms: 500 } }, id);
  assert.equal(kept.on, 'b');
  assert.equal(kept.list[0].sources.length, 1);
  assert.deepEqual(kept.move, { kind: 'wipe', ms: 500 });
});

test('scenes: a source of another scene stays, but is off and kept', () => {
  const scene = newScene('a', 'Live', { sources: [{ device: 'camera:1', name: 'Camera', place: { x: 0.2, y: 0.2, scale: 0.3 } }] });
  const p = applyScene(withSources(), scene);
  const cam = p.tracks.find((t) => t.id === 'cam')!.source!;
  const scr = p.tracks.find((t) => t.id === 'scr')!.source!;
  assert.equal(cam.kept, undefined);
  assert.equal(cam.off, undefined);
  assert.deepEqual(cam.place, { x: 0.2, y: 0.2, scale: 0.3 });
  assert.equal(scr.kept, true);
  assert.equal(scr.off, true);
});

test('scenes: after a recording the layers follow the scenes', () => {
  let p = withSources();
  p = { ...p, items: [
    newItem({ type: 'video', name: 'Camera', track: 'cam', at: 0, end: 10, source: 10, media: 'm1' }),
    newItem({ type: 'video', name: 'Screen', track: 'scr', at: 0, end: 10, source: 10, media: 'm2' }),
  ] };
  // 0 to 4: only the screen. 4 to 10: only the camera, in a corner.
  const q = followScenes(p, 0, 10, [
    { until: 4, sources: [{ device: 'screen:1', name: 'Screen' }], extras: [] },
    { until: Infinity, sources: [{ device: 'camera:1', name: 'Camera', place: { x: 0.8, y: 0.8, scale: 0.25 } }], extras: [] },
  ], [], STYLE);
  const cam = q.items.filter((i) => i.track === 'cam');
  const scr = q.items.filter((i) => i.track === 'scr');
  assert.equal(scr.length, 1);
  assert.equal(scr[0].at, 0);
  assert.ok(Math.abs(scr[0].end - 4) < 1e-6);
  assert.equal(cam.length, 1);
  assert.ok(Math.abs(cam[0].at - 4) < 1e-6);
  assert.equal(cam[0].scale, 0.25);
  assert.equal(cam[0].x, 0.8);
});

test('scenes: a text of one scene is laid only for its part', () => {
  const p = withSources();
  const text = { id: 't', kind: 'text' as const, name: 'Text', text: 'Back soon', place: { x: 0.5, y: 0.5, scale: 1 } };
  const q = followScenes(p, 0, 10, [
    { until: 3, sources: [], extras: [] },
    { until: 7, sources: [], extras: [text] },
    { until: Infinity, sources: [], extras: [] },
  ], [], STYLE);
  const texts = q.items.filter((i) => i.type === 'text');
  assert.equal(texts.length, 1);
  assert.equal(texts[0].at, 3);
  assert.ok(Math.abs(texts[0].end - 4) < 1e-6);
});

test('a source gets its new name in every scene, and a text says its words until it has a name', () => {
  const kept = (device: string) => ({ device, name: device, place: undefined });
  const list = [newScene('a', 'A', { sources: [kept('camera:1'), kept('mic:1')] }), newScene('b', 'B', { sources: [kept('camera:1')] }), newScene('c', 'C')];
  const next = nameSource(list, 'camera:1', 'Face');
  assert.deepEqual(next.map((s) => s.sources.map((k) => k.name)), [['Face', 'mic:1'], ['Face'], []]);
  assert.equal(next[2], list[2]);
  const text = { id: 't', kind: 'text' as const, name: 'Text', text: 'Back soon', place: { x: 0.5, y: 0.5, scale: 1 } };
  assert.equal(labelOf(text), 'Back soon');
  assert.equal(labelOf({ ...text, name: 'Break' }), 'Break');
});

test('the sound mixer: strips only where they fit, unless one view is chosen', () => {
  assert.equal(uprightFor('auto', 900, 300), true);
  assert.equal(uprightFor('auto', 300, 900), false, 'a narrow panel gets rows');
  assert.equal(uprightFor('auto', 900, 180), false, 'a low panel has no room for the sliders');
  assert.equal(uprightFor('vertical', 300, 180), true);
  assert.equal(uprightFor('horizontal', 900, 300), false);
  assert.equal(cleanMixerView('sideways'), 'auto');
  assert.equal(cleanMixerView('vertical'), 'vertical');
});
