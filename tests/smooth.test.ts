import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pace } from '../src/engine/pace.ts';
import { needsProxy, proxyHeight } from '../src/engine/proxy.ts';
import * as P from '../src/model/project.ts';
import { sameLook, stackedVideos } from '../src/model/smooth.ts';

const project = (): P.Project => {
  const p = P.newProject();
  const [high, low] = p.tracks.filter((t) => t.kind === 'video').map((t) => t.id);
  const clip = (id: string, track: string, at: number, end: number): P.Item => ({ ...P.newItem({ type: 'video', name: id }), id, media: id, track, at, end, source: 20 });
  return { ...p, items: [clip('a', low, 0, 4), clip('b', low, 4, 4), clip('c', high, 6, 3), clip('d', low, 12, 2)] };
};
const run = (pace: Pace, ms: number | ((scale: number) => number), pictures: number) => { for (let i = 0; i < pictures; i++) pace.frame(typeof ms === 'number' ? ms : ms(pace.scale)); };

test('the ends of clips are kept for a list, and a new list gets its own', () => {
  const p = project();
  assert.equal(P.totalLength(p), 14);
  assert.equal(P.spansOf(p.items), P.spansOf(p.items));
  assert.equal(P.totalLength({ ...p, items: p.items.slice(0, 2) }), 8);
  assert.equal(P.totalLength({ ...p, items: [] }), 0);
});

test('only videos that are on the screen together are stacked', () => {
  const p = project();
  assert.deepEqual([...stackedVideos(p)].sort(), ['b', 'c']);
  const hidden = { ...p, tracks: p.tracks.map((t) => (t.id === p.items[2].track ? { ...t, hidden: true } : t)) };
  assert.equal(stackedVideos(hidden).size, 0);
});

test('a Full HD video gets a small copy only when it is stacked', () => {
  const hd = { kind: 'video', width: 1920, height: 1080 };
  assert.equal(needsProxy(hd), false);
  assert.equal(needsProxy(hd, true), true);
  assert.equal(needsProxy({ ...hd, width: 1280, height: 720 }, true), false);
  assert.equal(needsProxy({ ...hd, width: 3840, height: 2160 }), true);
  assert.equal(proxyHeight(hd), 720);
  assert.equal(proxyHeight({ width: 1080, height: 1920 }), 1280);
  assert.equal(proxyHeight({ width: 3840, height: 2160 }), 540);
});

test('a ready-made part fits until something in it changes, and again after undo', () => {
  const p = project();
  assert.ok(sameLook(p, { ...p, name: 'Other', markers: [1] }, 4, 9));
  const change = (id: string, patch: Partial<P.Item>) => ({ ...p, items: p.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  assert.ok(sameLook(p, change('d', { opacity: 0.5 }), 4, 9), 'a clip behind the part');
  const changed = change('c', { opacity: 0.5 });
  assert.equal(sameLook(p, changed, 4, 9), false);
  assert.ok(sameLook(p, { ...changed, items: changed.items.map((i) => (i.id === 'c' ? p.items[2] : i)) }, 4, 9), 'after undo');
  assert.equal(sameLook(p, change('d', { at: 8 }), 4, 9), false, 'a clip that comes in');
  assert.equal(sameLook(p, { ...p, tracks: p.tracks.map((t) => ({ ...t, hidden: true })) }, 4, 9), false);
  assert.equal(sameLook(p, { ...p, ratio: '1:1' }, 4, 9), false);
});

test('the picture gets smaller when it is slow, and sharp again when it is fast', () => {
  const pace = new Pace();
  run(pace, 16, 60);
  assert.equal(pace.scale, 1);
  run(pace, (scale) => 60 * scale, 60);
  assert.equal(pace.scale, 0.5);
  run(pace, 16, 1000);
  assert.equal(pace.scale, 1);
});

test('a size that does not help is taken back', () => {
  const pace = new Pace();
  run(pace, 33.4, 400); // a screen with 30 pictures a second, or a slow file
  assert.equal(pace.scale, 1);
  assert.equal(Math.round(pace.fps), 30);
});

test('late pictures are counted, a covered window is not, and it can be switched off', () => {
  const pace = new Pace();
  run(pace, 16, 10);
  pace.frame(50);
  pace.frame(4000);
  assert.equal(pace.late, 1);
  for (let i = 0; i < 100; i++) pace.frame(90, false);
  assert.equal(pace.scale, 1);
});
