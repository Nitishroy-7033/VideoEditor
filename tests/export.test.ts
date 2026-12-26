import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Limiter, LoudnessMeter } from '../src/model/loudness.ts';
import * as O from '../src/model/output.ts';
import * as P from '../src/model/project.ts';
import { cleanSettings, DEFAULTS } from '../src/model/settings.ts';

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const add = (p: P.Project, over: Partial<P.Item>) => P.placeItem(p, P.newItem({ type: 'video', name: 'v.mp4', media: 'm', at: 0, end: 4, source: 4, ...over }));
const film = () => add(add(P.newProject(), {}), { name: 'w.mp4', at: 4, end: 6, source: 6 }); // 10 seconds
const sine = (rate: number, seconds: number, hertz: number, size: number) => Float32Array.from({ length: rate * seconds }, (_, i) => size * Math.sin((2 * Math.PI * hertz * i) / rate));

test('a preset counts only while nothing of it was changed', () => {
  const shorts = O.PRESETS.find((x) => x.id === 'shorts')!;
  const o: O.Output = { ...O.NORMAL, ...shorts.set, preset: 'shorts' };
  assert.equal(O.presetOf(o).id, 'shorts');
  assert.equal(O.presetOf({ ...o, fps: 24 }).id, 'custom');
  assert.equal(O.presetOf({ ...o, lufs: -14 }).id, 'shorts', 'the loudness is not part of it');
  assert.equal(O.wantedRatio({ ...film(), ratio: '16:9' }, shorts), '9:16');
  assert.equal(O.wantedRatio({ ...film(), ratio: '9:16' }, shorts), null);
  assert.equal(O.wantedRatio({ ...film(), ratio: '1:1' }, O.presetOf(O.NORMAL)), null, 'custom takes every ratio');
});

test('a kind of file only gets a codec and a sound that it can hold', () => {
  const webm = O.fitted({ ...O.NORMAL, kind: 'webm', codec: 'avc', sound: 'aac', rate: 44100, clear: true });
  assert.deepEqual([webm.codec, webm.sound, webm.rate, webm.clear], ['vp9', 'opus', 48000, true]);
  assert.equal(O.fitted({ ...O.NORMAL, kind: 'mov', codec: 'av1' }).codec, 'avc');
  assert.equal(O.fitted({ ...O.NORMAL, clear: true }).clear, false, 'MP4 has no see-through parts');
  assert.equal(O.fitted({ ...O.NORMAL, short: 555 }).short % 2, 0);
  assert.equal(O.fitted({ ...O.NORMAL, soundBits: 320 }).soundBits, 192, 'the most that AAC takes');
  assert.equal(O.fitted({ ...O.NORMAL, kind: 'webm', soundBits: 320 }).soundBits, 320);
  assert.equal(O.fitted({ ...O.NORMAL, soundBits: 64 }).soundBits, 96, 'the least that AAC takes');
  for (const kind of Object.values(O.KINDS)) assert.ok(kind.codecs.length && kind.sounds.length);
});

test('stored choices are checked, and wrong ones are dropped', () => {
  assert.deepEqual(O.cleanOutput({ kind: 'avi', codec: 'vp9', bits: 9999, keySeconds: 'x', mono: true, lufs: -14, extra: 1 }), { codec: 'vp9', mono: true, lufs: -14, bits: 400 });
  assert.deepEqual(O.cleanOutput(null), {});
  const s = cleanSettings({ exportShort: 640, exportFps: 12, output: { kind: 'mkv', preset: 'reel' } });
  assert.deepEqual([s.exportShort, s.exportFps, s.output], [640, 12, { kind: 'mkv', preset: 'reel' }]);
  assert.equal(O.outputOf(s).kind, 'mkv');
  assert.deepEqual(O.outputOf(DEFAULTS), { ...O.NORMAL, short: DEFAULTS.exportShort, fps: DEFAULTS.exportFps, quality: DEFAULTS.exportQuality });
  const next = { ...s, ...O.storedOutput(s, { short: 720, codec: 'av1' }) };
  assert.deepEqual([next.exportShort, next.output], [720, { kind: 'mkv', preset: 'reel', codec: 'av1' }]);
});

