// The plugin store in the app: what the button of a plugin does, what is believed of a store, and which plugins a workspace offers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fits, newer, shortAddress, sizeText, stepOf, updateFor } from '../src/features/store/catalog.ts';
import { allEffects, allMoves } from '../src/model/effects.ts';
import { plugLooks } from '../src/model/lut.ts';
import { isOffered, offered, plug, plugged, setPlace, setPlaces, type PluginEffect, type PluginLook, type PluginMove, type PluginPage } from '../src/model/plugins.ts';

const need = createRequire(import.meta.url);
const { NORMAL, readAddress, cleanPlugin, storeClient } = need('../electron/store-client.cjs');
const { placesOf } = need('../electron/plugin-check.cjs');

/* ---------- The rules of the screen ---------- */

test('versions are compared as numbers, not as text', () => {
  assert.equal(newer('1.10.0', '1.9.0'), true);
  assert.equal(newer('2.0.0', '1.99.99'), true);
  assert.equal(newer('1.0.0', '1.0.0'), false);
  assert.equal(newer('1.0.0', '1.0.1'), false);
  assert.equal(newer('1.0.0', ''), true); // a broken plugin of a folder has no version
});

test('the button of a plugin of the store says what can be done with it', () => {
  const have = (version: string, more = {}) => [{ id: 'a.b', version, locked: false, linked: false, ...more }];
  const s = { id: 'a.b', version: '1.2.0', api: 1 };
  assert.equal(stepOf(s, []), 'install');
  assert.equal(stepOf(s, have('1.1.0')), 'update');
  assert.equal(stepOf(s, have('1.2.0')), 'installed');
  assert.equal(stepOf(s, have('2.0.0')), 'installed'); // a newer one from a file is not made older
  assert.equal(stepOf(s, have('1.0.0', { locked: true })), 'essential');
  assert.equal(stepOf(s, have('1.0.0', { linked: true })), 'linked');
  assert.equal(stepOf({ ...s, api: 2 }, []), 'tooNew');
  assert.equal(stepOf({ ...s, api: 2 }, have('1.0.0')), 'tooNew');
  assert.equal(stepOf({ ...s, api: 2 }, have('1.2.0')), 'installed');
  assert.equal(stepOf(s, [{ id: 'other.one', version: '0.1.0', locked: false, linked: false }]), 'install');
});

test('an update is found only for a plugin that the store may replace', () => {
  const store = [{ id: 'a.b', version: '1.2.0', api: 1 }, { id: 'c.d', version: '3.0.0', api: 1 }];
  assert.equal(updateFor({ id: 'a.b', version: '1.0.0', locked: false, linked: false }, store)?.version, '1.2.0');
  assert.equal(updateFor({ id: 'a.b', version: '1.2.0', locked: false, linked: false }, store), undefined);
  assert.equal(updateFor({ id: 'c.d', version: '1.0.0', locked: true, linked: false }, store), undefined);
  assert.equal(updateFor({ id: 'c.d', version: '1.0.0', locked: false, linked: true }, store), undefined);
  assert.equal(updateFor({ id: 'not.there', version: '1.0.0', locked: false, linked: false }, store), undefined);
});

test('sizes, addresses and the search of the installed plugins are written for people', () => {
  assert.deepEqual([0, 415, 999, 1000, 51040, 999499, 999500, 1_500_000, 299_900_000].map(sizeText), ['0 B', '415 B', '999 B', '1 KB', '51 KB', '999 KB', '1.0 MB', '1.5 MB', '299.9 MB']);
  assert.equal(shortAddress('https://store.example.com/'), 'store.example.com');
  assert.equal(shortAddress('http://127.0.0.1:4610'), '127.0.0.1:4610');
  const p = { name: 'Look pack', about: 'Four looks for the colors', by: 'OneClick', can: ['record', 'edit'] as ('record' | 'edit')[] };
  const deck = { name: 'Scene deck', about: 'Large buttons', by: '', can: ['record'] as ('record' | 'edit')[] };
  assert.equal(fits(p, '', 'all'), true);
  assert.equal(fits(p, '  COLORS ', 'edit'), true);
  assert.equal(fits(p, 'oneclick', 'record'), true);
  assert.equal(fits(p, 'deck', 'all'), false);
  assert.equal(fits(deck, '', 'edit'), false);
  assert.equal(fits(deck, 'buttons', 'record'), true);
});

