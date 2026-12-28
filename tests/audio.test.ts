import assert from 'node:assert/strict';
import { test } from 'node:test';
import { line, STAGES } from '../src/engine/effects.ts';
import { loudness, soundAt } from '../src/engine/sound.ts';
import * as A from '../src/model/audio.ts';
import type { MediaMeta } from '../src/model/media.ts';
import { LoudnessMeter } from '../src/model/loudness.ts';
import { fineMatch, roughMatch } from '../src/model/match.ts';
import * as P from '../src/model/project.ts';

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const sound = (over: Partial<P.Item> = {}) => P.newItem({ type: 'audio', name: 's', media: 'm', end: 4, source: 4, ...over });
const put = (...items: P.Item[]) => items.reduce(P.placeItem, P.newProject());
const seeded = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

test('loudness: a 1 kHz tone with -23 dB in both channels is -23 LUFS at every rate', () => {
  for (const rate of [44100, 48000, 96000]) {
    const meter = new LoudnessMeter(rate);
    const tone = Float32Array.from({ length: rate * 5 }, (_, i) => 10 ** (-23 / 20) * Math.sin((2 * Math.PI * 997 * i) / rate));
    // In pieces of an odd length, like they come from a mixer.
    for (let i = 0; i < tone.length; i += 777) meter.add([tone.subarray(i, i + 777), tone.subarray(i, i + 777)]);
    near(meter.loudness.integrated, -23, 0.05);
    near(meter.loudness.short, -23, 0.05);
    near(meter.peak, 10 ** (-23 / 20), 1e-3);
  }
});
test('loudness: silence and quiet parts do not count', () => {
  const rate = 48000;
  const meter = new LoudnessMeter(rate);
  const tone = (db: number, s: number) => { const t = Float32Array.from({ length: rate * s }, (_, i) => 10 ** (db / 20) * Math.sin((2 * Math.PI * 997 * i) / rate)); meter.add([t, t]); };
  // EBU Tech 3341, case 3.
  tone(-36, 10); tone(-23, 60); tone(-36, 10);
  near(meter.loudness.integrated, -23, 0.1);
  meter.add([new Float32Array(rate * 20), new Float32Array(rate * 20)]);
  near(meter.loudness.integrated, -23, 0.1);
  assert.equal(new LoudnessMeter(rate).loudness.integrated, -Infinity);
});

test('match: finds a later and an earlier recording, and says no to another sound', () => {
  const random = seeded(7);
  const speech = Float32Array.from({ length: 3000 }, (_, i) => (Math.sin(i / 37) + Math.sin(i / 11.3) > random() * 2 ? 0.02 + Math.abs(random()) * 0.1 : 1e-6));
  const part = speech.slice(400, 1900).map((v) => v * 0.05 + 2e-6 * Math.abs(random()));
  near(roughMatch(speech, part, 100)!.lag, 400, 1.5);
  near(roughMatch(part, speech, 100)!.lag, -400, 1.5);
  const other = seeded(99);
  assert.equal(roughMatch(speech, Float32Array.from({ length: 1500 }, () => Math.abs(other()) * 0.1), 100), null);
  assert.equal(roughMatch(new Float32Array(3000).fill(0.1), new Float32Array(1500).fill(0.1), 100), null);
});
test('match: the exact place by the samples, also with a turned over microphone', () => {
  const random = seeded(3);
  const wave = Float32Array.from({ length: 4000 }, random);
  near(fineMatch(wave, wave.slice(37).map((v) => -v * 0.3), 100).lag, 37);
});

