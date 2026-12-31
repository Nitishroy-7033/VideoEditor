import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLeftOut, isPaused, joints, newClock, passed, pauseAt, resumeAt, skipped } from '../src/features/record/clock.ts';
import { lookOf, placeOf, screensBelow, shapeOf, snap, WHOLE } from '../src/features/record/places.ts';
import { bitsFor, cleanSettings, NORMAL, sizeFor } from '../src/features/record/quality.ts';
import { recommend, type SystemFacts } from '../src/features/record/recommend.ts';
import { layExtras, slideAt, type Extra } from '../src/features/record/extras.ts';
import { codecOf } from '../src/features/record/h264.ts';
import { cleanSetups } from '../src/features/record/setups.ts';
import { createRequire } from 'node:module';
import { newProject, type Project, type Track } from '../src/model/project.ts';

// The part of Electron is loaded with an empty Electron.
const need = createRequire(import.meta.url);
const electronPlace = need.resolve('electron');
need.cache[electronPlace] = { id: electronPlace, filename: electronPlace, loaded: true, exports: {} } as unknown as NodeJS.Module;
const { blocks } = need('../electron/capture.cjs');

test('a pause stands still for the clock', () => {
  let c = newClock(1000);
  assert.equal(passed(c, 3000), 2);
  c = pauseAt(c, 3000);
  assert.ok(isPaused(c));
  assert.equal(passed(c, 9000), 2);
  assert.equal(pauseAt(c, 5000), c);
  c = resumeAt(c, 9000);
  assert.ok(!isPaused(c));
  assert.equal(passed(c, 10000), 3);
  assert.equal(skipped(c, 10000), 6000);
  c = resumeAt(pauseAt(c, 10000), 11000);
  assert.equal(passed(c, 12000), 4);
  assert.deepEqual(joints(c), [2, 3]);
});

test('only what came during a pause, or before the start, is left out', () => {
  const c = resumeAt(pauseAt(newClock(1000), 3000), 9000);
  assert.deepEqual([999, 1000, 2999, 3000, 8999, 9000].map((t) => isLeftOut(c, t)), [true, false, false, true, true, false]);
  assert.equal(passed(c, 2999), 1.999); // a moment before the pause keeps its time, also when it is asked for later
});

test('quality: more pixels and more frames get more bits', () => {
  const at = (w: number, h: number, fps: number) => bitsFor({ quality: 'high', mbit: 1 }, w, h, fps);
  assert.equal(at(1920, 1080, 60), 25e6);
  assert.ok(at(3840, 2160, 60) > 60e6 && at(3840, 2160, 60) < 100e6);
  assert.ok(at(1920, 1080, 30) < at(1920, 1080, 60));
  assert.equal(bitsFor({ quality: 'custom', mbit: 80 }, 640, 360, 30), 80e6);
});

test('the output size is never larger than the source, and always even', () => {
  assert.deepEqual(sizeFor(3840, 2160, 1080), [1920, 1080]);
  assert.deepEqual(sizeFor(1280, 720, 1080), [1280, 720]);
  assert.deepEqual(sizeFor(1080, 1920, 720), [720, 1280]);
  assert.deepEqual(sizeFor(1367, 769, 0), [1366, 768]);
});