/* ---------- What is believed of a store ---------- */

test('the address of a store must be https, but for a store on this computer', () => {
  assert.equal(NORMAL, 'http://127.0.0.1:4610');
  assert.deepEqual(readAddress(' https://store.example.com/ '), { value: 'https://store.example.com' });
  assert.deepEqual(readAddress('https://example.com/oneclick/store//'), { value: 'https://example.com/oneclick/store' });
  assert.deepEqual(readAddress('http://127.0.0.1:4610'), { value: 'http://127.0.0.1:4610' });
  assert.deepEqual(readAddress('http://localhost:8080/'), { value: 'http://localhost:8080' });
  for (const bad of ['http://store.example.com', 'http://192.168.1.20:4610', 'ftp://store.example.com', 'file:///C:/store', 'store.example.com', '', undefined, 'https://user:word@store.example.com', 'https://store.example.com/?key=1', 'https://store.example.com/#x', 'javascript:alert(1)']) {
    assert.ok(readAddress(bad).error, `${bad} is refused`);
  }
});

const sumOf = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const listed = (more = {}) => ({
  id: 'oneclick.look-pack', name: 'Look pack', by: 'OneClick', about: 'Four looks', version: '1.0.0', api: 1, places: ['record', 'edit'], full: false,
  count: { effects: 0, moves: 0, looks: 4, sounds: 0, sources: 0, panels: 0, platforms: 0 }, size: 100, sha256: 'a'.repeat(64), downloads: 3, listed: true, updatedAt: '2026-12-30T10:00:00.000Z', ...more,
});

test('only the known fields of a plugin of the store are kept, and a strange one is left out', () => {
  const clean = cleanPlugin({ ...listed(), script: '<img onerror=alert(1)>', count: { looks: 4, effects: 'many', other: 9 }, places: ['edit', 'phone', 'record'] });
  const { listed: _notKept, ...known } = listed();
  assert.deepEqual(clean, { ...known, count: { effects: 0, moves: 0, looks: 4, sounds: 0, sources: 0, panels: 0, platforms: 0 } });
  assert.equal('script' in clean, false);
  assert.equal('listed' in clean, false);
  assert.equal(cleanPlugin(listed({ name: 'x'.repeat(500) })).name.length, 60);
  assert.equal(cleanPlugin(listed({ about: 'y'.repeat(5000) })).about.length, 300);
  assert.equal(cleanPlugin(listed({ full: 'yes' })).full, false);
  assert.equal(cleanPlugin(listed({ size: -5 })).size, 0);
  for (const bad of [null, 'text', listed({ id: '../../evil' }), listed({ id: 'NoDot' }), listed({ version: '1.0' }), listed({ sha256: 'short' }), listed({ name: '   ' }), listed({ places: [] }), listed({ places: 'record' })]) assert.equal(cleanPlugin(bad), null);
});

/** A store that answers from a list of addresses. It remembers what was asked. */
function fakeStore(answers: Record<string, () => Response>) {
  const asked: string[] = [];
  const client = storeClient(async (url: string) => {
    asked.push(url.replace('https://store.test', ''));
    const answer = answers[url.replace('https://store.test', '').split('?')[0]];
    if (!answer) throw new TypeError('fetch failed');
    return answer();
  });
  return { asked, client };
}
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('the list is asked with safe values, and its plugins are checked', async () => {
  const { asked, client } = fakeStore({ '/v1/plugins': json({ items: [listed(), listed({ id: 'Bad Id' }), listed({ id: 'oneclick.own-server', places: ['record'] })], total: 7, page: 1, limit: 24 }) });
  const got = await client.list('https://store.test', { search: '  look & feel  ', place: 'edit', ids: ['a.b', 'NOT AN ID', 'c.d'], page: 2.4, limit: 500, other: 'x' });
  assert.equal(asked[0], '/v1/plugins?search=look+%26+feel&place=edit&ids=a.b%2Cc.d&page=2&limit=50');
  assert.deepEqual(got.value.items.map((p: { id: string }) => p.id), ['oneclick.look-pack', 'oneclick.own-server']);
  assert.equal(got.value.total, 7);
  await client.list('https://store.test', { place: 'phone', page: -3, limit: 0, search: 5 });
  assert.equal(asked[1], '/v1/plugins?page=1&limit=24');
});

