import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { advise, cleanChecked, cleanLive, fitting, flow, fromRecording, LIVE_NORMAL, mbitFor, toRecording, uploadFor } from '../src/features/live/advice.ts';
import { KIND_LIST, KINDS } from '../src/features/live/platforms.ts';
import { boxFor } from '../src/features/live/scene.ts';

// The part of Electron is loaded with an empty Electron.
const need = createRequire(import.meta.url);
const electronPlace = need.resolve('electron');
need.cache[electronPlace] = { id: electronPlace, filename: electronPlace, loaded: true, exports: {} } as unknown as NodeJS.Module;
const { amf, pieces, readAmf, reader, readServer } = need('../electron/rtmp.cjs');
const { createPlatforms, createStream, measure } = need('../electron/live.cjs');

test('the advice fits the internet, the platforms and the computer', () => {
  const fast = { upload: 100, speed: 200 };
  assert.equal(advise(null, ['youtube']).quality, 'good');
  assert.equal(advise(fast, ['youtube']).quality, 'smooth');
  assert.equal(advise({ upload: 100, speed: 49 }, ['youtube']).quality, 'good'); // a slow computer
  assert.match(advise({ upload: 100, speed: 49 }, ['youtube']).why, /too much for this computer/);
  assert.equal(advise({ upload: 6, speed: 200 }, ['youtube']).quality, 'easy');
  assert.equal(advise({ upload: 10, speed: 200 }, ['youtube']).quality, 'smooth');
  assert.equal(advise({ upload: 10, speed: 200 }, ['youtube', 'twitch']).quality, 'easy'); // two need twice as much
  assert.equal(advise({ upload: 2, speed: 200 }, ['youtube']).enough, false);
  assert.equal(advise({ upload: null, speed: 200 }, ['youtube']).quality, 'good');
  assert.equal(fitting('easy', { upload: 1, speed: 1 }, ['youtube']), 'easy');
});

test('the strictest platform sets the most that is sent', () => {
  assert.equal(mbitFor({ quality: 'good', mbit: 10 }, ['youtube']), 10);
  assert.equal(mbitFor({ quality: 'good', mbit: 10 }, ['youtube', 'twitch']), 6);
  assert.ok(uploadFor(5, 2) > uploadFor(5, 1) * 1.9);
});

test('settings are copied between recording and live, and lowered when they do not fit', () => {
  assert.deepEqual(fromRecording({ quality: 'best', fps: 60 }, null, ['youtube']), { quality: 'smooth', lowered: false });
  assert.deepEqual(fromRecording({ quality: 'best', fps: 60 }, { upload: 100, speed: 50 }, ['youtube']), { quality: 'good', lowered: true });
  assert.deepEqual(fromRecording({ quality: 'standard', fps: 30 }, null, []), { quality: 'easy', lowered: false });
  assert.deepEqual(toRecording('smooth'), { quality: 'high', fps: 60 });
});

test('stored settings are made safe', () => {
  assert.deepEqual(cleanLive(null), LIVE_NORMAL);
  assert.deepEqual(cleanLive({ quality: 'x', mbit: 900, shape: 'tall', keep: 'never', copy: false }), { ...LIVE_NORMAL, shape: 'tall', keep: 'never' });
  assert.equal(cleanLive({ keep: 'maybe' }).keep, 'ask');
  assert.equal(cleanChecked({ upload: 'a' }), null);
  assert.deepEqual(cleanChecked({ upload: 5 }), { upload: 5, speed: null });
});

test('slow internet lowers the amount, and it comes back slowly', () => {
  let f = { bits: 5e6, calm: 0 };
  f = flow(f, 2, 5e6);
  assert.equal(f.bits, 3.5e6);
  f = flow(f, 2, 5e6);
  assert.equal(f.bits, 3.5e6, 'it gets a moment to work');
  for (let i = 0; i < 60; i++) f = flow(f, 3, 5e6);
  assert.equal(f.bits, 1.25e6, 'never less than a quarter');
  for (let i = 0; i < 19; i++) f = flow(f, 0, 5e6);
  assert.equal(f.bits, 1.25e6);
  for (let i = 0; i < 400; i++) f = flow(f, 0, 5e6);
  assert.equal(f.bits, 5e6);
});

test('a source lies in the stream where the record view shows it', () => {
  assert.deepEqual(boxFor({ x: 0.5, y: 0.5, scale: 1 }, 16 / 9, 1920, 1080).map(Math.round), [0, 0, 1920, 1080]);
  assert.deepEqual(boxFor({ x: 0.5, y: 0.5, scale: 1 }, 16 / 9, 1080, 1920).map(Math.round), [0, 656, 1080, 608]); // wide in tall
  assert.deepEqual(boxFor({ x: 1, y: 0, scale: 0.5 }, 1, 1000, 1000).map(Math.round), [750, -250, 500, 500]);
});