test('crossfade: clips on two layers get fades as long as they overlap', () => {
  const [a, b] = [sound(), sound({ at: 3 })];
  const p = put(a, b);
  const done = A.crossfade(p, b.id, a.id);
  assert.ok(typeof done !== 'string');
  near(P.itemById(done.project, a.id)!.fadeOut, 1);
  near(P.itemById(done.project, b.id)!.fadeIn, 1);
  assert.equal(done.moved, 0);
  assert.equal(typeof A.crossfade(put(a, sound({ id: 'c', at: 9 })), a.id, 'c'), 'string');
  // Two such fades over each other keep the same loudness.
  for (const k of [0, 0.2, 0.5, 0.9, 1]) near(A.fadeShape(k) ** 2 + A.fadeShape(1 - k) ** 2, 1);
});
test('crossfade: touching clips use the sound that was trimmed away', () => {
  const a = sound({ end: 4, source: 10 });
  const b = P.setStop(sound({ at: 4, start: 2, end: 6, source: 10 }), 'volume', 5, 0.5);
  const done = A.crossfade(put(a, b), a.id, b.id);
  assert.ok(typeof done !== 'string');
  const [x, y] = [P.itemById(done.project, a.id)!, P.itemById(done.project, b.id)!];
  near(P.endOf(x) - y.at, 1);
  near(P.endOf(y), 8); // nothing else moves
  near(P.sourceAt(y, 4 - y.at), 2); // the sound is still in the same place
  near(P.valueAt(y, 'volume', 5), 0.5);
  assert.notEqual(x.track, y.track);
  assert.equal(done.moved, 0);
});
test('crossfade: whole files are pushed over each other', () => {
  const [a, b] = [sound(), sound({ at: 4 })];
  const done = A.crossfade(put(a, b), a.id, b.id);
  assert.ok(typeof done !== 'string');
  near(P.itemById(done.project, b.id)!.at, 3);
  near(done.moved, 1);
});

test('repeat: a number of times, and until everything else ends', () => {
  const a = sound({ end: 2, source: 2, fadeIn: 0.5, fadeOut: 0.5 });
  const video = P.newItem({ type: 'video', name: 'v', media: 'v', end: 7, source: 7 });
  const twice = A.repeatItem(put(a), a.id, 3)!;
  assert.deepEqual(twice.items.map((i) => i.at), [0, 2, 4]);
  assert.deepEqual(twice.items.map((i) => [i.fadeIn, i.fadeOut]), [[0.5, 0], [0, 0], [0, 0.5]]);
  const all = A.repeatItem(put(video, a), a.id, 'end')!.items.filter((i) => i.type === 'audio');
  assert.equal(all.length, 4);
  near(P.endOf(all[3]), 7);
  assert.equal(A.repeatItem(put(a), a.id, 'end'), null);
});

const peaks = () => Float32Array.from({ length: 600 }, (_, i) => ((i / 100) % 2 < 1 ? 0.5 : 0)); // like pauses.wav
test('silence: finds the pauses, and leaves a little at the words', () => {
  const item = sound({ at: 10, end: 6, source: 6 });
  const cuts = A.pausesOf(item, peaks(), -40, 0.4);
  assert.equal(cuts.length, 3);
  near(cuts[0][0], 11.06); near(cuts[0][1], 11.94); near(cuts[2][1], 16);
  near(A.pauseSeconds(cuts), 0.88 * 2 + 0.94);
  assert.equal(A.pausesOf(item, peaks(), -40, 1.2).length, 0);
  assert.equal(A.pausesOf(P.setSpeed(put(item), item.id, 2).items[0], peaks(), -40, 0.6).length, 0); // half as long now
});
test('silence: cuts a clip and its linked video, and closes the gaps', () => {
  const video = P.newItem({ type: 'video', name: 'v', media: 'v', end: 6, source: 6 });
  let p = put(video, sound({ id: 'a', end: 6, source: 6 }), sound({ id: 'later', at: 8 }));
  p = P.linkItems(p, [video.id, 'a']);
  const cuts = A.pausesOf(P.itemById(p, 'a')!, peaks(), -40, 0.4);
  const done = A.cutOut(p, 'a', cuts);
  const on = (type: string) => done.items.filter((i) => i.type === type && i.id !== 'later').sort((a, b) => a.at - b.at);
  for (const list of [on('audio'), on('video')]) {
    assert.equal(list.length, 3);
    for (let i = 1; i < 3; i++) near(list[i].at, P.endOf(list[i - 1]));
    near(P.endOf(list[2]), 6 - A.pauseSeconds(cuts));
    near(P.sourceAt(list[1], 0.06), 2);
  }
  on('audio').forEach((i, n) => assert.equal(i.link, on('video')[n].link)); // each piece belongs to its picture
  assert.equal(new Set(on('audio').map((i) => i.link)).size, 3);
  near(P.itemById(done, 'later')!.at, 8 - A.pauseSeconds(cuts));
});
test('silence at the start of a clip goes away too', () => {
  const quietFirst = peaks().map((_, i, all) => all[(i + 100) % 600]);
  const p = put(sound({ id: 'a', at: 1, end: 6, source: 6 }));
  const done = A.cutOut(p, 'a', A.pausesOf(p.items[0], quietFirst, -40, 0.4));
  near(Math.min(...done.items.map((i) => i.at)), 1);
  assert.equal(done.items.length, 3);
});

