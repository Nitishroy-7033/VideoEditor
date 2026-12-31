// The phone desk: who is let in, and what a phone can do. A phone is played by a real WebSocket.
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { entering, fromHex, hmac, pairing, sha256, toHex } from '../src/features/desk/proof.ts';

const need = createRequire(import.meta.url);
const { cleanLayouts, createDesk, isNear, networks, viewOf } = need('../electron/desk.cjs');
const { createChat, readTwitch } = need('../electron/deskChat.cjs');

const folder = mkdtempSync(join(tmpdir(), 'desk-'));
mkdirSync(join(folder, 'assets'));
writeFileSync(join(folder, 'desk.html'), '<title>Desk</title>');
writeFileSync(join(folder, 'index.html'), 'the app');
writeFileSync(join(folder, 'assets', 'a.js'), '1');

const STATE = {
  scenes: [{ id: 's1', name: 'Screen', items: [{ id: 'cam', name: 'Camera', kind: 'camera', on: true, path: 'C:/secret' }] }], scene: 's1', next: null, studioMode: false, move: {}, moves: [],
  inputs: [{ id: 'mic', name: 'Mic', kind: 'mic', sound: true, muted: false, volume: 1 }, { id: 't', name: 'Title', kind: 'text', sound: false, muted: false, volume: 1, text: 'private words' }],
  live: { phase: 'off', since: 0, fps: 0, left: 0, sent: 0, key: 'stream-key' }, record: { on: false, paused: false, since: 0 }, video: {},
};
const LOCAL = () => [{ address: '127.0.0.1', mask: '255.0.0.0' }];
const open: { close(): void }[] = [];
after(() => open.forEach((d) => d.close()));

type Any = any;
async function start(more: object = {}) {
  const watchers = new Set<() => void>();
  const done: unknown[][] = [];
  const studio = { state: STATE as Any, done, watch(cb: () => void) { watchers.add(cb); return () => watchers.delete(cb); }, do: async (...a: unknown[]) => { done.push(a); return a[0] === 'live.start' ? { error: 'Choose a platform first' } : { value: null }; }, set(s: Any) { studio.state = s; watchers.forEach((w) => w()); } };
  const kept: Any = { on: true, phones: [], layouts: null };
  const wanted: string[][] = [];
  const desk: Any = await createDesk({ studio, folder, kept, port: 0, nets: LOCAL, wants: (p: string[]) => wanted.push(p), ...more });
  open.push(desk);
  return { desk, studio, kept, wanted };
}
/** A connection that keeps what it hears. */
async function phone(port: number, origin = `http://127.0.0.1:${port}`) {
  const heard: Any[] = [];
  let wake = () => {};
  const ws = new WebSocket(`ws://127.0.0.1:${port}/desk`, { headers: { origin } } as Any);
  ws.binaryType = 'arraybuffer';
  let closed = false;
  ws.onmessage = (e) => { heard.push(typeof e.data === 'string' ? JSON.parse(e.data) : { is: 'picture', size: (e.data as ArrayBuffer).byteLength }); wake(); };
  ws.onclose = () => { closed = true; wake(); };
  ws.onerror = () => {};
  const next = async (is: string): Promise<Any> => {
    for (;;) {
      const at = heard.findIndex((m) => m.is === is);
      if (at >= 0) return heard.splice(0, at + 1).at(-1);
      if (closed) return null;
      await new Promise<void>((r) => { wake = r; });
    }
  };
  return { ws, heard, next, say: (v: unknown) => ws.send(JSON.stringify(v)), gone: async () => { while (!closed) await new Promise<void>((r) => { wake = r; }); }, get closed() { return closed; } };
}
async function pairUp(t: Awaited<ReturnType<typeof start>>, yes = true) {
  const { secret } = t.desk.code();
  const p = await phone(t.desk.port);
  const { challenge } = await p.next('hello');
  const nonce = toHex(randomBytes(16));
  const mine = pairing(fromHex(secret), challenge, nonce, 'Pixel 8');
  p.say({ do: 'pair', nonce, name: 'Pixel 8', proof: mine.proof });
  await p.next('asking');
  assert.deepEqual(t.desk.question, { n: t.desk.question.n, name: 'Pixel 8', number: mine.number }, 'both screens show the same number');
  t.desk.answer(t.desk.question.n, yes);
  if (!yes) return { p, id: '', key: '', secret };
  const { id } = await p.next('paired');
  const first = await p.next('in');
  return { p, id, key: mine.key, secret, first };
}
async function comeBack(port: number, id: string, key: string) {
  const p = await phone(port);
  const { challenge } = await p.next('hello');
  p.say({ do: 'enter', id, proof: entering(key, challenge, id) });
  return p;
}
const get = (port: number, path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ code: number; body: string; headers: http.IncomingHttpHeaders }>((done, fail) => {
  http.request({ host: '127.0.0.1', port, path, method, headers }, (a) => { let body = ''; a.on('data', (d) => { body += d; }); a.on('end', () => done({ code: a.statusCode!, body, headers: a.headers })); }).on('error', fail).end();
});

