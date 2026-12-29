import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/model/arrange.ts';
import * as P from '../src/model/project.ts';
import { makeSteady, movement, steadyAt, steadyStill, steadyTurned, zoomFor, type Grey, type Step } from '../src/model/steady.ts';

const near = (a: number, b: number, far = 1e-6, note = '') => assert.ok(Math.abs(a - b) <= far, `${note} ${a} is not ${b}`);

/** An empty project with clips. The names of the layers are v2 (above), v1, a1. */
function setup(...clips: (Partial<P.Item> & { track: string })[]) {
  let p = P.newProject();
  const [v2, v1] = p.tracks.filter((t) => t.kind === 'video');
  const a1 = p.tracks.find((t) => t.kind === 'audio')!;
  const t1 = p.tracks.find((t) => t.kind === 'text')!;
  const track: Record<string, string> = { v2: v2.id, v1: v1.id, a1: a1.id, t1: t1.id };
  const ids = clips.map((c) => {
    const item = P.newItem({ type: 'video', name: 'x', media: 'm', end: 4, source: 4, ...c, track: track[c.track] });
    p = { ...p, items: [...p.items, item] };
    return item.id;
  });
  return { p, ids, track };
}
const at = (p: P.Project, id: string) => P.itemById(p, id)!;

test('merge: one clip in the place of all, with the originals in it, and apart again', () => {
  const { p, ids, track } = setup({ track: 'v1', at: 2 }, { track: 'v2', at: 4, media: 'n' }, { track: 'a1', at: 3, type: 'audio', media: 's' }, { track: 'v1', at: 10 });
  const own = ids.slice(0, 3);
  const scene = A.mergeScene(p, own);
  assert.deepEqual(scene.items.map((i) => i.at), [0, 2, 1]);
  assert.equal(P.totalLength(scene), 6);
  assert.equal(scene.background.color, 'transparent');
  const [q, id] = A.mergeItems(p, own, { id: 'new', name: 'Merged clip 1', kind: 'video', duration: 6.02 });
  assert.deepEqual(q.items.map((i) => i.id).sort(), [ids[3], id].sort());
  const m = at(q, id);
  assert.deepEqual([m.at, m.end, m.source, m.track], [2, 6, 6.02, track.v1]);
  assert.deepEqual(A.filesOf(m).sort(), ['m', 'n', 'new', 's']);
  const [r, back] = A.takeApart(q, id)!;
  const shown = (x: P.Project) => x.items.map((i) => [i.track, i.at, i.start, i.end, i.media].join()).sort();
  assert.deepEqual(shown(r), shown(p));
  assert.equal(back.length, 3);
});

test('merge: a blurred background is kept, but not over other pictures. A merged clip that was turned around is taken apart too', () => {
  const { p, ids } = setup({ track: 'v2', at: 0 }, { track: 'v2', at: 4 }, { track: 'v1', at: 20 });
  const blurred: P.Project = { ...p, background: { kind: 'blur', color: '#000000' } };
  assert.equal(A.mergeScene(blurred, ids.slice(0, 2)).background.kind, 'blur');
  assert.equal(A.mergeScene(P.moveItems(blurred, [ids[2]], -17), ids.slice(0, 2)).background.color, 'transparent');
  const [q, id] = A.mergeItems(p, ids.slice(0, 2), { id: 'new', name: 'Merged clip 1.webm', kind: 'video', duration: 8 });
  assert.equal(at(q, id).name, 'Merged clip 1');
  const [r, back] = A.takeApart(P.reverseItem(q, id, 'turned'), id)!;
  assert.deepEqual(back.map((x) => [at(r, x).at, at(r, x).start, at(r, x).end, at(r, x).media]), [[0, 0, 4, 'm'], [4, 0, 4, 'm']]);
});

