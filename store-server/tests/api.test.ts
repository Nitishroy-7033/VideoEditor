// The addresses of the store, against a real MongoDB. Each run has a database of its own, which is removed at the end.
// MongoDB is taken from MONGODB_URI, or from this computer.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import { openStore, type Store } from '../src/store.ts';
import { OPENAPI_FILE, openapiText } from '../tools/openapi.ts';
import { zipFiles } from '../tools/zip.ts';

const KEY = 'a-key-for-the-tests-only-0123456789';
const config = { ...readConfig({ STORE_ADMIN_KEY: KEY, MONGODB_URI: process.env.MONGODB_URI }), log: false, rate: 100000, database: `oneclick_store_test_${randomBytes(6).toString('hex')}` };

let store: Store;
let app: Awaited<ReturnType<typeof buildApp>>;
before(async () => { store = await openStore(config.mongoUri, config.database); app = await buildApp(config, store); });
after(async () => { await app.close(); await store.drop(); await store.close(); });

/** A small plugin. `more` changes its plugin.json, `files` adds files. */
function plugin(id: string, version: string, more: object = {}, files: Record<string, string> = {}) {
  const json = { id, name: `Name of ${id.split('.')[1]}`, version, api: 1, by: 'Tester', about: 'For the tests', platforms: [{ id: 'here', name: 'Here', server: 'rtmp://127.0.0.1:1935/live' }], ...more };
  return zipFiles(new Map([['plugin.json', Buffer.from(JSON.stringify(json))], ...Object.entries(files).map(([name, text]): [string, Buffer] => [name, Buffer.from(text)])]));
}
const withLook = (id: string, version: string, more: object = {}) => plugin(id, version, { platforms: [], looks: [{ name: 'Warm', file: 'warm.cube' }], ...more }, { 'warm.cube': 'LUT_3D_SIZE 2' });

/** The request of an upload, as a program would send it. */
async function upload(bytes: Buffer | null, { key = KEY as string | null, notes = '', to = app } = {}) {
  const form = new FormData();
  if (notes) form.set('notes', notes);
  if (bytes) form.set('file', new Blob([new Uint8Array(bytes)]), 'plugin.ocplugin');
  const sent = new Response(form);
  return to.inject({ method: 'POST', url: '/v1/plugins', payload: Buffer.from(await sent.arrayBuffer()), headers: { 'content-type': sent.headers.get('content-type')!, ...(key && { authorization: `Bearer ${key}` }) } });
}
const get = (url: string) => app.inject({ method: 'GET', url });
const admin = { authorization: `Bearer ${KEY}` };

test('the server says that it works and reaches its database', async () => {
  const answer = await get('/v1/health');
  assert.equal(answer.statusCode, 200);
  assert.deepEqual(answer.json(), { ok: true, database: true });
});

test('nothing is put in without the admin key', async () => {
  const good = plugin('test.nokey', '1.0.0');
  for (const key of [null, 'wrong-key-wrong-key-wrong-key', '']) {
    const answer = await upload(good, { key });
    assert.equal(answer.statusCode, 401);
    assert.equal(answer.json().code, 'no_key');
  }
  assert.equal((await app.inject({ method: 'PATCH', url: '/v1/plugins/test.nokey', payload: { listed: false } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'DELETE', url: '/v1/plugins/test.nokey/versions/1.0.0' })).statusCode, 401);
  assert.equal((await get('/v1/plugins/test.nokey')).statusCode, 404);
});

test('a server without an admin key refuses every change', async () => {
  const closed = await buildApp({ ...config, adminKey: '' }, store);
  const answer = await upload(plugin('test.closed', '1.0.0'), { to: closed });
  assert.equal(answer.statusCode, 503);
  assert.equal(answer.json().code, 'admin_off');
  await closed.close();
});