test('the hashes of the phone are those of Node', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 1000]) { const d = randomBytes(n); assert.equal(toHex(sha256(d)), createHash('sha256').update(d).digest('hex'), String(n)); }
  for (const n of [1, 32, 64, 100]) { const k = randomBytes(n); assert.equal(toHex(hmac(k, 'text é')), createHmac('sha256', k).update('text é').digest('hex')); }
});

test('only devices of a network of this computer are near', () => {
  const home = [{ address: '192.168.1.20', mask: '255.255.255.0' }];
  assert.ok(isNear('192.168.1.77', '192.168.1.20', home));
  assert.ok(isNear('::ffff:192.168.1.77', '::ffff:192.168.1.20', home));
  for (const from of ['192.168.2.77', '8.8.8.8', '10.0.0.5', '127.0.0.1', '::1', 'fe80::1', '', undefined]) assert.equal(isNear(from, '192.168.1.20', home), false, String(from));
  assert.equal(isNear('192.168.1.77', '10.8.0.2', home), false, 'it came in on another card');
  assert.ok(isNear('10.200.3.4', '10.1.1.1', [{ address: '10.1.1.1', mask: '255.0.0.0' }]));
  const card = (address: string, internal = false) => [{ family: 'IPv4', address, netmask: '255.255.255.0', internal }];
  assert.deepEqual(networks({ 'Wi-Fi': card('192.168.1.20'), 'vEthernet (WSL)': card('172.20.0.1'), 'Company VPN': card('10.8.0.2'), Mobile: card('88.1.2.3'), lo: card('127.0.0.1', true) }).map((n: Any) => n.address), ['192.168.1.20']);
  assert.deepEqual(networks({ 'vEthernet (External)': card('192.168.1.20') }).map((n: Any) => n.address), ['192.168.1.20'], 'the only card counts');
});

test('a connection from outside is closed before anything is read', async () => {
  const { desk } = await start({ nets: () => [{ address: '192.168.1.20', mask: '255.255.255.0' }] });
  await assert.rejects(get(desk.port, '/'));
  const p = await phone(desk.port);
  await p.gone();
  assert.deepEqual(p.heard, []);
});

test('the server gives only the files of the page, and only under its own address', async () => {
  const { desk } = await start();
  const page = await get(desk.port, '/');
  assert.equal(page.body, '<title>Desk</title>');
  assert.match(String(page.headers['content-security-policy']), /default-src 'none'.*frame-ancestors 'none'/);
  assert.equal((await get(desk.port, '/assets/a.js')).code, 200);
  for (const path of ['/index.html', '/assets/../index.html', '/assets/..%2findex.html', '/../package.json', '/assets/', '/desk.json', '/assets/.env', '/constructor']) assert.equal((await get(desk.port, path)).code, 404, path);
  assert.equal((await get(desk.port, '/', { host: `evil.example:${desk.port}` })).code, 403);
  assert.equal((await get(desk.port, '/', {}, 'POST')).code, 405);
});

test('another website cannot open the connection', async () => {
  const { desk } = await start();
  for (const origin of ['http://evil.example', `http://localhost:${desk.port}`, 'null']) { const p = await phone(desk.port, origin); await p.gone(); assert.deepEqual(p.heard, [], origin); }
});

test('a phone gets in with the code and a yes, comes back with its key, and the computer keeps only the hash', async () => {
  const t = await start();
  const { p, id, key, first } = await pairUp(t);
  assert.equal(first.state.scenes[0].name, 'Screen');
  assert.deepEqual(t.desk.here, [id]);
  assert.ok(!JSON.stringify(t.kept).includes(key));
  assert.equal(t.kept.phones[0].hash, createHash('sha256').update(fromHex(key)).digest('hex'));
  p.ws.close();
  const again = await comeBack(t.desk.port, id, key);
  assert.ok(await again.next('in'));
  // Who has the file of the computer still does not get in.
  const thief = await comeBack(t.desk.port, id, t.kept.phones[0].hash);
  assert.equal((await thief.next('no')).why, 'unknown');
});

test('what was sent once does not work a second time', async () => {
  const t = await start();
  const { id, key } = await pairUp(t);
  const p = await phone(t.desk.port);
  const { challenge } = await p.next('hello');
  const proof = entering(key, challenge, id);
  p.say({ do: 'enter', id, proof });
  assert.ok(await p.next('in'));
  const q = await phone(t.desk.port);
  await q.next('hello');
  q.say({ do: 'enter', id, proof });
  assert.equal((await q.next('no')).why, 'unknown');
});

