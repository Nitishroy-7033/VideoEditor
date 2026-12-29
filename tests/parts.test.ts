import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isGraded } from '../src/engine/chroma.ts';
import * as G from '../src/model/grade.ts';
import { rowsOf } from '../src/model/keys.ts';
import { withLine } from '../src/model/masks.ts';
import { changePart, dropPart, lookInto, lookOut, newPart, placePart, projectIn, projectOut, twinPart, withPart } from '../src/model/parts.ts';
import * as P from '../src/model/project.ts';

const clip = (more: Partial<P.Item> = {}) => P.newItem({ type: 'video', name: 'a', at: 2, end: 8, source: 10, adjust: { ...P.NO_ADJUST, contrast: 10 }, ...more });
const withFace = () => { const i = clip(); const part = newPart(i, 'circle', 16 / 9); return { item: { ...i, ...withPart(i, part) }, id: part.id, mask: part.masks![0].id }; };
const inProject = (item: P.Item): P.Project => { const p = P.newProject(); const track = p.tracks.find((t) => t.kind === 'video')!.id; return { ...p, items: [{ ...item, track }] }; };

test('a clip from before there were parts is the same as before', () => {
  const old = JSON.parse(JSON.stringify(clip()));
  assert.equal(lookInto(old, null), old);
  assert.equal(lookOut(old), old);
  assert.deepEqual(P.posed(old, 3), old);
  const p = inProject(old);
  assert.equal(projectIn(p, old.id, 'none'), p);
  assert.equal(projectOut(p), p);
});

test('into a part and back changes nothing, and a change stays in the part', () => {
  const { item, id } = withFace();
  const whole = { ...item, auto: { x: [{ at: 0, value: 0.2, ease: 'linear' as const }], 'adjust.contrast': [{ at: 1, value: 5, ease: 'linear' as const }], [`parts.${id}.adjust.exposure`]: [{ at: 1, value: 40, ease: 'linear' as const }] } };
  assert.deepEqual(JSON.parse(JSON.stringify(lookOut(lookInto(whole, id)))), JSON.parse(JSON.stringify(whole)));
  const inside = lookInto(whole, id);
  assert.equal(inside.adjust.contrast, 0);
  assert.deepEqual(Object.keys(inside.auto!).sort(), ['adjust.exposure', 'x']);
  const out = lookOut({ ...inside, x: 0.9, adjust: { ...inside.adjust, saturation: 30 } });
  assert.equal(out.x, 0.9, 'the place belongs to the clip');
  assert.equal(out.adjust.saturation, 0);
  assert.equal(out.adjust.contrast, 10);
  assert.equal(out.parts![0].adjust.saturation, 30);
});

test('keyframes of a part, of its colors and of its masks', () => {
  const { item, id, mask } = withFace();
  let p = inProject(item);
  const edit = (fn: (q: P.Project) => P.Project) => { p = projectOut(fn(projectIn(p, item.id, id))); };
  const key = (path: string, time: number, value: unknown) => edit((q) => ({ ...q, items: q.items.map((i) => P.setStop(i, path, time, value)) }));
  key('adjust.exposure', 2, 0); key('adjust.exposure', 6, 80);
  key(`masks.${mask}.x`, 2, 0.2); key(`masks.${mask}.x`, 6, 0.8);
  key('grade.curves.red', 2, [[0, 0], [1, 1]]); key('grade.curves.red', 6, [[0, 0], [1, 0.5]]);
  const own = p.items[0];
  assert.ok(Object.keys(own.auto!).every((k) => k.startsWith(`parts.${id}.`)));
  const now = P.posed(own, 4).parts![0];
  assert.equal(now.adjust.exposure, 40);
  assert.equal(now.masks![0].x, 0.5);
  assert.ok(now.grade!.curves!.red!.at(-1)![1] < 0.8);
  assert.equal(P.posed(own, 4).adjust.exposure, 0);
  assert.ok(rowsOf(own).some((r) => r.name === 'Circle: Exposure'), rowsOf(own).map((r) => r.name).join());
  // A slider at another time sets a keyframe, as for a clip.
  edit((q) => P.editItem(q, item.id, { adjust: { ...P.posed(q.items[0], 5).adjust, exposure: 10 } }, 5));
  assert.equal(p.items[0].auto![`parts.${id}.adjust.exposure`].length, 3);
  // Two halves of a cut clip both keep the part.
  edit((q) => P.splitItems(q, [item.id], 5)[0]);
  assert.equal(p.items.length, 2);
  assert.ok(p.items.every((i) => !i.lens && i.parts?.length === 1 && i.adjust.contrast === 10));
});