test('the size follows the quality, the codec and an own number', () => {
  const size = (o: Partial<O.Output>) => O.fileSize('16:9', { ...O.NORMAL, ...o }, 10);
  assert.ok(size({ quality: 'best' }) > size({}) && size({}) > size({ quality: 'small' }));
  assert.ok(size({ codec: 'av1' }) < size({}));
  near(size({ bits: 8, soundBits: 192 }), ((8e6 + 192e3) / 8) * 10);
  near(O.soundBits({ ...O.NORMAL, sound: 'pcm-s16', rate: 44100, mono: true }), 44100 * 16);
  assert.equal(O.shortFor('16:9', 'width', 1280), 720);
  assert.equal(O.shortFor('16:9', 'height', 720), 720);
  assert.equal(O.shortFor('9:16', 'width', 720), 720);
  assert.equal(O.shortFor('9:16', 'height', 1280), 720);
});

test('in and out points', () => {
  const p = film();
  assert.equal(O.rangeOf(p), null);
  const a = O.setRange(p, 'from', 3, true);
  assert.deepEqual(a.range, { from: 3, to: 10 });
  const b = O.setRange(a, 'to', 7, true);
  assert.deepEqual(b.range, { from: 3, to: 7 });
  assert.deepEqual(O.setRange(b, 'from', 8, true).range, { from: 8, to: 10 }, 'an in point after the end takes the rest');
  assert.deepEqual(O.setRange(b, 'to', 2, true).range, { from: 0, to: 2 }, 'an out point before the start takes the beginning');
  near(O.setRange(b, 'from', 9).range!.from, 7 - P.SHORTEST);
  near(O.setRange(b, 'to', 1).range!.to, 3 + P.SHORTEST);
  assert.equal(p.range, undefined, 'the old project is not changed');
  assert.deepEqual(O.rangeOf({ ...p, range: { from: 8, to: 99 } }), { from: 8, to: 10 });
  assert.equal(O.rangeOf({ ...p, range: { from: 20, to: 30 } }), null, 'the project became shorter');
  assert.equal(O.rangeOf(O.clearRange(b)), null);
  assert.equal(O.setRange(P.newProject(), 'from', 1).range, undefined);
});

test('what becomes a file: everything, a range or each clip', () => {
  const p = O.setRange(film(), 'from', 6);
  const ids = p.items.map((i) => i.id);
  const [all] = O.partsOf(p, 'all', []);
  assert.deepEqual([all.from, all.to, all.name], [0, 10, p.name]);
  const [range] = O.partsOf(p, 'range', []);
  assert.deepEqual([range.from, range.to], [6, 10]);
  assert.equal(O.partsOf(O.clearRange(p), 'range', [])[0].to, 10, 'no range is everything');
  const clips = O.partsOf(p, 'clips', [...ids].reverse());
  assert.deepEqual(clips.map((c) => c.name), [`${p.name} - v`, `${p.name} - w`], 'in the order of the timeline');
  assert.deepEqual([clips[1].from, clips[1].to, clips[1].project.items.length], [4, 10, 1]);
  assert.deepEqual(O.partsOf(p, 'clips', []), []);
  assert.deepEqual(O.partsOf(P.newProject(), 'all', []), []);
  const twins = add(add(P.newProject(), {}), { at: 4 });
  assert.deepEqual(O.partsOf(twins, 'clips', twins.items.map((i) => i.id)).map((x) => x.name), [`${twins.name} - v`, `${twins.name} - v 2`]);
});