test('a clip that is moved before the start is trimmed, so it stays in step', () => {
  const p = put(sound({ id: 'a', at: 1 }));
  const i = A.shiftItem(p, 'a', -1.5)!.items[0];
  near(i.at, 0); near(i.start, 0.5);
  near(A.shiftItem(p, 'a', 0.25)!.items[0].at, 1.25);
  assert.equal(A.shiftItem(p, 'a', -9), null);
  near(A.stepTo(sound({ at: 2 }), 1, sound({ at: 5, speed: 2 }), 1), 3 - 5.5);
});
test('volume: louder with all its keyframes, and never over 200%', () => {
  const i = P.setStop(P.setStop(sound({ volume: 0.5 }), 'volume', 0, 0.5), 'volume', 2, 1.5);
  assert.deepEqual(A.louder(i, 1.2).auto!.volume.map((s) => Math.round(s.value * 100)), [60, 180]);
  assert.equal(A.louder(i, 9).volume, 2);
  assert.equal(A.mostVolume(i), 1.5);
  const moved = A.moveStop(i, 1, -3, 9).auto!.volume;
  near(moved[1].at, 0.05); assert.equal(moved[1].value, 2);
});
test('the tail of echo and reverb', () => {
  assert.equal(A.tailOf(sound()), 0);
  assert.equal(A.tailOf(sound({ fx: { press: 50 } })), 0);
  assert.ok(A.tailOf(sound({ fx: { echo: 50, gap: 0.5 } })) > 3);
  assert.ok(A.tailOf(sound({ fx: { reverb: 1 } })) > 1);
});
test('one clip alone, without the mixer', () => {
  let p = put(sound({ id: 'a', at: 3, volume: 0, duck: 50 }), sound({ at: 9 }));
  p = { ...P.updateTrack(p, p.items[0].track, { volume: 0.1, muted: true }), volume: 0.2 };
  const only = A.onlyClip(p, 'a')!;
  assert.equal(only.items.length, 1);
  assert.equal(only.items[0].at, 0);
  assert.equal(P.trackLevel(only, only.items[0].track) * only.items[0].volume, 1);
});
test('crossfade: a clip that gets longer never lies over a third one', () => {
  const p = P.addTrack(put(sound({ id: 'a', end: 4, source: 10 }), sound({ id: 'c', at: 4, name: 'c' })), 'audio');
  const free = p.tracks.at(-1)!.id;
  const q = { ...p, items: [...p.items, sound({ id: 'b', track: free, at: 4, start: 2, end: 6, source: 10 })] };
  const done = A.crossfade(q, 'a', 'b');
  assert.ok(typeof done !== 'string');
  for (const i of done.project.items) assert.ok(P.isFree(done.project, i.track, i), `${i.id} lies over another clip`);
});
test('silence: a clip next to a shorter linked one is not covered', () => {
  const video = P.newItem({ type: 'video', id: 'v', name: 'v', media: 'v', end: 4, source: 4 });
  const other = (id: string, at: number, end: number) => P.newItem({ type: 'video', id, name: id, media: 'v', at, end, source: end });
  let p = put(video, other('stays', 4.2, 3), other('later', 7.5, 2), sound({ id: 'a', end: 10, source: 10 }));
  p = P.linkItems(p, ['v', 'a']);
  const done = A.cutOut(p, 'a', [[5, 6]]);
  near(P.itemById(done, 'later')!.at, 6.5);
  near(P.itemById(done, 'stays')!.at, 4.2);
  for (const i of done.items) assert.ok(P.isFree(done, i.track, i), `${i.id} lies over another clip`);
});
test('the sound of a video takes its effects and volume keyframes along, and the video is silent', () => {
  const video = P.setStop(P.newItem({ type: 'video', id: 'v', name: 'v', media: 'v', end: 4, source: 4, pitch: 3, fx: { echo: 40 } }), 'volume', 1, 0.5);
  const [p, id] = P.detachAudio(put(video), 'v')!;
  const [own, made] = [P.itemById(p, 'v')!, P.itemById(p, id)!];
  assert.deepEqual([made.pitch, made.fx, made.auto], [3, { echo: 40 }, video.auto]);
  assert.deepEqual([P.valueAt(own, 'volume', 1), own.auto, own.fx], [0, undefined, undefined]);
});

/* ---------- Keyframes of the sound effects ---------- */