test('a plugin is put in, listed, and its file comes back the same', async () => {
  const bytes = withLook('test.looks', '1.0.0');
  const made = await upload(bytes, { notes: '  The first version  ' });
  assert.equal(made.statusCode, 201, made.body);
  const sum = createHash('sha256').update(bytes).digest('hex');
  const one = made.json();
  assert.deepEqual({ ...one, updatedAt: '' }, {
    id: 'test.looks', name: 'Name of looks', by: 'Tester', about: 'For the tests', version: '1.0.0', api: 1, places: ['record', 'edit'], full: false,
    count: { effects: 0, moves: 0, looks: 1, sounds: 0, sources: 0, panels: 0, platforms: 0 }, size: bytes.length, sha256: sum, downloads: 0, listed: true, updatedAt: '',
  });
  assert.ok(!Number.isNaN(Date.parse(one.updatedAt)));

  const detail = (await get('/v1/plugins/test.looks')).json();
  assert.deepEqual(detail.versions.map((v: { version: string; notes: string }) => [v.version, v.notes]), [['1.0.0', 'The first version']]);

  for (const version of ['1.0.0', 'latest']) {
    const file = await get(`/v1/plugins/test.looks/versions/${version}/file`);
    assert.equal(file.statusCode, 200);
    assert.equal(file.headers['x-sha256'], sum);
    assert.equal(file.headers['content-type'], 'application/zip');
    assert.equal(Number(file.headers['content-length']), bytes.length);
    assert.ok(file.rawPayload.equals(bytes));
  }
  assert.equal((await get('/v1/plugins/test.looks')).json().downloads, 2);
});

test('a version never changes, and the newest version is the highest number', async () => {
  assert.equal((await upload(withLook('test.versions', '1.2.0'))).statusCode, 201);
  const again = await upload(withLook('test.versions', '1.2.0', { about: 'Another text' }));
  assert.equal(again.statusCode, 409);
  assert.equal(again.json().code, 'version_exists');
  assert.equal((await get('/v1/plugins/test.versions')).json().about, 'For the tests');

  // An older line gets a repair after the newer one.
  assert.equal((await upload(withLook('test.versions', '1.1.5', { name: 'Old name' }))).statusCode, 201);
  assert.equal((await upload(withLook('test.versions', '1.10.0', { name: 'New name' }))).statusCode, 201);
  const detail = (await get('/v1/plugins/test.versions')).json();
  assert.equal(detail.version, '1.10.0');
  assert.equal(detail.name, 'New name');
  assert.deepEqual(detail.versions.map((v: { version: string }) => v.version), ['1.10.0', '1.2.0', '1.1.5']);
});

test('two uploads of the same version at once leave one version and one file', async () => {
  const bytes = withLook('test.race', '1.0.0');
  const codes = (await Promise.all([upload(bytes), upload(bytes), upload(bytes)])).map((a) => a.statusCode).sort();
  assert.deepEqual(codes, [201, 409, 409]);
  assert.equal((await get('/v1/plugins/test.race')).json().versions.length, 1);
});

test('a file that is not a good plugin is refused with the reason', async () => {
  const cases: [Buffer | null, number, RegExp][] = [
    [null, 400, /"file"/],
    [Buffer.from('this is not a zip at all'), 422, /broken or is not a plugin/],
    [zipFiles(new Map([['readme.txt', Buffer.from('hello')]])), 422, /no plugin\.json/],
    [plugin('Bad Id', '1.0.0'), 422, /"id" must be like/],
    [plugin('test.badversion', '1.0'), 422, /"version" must be like/],
    [plugin('test.newer', '1.0.0', { api: 2 }), 422, /newer OneClick/],
    [plugin('test.nofile', '1.0.0', { looks: [{ name: 'Gone', file: 'gone.cube' }] }), 422, /is not there/],
    [plugin('test.leaves', '1.0.0', { looks: [{ name: 'Out', file: '../out.cube' }] }), 422, /not a path inside the plugin/],
    [plugin('test.nothing', '1.0.0', { platforms: [] }), 422, /adds nothing/],
  ];
  for (const [bytes, status, text] of cases) {
    const answer = await upload(bytes);
    assert.equal(answer.statusCode, status, answer.body);
    assert.match(answer.json().error, text);
  }
  assert.equal((await upload(withLook('test.notes', '1.0.0'), { notes: 'x'.repeat(2001) })).statusCode, 400);
  assert.equal((await get('/v1/plugins/test.notes')).statusCode, 404);
});

