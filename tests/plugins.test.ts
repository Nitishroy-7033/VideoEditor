// Plugins: what a plugin.json may say, the plugins of the app, and what the app makes of them.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { effectCode, moveCode } from '../src/engine/plugged.ts';
import { filesOf, soundCode, soundName, thingsOf } from '../src/features/plugins/things.ts';
import { cleanScenes } from '../src/features/record/scenes.ts';
import { allEffects, allMoves, effectGroups, effectName } from '../src/model/effects.ts';
import { missingName, plug, plugged, trouble, troublesOf } from '../src/model/plugins.ts';

const need = createRequire(import.meta.url);
const { checkPlugin, insidePath } = need('../electron/plugin-check.cjs');

const GOOD = {
  id: 'maker.glow-pack', name: 'Glow pack', version: '1.2.0', api: 1, by: 'Maker', about: 'Soft light', icon: 'icon.svg',
  effects: [{ id: 'softglow', name: 'Soft glow', group: 'Light', shader: 'glow.frag', amount: 50, values: [{ key: 'reach', label: 'Reach', min: 0, max: 100, normal: 40 }, { key: 'x', label: 'Place', min: 0, max: 100, normal: 50 }] }],
  moves: [{ id: 'burn', name: 'Burn', shader: 'burn.frag' }],
  looks: [{ name: 'Warm Film', file: 'looks/warm.cube' }],
  sounds: [{ id: 'crush', name: 'Crush', worklet: 'crush.js', values: [{ key: 'bits', label: 'Bits', min: 1, max: 16, normal: 8 }] }],
  sources: [{ id: 'clock', name: 'Clock', page: 'clock/index.html' }],
  panels: [{ id: 'deck', name: 'Deck', page: 'deck.html' }],
  platforms: [{ id: 'trovo', name: 'Trovo', server: 'rtmp://live.trovo.live/live/', maxMbit: 8, tallest: 1080, help: 'Creator studio, stream key' }],
  main: 'main.cjs',
};
const check = (change: object = {}, has: (f: string) => boolean = () => true) => checkPlugin({ ...GOOD, ...change }, has);

test('a good plugin.json passes, and each thing gets its full name', () => {
  const { plugin, errors } = check();
  assert.deepEqual(errors, []);
  assert.equal(plugin.effects[0].id, 'maker.glow-pack/softglow');
  assert.equal(plugin.looks[0].id, 'maker.glow-pack/warm-film');
  assert.deepEqual(plugin.effects[0].values[1], { key: 'x', label: 'Place', min: 0, max: 100, normal: 0.5, part: true });
  assert.equal(plugin.platforms[0].mbit, 8);
});

test('every mistake is told, and then there is no plugin', () => {
  const said = (change: object, has?: (f: string) => boolean) => { const r = check(change, has); assert.equal(r.plugin, null); return r.errors.join('\n'); };
  assert.match(said({ api: 2 }), /newer OneClick/);
  assert.match(said({ id: 'Glow' }), /"id" must be like/);
  assert.match(said({ version: '1' }), /version/);
  assert.match(said({ effects: [{ id: 'a', name: 'A', shader: '../../secret.frag' }] }), /not a path inside/);
  assert.match(said({ effects: [{ id: 'a', name: 'A', shader: 'a.frag', values: [{ key: 'vec3', min: 0, max: 1, normal: 0 }] }] }), /used by OneClick or by the shader/);
  assert.match(said({}, (f) => f !== 'main.cjs'), /main: the file "main.cjs" is not there/);
  assert.match(said({ platforms: [{ id: 'x', name: 'X', server: 'https://x.example/' }] }), /rtmp:/);
  assert.match(checkPlugin({ id: 'a.b', name: 'A', version: '1.0.0', api: 1 }, () => true).errors[0], /adds nothing/);
  assert.equal(checkPlugin(null, () => true).plugin, null);
});