test('merge: effects and blend modes keep the scene behind them, when nothing lies below', () => {
  const { p, ids, track } = setup({ track: 'v2' }, { track: 'v2', at: 4, blend: 'multiply' }, { track: 'v1', at: 4 });
  const back = (q: P.Project, own: string[]) => A.mergeScene(q, own).background.color;
  assert.equal(back(p, [ids[0]]), 'transparent');
  assert.equal(back(P.removeItem(p, ids[2]), ids.slice(0, 2)), '#000000');
  assert.equal(back(p, ids.slice(0, 2)), 'transparent', 'the clip below would be hidden');
  const q = { ...p, items: [...p.items, P.newItem({ type: 'effect', name: 'x', track: track.t1, effects: [{ id: 'e', kind: 'invert', amount: 50 }] })] };
  assert.equal(back(q, [ids[0], q.items[3].id]), '#000000');
});

test('merge: the sound that was taken out of a merged clip goes away with it', () => {
  const { p, ids } = setup({ track: 'v1' }, { track: 'v1', at: 4 });
  const [q, id] = A.mergeItems(p, ids, { id: 'new', name: 'M', kind: 'video', duration: 8 });
  const [r] = P.detachAudio(q, id)!;
  assert.equal(r.items.length, 2);
  for (const now of [r, P.reverseItem(r, id, 'turned')]) assert.deepEqual(A.takeApart(now, id)![0].items.map((i) => [i.type, i.volume]), [['video', 1], ['video', 1]]);
});

test('merge: a cut merged clip gives only what is left, and can be merged again', () => {
  const { p, ids } = setup({ track: 'v1', at: 0 }, { track: 'v1', at: 4 });
  let [q, id] = A.mergeItems(p, ids, { id: 'new', name: 'M', kind: 'video', duration: 8 });
  q = P.moveItems(q, [id], 10);
  const [cut, second] = P.splitItem(q, id, 13)!;
  const [r, back] = A.takeApart(cut, second)!;
  assert.deepEqual(back.map((x) => [at(r, x).at, at(r, x).start, at(r, x).end]), [[13, 3, 4], [14, 0, 4]]);
  // Merged in merged keeps all files.
  const [s, outer] = A.mergeItems(cut, [id, second], { id: 'outer', name: 'M', kind: 'video', duration: 8 });
  assert.deepEqual([...new Set(A.filesOf(at(s, outer)))].sort(), ['m', 'new', 'outer']);
});

test('merge: texts get a new layer for the picture, and a silent layer does not silence the others', () => {
  const { p, ids, track } = setup({ track: 't1', type: 'text', media: undefined, source: P.MAX_STILL }, { track: 'v1' }, { track: 'a1', type: 'audio' });
  const [q, id] = A.mergeItems(p, [ids[0]], { id: 'new', name: 'M', kind: 'video', duration: 4 });
  const layer = q.tracks.findIndex((t) => t.id === at(q, id).track);
  assert.equal(q.tracks[layer].kind, 'video');
  assert.equal(q.tracks[layer + 1].id, track.t1);
  const quiet = P.updateTrack(P.updateTrack(p, track.v1, { muted: true }), track.a1, { volume: 0.5 });
  const [r, own] = A.mergeItems(quiet, ids.slice(1), { id: 'new', name: 'M', kind: 'video', duration: 4 });
  assert.equal(P.trackLevel(r, at(r, own).track), 1);
  assert.deepEqual(A.mergeScene(quiet, ids.slice(1)).tracks.map((t) => [t.muted, t.volume]), [[true, 1], [false, 0.5]]);
  const loud = P.updateTrack(P.updateTrack(p, track.v1, { volume: 0.5 }), track.a1, { volume: 1.5 });
  assert.deepEqual(A.mergeScene(loud, ids.slice(1)).tracks.map((t) => t.volume), [1, 3], 'the volume of its own layer comes later');
});