test('a store that does not answer, or answers something else, gives a text for people', async () => {
  const gone = await fakeStore({}).client.list('https://store.test', {});
  assert.match(gone.error, /does not answer/);
  const page = await fakeStore({ '/v1/plugins': () => new Response('<html>Welcome to nginx</html>') }).client.list('https://store.test', {});
  assert.match(page.error, /cannot be read/);
  const other = await fakeStore({ '/v1/plugins': json({ hello: 'world' }) }).client.list('https://store.test', {});
  assert.match(other.error, /cannot be read/);
  const said = await fakeStore({ '/v1/plugins': json({ error: 'Too many requests. Wait a minute', code: 'too_many' }, 429) }).client.list('https://store.test', {});
  assert.equal(said.error, 'The plugin store says: Too many requests. Wait a minute');
  const broken = await fakeStore({ '/v1/plugins': () => new Response('oops', { status: 502 }) }).client.list('https://store.test', {});
  assert.match(broken.error, /error 502/);
});

test('a file is taken only with the size and the sum that the store listed', async () => {
  const bytes = Buffer.from('the bytes of a plugin '.repeat(40));
  const detail = (more = {}) => json({ ...listed(), versions: [{ version: '1.0.0', api: 1, size: bytes.length, sha256: sumOf(bytes), notes: '', publishedAt: '', ...more }] });
  const file = (body: Buffer) => () => new Response(new Uint8Array(body), { headers: { 'content-type': 'application/zip' } });
  const take = (answers: Record<string, () => Response>, id = 'oneclick.look-pack', version = '1.0.0') => fakeStore(answers).client.file('https://store.test', id, version);
  const at = '/v1/plugins/oneclick.look-pack';

  const good = await take({ [at]: detail(), [`${at}/versions/1.0.0/file`]: file(bytes) });
  assert.ok(good.value.equals(bytes));

  const changed = await take({ [at]: detail(), [`${at}/versions/1.0.0/file`]: file(Buffer.from(bytes.toString().replace('plugin', 'PLUGIN'))) });
  assert.match(changed.error, /not the one that the store listed/);
  const longer = await take({ [at]: detail(), [`${at}/versions/1.0.0/file`]: file(Buffer.concat([bytes, bytes])) });
  assert.match(longer.error, /not the one that the store listed/);
  const shorter = await take({ [at]: detail(), [`${at}/versions/1.0.0/file`]: file(bytes.subarray(0, 50)) });
  assert.match(shorter.error, /not the one that the store listed/);

  assert.match((await take({ [at]: detail(), [`${at}/versions/1.0.0/file`]: json({ error: 'gone', code: 'not_found' }, 404) })).error, /not in the store any more/);
  assert.match((await take({ [at]: detail() }, 'oneclick.look-pack', '2.0.0')).error, /Version 2\.0\.0 is not in the store/);
  assert.match((await take({ [at]: detail({ size: 400e6 }) })).error, /too large/);
  assert.match((await take({ [at]: detail({ sha256: 'nothing' }) })).error, /not in the store/);
  assert.match((await take({ [at]: json({ error: 'x', code: 'not_found' }, 404) })).error, /not in the store any more/);

  // An id that is not one never becomes a part of an address.
  for (const [id, version] of [['../../admin', '1.0.0'], ['oneclick.look-pack', 'latest'], ['oneclick.look-pack', '1.0.0/../..'], [undefined, undefined]] as [string, string][]) {
    const { asked, client } = fakeStore({});
    assert.match((await client.file('https://store.test', id, version)).error, /not a plugin of the store/);
    assert.deepEqual(asked, []);
  }
});