test('the list: order, second one, take away', () => {
  const { item, id } = withFace();
  const sky = newPart(item, 'sky', 1);
  let all: P.Item = { ...item, ...withPart(item, sky), auto: { [`parts.${id}.opacity`]: [{ at: 0, value: 0.5, ease: 'linear' }] } };
  assert.equal(newPart(all, 'circle', 1).name, 'Circle 2');
  assert.deepEqual(placePart(all, sky.id, 0).parts!.map((p) => p.name), ['Sky', 'Circle']);
  const twin = twinPart(all, id)!;
  all = { ...all, ...twin.change };
  assert.deepEqual(all.parts!.map((p) => p.name), ['Circle', 'Circle copy', 'Sky']);
  assert.ok(all.auto![`parts.${twin.id}.opacity`]);
  all = { ...all, ...dropPart(all, id) };
  assert.deepEqual(Object.keys(all.auto!), [`parts.${twin.id}.opacity`]);
  all = { ...all, ...dropPart(all, twin.id) }; all = { ...all, ...dropPart(all, sky.id) };
  assert.deepEqual([all.parts, all.auto], [undefined, undefined]);
});

test('colors with parts: copied, reset, and only counted when they do something', () => {
  const { item, id } = withFace();
  const plain = { ...item, adjust: P.NO_ADJUST };
  assert.equal(isGraded(plain), false, 'an empty part does nothing');
  const lit = { ...plain, ...changePart(plain, id, { adjust: { ...P.NO_ADJUST, exposure: 30 } }) };
  assert.equal(isGraded(lit), true);
  assert.equal(isGraded({ ...lit, ...changePart(lit, id, { off: true }) }), false);
  const other = clip();
  assert.deepEqual({ ...other, ...G.gradeChange(other, G.gradeOf(lit, 3)) }.parts, lit.parts);
  assert.equal(G.ungraded(lit).parts, undefined);
  // A reset inside a part leaves the clip and the other parts alone.
  const back = lookOut({ ...lookInto(lit, id), ...G.gradeChange(lookInto(lit, id), G.NO_GRADE) });
  assert.equal(back.parts!.length, 1);
  assert.equal(back.parts![0].adjust.exposure, 0);
});

test('a painted mask: its lines stay where they were painted while it grows, and after it was moved', () => {
  const place = (m: Pick<P.Mask, 'x' | 'y' | 'w' | 'h' | 'lines'>, line: number, point: number) => { const [x, y] = m.lines![line][point]; return [m.x + (x * m.w) / 2, m.y + (y * m.h) / 2].map((v) => Math.round(v * 1000) / 1000); };
  const base = { id: 'a', name: 'a', how: 'add', shape: 'brush', turn: 0, feather: 0, invert: false } as const;
  const one: P.Mask = { ...base, ...withLine(undefined, [[0.2, 0.2], [0.4, 0.3]], 1.5, true) };
  const two: P.Mask = { ...one, ...withLine(one, [[0.8, 0.9], [0.7, 0.6]], 1.5, true) };
  assert.deepEqual([place(two, 0, 0), place(two, 0, 1), place(two, 1, 0)], [[0.2, 0.2], [0.4, 0.3], [0.8, 0.9]]);
  const moved = { ...two, x: two.x + 0.1 };
  const three = withLine(moved, [[0.5, 0.5]], 1.5, false);
  assert.equal(three.x, moved.x);
  assert.deepEqual(place(three, 2, 0), [0.5, 0.5]);
});