test('layouts: clips after each other come above each other, and every picture fills its cell', () => {
  const { p, ids, track } = setup({ track: 'v1', at: 1 }, { track: 'v1', at: 5, link: 'l' }, { track: 'v1', at: 9 }, { track: 'a1', at: 5, type: 'audio', link: 'l' });
  const q = A.layoutItems(p, ids.slice(0, 3), 'beside', () => 16 / 9);
  const [a, b, c] = ids.map((id) => at(q, id));
  assert.deepEqual([a.at, b.at, c.at], [1, 1, 1]);
  const layer = (i: P.Item) => q.tracks.findIndex((t) => t.id === i.track);
  assert.ok(layer(a) > layer(b) && layer(b) > layer(c), 'each on its own layer, the first one lowest');
  assert.equal(a.track, track.v1);
  assert.equal(at(q, ids[3]).at, 1, 'the linked sound comes along');
  near(a.x, 1 / 6, 0.002); near(b.x, 0.5); near(c.x, 5 / 6, 0.002);
  // A third of 16:9 is cut out of the middle.
  near(a.crop.l, 1 / 3, 0.002); near(a.crop.r, a.crop.l); near(a.crop.t, 0); near(a.scale, 1, 0.01);
  // Not onto a layer that nobody sees.
  const hidden = A.layoutItems(P.updateTrack(p, track.v2, { hidden: true }), ids.slice(0, 2), 'beside', () => 1);
  assert.ok(ids.slice(0, 2).every((id) => at(hidden, id).track !== track.v2));
  // A second layout does not move them again.
  const r = A.layoutItems(q, ids.slice(0, 3), 'corner', () => 1);
  assert.deepEqual(r.tracks, q.tracks);
  assert.equal(at(r, ids[0]).scale, 1);
  assert.equal(at(r, ids[1]).scale, 0.3);
  assert.equal(A.layoutItems(p, [ids[0]], 'beside', () => 1), p, 'one clip has no layout');
  for (const n of [2, 3, 4]) for (const kind of A.layoutsFor(n)) for (const cell of A.cellsOf(kind, n, 9 / 16)) assert.ok(cell.x > -0.01 && cell.y > -0.01 && cell.x + cell.w < 1.01 && cell.y + cell.h < 1.01, `${kind} ${n}`);
});

test('layouts: a cell has the shape of its picture part, also for upright pictures', () => {
  for (const [picture, scene] of [[16 / 9, 16 / 9], [9 / 16, 16 / 9], [1, 9 / 16]]) for (const cell of A.cellsOf('grid', 3, scene)) {
    const c = A.fillCell(cell, picture, scene);
    const shape = (picture * (1 - c.crop!.l * 2)) / (1 - c.crop!.t * 2);
    near(shape, (cell.w * scene) / cell.h, 1e-9);
    near(c.scale! * Math.min(1, shape / scene), cell.w, 1e-9);
    near(c.scale! * Math.min(1, scene / shape), cell.h, 1e-9);
  }
  const item = P.newItem({ type: 'image', name: 'x' });
  const c = A.toCorner(item, 1, -1, 16 / 9, 16 / 9);
  near(c.x!, 1 - 0.0225 - 0.15); near(c.y!, 0.04 + 0.15);
});

test('anchor point: the picture stays where it is, also at every keyframe', () => {
  let item = P.newItem({ type: 'image', name: 'x', x: 0.4, y: 0.6, scale: 0.5, turn: 30 });
  item = P.setPose(P.setPose(item, 0), 2);
  for (const [path, value] of [['x', 0.7], ['scale', 1.5], ['turn', -80]] as const) item = P.setStop(item, path, 2, value);
  const [w, h, W, H] = [1280, 500, 1280, 720];
  const middle = (i: P.Item, t: number) => { const n = P.posed(i, t); const d = A.toMiddle(n, w * n.scale, h * n.scale, n.turn); return [n.x * W + d[0], n.y * H + d[1]]; };
  const next = { ...item, ...A.setAnchor(item, 0, 1, [w, h, W, H]) };
  for (const t of [0, 2]) middle(next, t).forEach((v, i) => near(v, middle(item, t)[i], 1e-6));
  assert.notEqual(next.x, item.x);
  const back = { ...next, ...A.setAnchor(next, 0.5, 0.5, [w, h, W, H]) };
  assert.equal(back.ax, undefined);
  back.auto!.x.forEach((k, i) => near(k.value, item.auto!.x[i].value));
  // Only the size has keyframes: the place gets some too, so the picture grows around the same spot.
  const grows = P.setStop(P.setStop(P.newItem({ type: 'image', name: 'x' }), 'scale', 0), 'scale', 2, 3);
  const moved = { ...grows, ...A.setAnchor(grows, 0, 0, [w, h, W, H]) };
  for (const t of [0, 1, 2]) middle(moved, t).forEach((v, i) => near(v, middle(grows, t)[i], 1e-6));
});