test('the code works once, not after its time, and not after a new one', async () => {
  const t = await start();
  const tryWith = async (secret: string) => {
    const p = await phone(t.desk.port);
    const { challenge } = await p.next('hello');
    const nonce = toHex(randomBytes(16));
    p.say({ do: 'pair', nonce, name: 'X', proof: pairing(fromHex(secret), challenge, nonce, 'X').proof });
    return (await p.next('no')).why;
  };
  const { secret } = await pairUp(t);
  assert.equal(await tryWith(secret), 'old');
  const first = t.desk.code().secret;
  t.desk.code();
  assert.equal(await tryWith(first), 'wrong');
  const short = await start({ times: { code: 1 } });
  const old = short.desk.code().secret;
  await new Promise((r) => setTimeout(r, 10));
  const p = await phone(short.desk.port);
  const { challenge } = await p.next('hello');
  p.say({ do: 'pair', nonce: '00'.repeat(16), name: 'X', proof: pairing(fromHex(old), challenge, '00'.repeat(16), 'X').proof });
  assert.equal((await p.next('no')).why, 'old');
  assert.equal(short.desk.question, null);
});

test('no, no answer, or a phone that leaves: nobody is added', async () => {
  const t = await start({ times: { answer: 60 } });
  const { p } = await pairUp(t, false);
  assert.equal((await p.next('no')).why, 'denied');
  const ask = async () => {
    const { secret } = t.desk.code();
    const q = await phone(t.desk.port);
    const { challenge } = await q.next('hello');
    q.say({ do: 'pair', nonce: '11'.repeat(16), name: 'Y\u202e\n  Z', proof: pairing(fromHex(secret), challenge, '11'.repeat(16), 'Y\u202e\n  Z').proof });
    await q.next('asking');
    return q;
  };
  const q = await ask();
  assert.equal(t.desk.question.name, 'Y Z', 'hidden letters are taken out of the name');
  assert.equal((await q.next('no')).why, 'denied');
  const r = await ask();
  r.ws.close();
  await r.gone();
  await new Promise((d) => setTimeout(d, 20));
  assert.equal(t.desk.question, null);
  assert.deepEqual(t.kept.phones, []);
});

test('after 5 wrong tries even the right key has to wait', async () => {
  const t = await start({ times: { locked: 150 } });
  const { id, key } = await pairUp(t);
  for (let i = 0; i < 5; i++) assert.equal((await (await comeBack(t.desk.port, id, toHex(randomBytes(32)))).next('no')).why, 'unknown');
  assert.equal((await (await comeBack(t.desk.port, id, key)).next('no')).why, 'wait');
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(await (await comeBack(t.desk.port, id, key)).next('in'));
});

test('a stranger can do nothing, and is closed when it says nothing', async () => {
  const t = await start({ times: { greeting: 60 } });
  const p = await phone(t.desk.port);
  await p.next('hello');
  p.say({ do: 'act', n: 1, what: 'live.start' });
  await p.gone();
  const quiet = await phone(t.desk.port);
  await quiet.gone();
  assert.deepEqual(t.studio.done, []);
  assert.equal(quiet.heard.some((m) => m.is === 'state'), false);
});

test('a phone does only what is on the list', async () => {
  const t = await start();
  const { p } = await pairUp(t);
  const act = async (what: unknown, ...args: unknown[]) => { p.say({ do: 'act', n: 7, what, args }); return (await p.next('done')).error; };
  assert.equal(await act('sound.mute', 'mic', true), undefined);
  assert.equal(await act('live.start'), 'Choose a platform first');
  for (const what of ['text.set', 'studio.mode', 'move.set', 'toString', null]) assert.equal(await act(what, 'x'), 'A phone cannot do this', String(what));
  assert.equal(await act('scene.show', { a: 1 }), 'A phone cannot do this');
  assert.deepEqual(t.studio.done, [['sound.mute', 'mic', true], ['live.start']]);
});

test('a phone hears of changes, and never of texts, paths or keys', async () => {
  const t = await start();
  const { p, first } = await pairUp(t);
  t.studio.set({ ...STATE, scene: 's2' });
  assert.equal((await p.next('state')).state.scene, 's2');
  t.studio.set(null);
  assert.equal((await p.next('state')).state, null);
  for (const word of ['private words', 'C:/secret', 'stream-key']) assert.ok(!JSON.stringify(first).includes(word), word);
  assert.equal(viewOf(null), null);
});

test('a removed phone is cut off at once', async () => {
  const t = await start();
  const { p, id, key } = await pairUp(t);
  t.desk.remove(id);
  assert.equal((await p.next('no')).why, 'unknown');
  await p.gone();
  assert.deepEqual(t.desk.here, []);
  assert.equal((await (await comeBack(t.desk.port, id, key)).next('no')).why, 'unknown');
});