test('where a plugin can work comes from what it has', () => {
  const none = { effects: [], moves: [], looks: [], sounds: [], sources: [], panels: [], platforms: [], main: null };
  assert.deepEqual(placesOf({ ...none, effects: [{}] }), ['record', 'edit']);
  assert.deepEqual(placesOf({ ...none, sounds: [{}], sources: [{}] }), ['record', 'edit']);
  assert.deepEqual(placesOf({ ...none, panels: [{}], platforms: [{}] }), ['record']);
  assert.deepEqual(placesOf({ ...none, main: 'main.cjs' }), ['record']);
});

/* ---------- Which plugins a workspace offers ---------- */

test('a workspace offers the plugins that are installed for it, and every clip still finds its plugin', () => {
  const added = (plugin: string, id: string) => ({ id: `${plugin}/${id}`, name: `${id} of ${plugin}`, plugin, pluginName: plugin, stamp: 1 });
  const effect = (plugin: string): PluginEffect => ({ ...added(plugin, 'fx'), group: 'Test', amount: 50, code: '' } as PluginEffect);
  const move = (plugin: string): PluginMove => ({ ...added(plugin, 'move'), code: '' });
  const look = (plugin: string): PluginLook => ({ ...added(plugin, 'look'), lut: { size: 2, data: new Float32Array(24) } as PluginLook['lut'], kind: 'creative' });
  const page = (plugin: string): PluginPage => ({ ...added(plugin, 'page'), url: `plugin://${plugin}/page.html` });
  for (const id of ['only.edit', 'only.record', 'in.both']) plug(id, { effects: [effect(id)], moves: [move(id)], looks: [look(id)], sources: [page(id)] });
  try {
    setPlaces(new Map([['only.edit', ['edit']], ['only.record', ['record']], ['in.both', ['record', 'edit']]]));
    const mine = (list: { id: string }[]) => list.map((x) => x.id.split('/')[0]).filter((id) => ['only.edit', 'only.record', 'in.both'].includes(id)).sort();

    setPlace('edit');
    assert.deepEqual(mine(offered('effects')), ['in.both', 'only.edit']);
    assert.deepEqual(mine(allEffects()), ['in.both', 'only.edit']);
    assert.deepEqual(mine(allMoves()), ['in.both', 'only.edit']);
    assert.deepEqual(mine(plugLooks()), ['in.both', 'only.edit']);
    assert.equal(isOffered('only.record'), false);
    // The transition that a clip has stays in its list with its own name, also when its plugin is for recording.
    assert.deepEqual(allMoves('only.record/move').at(-1), { id: 'only.record/move', name: 'move of only.record' });
    assert.equal(allMoves('gone.plugin/move').at(-1)!.name, 'Plugin missing: gone.plugin/move');

    setPlace('record');
    assert.deepEqual(mine(offered('effects')), ['in.both', 'only.record']);
    assert.deepEqual(mine(offered('sources')), ['in.both', 'only.record']);
    assert.deepEqual(mine(allEffects()), ['in.both', 'only.record']);

    // Drawing never asks for the workspace: everything that is loaded is found.
    assert.equal(plugged.effects.has('only.edit/fx'), true);
    assert.equal(plugged.looks.has('only.edit/look'), true);

    // A plugin that the list of places does not know is offered everywhere, as in the browser and in tests.
    setPlaces(new Map());
    assert.deepEqual(mine(offered('effects')), ['in.both', 'only.edit', 'only.record']);
  } finally {
    for (const id of ['only.edit', 'only.record', 'in.both']) plug(id);
    setPlaces(new Map());
    setPlace('edit');
  }
});

test('a change of the places tells the screens, and the same places do not', () => {
  let told = 0;
  const places = () => new Map<string, ('record' | 'edit')[]>([['a.b', ['edit']]]);
  setPlaces(places());
  // onPlugins is used by the screens; the version number is what they compare.
  return import('../src/model/plugins.ts').then(({ onPlugins }) => {
    const stop = onPlugins(() => { told++; });
    setPlaces(places());
    assert.equal(told, 0);
    setPlaces(new Map([['a.b', ['record', 'edit']]]));
    assert.equal(told, 1);
    setPlaces(new Map());
    assert.equal(told, 2);
    stop();
  });
});