test('addresses', () => {
  assert.deepEqual(readServer('rtmps://a.rtmps.youtube.com/live2'), { safe: true, host: 'a.rtmps.youtube.com', port: 443, app: 'live2', url: 'rtmps://a.rtmps.youtube.com/live2' });
  assert.equal(readServer('rtmp://1.2.3.4/a/b/').port, 1935);
  assert.equal(readServer('rtmp://1.2.3.4/a/b/').app, 'a/b');
  for (const bad of ['', 'https://a.b/c', 'rtmp://host', 'file:///c:/x', 'rtmp://me:pw@host/app', null]) assert.equal(readServer(bad), null, String(bad));
  for (const k of KIND_LIST) if (KINDS[k].server) assert.ok(readServer(KINDS[k].server), k);
});

test('commands and pieces come back as they were, also with long times', () => {
  const all = ['connect', 1, { app: 'live', on: true, none: null }, null, 'ä'];
  assert.deepEqual(readAmf(Buffer.concat(all.map(amf))), all);
  assert.throws(() => readAmf(amf('hello').subarray(0, 4)), RangeError);
  for (const time of [5, 0xffffff, 20000000]) {
    const got: [number, Buffer][] = [];
    const read = reader((type: number, body: Buffer) => got.push([type, body]));
    const size = Buffer.alloc(4);
    size.writeUInt32BE(4096);
    const body = Buffer.alloc(10000, 7);
    const sent = Buffer.concat([pieces(2, 1, 0, 0, size), pieces(6, 9, 1, time, body), pieces(4, 8, 1, time, Buffer.from('end'))]);
    for (let at = 0; at < sent.length; at += 777) read(sent.subarray(at, at + 777)); // cut anywhere
    assert.deepEqual(got.map(([t, b]) => [t, b.length]), [[1, 4], [9, 10000], [8, 3]]);
    assert.ok(got[1][1].equals(body));
  }
});