test('layouts go to the other phones and the computer, and bad ones nowhere', async () => {
  const t = await start();
  const a = await pairUp(t);
  const b = await pairUp(t);
  const good = { p: [{ id: 'a', kind: 'mute', x: 0, y: 0, w: 1, h: 1, of: 'mic' }], l: [] };
  a.p.say({ do: 'layouts', layouts: good });
  assert.deepEqual((await b.p.next('layouts')).layouts, good);
  assert.deepEqual(t.kept.layouts, good);
  assert.ok(t.desk.setLayouts({ p: [], l: [] }));
  assert.deepEqual((await a.p.next('layouts')).layouts, { p: [], l: [] });
  const part = good.p[0];
  for (const bad of [null, {}, { p: [], l: [{ ...part, x: 8 }] }, { p: [{ ...part, w: 5 }], l: [] }, { p: [{ ...part, x: 0.5 }], l: [] }, { p: [{ ...part, kind: '<b>' }], l: [] }, { p: Array(33).fill(part), l: [] }]) assert.equal(cleanLayouts(bad), null, JSON.stringify(bad)?.slice(0, 60));
});

test('the picture and the chat go only to phones that show them', async () => {
  const t = await start();
  const a = await pairUp(t);
  const b = await pairUp(t);
  a.p.say({ do: 'show', parts: ['picture', 'chat', 'other'] });
  await a.p.next('chat');
  assert.deepEqual(t.wanted.at(-1), ['picture', 'chat']);
  t.desk.picture(Buffer.alloc(5000));
  t.desk.chat([{ id: '1', from: 'twitch', name: 'Asha', text: 'Hello' }]);
  assert.equal((await a.p.next('picture')).size, 5000);
  assert.equal((await a.p.next('chat')).lines[0].name, 'Asha');
  assert.equal(b.p.heard.length, 0);
  a.p.ws.close();
  await a.p.gone();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(t.wanted.at(-1), []);
});

test('lines of the Twitch chat', () => {
  const said = readTwitch('@badges=;display-name=Asha\\sK;id=abc-1;user-id=5 :asha!asha@asha.tmi.twitch.tv PRIVMSG #room :Hello :) there');
  assert.deepEqual(said.line, { id: 'abc-1', from: 'twitch', login: 'asha', name: 'Asha K', text: 'Hello :) there' });
  assert.equal(readTwitch(':a!a@a PRIVMSG #room :\x01ACTION waves\x01').line.text, 'waves');
  assert.deepEqual(readTwitch('PING :tmi.twitch.tv'), { ping: 'tmi.twitch.tv' });
  assert.deepEqual(readTwitch('@login=x;target-msg-id=abc-1 :tmi.twitch.tv CLEARMSG #room :bad'), { gone: 'abc-1' });
  assert.deepEqual(readTwitch('@ban-duration=1 :tmi.twitch.tv CLEARCHAT #room :asha'), { goneFrom: 'asha' });
  for (const other of ['', ':tmi.twitch.tv 001 justinfan1 :Welcome, GLHF!', ':x JOIN #room']) assert.equal(readTwitch(other), null);
});

test('the chat is read only while it is shown, and deleted lines go', async () => {
  const sockets: net.Socket[] = [];
  const got: string[] = [];
  const server = net.createServer((s) => { sockets.push(s); s.on('data', (d) => got.push(String(d))); s.on('error', () => {}); }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address() as net.AddressInfo;
  let told: Any[] = [];
  let wake = () => {};
  const chat = createChat((lines: Any[]) => { told = lines; wake(); }, () => net.connect(port, '127.0.0.1'));
  const until = async (ok: () => boolean) => { while (!ok()) await new Promise<void>((r) => { wake = r; setTimeout(r, 20); }); };
  chat.read({ twitch: 'room', youtube: 'bad id' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(sockets.length, 0);
  chat.on(true);
  await until(() => got.join('').includes('JOIN #room'));
  sockets[0].write('PING :x\r\n@display-name=Asha;id=1 :asha!a@a PRIVMSG #room :Hel');
  sockets[0].write('lo\r\n@display-name=Leo;id=2 :leo!a@a PRIVMSG #room :Hi\r\n');
  await until(() => told.length === 2 && got.join('').includes('PONG :x'));
  assert.deepEqual(told[0], { id: '1', from: 'twitch', name: 'Asha', text: 'Hello' });
  sockets[0].write('@target-msg-id=1 :tmi CLEARMSG #room :Hello\r\n');
  await until(() => told.length === 1);
  const over = new Promise((r) => sockets[0].once('close', r));
  chat.on(false);
  await over;
  chat.close();
  server.close();
});