const pc = (more: Partial<SystemFacts> = {}): SystemFacts => ({ processor: 'P', graphics: 'G', cores: 8, memory: 16e9, busy: 0.1, battery: false, free: 200e9, encoder: { card: true, pixels: 1920 * 1080 * 200 }, screens: [{ width: 1920, height: 1080 }], ...more });
const fhd = { camera: false, width: 1920, height: 1080 };
test('recommended settings follow what the computer can do', () => {
  const normal = recommend(pc(), [], 1);
  assert.deepEqual([normal.settings.size, normal.settings.fps, normal.settings.quality, normal.notes.length], [0, 60, 'high', 0]);
  const strong = recommend(pc({ free: 4e12, encoder: { card: true, pixels: 1920 * 1080 * 900 } }), [fhd], 1);
  assert.deepEqual([strong.settings.size, strong.settings.quality], [0, 'best']);
  const weak = recommend(pc({ encoder: { card: false, pixels: 1920 * 1080 * 50 } }), [fhd], 1);
  assert.deepEqual([weak.settings.size, weak.settings.fps, weak.notes.length], [1080, 30, 1]);
  const none = recommend(pc({ encoder: null }), [fhd], 1);
  assert.deepEqual([none.settings.size, none.settings.fps, none.notes.length], [720, 30, 1]);
});
test('more sources and larger screens need easier settings, a full disk smaller files', () => {
  const four = recommend(pc({ screens: [{ width: 3840, height: 2160 }] }), [], 1);
  assert.deepEqual([four.settings.size, four.settings.fps], [1440, 60]);
  const many = recommend(pc(), [fhd, fhd, fhd], 1);
  assert.equal(many.settings.fps, 30);
  const full = recommend(pc({ free: 12e9, busy: 0.95, battery: true }), [fhd], 1);
  assert.deepEqual([full.settings.quality, full.settings.sound], ['standard', 128]);
  assert.ok(full.notes.length >= 2);
});

test('the bits over time and the whole pictures can be chosen, and wrong values are left out', () => {
  assert.deepEqual([NORMAL.steady, NORMAL.whole], [false, 2]);
  const own = cleanSettings({ steady: true, whole: 4 });
  assert.deepEqual([own.steady, own.whole], [true, 4]);
  assert.equal(cleanSettings({ whole: 99 }).whole, 2);
});

test('stored settings are made safe', () => {
  assert.equal(cleanSettings({ countdown: true }).countdown, 3); // from before the seconds could be chosen
  assert.equal(cleanSettings({ size: 999 }).size, NORMAL.size);
  assert.deepEqual(cleanSettings(null), NORMAL);
  assert.deepEqual(cleanSettings({ quality: 'x', mbit: 9999, fps: 12, hideApp: false }), { ...NORMAL, hideApp: false });
});

const track = (id: string, device: string): Track => ({ id, kind: 'video', name: id, locked: false, hidden: false, muted: false, source: { device, name: id, picture: true, sound: false } });
const project = (...tracks: Track[]): Project => ({ ...newProject('p'), tracks });

test('a camera over a screen is in a corner, alone it is whole', () => {
  const [cam, screen] = [track('cam', 'camera:1'), track('screen', 'screen:1')];
  assert.equal(placeOf(project(cam), cam), WHOLE);
  const p = project(cam, screen);
  assert.equal(placeOf(p, screen), WHOLE);
  assert.ok(placeOf(p, cam).scale < 0.5);
  const own = { x: 0.2, y: 0.3, scale: 0.4 };
  const moved = { ...cam, source: { ...cam.source!, place: own } };
  assert.deepEqual(lookOf(project(moved, screen), moved), own);
});

test('screens go below the cameras, other layers stay', () => {
  const p = project(track('screen', 'screen:1'), { ...track('text', ''), source: undefined }, track('cam', 'camera:1'));
  assert.deepEqual(screensBelow(p).tracks.map((t) => t.id), ['cam', 'text', 'screen']);
});

test('a second screen lies small over the first one', () => {
  const p = screensBelow(project(track('cam', 'camera:1'), track('first', 'screen:1'), track('second', 'screen:2')), 'screen:2');
  assert.deepEqual(p.tracks.map((t) => t.id), ['cam', 'second', 'first']);
  assert.equal(placeOf(p, p.tracks[2]), WHOLE);
  assert.ok(placeOf(p, p.tracks[1]).scale < 0.5 && placeOf(p, p.tracks[1]).x !== placeOf(p, p.tracks[0]).x);
});

test('the part of a screen gives the shape', () => {
  assert.deepEqual(shapeOf({ device: '', name: '', picture: true, sound: false, crop: { l: 0.25, t: 0, r: 0.25, b: 0.5 } }, 1000, 1000), [500, 500]);
});