test('a file that is larger than the limit is refused', async () => {
  const small = await buildApp({ ...config, maxBytes: 1000 }, store);
  const answer = await upload(plugin('test.large', '1.0.0', {}, { 'padding.bin': randomBytes(4000).toString('hex') }), { to: small });
  assert.equal(answer.statusCode, 413);
  assert.equal(answer.json().code, 'too_large');
  await small.close();
  assert.equal((await get('/v1/plugins/test.large')).statusCode, 404);
});

test('the list is searched, filtered by place and by ids, and comes in pages', async () => {
  assert.equal((await upload(plugin('find.server', '1.0.0', { name: 'Stream box', about: 'Sends the stream to a (special) place' }))).statusCode, 201);
  assert.equal((await upload(withLook('find.colors', '1.0.0', { name: 'Color things', by: 'Paint Shop' }))).statusCode, 201);
  assert.equal((await upload(plugin('find.program', '1.0.0', { name: 'Deck', platforms: [], main: 'main.cjs' }, { 'main.cjs': '' }))).statusCode, 201);
  const ids = async (query: string) => (await get(`/v1/plugins?${query}`)).json().items.map((p: { id: string }) => p.id).filter((id: string) => id.startsWith('find.')).sort();

  assert.deepEqual(await ids('search=STREAM'), ['find.server']); // any case, a part of a word, name and text
  assert.deepEqual(await ids('search=paint'), ['find.colors']); // the maker
  assert.deepEqual(await ids(`search=${encodeURIComponent('(special)')}`), ['find.server']);
  assert.deepEqual(await ids(`search=${encodeURIComponent('.*')}`), []); // the letters themselves, not a pattern
  assert.deepEqual(await ids('place=edit'), ['find.colors']);
  assert.deepEqual(await ids('place=record'), ['find.colors', 'find.program', 'find.server']);
  assert.deepEqual(await ids('ids=find.program,find.colors,not.there'), ['find.colors', 'find.program']);
  assert.equal((await get('/v1/plugins/find.program')).json().full, true);

  const first = (await get('/v1/plugins?ids=find.server,find.colors,find.program&limit=2')).json();
  const second = (await get('/v1/plugins?ids=find.server,find.colors,find.program&limit=2&page=2')).json();
  assert.equal(first.total, 3);
  assert.deepEqual([first.items.length, second.items.length, second.page, second.limit], [2, 1, 2, 2]);
  assert.equal(new Set([...first.items, ...second.items].map((p: { id: string }) => p.id)).size, 3);
  assert.equal(first.items[0].id, 'find.program'); // the newest first
});

test('a request that is not right gets a clear answer, and text is never a MongoDB operator', async () => {
  for (const query of ['limit=0', 'limit=51', 'page=0', 'place=phone', 'limit=many', `search=${'x'.repeat(61)}`, 'ids=UPPER.case', `ids=${Array.from({ length: 101 }, (_, i) => `a.b${i}`).join(',')}`]) {
    const answer = await get(`/v1/plugins?${query}`);
    assert.equal(answer.statusCode, 400, query);
    assert.equal(answer.json().code, 'bad_request');
  }
  const all = (await get('/v1/plugins?limit=50')).json().total;
  // Fields that are not known are left out. The search stays text.
  assert.equal((await get('/v1/plugins?limit=50&search[$ne]=x&listed=false')).json().total, all);
  assert.equal((await get('/v1/plugins/NOT%20AN%20ID')).statusCode, 400);
  assert.equal((await get('/v1/plugins/find.server/versions/newest/file')).statusCode, 400);
  const lost = await get('/v1/nothing');
  assert.equal(lost.statusCode, 404);
  assert.deepEqual(Object.keys(lost.json()).sort(), ['code', 'error']);
});