test('scene changes: hard cuts are found, movement and a flash are not', () => {
  const list: A.Change[] = Array.from({ length: 90 }, (_, i) => ({ at: i / 30, score: 4 + Math.sin(i) * 2, over: 6 }));
  list[30] = { at: 1, score: 50, over: 50 };
  list[31] = { at: 31 / 30, score: 4, over: 50 };
  list[60] = { at: 2, score: 60, over: 60 }; // a bright picture ...
  list[61] = { at: 61 / 30, score: 60, over: 3 }; // ... and back
  assert.deepEqual(A.cutsOf(list), [1]);
  list[75] = { at: 2.5, score: 12, over: 12 };
  list[76] = { ...list[76], over: 12 };
  assert.deepEqual(A.cutsOf(list, 90), [1, 2.5]);
  assert.deepEqual(A.cutsOf([]), []);
});

test('scene changes: the clip and its linked sound are cut at places of the file', () => {
  const { p, ids } = setup({ track: 'v1', at: 5, speed: 2, link: 'l' }, { track: 'a1', at: 5, type: 'audio', speed: 2, link: 'l' });
  const [q, count] = A.cutAt(p, ids[0], [1, 3, 3.99]);
  assert.equal(count, 2);
  for (const type of ['video', 'audio']) assert.deepEqual(q.items.filter((i) => i.type === type).sort((a, b) => a.at - b.at).map((i) => [i.at, i.start, i.end]), [[5, 0, 1], [5.5, 1, 3], [6.5, 3, 4]]);
  assert.equal(new Set(q.items.map((i) => i.link)).size, 3, 'each part is linked with its own sound');
});

/* ---------- Steady picture ---------- */

/** A smooth pattern without repeats, moved and turned by an exact amount. */
function view(x: number, y: number, turn: number, w = 320, h = 184, seed = 0): Grey {
  const a = (turn * Math.PI) / 180;
  const data = new Float32Array(w * h);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const [px, py] = [u - w / 2 - x, v - h / 2 - y];
    const [sx, sy] = [px * Math.cos(a) + py * Math.sin(a) + seed, py * Math.cos(a) - px * Math.sin(a)];
    let sum = 128;
    for (let k = 1; k < 9; k++) sum += 22 * Math.sin(sx * 0.031 * k * 1.13 + k * k) * Math.cos(sy * 0.037 * k * 1.09 + k * 2.3 + sx * 0.01);
    data[v * w + u] = sum;
  }
  return { w, h, data };
}

test('steady: the movement between two pictures is measured exactly', () => {
  for (const [x, y, turn] of [[0, 0, 0], [3.4, -2.7, 0], [-17.2, 9.6, 0.8], [30, -12, -1.5]]) {
    const m = movement(view(0, 0, 0), view(x, y, turn));
    near(m.x * 320, x, 0.12, 'x'); near(m.y * 184, y, 0.12, 'y'); near(m.turn, turn, 0.05, 'turn');
  }
  // Something else walks through a third of the picture.
  const [a, b, before, after] = [view(0, 0, 0), view(5, 3, 0), view(0, 0, 0, 320, 184, 900), view(-20, 0, 0, 320, 184, 900)];
  for (let v = 0; v < 184; v++) for (let u = 40; u < 140; u++) { a.data[v * 320 + u] = before.data[v * 320 + u]; b.data[v * 320 + u] = after.data[v * 320 + u]; }
  const m = movement(a, b);
  near(m.x * 320, 5, 0.3); near(m.y * 184, 3, 0.3);
  assert.ok(movement(view(0, 0, 0), { w: 320, h: 184, data: view(0, 0, 0).data.map((v, i) => (i * 7919) % 256) }).cut, 'another scene');
});

