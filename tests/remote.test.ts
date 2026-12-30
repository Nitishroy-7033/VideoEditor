// The remote control: what others can ask of the studio, and the language of obs-websocket 5.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { act, actionNames, named, type Hands, type StudioState } from '../src/features/remote/studio.ts';

const need = createRequire(import.meta.url);
const { answerFor, createRemote, createRequests } = need('../electron/remote.cjs');
const { pack, unpack } = need('../electron/msgpack.cjs');

const STATE: StudioState = {
  scenes: [
    { id: 's1', name: 'Live', items: [{ id: 'title', name: 'Title', kind: 'text', on: true }, { id: 'cam', name: 'Camera', kind: 'camera', on: true }, { id: 'mic', name: 'Mic', kind: 'mic', on: true }] },
    { id: 's2', name: 'Break', items: [] },
  ],
  scene: 's1', next: null, studioMode: false, move: { kind: 'fade', ms: 300 }, moves: [{ id: 'cut', name: 'Cut' }, { id: 'fade', name: 'Fade' }, { id: 'a.b/burn', name: 'Burn' }],
  inputs: [{ id: 'title', name: 'Title', kind: 'text', sound: false, muted: false, volume: 1, text: 'Hello' }, { id: 'cam', name: 'Camera', kind: 'camera', sound: false, muted: false, volume: 1 }, { id: 'mic', name: 'Mic', kind: 'mic', sound: true, muted: false, volume: 1 }],
  live: { phase: 'off', since: 0, fps: 0, left: 0, sent: 0 }, record: { on: false, paused: false, since: 0 }, video: { width: 1920, height: 1080, fps: 60 },
};
/** Writes down what is done. */
function hands() {
  const done: unknown[][] = [];
  return { done, all: new Proxy({}, { get: (_, name) => (...args: unknown[]) => { done.push([name, ...args]); } }) as Hands };
}

test('actions take an id or a name, and say what is wrong', async () => {
  const { done, all } = hands();
  const go = (what: string, ...args: unknown[]) => act(STATE, all, what, args);
  assert.deepEqual(await go('scene.show', 'Break'), { value: null });
  assert.deepEqual(await go('scene.show', 's2'), { value: null });
  assert.deepEqual(await go('text.set', 'Title', 'Score 2:1'), { value: null });
  assert.deepEqual(await go('sound.mute', 'Mic', true), { value: null });
  assert.deepEqual(await go('move.set', { kind: 'Burn', ms: 500 }), { value: null });
  assert.deepEqual(done, [['showScene', 's2'], ['showScene', 's2'], ['setText', 'title', 'Score 2:1'], ['mute', 'mic', true], ['setMove', { kind: 'a.b/burn', ms: 500 }]]);
  const wrong: [string, ...unknown[]][] = [['scene.show', 'Nowhere'], ['scene.next', 'Break'], ['sound.mute', 'Camera', true], ['sound.mute', 'Mic', 'yes'], ['sound.volume', 'Mic', 5], ['text.set', 'Mic', 'x'], ['live.end'], ['record.stop'], ['record.pause'], ['move.set', { ms: 99999 }], ['constructor'], ['__proto__']];
  for (const [what, ...args] of wrong) assert.ok((await go(what, ...args)).error, what);
  assert.equal(done.length, 5);
  assert.ok((await act(null, all, 'scene.show', ['Live'])).error);
  assert.equal(actionNames.length, 16);
});

test('a hand that fails is told, never thrown', async () => {
  const all = { goLive: () => 'The stream key is missing', record: () => { throw new Error('x'); } } as unknown as Hands;
  assert.deepEqual(await act(STATE, all, 'live.start', []), { error: 'The stream key is missing' });
  assert.deepEqual(await act(STATE, all, 'record.start', []), { error: 'It did not work' });
});

test('the same name twice gets a number', () => {
  assert.deepEqual(named([{ name: 'A' }, { name: 'A' }, { name: 'A 2' }, { name: 'A' }]).map((x) => x.name), ['A', 'A 2', 'A 2 2', 'A 3']);
});

function studioOf(first: StudioState | null) {
  const watchers = new Set<(now: StudioState | null, before: StudioState | null) => void>();
  const done: unknown[][] = [];
  const studio = {
    state: first, done,
    watch: (cb: (now: StudioState | null, before: StudioState | null) => void) => { watchers.add(cb); return () => watchers.delete(cb); },
    do: async (what: string, ...args: unknown[]) => { done.push([what, ...args]); return { value: null }; },
    set(next: StudioState) { const before = studio.state; studio.state = next; for (const w of watchers) w(next, before); },
  };
  return studio;
}

