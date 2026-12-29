import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { broken, fromCamera, readCamera, readTable, type CamClip, type CamPackage } from '../src/model/fromCamera.ts';
import { endOf } from '../src/model/project.ts';
import { answerCamera, forCamera } from '../src/model/toCamera.ts';
import { parseCube, type Lut } from '../src/model/lut.ts';
import { openZip, writeZip } from '../src/model/zip.ts';
// @ts-expect-error a plain script
import { connect, send } from './phone.mjs';

const { createLink, linkText } = createRequire(import.meta.url)('../electron/link.cjs');
const NONE = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };
const clip = (id: string, more: Partial<CamClip> = {}): CamClip => ({ id, uri: 'a', kind: 'video', source: 10, start: 0, end: 4, speed: 1, volume: 1, fill: false, look: 'Original', lookAmount: 1, adjust: NONE, transition: null, ...more });
const pack = (project: Partial<CamPackage['project']>, more: Partial<CamPackage> = {}): CamPackage => ({
  format: 1, app: 'creatorcam', files: [{ uri: 'a', name: 'a.mp4', kind: 'video', seconds: 10, width: 1080, height: 1920 }], looks: {}, adjusts: {},
  project: { id: 'p', name: 'Trip', ratio: '9:16', clips: [], layers: [], texts: [], audio: [], ...project }, ...more,
});
const ids = new Map([['a', 'm1']]);

test('clips follow each other without gaps, also with another speed', () => {
  const { project } = fromCamera(pack({ clips: [clip('1', { start: 2, end: 6, speed: 2 }), clip('2'), clip('3', { kind: 'photo', end: 3 })] }), ids, []);
  assert.deepEqual(project.items.map((i) => [i.at, endOf(i), i.media, i.type]), [[0, 2, 'm1', 'video'], [2, 6, 'm1', 'video'], [6, 9, 'm1', 'image']]);
  assert.equal(new Set(project.items.map((i) => i.track)).size, 1);
  assert.equal(project.ratio, '9:16');
});

test('layers lie above the main video, texts above them, sounds on rows without overlap', () => {
  const layer = (id: string, n: number) => ({ ...clip(id), at: 1, layer: n, x: 0.2, y: 0.3, scale: 0.5, turn: 10 });
  const sound = (id: string, at: number) => ({ id, uri: 'a', kind: 'music', title: id, source: 10, at, start: 0, end: 5, volume: 0.5, fadeIn: 1, fadeOut: 1 });
  const { project } = fromCamera(pack({
    clips: [clip('1', { end: 6 })], layers: [layer('low', 0), layer('high', 2)],
    texts: [{ id: 't', text: 'Hi', at: 1, length: 2, x: 0.5, y: 0.4, scale: 1.5, turn: 5, font: 'serif', color: '#ffffff', back: null, align: 'center' }], audio: [sound('one', 0), sound('two', 3), sound('late', 9)],
  }), ids, []);
  assert.deepEqual(project.tracks.map((t) => t.kind), ['text', 'video', 'video', 'video', 'audio', 'audio']);
  const text = project.items.find((i) => i.type === 'text')!;
  assert.deepEqual([text.text!.font, text.scale, text.y, endOf(text)], ['Georgia', 1.5, 0.4, 3]);
  const sounds = project.items.filter((i) => i.type === 'audio');
  assert.deepEqual(sounds.map((s) => [s.name, endOf(s), s.fadeOut]), [['one', 5, 1], ['two', 6, 0]]);
});

test('a look keeps its strength, and Adjust values go into the table', () => {
  const half = [0.5, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 51, 0, 0, 0, 1, 0];
  const { project, luts } = fromCamera(pack({ clips: [clip('1', { look: 'Warm', lookAmount: 0.4 }), clip('2', { look: 'Warm', lookAmount: 0.7 }), clip('3', { look: 'Warm', lookAmount: 0.5 })] },
    { looks: { Warm: { name: 'Warm', matrix: half } }, adjusts: { 3: half } }), ids, []);
  assert.equal(luts.length, 2);
  assert.deepEqual(project.items.map((i) => i.grade!.lut!.amount), [0.4, 0.7, 1]);
  const red = (32) * 4;
  const bytes = (l: Lut, at: number) => [...l.data.subarray(at, at + 3)].map((v) => Math.round(v * 255));
  assert.deepEqual(bytes(luts[0], red), [128, 0, 51]);
  assert.deepEqual(bytes(luts[1], red), [96, 0, 77]); // half strength first (0.75, 0, 0.1), then the matrix
});

test('a table of the phone is read as it was written', () => {
  const v = new DataView(new ArrayBuffer(28 + 24 * 4));
  v.setInt32(0, 2);
  [0, 0, 0, 1, 1, 1].forEach((n, i) => v.setFloat32(4 + i * 4, n));
  for (let i = 0; i < 8; i++) [i & 1, (i >> 1) & 1, (i >> 2) & 1].forEach((on, c) => v.setFloat32(28 + (i * 3 + c) * 4, 1 - on));
  const table = readTable(new Uint8Array(v.buffer));
  const { luts } = fromCamera(pack({ clips: [clip('1', { look: '/x.lut' })] }, { looks: { '/x.lut': { name: 'Negative', file: 0 } } }), ids, [table]);
  assert.deepEqual([...luts[0].data.subarray(0, 4)], [1, 1, 1, 1]);
  assert.deepEqual([...luts[0].data.subarray(8 * 4, 8 * 4 + 3)], [0.75, 1, 1]);
  assert.throws(() => readTable(new Uint8Array(10)), /damaged/);
});

