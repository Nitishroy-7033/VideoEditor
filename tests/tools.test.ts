import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stretch } from '../src/engine/stretch.ts';
import { TEXT } from '../src/data/catalog.ts';
import { addCaptions, captionsOf, cutText, parseSrt, spread, styleCaptions, toSrt } from '../src/model/captions.ts';
import * as P from '../src/model/project.ts';

const clip = (over: Partial<P.Item> = {}) => P.placeItem(P.newProject(), P.newItem({ type: 'video', name: 'v', media: 'm', at: 2, end: 10, source: 10, ...over }));
const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const twoKeys = () => {
  let i = clip().items[0];
  for (const [time, x] of [[2, 0], [12, 1]]) { i = P.setStop(P.setPose(i, time), 'x', time, x); i = { ...i, ...P.setEase(i, time, { ease: 'linear' }) }; }
  return i;
};
const count = (p: P.Project, path = 'x') => p.items[0].auto?.[path]?.length ?? 0;

test('a clip moves between two keyframes and stays still outside them', () => {
  const i = twoKeys();
  near(P.posed(i, 7).x, 0.5);
  near(P.posed(i, 0).x, 0);
  near(P.posed(i, 99).x, 1);
  near(P.posed({ ...i, ...P.setEase(i, 2, { ease: 'hold' }) }, 11).x, 0);
});
test('a change goes into the keyframe at the playhead', () => {
  let p = clip();
  const id = p.items[0].id;
  p = P.updateItem(p, id, { auto: twoKeys().auto });
  p = P.editItem(p, id, { scale: 2 }, 7);
  assert.equal(count(p), 3, 'the whole pose gets one, so the size does not begin to change before');
  near(P.posed(p.items[0], 7).scale, 2);
  near(P.posed(p.items[0], 7).x, 0.5); // the rest stays as it was
  p = P.editItem(p, id, { scale: 3 }, 7.01);
  assert.deepEqual([count(p), count(p, 'scale')], [3, 3]);
  assert.equal(count(P.editItem(p, id, { volume: 0 }, 7)), 3);
  // Also back to the value that the clip had before its keyframes.
  near(P.posed(P.editItem(p, id, { x: 0.5 }, 9).items[0], 9).x, 0.5);
  near(P.posed(P.editItem(p, id, { x: 0.5 }, 12).items[0], 12).x, 0.5);
});
test('one value has keyframes of its own', () => {
  let p = clip();
  const id = p.items[0].id;
  p = { ...p, items: [P.setStop(p.items[0], 'scale', 2)] };
  p = P.editItem(p, id, { x: 0.9, scale: 3 }, 6);
  assert.deepEqual([count(p), count(p, 'scale')], [0, 2]);
  assert.equal(P.posed(p.items[0], 2).x, 0.9, 'the place has none, so it is changed everywhere');
  assert.equal(P.posed(p.items[0], 2).scale, 1);
  assert.deepEqual(P.keyTimes(p.items[0]), [0, 4]);
});
test('colors, choices and lists have keyframes too', () => {
  let p = P.placeItem(P.newProject(), P.newItem({ type: 'text', name: 't', at: 0, end: 4, text: { ...TEXT, color: '#000000', align: 'left', back: null } }));
  const id = p.items[0].id;
  for (const path of ['text.color', 'text.align', 'text.back', 'flipX', 'crop.l', 'wheels.high', 'grade.curves.all']) p = { ...p, items: [P.setStop(p.items[0], path, 0)] };
  const now = (t: number) => P.posed(p.items[0], t);
  p = P.editItem(p, id, { text: { ...now(4).text!, color: '#FF8000', align: 'right', back: '#112233' } }, 4);
  p = P.editItem(p, id, { flipX: true, crop: { l: 0.4, t: 0, r: 0, b: 0 }, wheels: { ...P.NO_WHEELS, high: { x: 1, y: 0, light: 0.5 } }, grade: { curves: { all: [[0, 0], [0.5, 0.8], [1, 1]] } } }, 4);
  assert.deepEqual([now(2).text!.color, now(2).text!.align, now(2).text!.back, now(2).flipX], ['#804000', 'left', null, false]);
  assert.deepEqual([now(4).text!.color, now(4).text!.align, now(4).text!.back, now(4).flipX], ['#FF8000', 'right', '#112233', true]);
  near(now(2).crop.l, 0.2);
  near(now(2).wheels!.high.light, 0.25);
  near(now(2).grade!.curves!.all![1][1], 0.65); // half way between the straight line and 0.8
  assert.equal(now(0).wheels!.high.x, 0);
  // Something that is switched off takes its keyframes along. Something at rest does not.
  let q = { ...p, items: [P.setStop({ ...p.items[0], loop: { kind: 'float', amount: 50, seconds: 2 }, smear: 40 }, 'loop.amount', 1)] };
  q = { ...q, items: [P.setStop(q.items[0], 'smear', 1)] };
  assert.equal(P.editItem(q, id, { loop: undefined }, 1).items[0].auto!['loop.amount'], undefined);
  assert.equal(P.posed(P.editItem(q, id, { smear: undefined }, 1).items[0], 1).smear, 0);
});
test('red goes to pink the short way', () => {
  const only = { hue: 350, width: 20, sat: [0, 100] as [number, number], light: [0, 100] as [number, number], soft: 0, toHue: 0, toSat: 0, toLight: 0 };
  let i = P.setStop(P.newItem({ type: 'image', name: 'i', grade: { only } }), 'grade.only.hue', 0);
  i = P.setStop(i, 'grade.only.hue', 4, 20);
  near(P.posed(i, 2).grade!.only!.hue, 5);
});
test('a project from before opens with the same movement', () => {
  const key = (at: number, x: number, ease: P.Ease) => ({ at, x, y: 0.5, scale: 1 + at, turn: 0, opacity: 1, ease });
  const old = { ...clip().items[0], keys: [key(0, 0, 'linear'), key(4, 1, 'smooth')], auto: { volume: [{ at: 0, value: 1, ease: 'linear' as const }] } };
  const { items: [now] } = P.upgrade({ ...P.newProject(), items: [{ ...old, merged: [old] }] });
  assert.ok(!('keys' in now) && !('keys' in now.merged![0]));
  near(P.posed(now, 3).x, 0.25);
  near(P.posed(now, 6).scale, 5);
  assert.equal(now.auto!.volume.length, 1);
});
test('a keyframe for the speed is a point of its curve', () => {
  let p = clip();
  const id = p.items[0].id;
  p = P.toggleRampPoint(p, id, 4);
  assert.deepEqual(p.items[0].ramp, [{ at: 2, speed: 1 }]);
  assert.equal(P.lengthOf(p.items[0]), 10, 'it changes nothing yet');
  assert.ok(P.rampPointAt(p.items[0], 4.01) && !P.rampPointAt(p.items[0], 5));
  p = P.toggleRampPoint(p, id, 7);
  p = P.toggleRampPoint(p, id, 4);
  p = P.toggleRampPoint(p, id, 7);
  assert.equal(p.items[0].ramp, undefined);
});
test('the speed at a time changes the point there, or makes one', () => {
  let p = clip({ speed: 2 });
  const id = p.items[0].id;
  p = P.setSpeedAt(P.toggleRampPoint(p, id, 2), id, 6, 1);
  assert.deepEqual(p.items[0].ramp!.map((r) => r.speed), [2, 1]);
  const at = p.items[0].ramp![1].at;
  p = P.setSpeedAt(p, id, p.items[0].at + P.intoAt(p.items[0], at), 4);
  assert.deepEqual(p.items[0].ramp!.map((r) => [r.at, r.speed]), [[p.items[0].ramp![0].at, 2], [at, 4]]);
  near(P.speedAt(p.items[0], P.intoAt(p.items[0], at)), 4);
});
test('a sound that starts and ends elsewhere keeps running with its video', () => {
  let p = P.placeItem(clip({ at: 0 }), P.newItem({ type: 'audio', name: 'a', media: 'n', at: 0, start: 0.7, end: 5, source: 12 }));
  const [video, sound] = p.items.map((i) => i.id);
  p = P.linkItems(p, [video, sound]);
  p = P.retimeLinked(p, video, (q, id) => P.toggleRampPoint(q, id, 2));
  p = P.retimeLinked(p, video, (q, id) => P.setSpeedAt(q, id, 8, 3)); // behind the end of the sound
  p = P.retimeLinked(p, video, (q, id) => P.setSpeedAt(q, id, 2, 1.5));
  const both = () => [video, sound].map((id) => P.itemById(p, id)!);
  for (const time of [0, 1, 2, 2.6]) { const [v, s] = both(); near(P.sourceAt(s, time) - P.sourceAt(v, time), 0.7, 1e-3); }
  p = P.retimeLinked(p, video, (q, id) => P.setRamp(q, id, null));
  p = P.retimeLinked(p, video, (q, id) => P.setSpeed(q, id, 2));
  assert.deepEqual(both().map((i) => [i.speed, i.ramp]), [[2, undefined], [2, undefined]]);
});
test('with a speed point every speed can be reached, and the points are keyframes', () => {
  let p = P.toggleRampPoint(clip({ speed: 4 }), '', 0);
  const id = p.items[0].id;
  p = P.setSpeedAt(P.toggleRampPoint(p, id, 3), id, 3, 0.25);
  near(P.speedAt(p.items[0], 0.5), 0.25);
  assert.equal(P.keyTimes(p.items[0]).length, 1);
  assert.deepEqual(P.keyTimes(p.items[0], ['x']), []);
});
test('only a full pose counts as a keyframe of the place', () => {
  const one = P.setStop(clip().items[0], 'scale', 5);
  assert.ok(!P.isPosed(one, 5) && P.isPosed(P.setPose(one, 5), 5));
});
test('removing the last keyframe keeps the look', () => {
  const i = P.removePose(P.setStop(P.setPose(clip().items[0], 5), 'x', 5, 0.2), 5);
  assert.equal(i.auto, undefined);
  assert.equal(i.x, 0.2);
});
test('split, trim and speed keep the movement at the same place of the video', () => {
  const p = { ...clip(), items: [{ ...twoKeys() }] };
  const id = p.items[0].id;
  const [cut] = P.splitItem(p, id, 5)!;
  for (const t of [2, 4, 4.9]) near(P.posed(cut.items[0], t).x, (t - 2) / 10);
  for (const t of [5, 8, 11]) near(P.posed(cut.items[1], t).x, (t - 2) / 10);
  const trimmed = P.trimItem(p, id, 'l', 6);
  near(P.posed(trimmed.items[0], 7).x, 0.5);
  near(P.posed(P.trimItem(trimmed, id, 'l', 2).items[0], 3).x, 0.1);
  const fast = P.setSpeed(p, id, 2).items[0];
  near(P.posed(fast, fast.at + 2.5).x, 0.5);
});
test('several clips move together and stop at 0', () => {
  let p = clip();
  p = P.placeItem(p, P.newItem({ type: 'text', name: 't', at: 5 }));
  const ids = p.items.map((i) => i.id);
  assert.deepEqual(P.moveItems(p, ids, 3).items.map((i) => i.at).sort(), [5, 8]);
  assert.deepEqual(P.moveItems(p, ids, -9).items.map((i) => i.at).sort(), [0, 3]);
  const [copied, made] = P.copyItems(p, p.items, 20);
  assert.deepEqual(copied.items.filter((i) => made.includes(i.id)).map((i) => i.at), [20, 23]);
});
test('a freeze frame goes in between and moves the rest', () => {
  const p = clip();
  const lane = p.items[0].track;
  const q = P.placeItem(p, P.newItem({ type: 'video', name: 'b', at: 12, end: 3, source: 3, track: lane }));
  const [next, id] = P.freezeItem(q, q.items[0].id, 6, 'pic', 2)!;
  const on = next.items.filter((i) => i.track === lane).sort((a, b) => a.at - b.at);
  assert.deepEqual(on.map((i) => [i.at, P.endOf(i)]), [[2, 6], [6, 8], [8, 14], [14, 17]]);
  assert.equal(on[1].id, id);
  assert.equal(on[1].type, 'image');
  // At the very start there is nothing to cut.
  const first = P.freezeItem(p, p.items[0].id, 2, 'pic', 2)![0].items.sort((a, b) => a.at - b.at);
  assert.deepEqual(first.map((i) => [i.type, i.at]), [['image', 2], ['video', 4]]);
});
test('a reversed clip can be cut and still goes back to the right part', () => {
  let p = clip({ start: 1, end: 9 });
  const id = p.items[0].id;
  p = P.reverseItem(p, id, 'back');
  assert.deepEqual([p.items[0].start, p.items[0].end, p.items[0].media], [0, 8, 'back']);
  const [cut] = P.splitItem(p, id, 5)!; // 3 seconds of the file 9..6, then 6..1
  assert.deepEqual([P.forwardItem(cut, id).items[0].start, P.forwardItem(cut, id).items[0].end], [6, 9]);
  const b = P.forwardItem(cut, cut.items[1].id).items[1];
  assert.deepEqual([b.start, b.end, b.media, b.source], [1, 6, 'm', 10]);
});
test('replace keeps place and look, and is not longer than the new file', () => {
  const p = clip({ opacity: 0.5 });
  const r = P.replaceMedia(p, p.items[0].id, { id: 'n', name: 'n.mp4', kind: 'video', duration: 4 }).items[0];
  assert.deepEqual([r.at, P.endOf(r), r.opacity, r.media], [2, 6, 0.5, 'n']);
  const still = P.replaceMedia(p, p.items[0].id, { id: 'n', name: 'n.png', kind: 'image', duration: 0 }).items[0];
  assert.deepEqual([still.type, P.endOf(still)], ['image', 12]);
});