/** A clip with keyframes: path, then pairs of time and value. */
const keyed = (item: P.Item, path: string, ...stops: [number, number][]) => stops.reduce((i, [at, v]) => P.setStop(i, path, item.at + at, v), item);

test('keyframes: an effect is there when it is used at any time, and the tail is as long as the longest', () => {
  const on = (i: P.Item) => STAGES.filter((s) => s.on(i)).map((s) => s.kind).join();
  assert.equal(on(sound({ fx: {}, eq: { low: 0, mid: 0, high: 0 } })), '');
  assert.equal(on(keyed(sound(), 'fx.reverb', [0, 0], [2, 0])), '', 'always 0');
  assert.equal(on([['pitch', 3], ['eq.mid', -4], ['fx.hum', 20], ['denoise', 9], ['fx.limit', 5]].reduce((i, [path, v]) => keyed(i, path as string, [0, 0], [2, v as number]), sound())), 'pitch,denoise,hum,eq,limit');
  assert.equal(on(sound({ fx: { dirt: 20 } })), 'dirt');
  assert.equal(on(keyed(sound(), 'fx.dirt', [0, 0], [2, 20])), 'dirtMoves');
  assert.equal(P.valueAt(sound(), 'fx.gap', 0), A.ECHO_GAP, 'the echo without a time of its own');
  near(A.tailOf(keyed(sound(), 'fx.echo', [0, 0], [2, 50])), A.ECHO_GAP * 9);
  near(A.tailOf(keyed(sound({ fx: { echo: 50 } }), 'fx.gap', [0, 0.1], [2, 0.5], [3, 0.2])), 0.5 * 9);
  near(A.tailOf(keyed(sound(), 'fx.reverb', [0, 0], [2, 50])), A.REVERB_SECONDS);
  assert.deepEqual(Object.keys(A.effectKeys(['volume', 'duck', 'x', 'fx.hum', 'eq.low'].reduce((i, path) => keyed(i, path, [0, 1]), sound()))!), ['fx.hum', 'eq.low']);
  assert.equal(A.effectKeys(keyed(sound(), 'volume', [0, 1])), undefined);
});

test('keyframes: giving way changes with the time, and only to what is heard just then', () => {
  const mediaOf = () => ({ peaks: Array(200).fill(0.8) }) as unknown as MediaMeta;
  const music = keyed(sound({ id: 'music', end: 8, source: 8 }), 'duck', [2, 0], [4, 100]);
  const voice = sound({ id: 'voice', end: 8, source: 8 });
  const heard = (time: number, ...items: P.Item[]) => { const p = put(...items); return loudness(p, p.items[0], time, mediaOf); };
  near(heard(1, music, voice), 1);
  near(heard(3, music, voice), 0.5);
  near(heard(6, music, voice), 0);
  // The voice is silent until 5 s. A volume of 0 is not talking, also with a file that is loud there.
  const later: P.Item = { ...voice, auto: { volume: [{ at: 0, value: 0, ease: 'hold' }, { at: 5, value: 1, ease: 'hold' }] } };
  const soft = sound({ id: 'music', end: 8, source: 8, duck: 100 });
  near(heard(3, soft, later), 1);
  near(heard(6.5, soft, later), 0);
  // Two sounds that give way, at any time, do not give way to each other.
  near(heard(6, music, keyed({ ...voice, duck: 50 }, 'duck', [0, 0], [7, 30])), 1);
  near(heard(6, music, { ...voice, volume: 0 }), 1);
});

test('keyframes: a preset sets them at the playhead, 0 is a value, and a part that goes away takes them along', () => {
  const item = keyed(keyed(sound(), 'eq.high', [0, 0], [4, 8]), 'pitch', [0, 5]);
  const p = put(item);
  const now = P.editItem(p, item.id, { eq: { low: 1, mid: 0, high: 6 } }, 2).items[0];
  assert.deepEqual(now.auto!['eq.high'].map((s) => [s.at, s.value]), [[0, 0], [2, 6], [4, 8]]);
  assert.equal(P.valueAt(now, 'eq.low', 2), 1);
  assert.deepEqual(P.editItem(p, item.id, { pitch: undefined }, 3).items[0].auto!.pitch.map((s) => s.value), [5, 0]);
  assert.deepEqual(Object.keys(P.editItem(p, item.id, { eq: undefined, ...P.noAuto(item, 'eq') }, 2).items[0].auto!), ['pitch']);
});