test('what is moved sticks to edges, the middle and the others, but only when it is near', () => {
  assert.equal(snap({ x: 0.505, y: 0.3, scale: 0.2 }, 0.2, 0.2, []).x, 0.5);
  assert.ok(Math.abs(snap({ x: 0.892, y: 0.3, scale: 0.2 }, 0.2, 0.2, []).x - 0.9) < 1e-9);
  assert.equal(snap({ x: 0.7, y: 0.3, scale: 0.2 }, 0.2, 0.2, []).x, 0.7);
  assert.ok(Math.abs(snap({ x: 0.405, y: 0.3, scale: 0.2 }, 0.2, 0.2, [{ x: 0.2, y: 0.7, w: 0.2, h: 0.2 }]).x - 0.4) < 1e-9);
});

const STYLE = { content: '' } as never;
const extra = (x: Partial<Extra>): Extra => ({ id: 'x', kind: 'image', name: 'x', place: WHOLE, ...x });
test('slides follow each other for as long as the recording is, and begin again', () => {
  const x = extra({ kind: 'slides', media: ['a', 'b'], seconds: 2 });
  assert.deepEqual([0, 1.9, 2, 4].map((t) => slideAt(x, t)), ['a', 'a', 'b', 'a']);
  const p = layExtras(newProject('p'), [x], [{ id: 'a', kind: 'image', duration: 0 }], 10, 15, STYLE);
  assert.deepEqual(p.items.map((i) => [i.media, i.at, i.end]), [['a', 10, 2], ['b', 12, 2], ['a', 14, 1]]);
});

test('a film is not longer than the recording, music gets a sound layer, and what is off stays out', () => {
  const files = [{ id: 'v', kind: 'video', duration: 30 }, { id: 'm', kind: 'audio', duration: 3 }];
  const p = layExtras({ ...newProject('p'), tracks: [] }, [extra({ kind: 'media', media: ['v'] }), extra({ kind: 'media', media: ['m'] }), extra({ kind: 'text', text: 'Hi' }), extra({ kind: 'text', off: true })], files, 0, 10, STYLE);
  assert.deepEqual(p.items.map((i) => [i.type, i.end]), [['video', 10], ['audio', 3], ['text', 10]]);
  assert.deepEqual(p.tracks.map((t) => t.kind), ['text', 'video', 'audio']);
});

test('broken setups are left out', () => {
  assert.deepEqual(cleanSetups([null, { id: 'a' }, { id: 'a', name: 'A', sources: [{ device: 'mic:1' }, 5], texts: 'x' }] as never), [{ id: 'a', name: 'A', sources: [{ device: 'mic:1' }], texts: [] }]);
});

test('the helper: blocks are put together again however they arrive', () => {
  const block = (kind: number, key: number, time: bigint, text: string) => { const b = Buffer.alloc(16 + text.length); b[0] = kind; b[1] = key; b.writeUInt32LE(text.length, 4); b.writeBigInt64LE(time, 8); b.write(text, 16); return b; };
  const all = Buffer.concat([block(1, 0, 10000n, '{"width":2}'), block(2, 1, 25000n, 'picture'), block(3, 0, 30000n, '')]);
  for (const size of [1, 7, 16, 33, all.length]) {
    const got: unknown[] = [];
    const take = blocks((...x: [number, boolean, number, Buffer]) => got.push([x[0], x[1], x[2], x[3].toString()]));
    for (let i = 0; i < all.length; i += size) take(all.subarray(i, i + size));
    assert.deepEqual(got, [[1, false, 1, '{"width":2}'], [2, true, 2.5, 'picture'], [3, false, 3, '']]);
  }
});

test('the codec is read from the header of a whole picture', () => {
  assert.equal(codecOf(new Uint8Array([0, 0, 0, 1, 9, 16, 0, 0, 0, 1, 0x67, 0x64, 0, 0x2a, 1])), 'avc1.64002a');
  assert.equal(codecOf(new Uint8Array([0, 0, 0, 1, 0x41, 1, 2, 3])), null);
});