test('SRT is read and written', () => {
  const cues = parseSrt('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n01:00:00,000 --> 01:00:02,250\r\nEnd\r\n');
  assert.deepEqual(cues, [{ at: 1.5, end: 3, text: 'Hello\nthere' }, { at: 3600, end: 3602.25, text: 'End' }]);
  assert.deepEqual(parseSrt(toSrt(cues)), cues);
  assert.deepEqual(parseSrt('WEBVTT\n\n00:01.000 --> 00:02.000 align:start\nHi'), [{ at: 1, end: 2, text: 'Hi' }]);
  assert.deepEqual(parseSrt('nothing'), []);
});
test('a text is cut into short captions that fill the time', () => {
  const pieces = cutText('Hello there. This is a rather long sentence that needs a cut!\nNew line', 20);
  assert.ok(pieces.every((s) => s.length <= 20), pieces.join('|'));
  assert.equal(pieces.join(' '), 'Hello there. This is a rather long sentence that needs a cut! New line');
  const cues = spread(pieces, 3, 13);
  near(cues[0].at, 3);
  near(cues.at(-1)!.end, 13);
});
test('new captions replace older ones at the same time, and share a look', () => {
  const style = { content: '', size: 10 } as P.TextStyle;
  let p = addCaptions(P.newProject(), [{ at: 0, end: 2, text: 'a' }, { at: 1.5, end: 4, text: 'b' }], style, 0.8);
  assert.deepEqual(captionsOf(p).map((i) => [i.at, P.endOf(i)]), [[0, 1.5], [1.5, 4]]);
  p = addCaptions(p, [{ at: 2, end: 3, text: 'c' }], style, 0.8);
  assert.deepEqual(captionsOf(p).map((i) => i.text!.content), ['a', 'c']);
  assert.equal(p.tracks.filter((t) => t.name === 'Captions').length, 1);
  p = P.updateItem(p, captionsOf(p)[0].id, { y: 0.3, text: { ...style, content: 'a', size: 99 } });
  assert.deepEqual(captionsOf(styleCaptions(p, captionsOf(p)[0])).map((i) => [i.y, i.text!.size, i.text!.content]), [[0.3, 99, 'a'], [0.3, 99, 'c']]);
});