test('keyframes: they stay with the sound in every tool', () => {
  const all = (i: P.Item) => ['fx.echo', 'eq.mid', 'pitch', 'denoise', 'duck'].reduce((x, path) => keyed(x, path, [1, 0], [3, 10]), i);
  const at = (p: P.Project, id: string, time: number) => P.valueAt(P.itemById(p, id)!, 'eq.mid', time);
  // Alone it gives way to nothing.
  assert.deepEqual(Object.keys(A.onlyClip(put(all(sound({ id: 'a' }))), 'a')!.items[0].auto!), ['fx.echo', 'eq.mid', 'pitch', 'denoise']);
  // The sound of a video takes all of them along.
  const [apart, id] = P.detachAudio(put(all(P.newItem({ type: 'video', id: 'v', name: 'v', media: 'v', end: 4, source: 4 }))), 'v')!;
  assert.equal(Object.keys(P.itemById(apart, id)!.auto!).length, 5);
  assert.equal(P.itemById(apart, 'v')!.auto, undefined);
  near(at(apart, id, 2), 5);
  // Speed, cut out, repeat, crossfade, loudness.
  near(at(P.setSpeed(put(all(sound({ id: 'a' }))), 'a', 2), 'a', 1), 5);
  const cut = A.cutOut(put(all(sound({ id: 'a' }))), 'a', [[1.2, 1.8]]);
  near(at(cut, cut.items.find((i) => i.id !== 'a')!.id, 1.4), 5);
  const twice = A.repeatItem(put(all(sound({ id: 'a' }))), 'a', 2)!;
  near(at(twice, twice.items[1].id, 6), 5);
  const cross = A.crossfade(put(all(sound({ id: 'a', end: 4, source: 6 })), all(sound({ id: 'b', at: 4, start: 2, end: 6, source: 8 }))), 'a', 'b');
  assert.ok(typeof cross !== 'string');
  near(at(cross.project, 'a', 2), 5); near(at(cross.project, 'b', 6), 5);
  assert.deepEqual(A.louder(all(sound({ id: 'a' })), 0.5).auto, all(sound({ id: 'a' })).auto);
});

test('keyframes: the echo gap and the compressor never jump, all other values do what the keyframes say', () => {
  const jump = (path: string, from: number, to: number) => sound({ at: 10, end: 8, source: 8, auto: { [path]: [{ at: 0, value: from, ease: 'hold' }, { at: 4, value: to, ease: 'hold' }] } });
  const gap = (time: number) => soundAt(jump('fx.gap', 0.2, 0.8), time).fx!.gap!;
  near(gap(10), 0.2); near(gap(14), 0.5, 0.01); near(gap(18), 0.8);
  // Half a second in each second: the echo is heard half as high for a moment, and does not stop or run backwards.
  for (let t = 12; t < 16; t += 0.02) assert.ok(gap(t + 0.02) >= gap(t) - 1e-9 && gap(t + 0.02) - gap(t) < 0.0105, `${t}`);
  const press = (time: number) => soundAt(jump('fx.press', 0, 100), time).fx!.press!;
  assert.deepEqual([press(13.9), press(14.1)], [0, 100]);
  near(press(14), 50, 10);
  assert.equal(soundAt(jump('fx.reverb', 0, 100), 13.99).fx!.reverb, 0);
  assert.equal(soundAt(jump('fx.gap', 0.3, 0.3), 14).fx!.gap, 0.3);
});

test('keyframes: an export draws lines between the values, and nothing while they rest', () => {
  const told: [string, number, number][] = [];
  const param = { value: 0, setValueAtTime: (v: number, t: number) => told.push(['set', v, t]), linearRampToValueAtTime: (v: number, t: number) => told.push(['line', v, t]) } as unknown as AudioParam;
  const draw = line();
  [3, 3, 3, 4, 5, 5, 5, 6].forEach((v, t) => draw(param, v, t));
  assert.equal(param.value, 3);
  assert.deepEqual(told, [['set', 3, 2], ['line', 4, 3], ['line', 5, 4], ['set', 5, 6], ['line', 6, 7]]);
});

test('a sound that repeats is matched at the place that is possible', () => {
  const beat = (from: number) => Float32Array.from({ length: 800 }, (_, i) => ((i + from) % 200 < 20 ? 0.2 : 1e-6));
  assert.equal(roughMatch(beat(0), beat(0), 100), null, 'every beat fits');
  assert.equal(roughMatch(beat(0), beat(10), 100, { lag: 0, most: 80 })?.lag, 10);
});