test('a clip as its own file keeps its sound and is never hidden', () => {
  let p = film();
  const [first] = p.items;
  p = P.placeItem(p, P.newItem({ type: 'audio', name: 'v', media: 'm', at: 0, end: 4, source: 4 }));
  p = P.placeItem(p, P.newItem({ type: 'audio', name: 'music', media: 'n', at: 0, end: 9, source: 9 }));
  const sound = p.items.find((i) => i.name === 'v')!;
  p = { ...p, items: p.items.map((i) => (i.id === first.id || i.id === sound.id ? { ...i, link: 'x' } : i)), tracks: p.tracks.map((t) => (t.id === first.track ? { ...t, hidden: true } : t.kind === 'audio' ? { ...t, solo: true } : t)) };
  const part = O.clipPart(p, p.items.find((i) => i.id === first.id)!);
  assert.deepEqual(new Set(part.project.items.map((i) => i.id)), new Set([first.id, sound.id]));
  assert.equal(part.project.tracks.find((t) => t.id === first.track)!.hidden, false);
  assert.equal(p.tracks.find((t) => t.id === first.track)!.hidden, true);
});

test('a clip as its own file does not blend with the clip before it', () => {
  const p = add(add(P.newProject(), {}), { name: 'w.mp4', at: 4 });
  const items = p.items.map((i) => ({ ...i, tIn: { kind: 'fade', seconds: 1 } }));
  assert.equal(O.clipPart({ ...p, items }, items[1]).project.items[0].tIn, null);
  assert.ok(O.clipPart({ ...p, items }, items[0]).project.items[0].tIn, 'it starts like this in the project too');
});

test('words', () => {
  assert.deepEqual([O.spanText(0.2), O.spanText(59.7), O.spanText(125)], ['1 s', '60 s', '2 min 5 s']);
  assert.deepEqual([O.sizeText(500), O.sizeText(123456), O.sizeText(5.2e6), O.sizeText(3.4e7), O.sizeText(2.5e9)], ['1 KB', '0.1 MB', '5.2 MB', '34 MB', '2.5 GB']);
});

const loudnessOf = (data: Float32Array[], rate: number) => { const meter = new LoudnessMeter(rate); meter.add(data); return meter.lufs; };

test('loudness: the known value of a test tone, pauses do not count, pieces make no difference', () => {
  for (const rate of [48000, 44100]) {
    // By the standard a 997 Hz tone at full size in one channel is -3.01 LUFS, so in both channels and 20 dB lower it is -20.
    const tone = sine(rate, 5, 997, 0.1);
    near(loudnessOf([tone, tone], rate), -20, 0.05);
    near(loudnessOf([tone], rate), -23.01, 0.05);
  }
  const tone = sine(48000, 5, 997, 0.1);
  const pause = new Float32Array(48000 * 10);
  const meter = new LoudnessMeter(48000);
  meter.add([tone.slice(0, 1234), tone.slice(0, 1234)]);
  meter.add([tone.slice(1234), tone.slice(1234)]);
  meter.add([pause, pause]);
  near(meter.lufs, -20, 0.2);
  near(meter.peak, 0.1, 1e-4);
  assert.equal(loudnessOf([pause], 48000), -Infinity);
  const short = sine(48000, 0.25, 997, 0.1);
  near(loudnessOf([short, short], 48000), -20, 0.3);
});

test('the limiter reaches the volume, stays below full and moves nothing in time', () => {
  const quiet = sine(48000, 2, 440, 0.1);
  const loud = quiet.map((x, i) => (i > 48000 && i < 52800 ? x * 8 : x));
  const limiter = new Limiter(48000, 4);
  const got: number[] = [];
  for (const [a, b] of [[0, 100], [100, 30000], [30000, 96000]]) got.push(...limiter.push([loud.slice(a, b)])[0]);
  got.push(...limiter.flush()[0]);
  assert.equal(got.length, loud.length);
  near(got[24000], loud[24000] * 4, 1e-4);
  near(got[95000], loud[95000] * 4, 1e-4);
  assert.ok(Math.max(...got.map(Math.abs)) <= 0.8913, 'below -1 dB');
  assert.ok(Math.max(...got.slice(48500, 52000).map(Math.abs)) > 0.85, 'not quieter than needed');
});