test('another speed changes the length but not the pitch', () => {
  const rate = 48000;
  const tone = Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
  for (const speed of [0.5, 1.5, 2, 4]) {
    const [out] = stretch([tone], rate, speed);
    near(out.length, tone.length / speed, 2);
    const mid = out.subarray(4800, out.length - 4800);
    let ups = 0;
    for (let i = 1; i < mid.length; i++) if (mid[i - 1] < 0 && mid[i] >= 0) ups++;
    near(ups / (mid.length / rate), 440, 6);
    near(Math.sqrt(mid.reduce((n, v) => n + v * v, 0) / mid.length), Math.SQRT1_2, 0.05); // as loud as before
  }
});

const pair = () => {
  const p = clip({ start: 1, end: 9 });
  return P.detachAudio(p, p.items[0].id)![0];
};
const times = (p: P.Project) => p.items.map((i) => [i.type, i.at, P.endOf(i), i.start]);

test('sound taken out of a video stays linked: move, trim and cut change both', () => {
  const p = pair();
  const ids = p.items.map((i) => i.id);
  assert.deepEqual(P.withLinks(p, [ids[0]]), ids);
  assert.deepEqual(times(P.trimLinked(p, ids[0], 'l', 4)), [['video', 4, 10, 3], ['audio', 4, 10, 3]]);
  const [cut, made] = P.splitItems(p, [ids[1]], 5);
  assert.equal(made.length, 2);
  assert.ok(P.isLinked(cut, made) && P.isLinked(cut, ids) && !P.isLinked(cut, [ids[0], made[0]]));
  const free = P.unlinkItems(p, [ids[0]]);
  assert.deepEqual(P.withLinks(free, [ids[0]]), [ids[0]]);
  assert.deepEqual(times(P.trimLinked(free, ids[0], 'r', 6)), [['video', 2, 6, 1], ['audio', 2, 10, 1]]);
});
test('linked clips stop together when one of them has to stop', () => {
  let p = pair();
  const [video, audio] = p.items;
  p = P.placeItem(p, P.newItem({ type: 'audio', name: 'x', at: 10.5, end: 1, track: audio.track }));
  assert.deepEqual(times(P.trimLinked(p, video.id, 'r', 11)).slice(0, 2), [['video', 2, 10.5, 1], ['audio', 2, 10.5, 1]]);
});
test('copies of linked clips have their own link', () => {
  const p = pair();
  const [next, ids] = P.copyItems(p, p.items, 20);
  assert.ok(P.isLinked(next, ids));
  assert.equal(P.withLinks(next, ids).length, 2);
});
test('gaps are closed: one, or all of a layer', () => {
  let p = P.newProject();
  for (const at of [1, 7, 20]) p = P.placeItem(p, P.newItem({ type: 'text', name: 't', at, track: p.items[0]?.track }));
  const { track } = p.items[0];
  assert.deepEqual(P.closeGapAt(p, track, 6).items.map((i) => i.at), [1, 5, 18]);
  assert.equal(P.closeGapAt(p, track, 2), p);
  assert.equal(P.closeGapAt(p, track, 60), p);
  assert.deepEqual(P.closeGaps(p, track).items.map((i) => i.at), [0, 4, 8]);
});
test('show only one layer, and all again', () => {
  const p = P.newProject();
  const { id } = p.tracks[2];
  const one = P.onlyTrack(p, id);
  assert.deepEqual(one.tracks.map((t) => t.hidden && t.muted), [true, true, false, true, true]);
  assert.deepEqual(P.onlyTrack(one, id).tracks, p.tracks);
});