test('the requests of a control tool do what they say', async () => {
  const studio = studioOf(STATE);
  const { run, events } = createRequests({ studio });
  const ok = async (type: string, data = {}) => { const a = await run(type, data); assert.equal(a.requestStatus.code, 100, `${type}: ${a.requestStatus.comment}`); return a.responseData; };
  assert.equal((await ok('GetSceneList')).currentProgramSceneName, 'Live');
  await ok('SetCurrentProgramScene', { sceneName: 'Break' });
  await ok('ToggleInputMute', { inputName: 'Mic' });
  await ok('SetInputVolume', { inputName: 'Mic', inputVolumeDb: -6 });
  await ok('SetInputSettings', { inputName: 'Title', inputSettings: { text: 'Hi' } });
  const { sceneItemId } = await ok('GetSceneItemId', { sceneName: 'Live', sourceName: 'Camera' });
  await ok('SetSceneItemEnabled', { sceneName: 'Live', sceneItemId, sceneItemEnabled: false });
  await ok('StartRecord');
  assert.deepEqual(studio.done.map((d) => d[0]), ['scene.show', 'sound.mute', 'sound.volume', 'text.set', 'source.show', 'record.start']);
  assert.ok(Math.abs((studio.done[2][2] as number) - 0.501) < 0.001);
  assert.equal((await run('StopStream')).requestStatus.code, 501);
  assert.equal((await run('SetCurrentProgramScene', { sceneName: 'x' })).requestStatus.code, 600);
  assert.equal((await run('SetCurrentProgramScene', {})).requestStatus.code, 300);
  assert.equal((await run('SaveSourceScreenshot')).requestStatus.code, 204);
  assert.equal((await run('constructor')).requestStatus.code, 204);
  studio.state = null;
  assert.equal((await run('GetSceneList')).requestStatus.code, 207);
  const names = events({ ...STATE, scene: 's2', live: { ...STATE.live, phase: 'live' } }, STATE).map((e: unknown[]) => e[1]);
  assert.deepEqual(names, ['SceneTransitionStarted', 'CurrentProgramSceneChanged', 'SceneTransitionEnded', 'StreamStateChanged']);
});

test('msgpack goes there and back', () => {
  const all = { op: 6, d: { text: 'é😀', n: [-1, 0, 127, 128, 65536, 2 ** 40, 1.5, -40000], yes: true, no: null, long: 'x'.repeat(300) } };
  assert.deepEqual(unpack(pack(all)), all);
});

/** A control tool on the real server. */
async function tool(port: number, password: string, protocol = 'obswebsocket.json') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, protocol);
  ws.binaryType = 'arraybuffer';
  const read = (data: unknown) => (typeof data === 'string' ? JSON.parse(data) : unpack(Buffer.from(data as ArrayBuffer)));
  const waiting: ((m: { op: number; d: Record<string, unknown> }) => void)[] = [];
  const came: { op: number; d: Record<string, unknown> }[] = [];
  ws.onmessage = ({ data }) => { const m = read(data); const w = waiting.shift(); if (w) w(m); else came.push(m); };
  const closed = new Promise<number>((done) => { ws.onclose = (e) => done(e.code); });
  const next = () => (came.length ? Promise.resolve(came.shift()!) : new Promise<{ op: number; d: Record<string, unknown> }>((done) => { waiting.push(done); }));
  const send = (op: number, d: object) => ws.send(protocol.endsWith('msgpack') ? pack({ op, d }) : JSON.stringify({ op, d }));
  const hello = await next();
  const { salt, challenge } = hello.d.authentication as { salt: string; challenge: string };
  send(1, { rpcVersion: 1, authentication: answerFor(password, salt, challenge) });
  return { ws, next, send, closed };
}

for (const protocol of ['obswebsocket.json', 'obswebsocket.msgpack']) test(`the server: password, request, event (${protocol})`, async () => {
  const studio = studioOf(STATE);
  const remote = await createRemote({ studio, port: 0, password: 'right-one' });
  try {
    const { ws, next, send, closed } = await tool(remote.port, 'right-one', protocol);
    assert.equal((await next()).op, 2);
    assert.equal(remote.count(), 1);
    send(6, { requestType: 'GetCurrentProgramScene', requestId: 'q' });
    const answer = await next();
    assert.equal(answer.op, 7);
    assert.equal((answer.d.responseData as { sceneName: string }).sceneName, 'Live');
    studio.set({ ...STATE, inputs: STATE.inputs.map((i) => ({ ...i, muted: i.sound })) });
    const event = await next();
    assert.equal(event.op, 5);
    assert.equal(event.d.eventType, 'InputMuteStateChanged');
    ws.close();
    await closed;
  } finally { remote.close(); }
});

test('a wrong password gets nothing, and after five everybody waits', async () => {
  const remote = await createRemote({ studio: studioOf(STATE), port: 0, password: 'right-one' });
  try {
    for (let i = 0; i < 5; i++) assert.equal(await (await tool(remote.port, 'wrong')).closed, 4009);
    const ws = new WebSocket(`ws://127.0.0.1:${remote.port}`, 'obswebsocket.json');
    assert.equal(await new Promise((done) => { ws.onclose = (e) => done(e.code); }), 4009);
    assert.equal(remote.count(), 0);
  } finally { remote.close(); }
});