test('a plugin that is taken out of the list is not found and not downloaded, and comes back', async () => {
  assert.equal((await upload(withLook('test.hidden', '1.0.0'))).statusCode, 201);
  const hide = await app.inject({ method: 'PATCH', url: '/v1/plugins/test.hidden', headers: admin, payload: { listed: false } });
  assert.equal(hide.statusCode, 200);
  assert.equal(hide.json().listed, false);
  assert.equal((await get('/v1/plugins?ids=test.hidden')).json().total, 0);
  assert.equal((await get('/v1/plugins/test.hidden')).statusCode, 404);
  assert.equal((await get('/v1/plugins/test.hidden/versions/latest/file')).statusCode, 404);
  assert.equal((await app.inject({ method: 'PATCH', url: '/v1/plugins/test.hidden', headers: admin, payload: { listed: 'no' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'PATCH', url: '/v1/plugins/test.hidden', headers: admin, payload: { listed: true } })).statusCode, 200);
  assert.equal((await get('/v1/plugins/test.hidden')).statusCode, 200);
  assert.equal((await app.inject({ method: 'PATCH', url: '/v1/plugins/not.there', headers: admin, payload: { listed: true } })).statusCode, 404);
});

test('a version is removed with its file, and the plugin goes with its last version', async () => {
  assert.equal((await upload(withLook('test.remove', '1.0.0', { name: 'First' }))).statusCode, 201);
  assert.equal((await upload(withLook('test.remove', '2.0.0', { name: 'Second' }))).statusCode, 201);
  const remove = (version: string) => app.inject({ method: 'DELETE', url: `/v1/plugins/test.remove/versions/${version}`, headers: admin });
  assert.equal((await remove('2.0.0')).statusCode, 204);
  const left = (await get('/v1/plugins/test.remove')).json();
  assert.deepEqual([left.version, left.name, left.versions.length], ['1.0.0', 'First', 1]);
  assert.equal((await get('/v1/plugins/test.remove/versions/2.0.0/file')).statusCode, 404);
  assert.equal((await remove('2.0.0')).statusCode, 404);
  assert.equal((await remove('1.0.0')).statusCode, 204);
  assert.equal((await get('/v1/plugins/test.remove')).statusCode, 404);
  // The same version can come again after it was removed.
  assert.equal((await upload(withLook('test.remove', '2.0.0'))).statusCode, 201);
});

test('too many requests of one caller are stopped', async () => {
  const strict = await buildApp({ ...config, rate: 3 }, store);
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await strict.inject({ method: 'GET', url: '/v1/health' })).statusCode);
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
  const last = await strict.inject({ method: 'GET', url: '/v1/health' });
  assert.equal(last.json().code, 'too_many');
  await strict.close();
});

test('Swagger knows every address, and openapi.json of the repository is the newest', async () => {
  const spec = (await get('/openapi.json')).json();
  assert.deepEqual(Object.keys(spec.paths).sort(), ['/v1/health', '/v1/plugins', '/v1/plugins/{id}', '/v1/plugins/{id}/versions/{version}', '/v1/plugins/{id}/versions/{version}/file']);
  assert.deepEqual(Object.keys(spec.paths['/v1/plugins/{id}']).sort(), ['get', 'patch']);
  assert.deepEqual(spec.paths['/v1/plugins'].post.security, [{ adminKey: [] }]);
  assert.equal((await get('/docs')).statusCode < 400, true);
  assert.equal(readFileSync(OPENAPI_FILE, 'utf8').replace(/\r\n/g, '\n'), await openapiText(), 'Run "npm run openapi" and commit openapi.json');
});