const vault = { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from([...s].reverse().join('')), decryptString: (b: Buffer) => [...b.toString()].reverse().join('') };
test('a key is stored encrypted, and the page never gets it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'live-'));
  try {
    const file = join(folder, 'p.json');
    const p = createPlatforms(file, vault);
    const yt = await p.save({ kind: 'youtube', name: 'YouTube', server: 'rtmps://a.b/live2', key: ' secret-key ' });
    assert.deepEqual({ ...yt, id: '' }, { id: '', kind: 'youtube', name: 'YouTube', server: 'rtmps://a.b/live2', on: true, ready: true, kept: true });
    const ig = await p.save({ kind: 'instagram', server: 'rtmps://a.b/rtmp', key: 'once-key' });
    assert.equal(ig.kept, false);
    const stored = readFileSync(file, 'utf8');
    assert.ok(!stored.includes('secret-key') && !stored.includes('once-key'));
    assert.ok(!JSON.stringify(await p.list()).includes('key"'));
    assert.deepEqual(await p.save({ kind: 'other', server: 'https://x', key: 'a' }), { bad: 'server' });
    assert.deepEqual(await p.save({ kind: 'other', server: 'rtmp://x/y', key: 'a b' }), { bad: 'key' });
    await p.save({ id: yt.id, on: false });
    // After a new start the kept key is there, and the one for a single stream is not.
    const again = createPlatforms(file, vault);
    assert.deepEqual((await again.list()).map((x: { on: boolean; ready: boolean }) => [x.on, x.ready]), [[false, true], [true, false]]);
    assert.equal((await again.secrets([yt.id]))[0].key, 'secret-key');
    p.used([ig.id]);
    assert.equal((await p.list())[1].ready, false);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

/** A small server. It takes the stream when the key is `good`, and writes down what comes in. */
function server() {
  const got = { keys: [] as string[], types: [] as [number, Buffer][], sockets: [] as net.Socket[] };
  const s = net.createServer((c) => {
    got.sockets.push(c);
    c.on('error', () => {});
    let hello = Buffer.alloc(0);
    let step = 0;
    const answer = (...v: unknown[]) => c.write(pieces(3, 20, 0, 0, Buffer.concat(v.map(amf))));
    const read = reader((type: number, body: Buffer) => {
      if (type !== 20) { if ([8, 9, 18].includes(type)) got.types.push([type, body]); return; }
      const [name, id, , key] = readAmf(body);
      if (name === 'connect') answer('_result', id, null, { code: 'NetConnection.Connect.Success' });
      if (name === 'createStream') answer('_result', id, null, 1);
      if (name === 'publish') { got.keys.push(key); answer('onStatus', 0, null, key === 'good' ? { level: 'status', code: 'NetStream.Publish.Start' } : { level: 'error', code: 'NetStream.Publish.BadName' }); }
    });
    c.on('data', (d) => {
      if (step === 2) return read(d);
      hello = Buffer.concat([hello, d]);
      if (step === 0 && hello.length >= 1537) { c.write(Buffer.concat([Buffer.from([3]), Buffer.alloc(1536), hello.subarray(1, 1537)])); hello = hello.subarray(1537); step = 1; }
      if (step === 1 && hello.length >= 1536) { step = 2; const rest = hello.subarray(1536); if (rest.length) read(rest); }
    });
  });
  return new Promise<{ got: typeof got; port: number; close(): void }>((done) => s.listen(0, '127.0.0.1', () => done({ got, port: (s.address() as net.AddressInfo).port, close: () => { got.sockets.forEach((x) => x.destroy()); s.close(); } })));
}
const until = async (ok: () => boolean, what: string) => { for (let i = 0; i < 300; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail(`never: ${what}`); };

test('one stream goes to several servers. One that refuses does not stop the other, and a lost one comes back', async () => {
  const [a, b] = [await server(), await server()];
  const states: Record<string, string[]> = { a: [], b: [] };
  const at = (port: number) => readServer(`rtmp://127.0.0.1:${port}/live`);
  const s = createStream([{ id: 'a', server: at(a.port), key: 'good' }, { id: 'b', server: at(b.port), key: 'old' }], { width: 640, height: 360, fps: 30, bits: 1e6, sound: 128000 },
    (x: { id: string; state: string; why: string }) => { assert.ok(!JSON.stringify(x).includes('good')); states[x.id].push(x.state + (x.why && `:${x.why}`)); }, { wait: () => 20 });
  try {
    await until(() => states.a.at(-1) === 'live' && states.b.at(-1) === 'failed:refused', 'one live, one refused');
    assert.equal(b.got.keys.length, 3);
    s.head('video', Buffer.from('avcc'));
    s.head('audio', Buffer.from('asc'));
    s.send('video', false, 1000, Buffer.from('p'));
    s.send('audio', true, 1000, Buffer.from('s'));
    s.send('audio', true, 1040, Buffer.from('s')); // from after the picture, but encoded before it
    s.send('video', true, 1033, Buffer.from('K'));
    s.send('video', false, 1066, Buffer.from('p'));
    await until(() => a.got.types.length >= 6, 'six messages');
    // Facts, how to decode both, and it begins with a whole picture.
    assert.deepEqual(a.got.types.map(([t, x]) => `${t}:${t === 18 ? '' : x.toString('latin1').replace(/[^\w]/g, '.')}`), ['18:', '8:..asc', '9:.....avcc', '9:.....K', '8:..s', '9:.....p']);
    a.got.types.length = 0;
    a.got.sockets[0].destroy();
    await until(() => states.a.slice(-2).join() === 'again:lost,live', 'live again');
    s.send('video', false, 2000, Buffer.from('p'));
    s.send('video', true, 2033, Buffer.from('K'));
    await until(() => a.got.types.length >= 4, 'four messages');
    assert.match(a.got.types.at(-1)![1].toString('latin1'), /K$/);
    assert.equal(s.look()[0].state, 'live');
  } finally { await s.close(); a.close(); b.close(); }
});

test('the check of the internet: a number, or null without internet', async () => {
  const slow = async () => { await new Promise((r) => setTimeout(r, 20)); return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }; };
  const mbit = await measure(slow, { seconds: 0.3, piece: 100000, lanes: 2 });
  assert.ok(mbit! > 0 && mbit! < 90, String(mbit)); // two lanes with 40 Mbit/s each at most. A busy computer is slower
  assert.equal(await measure(async () => { throw new Error('offline'); }, { seconds: 0.2 }), null);
});

test('with a delay the stream waits that long, and what waits still goes out at the end', async () => {
  const a = await server();
  const states: string[] = [];
  const s = createStream([{ id: 'a', server: readServer(`rtmp://127.0.0.1:${a.port}/live`), key: 'good' }], { width: 640, height: 360, fps: 30, bits: 1e6, sound: 128000, delay: 0.4 },
    (x: { state: string }) => states.push(x.state), { wait: () => 20 });
  const media = () => a.got.types.filter(([t]) => t === 8 || t === 9).length;
  try {
    await until(() => states.at(-1) === 'live', 'live');
    s.head('video', Buffer.from('avcc'));
    s.send('video', true, 1000, Buffer.from('K'));
    const sent = Date.now();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(media(), 0, 'nothing before the delay');
    await until(() => media() >= 2, 'after the delay');
    assert.ok(Date.now() - sent >= 390, String(Date.now() - sent));
    s.send('video', false, 1033, Buffer.from('p'));
    await s.close(); // waits for what is still held back
    await until(() => media() >= 3, 'the last picture');
  } finally { await s.close(); a.close(); }
});

test('sharp text gets twice the megabits, and never more than the platform takes', () => {
  assert.equal(mbitFor({ quality: 'sharp' }, ['youtube']), 10);
  assert.equal(mbitFor({ quality: 'sharp' }, ['youtube', 'twitch']), 6);
  assert.deepEqual(toRecording('sharp'), { quality: 'best', fps: 30 });
  assert.equal(fitting('sharp', { upload: 100, speed: 100 }, ['youtube']), 'sharp');
  assert.equal(fitting('sharp', { upload: 10, speed: 100 }, ['youtube']), 'good');
});