test('steady: shaking goes away, a pan stays, and no edge is seen', () => {
  const at = Array.from({ length: 180 }, (_, i) => i / 30);
  const shake = (i: number) => 0.012 * Math.sin(i * 2.1) + 0.008 * Math.sin(i * 0.9);
  const way = at.map((t, i) => t * 0.05 + shake(i));
  const steps: Step[] = way.map((v, i) => ({ x: i ? v - way[i - 1] : 0, y: 0, turn: i ? (shake(i) - shake(i - 1)) * 40 : 0 }));
  const s = makeSteady(steps, at, 6, 16 / 9);
  const jitter = (list: number[]) => list.slice(2).reduce((sum, v, i) => sum + Math.abs(v - 2 * list[i + 1] + list[i]), 0);
  const calm = way.map((v, i) => v + steadyAt(s, at[i])!.x);
  assert.ok(jitter(calm) < jitter(way) * 0.05, `${jitter(calm)} of ${jitter(way)}`);
  near(calm[150] - calm[30], 4 * 0.05, 0.01, 'the pan');
  assert.ok(s.zoom > 1.01 && s.zoom < 1.12, `zoom ${s.zoom}`);
  at.forEach((_, i) => assert.ok(zoomFor(s.x[i], s.y[i], s.turn[i], 16 / 9) <= s.zoom));
  // Half the strength, and off.
  near(steadyAt({ ...s, strength: 50 }, 1)!.x, steadyAt(s, 1)!.x / 2);
  assert.equal(steadyAt({ ...s, off: true }, 1), null);
  // A fast shot is not blown up without end.
  const wild = makeSteady(way.map(() => ({ x: Math.random() - 0.5, y: Math.random() - 0.5, turn: 20 })), at, 6, 16 / 9);
  assert.ok(wild.zoom <= 1.26);
});

test('steady: the correction belongs to one picture of the file, also turned around and for a still picture', () => {
  const s: P.Steady = { strength: 100, from: 0, to: 0.4, zoom: 1.1, split: 1, at: [0, 0.1, 0.2, 0.3], x: [0, 1, 2, 3], y: [0, 0, 0, 0], turn: [0, 0, 0, 0] };
  assert.deepEqual([0, 0.05, 0.1, 0.19, 0.35, 9].map((t) => steadyAt(s, t)!.x), [0, 0, 1, 1, 3, 3]);
  assert.equal(steadyAt({ ...s, split: 2 }, 0.16)!.x, 1.5, 'a picture that was not looked at is in between');
  const back = steadyTurned(s, 0.4)!;
  assert.deepEqual([0.05, 0.15, 0.25, 0.35].map((t) => steadyAt(back, t)!.x), [3, 2, 1, 0]);
  assert.equal(steadyAt(steadyStill(s, 0.21), 77)!.x, 2);
  let p = P.newProject();
  p = P.placeItem(p, P.newItem({ type: 'video', name: 'x', media: 'm', end: 0.4, source: 0.4, steady: s }));
  const r = P.forwardItem(P.reverseItem(p, p.items[0].id, 'n'), p.items[0].id).items[0];
  r.steady!.at.forEach((v, i) => near(v, s.at[i]));
  assert.deepEqual(r.steady!.x, s.x);
  assert.equal(P.replaceMedia(p, p.items[0].id, { id: 'z', name: 'z', kind: 'video', duration: 3 }).items[0].steady, undefined);
});