test('black goes through black, long lines break, and a newer format is refused', () => {
  const { project } = fromCamera(pack({ clips: [clip('1'), clip('2', { transition: { kind: 'black', seconds: 1 } }), clip('3', { transition: { kind: 'slide', seconds: 0.5 } })] }), ids, []);
  assert.deepEqual(project.items[0].tOut, { kind: 'fade', seconds: 0.5 });
  assert.equal(project.items[1].tIn, null);
  assert.deepEqual(project.items[1].auto!.opacity.map((s) => [s.at, s.value]), [[0, 0], [0.5, 1]]);
  assert.deepEqual(project.items[2].tIn, { kind: 'left', seconds: 0.5 });
  assert.ok(broken('one two three four five six seven eight', '9:16').split('\n').every((l) => l.length <= 20));
  assert.throws(() => readCamera(JSON.stringify({ ...pack({}), format: 2 })), /newer/);
  assert.throws(() => readCamera('{}'), /not a project/);
});

test('the phone gets the LUTs of this app, also those with one curve for each color', () => {
  const curve = parseCube('LUT_1D_SIZE 2\n1 0 0\n0 1 0.5\n', 'Curve');
  const sent = forCamera(curve);
  const rgb = Buffer.from(sent.rgb, 'base64');
  assert.equal(rgb.length, 33 ** 3 * 3);
  assert.deepEqual([...rgb.subarray(0, 3)], [255, 0, 0]);
  assert.deepEqual([...rgb.subarray(rgb.length - 3)].map((v) => Math.round(v / 10)), [0, 26, 13]);
  assert.deepEqual([...rgb.subarray(32 * 3, 33 * 3)], [0, 0, 0]);
  assert.deepEqual(answerCamera('luts', [curve]), [{ id: curve.id, name: 'Curve' }]);
  assert.equal(answerCamera('lut:other', [curve]), null);
  assert.equal(answerCamera('something', [curve]), null);
});

test('a zip on the disk gives its files without reading all of it', async () => {
  const zip = new Blob(writeZip([{ name: 'a', data: new Uint8Array([1, 2]) }, { name: 'media/0', data: new Uint8Array([3, 4, 5]) }]) as BlobPart[]);
  const files = await openZip(zip);
  assert.deepEqual([...new Uint8Array(await files.get('media/0')!.arrayBuffer())], [3, 4, 5]);
  await assert.rejects(openZip(new Blob(['no'])), /not a backup/);
  await assert.rejects(openZip(zip.slice(5)), /broken|complete|bounds/);
});

/** A receiver in an own folder, and everything it told. */
async function receiver(run: (o: { url: string; link: any; told: any[]; folder: string }) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), 'link-'));
  const key = crypto.randomBytes(32);
  const told: any[] = [];
  const link = createLink({ folder, key, name: 'PC', tell: (e: any) => told.push(e) });
  const port = await link.open();
  try { await run({ url: linkText({ key, port, hosts: ['127.0.0.1'], name: 'My PC' }), link, told, folder }); }
  finally { await link.close(); await rm(folder, { recursive: true, force: true }); }
}

test('files arrive over the network as they were sent', () => receiver(async ({ url, link, told }) => {
  const big = crypto.randomBytes(3_500_000);
  const { done } = await send(url, 'abc', 'Trip', [['creatorcam.json', '{}'], ['media/0', big], ['empty', '']]);
  assert.deepEqual(done, { ok: true });
  assert.deepEqual(told.filter((t) => t.kind !== 'progress').map((t) => t.kind), ['phone', 'begin', 'ready']);
  const sizes = await link.sizes('abc');
  assert.deepEqual(sizes.slice(1), [2, big.length, 0]);
  assert.ok(Buffer.concat([await link.read('abc', 2, 0, 2_000_000), await link.read('abc', 2, 2_000_000, 1_500_000)]).equals(big));
  assert.deepEqual(await link.waiting(), [{ id: 'abc', title: 'Trip' }]);
  await link.forget('abc');
  assert.deepEqual(await link.waiting(), []);
}));

test('a broken transfer goes on where it stopped', () => receiver(async ({ url, link, told }) => {
  const big = crypto.randomBytes(2_000_000);
  const list = Buffer.from('["media/0"]');
  const phone = await connect(url);
  await phone.ask({ do: 'begin', id: 'x', title: 'T', files: [{ size: list.length }, { size: big.length }] });
  await phone.piece(0, 0, list);
  await phone.piece(1, 0, big.subarray(0, 700_000));
  phone.socket.end();
  while (!told.some((t) => t.kind === 'cut')) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await link.waiting(), []);
  const { have } = await send(url, 'x', 'T', [['media/0', big]]);
  assert.deepEqual(have, [list.length, 700_000]);
  assert.ok((await link.read('x', 1, 0, big.length)).equals(big));
}));

test('strangers, changed data and bad names get nothing', () => receiver(async ({ url, folder, told }) => {
  const stranger = await connect(url, crypto.randomBytes(32));
  await assert.rejects(stranger.ask({ do: 'hello' }), /closed/);
  for (const id of ['../x', 'a/b', '', 5]) {
    const phone = await connect(url);
    assert.equal((await phone.ask({ do: 'begin', id, title: 'T', files: [{ size: 1 }] })).ok, false);
  }
  const phone = await connect(url);
  await phone.ask({ do: 'begin', id: 'ok', title: 'T', files: [{ size: 5 }] });
  await phone.piece(0, 0, Buffer.alloc(9));
  assert.equal((await phone.listen()).ok, false);
  assert.deepEqual(await readdir(folder), ['ok']);
  assert.ok(!told.some((t) => t.kind === 'phone' || t.kind === 'ready'));
}));