test('the plugins of the app follow the rules, and three of them begin switched off', () => {
  const home = new URL('../electron/plugins/', import.meta.url);
  const all = readdirSync(home).map((name) => {
    const { plugin, errors } = checkPlugin(JSON.parse(readFileSync(new URL(`${name}/plugin.json`, home), 'utf8')), (f: string) => existsSync(new URL(`${name}/${f}`, home)));
    assert.deepEqual(errors, [], name);
    return plugin as { id: string; off: boolean };
  });
  const ids = (off: boolean) => all.filter((p) => p.off === off).map((p) => p.id).sort();
  // The button "Blur background" of a camera needs the blur, so it is on.
  assert.deepEqual(ids(false), ['oneclick.background-blur', 'oneclick.clock', 'oneclick.countdown', 'oneclick.look-pack', 'oneclick.moving-text', 'oneclick.output-formats']);
  assert.deepEqual(ids(true), ['oneclick.green-screen', 'oneclick.own-server', 'oneclick.scene-deck']);
  assert.equal(new Set(all.map((p) => p.id)).size, all.length);
});

test('a path stays inside the folder', () => {
  assert.equal(insidePath('./a/b.frag'), 'a/b.frag');
  for (const bad of ['../a', 'a/../../b', '/etc/passwd', 'C:/x', 'a\\b', 'a//b', 'a/', 'x.', '', null, 'a\0b']) assert.equal(insidePath(bad), null, String(bad));
});

const CUBE = `LUT_3D_SIZE 2\n${Array.from({ length: 8 }, (_, i) => `${i & 1} ${(i >> 1) & 1} ${i >> 2}`).join('\n')}\n`;
const loaded = (texts: Record<string, string> = {}) => {
  const { main: _main, icon: _icon, off: _off, version: _v, by: _by, about: _about, id, name, ...things } = check().plugin;
  const p = { id, name, stamp: 7, things };
  return { p, ...thingsOf(p, new Map(Object.entries({ 'glow.frag': 'void main() { color = raw(v); }', 'burn.frag': 'x', 'looks/warm.cube': CUBE, 'crush.js': 'registerProcessor("crush", class extends AudioWorkletProcessor {})', ...texts })), (code) => `blob:${code.length}`) };
};

test('what a plugin has comes into the lists, and goes away with it', () => {
  const { p, things, bad } = loaded();
  assert.deepEqual(bad, []);
  assert.deepEqual(filesOf(p), ['glow.frag', 'burn.frag', 'looks/warm.cube', 'crush.js']);
  plug(p.id, things);
  assert.ok(allEffects().some((e) => e.id === 'maker.glow-pack/softglow'));
  assert.ok(effectGroups().includes('Light'));
  assert.ok(allMoves().some((m) => m.id === 'maker.glow-pack/burn'));
  assert.equal(plugged.sources.get('maker.glow-pack/clock')!.url, 'plugin://maker.glow-pack/clock/index.html');
  assert.equal(plugged.looks.get('maker.glow-pack/warm-film')!.lut.id, 'maker.glow-pack/warm-film#7');
  assert.equal(plugged.platforms.get('maker.glow-pack/trovo')!.mbit, 8);
  trouble('maker.glow-pack/softglow', 'line 3');
  assert.equal(troublesOf(p.id).length, 1);
  plug(p.id);
  assert.equal(plugged.effects.size + plugged.moves.size + plugged.looks.size + plugged.sounds.size + plugged.panels.size, 0);
  assert.equal(troublesOf(p.id).length, 0);
  // A project that uses it still says what is missing.
  assert.match(effectName('maker.glow-pack/softglow'), /missing/i);
  assert.match(missingName('maker.glow-pack/softglow'), /maker\.glow-pack/);
});

test('a broken file takes only its own thing away', () => {
  const { things, bad } = loaded({ 'looks/warm.cube': 'no look' });
  assert.equal(bad.length, 1);
  assert.equal(bad[0].id, 'maker.glow-pack/warm-film');
  assert.equal(things.looks!.length, 0);
  assert.equal(things.effects!.length, 1);
});