test('a speed that changes: length, place in the file, cut, trim and sound', () => {
  let p = P.newProject();
  p = P.placeItem(p, P.newItem({ type: 'video', name: 'v', media: 'm', start: 2, end: 10, source: 12 }));
  const id = p.items[0].id;
  p = P.updateItem(p, id, { auto: P.setPose(p.items[0], 4).auto });
  const before = P.sourceAt(p.items[0], 4);
  p = P.setRamp(p, id, [{ at: 0, speed: 1 }, { at: 0.5, speed: 1 }, { at: 1, speed: 4 }]);
  const ramped = p.items[0];
  // 4 s at normal speed, then 4 s of the file from 1 to 4 times as fast.
  near(P.lengthOf(ramped), 4 + (4 * Math.log(4)) / 3, 1e-6);
  near(P.sourceAt(ramped, ramped.auto!.x[0].at), before, 1e-6);
  for (const into of [-1, 0, 2, 4.5, P.lengthOf(ramped), 7]) near(P.intoAt(ramped, P.sourceAt(ramped, into)), into, 1e-6);
  near(P.speedAt(ramped, 1), 1, 1e-6);
  near(P.speedAt(ramped, P.lengthOf(ramped)), 4, 1e-6);
  const [cut, second] = P.splitItem(p, id, 5)!;
  near(cut.items.reduce((n, i) => n + P.lengthOf(i), 0), P.lengthOf(ramped), 1e-6);
  near(P.itemById(cut, second)!.start, P.sourceAt(ramped, 5), 1e-6);
  const trimmed = P.trimItem(p, id, 'l', 4.5).items[0];
  near(P.endOf(trimmed), P.endOf(ramped), 1e-6);
  near(P.lengthOf(P.trimItem(p, id, 'r', 99).items[0]), P.intoAt(ramped, 12), 1e-6);
  const back = P.reverseItem(p, id, 'turned');
  near(P.lengthOf(back.items[0]), P.lengthOf(ramped), 1e-6);
  near(P.speedAt(back.items[0], 0), 4, 1e-6);
  assert.deepEqual(P.forwardItem(back, id).items[0].ramp, ramped.ramp);
  assert.equal(P.setRamp(p, id, null).items[0].ramp, undefined);

  const rate = 8000;
  const tone = Float32Array.from({ length: rate * 8 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
  const [out] = stretch([tone], rate, { seconds: P.lengthOf(ramped), at: (t) => P.sourceAt(ramped, t) - ramped.start });
  near(out.length, P.lengthOf(ramped) * rate, 1);
  let turns = 0;
  for (let i = rate; i < rate * 5; i++) if (out[i - 1] < 0 && out[i] >= 0) turns++;
  near(turns / 4, 440, 12); // still the same pitch
});

test('any value can have keyframes, and they stay with the picture', () => {
  let p = P.newProject();
  p = P.placeItem(p, P.newItem({ type: 'video', name: 'v', media: 'm', at: 1, start: 0, end: 10, source: 10 }));
  const { id } = p.items[0];
  const put = (path: string, time: number, value: number) => { p = { ...p, items: [P.setStop(p.items[0], path, time, value)] }; };
  put('volume', 1, 0); put('volume', 5, 2); put('adjust.exposure', 3, 40);
  near(P.valueAt(p.items[0], 'volume', 3), 1, 1e-9);
  near(P.posed(p.items[0], 3).volume, 1, 1e-9);
  assert.equal(P.posed(p.items[0], 9).adjust.exposure, 40);
  // A change in the panel goes into the keyframe at this time, and only for the value that was changed.
  const shown = P.posed(p.items[0], 4);
  const q = P.editItem(p, id, { adjust: { ...shown.adjust, contrast: 10 } }, 4).items[0];
  assert.equal(q.auto!['adjust.exposure'].length, 1);
  assert.equal(P.editItem(p, id, { adjust: { ...shown.adjust, exposure: 80 } }, 4).items[0].auto!['adjust.exposure'].length, 2);
  // Cut, trim and speed.
  const [cut, second] = P.splitItem(p, id, 3)!;
  near(P.valueAt(P.itemById(cut, second)!, 'volume', 3), 1, 1e-9);
  near(P.valueAt(P.trimItem(p, id, 'l', 2).items[0], 'volume', 3), 1, 1e-9);
  near(P.valueAt(P.setSpeed(p, id, 2).items[0], 'volume', 2), 1, 1e-9);
  // Taking away the last one keeps the value.
  const none = P.removeStop(p.items[0], 'volume', 3, true);
  near(none.volume, 1, 1e-9);
  assert.ok(!none.auto!.volume);
  // A value of a part that is gone does nothing.
  assert.equal(P.posed({ ...p.items[0], auto: { 'masks.m.x': [{ at: 0, value: 1, ease: 'linear' }] } }, 2).masks, undefined);
});

test('the ways between two keyframes', () => {
  for (const ease of ['smooth', 'linear', 'in', 'out', 'curve'] as const) { near(P.eased({ ease }, 0), 0, 1e-6); near(P.eased({ ease }, 1), 1, 1e-6); }
  near(P.eased({ ease: 'curve', curve: [0, 0, 1, 1] }, 0.3), 0.3, 1e-4);
  assert.ok(P.eased({ ease: 'in' }, 0.5) < 0.2 && P.eased({ ease: 'out' }, 0.5) > 0.8);
  assert.equal(P.eased({ ease: 'hold' }, 0.99), 0);
});