test('the movement of a missing plugin stays in the scenes', () => {
  const raw = { list: [{ id: 'a', name: 'A', sources: [], extras: [] }], on: 'a', move: { kind: 'maker.glow-pack/burn', ms: 400 } };
  assert.equal(cleanScenes(raw).move.kind, 'maker.glow-pack/burn');
  assert.notEqual(cleanScenes({ ...raw, move: { kind: 'nonsense', ms: 1 } }).move.kind, 'nonsense');
});

test('a shader gets its values, and files of gl-transitions.com work', () => {
  const code = effectCode('void main() { color = raw(v); }', ['reach', 'x']);
  assert.match(code, /uniform float reach;/);
  assert.doesNotMatch(code, /uniform float x;/);
  assert.match(code, /#line 1\nvoid main/);
  const move = moveCode('uniform float strength; // = 3\nuniform vec2 dir /* = vec2(1.0, 0.0) */;\nvec4 transition(vec2 uv) { return mix(getFromColor(uv), getToColor(uv), progress); }');
  assert.match(move, /const float strength = 3\.;/);
  assert.match(move, /const vec2 dir = vec2\(1\.0, 0\.0\);/);
  assert.match(move, /color = transition\(v\)/);
});

/** The audio thread, as far as a sound effect sees it. */
function thread(code: string) {
  const made = new Map<string, new (o?: object) => { process(i: Float32Array[][], o: Float32Array[][], p: object): boolean; port: { hear(d: unknown): void; said: unknown[] } }>();
  class Processor { port = (() => { const list: ((e: { data: unknown }) => void)[] = []; const said: unknown[] = []; return { said, hear: (data: unknown) => list.forEach((f) => f({ data })), addEventListener: (_: string, f: (e: { data: unknown }) => void) => { list.push(f); }, start() {}, postMessage: (m: unknown) => { said.push(m); } }; })(); }
  const world = { registerProcessor: (name: string, own: never) => { made.set(name, own); } };
  new Function('globalThis', 'AudioWorkletProcessor', code)(world, Processor);
  return made;
}
test('a sound effect gets its own name, values and a safe end', () => {
  const values = [{ key: 'gain', min: 0, max: 4, normal: 2 }];
  const made = thread(soundCode('a.b/loud', 3, 'registerProcessor("x", class extends AudioWorkletProcessor { process([i], [o], p) { i.forEach((c, n) => c.forEach((s, k) => { o[n][k] = s * p.gain[0]; })); return false; } }); registerProcessor("second", class {});', values));
  assert.deepEqual([...made.keys()], [soundName('a.b/loud', 3)]);
  const Own = made.get(soundName('a.b/loud', 3))!;
  assert.deepEqual((Own as unknown as { parameterDescriptors: { name: string; defaultValue: number }[] }).parameterDescriptors.map((d) => [d.name, d.defaultValue]), [['amount', 0.6], ['gain', 2]]);
  const node = new Own();
  const out = [[new Float32Array(2)]];
  assert.equal(node.process([[Float32Array.of(0.1, 0.2)]], out, { gain: [2] }), true); // it lives until it is stopped
  assert.deepEqual([...out[0][0]], [...Float32Array.of(0.2, 0.4)]);
  assert.equal(node.process([[]], out, { gain: [2] }), true); // nothing comes in: silence, not an error
  assert.deepEqual([...out[0][0]], [0, 0]);
  node.port.hear('stop');
  assert.equal(node.process([[]], out, {}), false);
});
test('a sound effect that breaks lets the sound through and tells it once', () => {
  const Own = thread(soundCode('a.b/bad', 1, 'registerProcessor("x", class extends AudioWorkletProcessor { process() { throw new Error("oh"); } })', [])).get('a.b/bad#1')!;
  const node = new Own();
  const out = [[new Float32Array(1), new Float32Array(1)]];
  for (let i = 0; i < 3; i++) assert.equal(node.process([[Float32Array.of(0.5)]], out, {}), true);
  assert.deepEqual([out[0][0][0], out[0][1][0]], [0.5, 0.5]);
  assert.equal(node.port.said.length, 1);
});
