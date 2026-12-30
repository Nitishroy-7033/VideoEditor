// Tests the plugin store from end to end: the real store server (store-server/) with a database of its own in MongoDB,
// and the built desktop app that installs and updates a plugin from it.
// Run: npm run build, then node scripts/test-store.mjs. It needs MongoDB on this computer (MONGODB_URI, or mongodb://127.0.0.1:27017).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SERVER = join(ROOT, 'store-server');
const own = mkdtempSync(join(tmpdir(), 'video-editor-store-'));
mkdirSync(join(ROOT, 'test-results'), { recursive: true });

/* ---------- The store server ---------- */
const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const STORE = `http://127.0.0.1:${port}`;
const MONGO = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const DATABASE = `oneclick_store_test_${randomBytes(4).toString('hex')}`;
// A key for this run only. It goes to the server and to the tools through the environment, and is never written.
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MONGODB_URI: MONGO, MONGODB_DB: DATABASE, STORE_ADMIN_KEY: randomBytes(32).toString('base64url'), STORE_URL: STORE, STORE_LOG: '0' };
const tool = (...args) => { const r = spawnSync(process.execPath, args, { cwd: SERVER, env, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`); return r.stdout; };
const server = spawn(process.execPath, ['src/server.ts'], { cwd: SERVER, env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
let serverSaid = '';
server.stderr.on('data', (d) => { serverSaid += d; });
// A program that was ended by a signal has no exit code, so its end is kept here.
const serverEnd = new Promise((done) => server.once('exit', done));
let serverOver = false;
void serverEnd.then(() => { serverOver = true; });
const get = async (path) => (await fetch(STORE + path)).json();
const change = (path, method, body) => fetch(STORE + path, { method, headers: { authorization: `Bearer ${env.STORE_ADMIN_KEY}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
/** The database of the test is taken away, also when something went wrong. */
const dropDatabase = () => spawnSync(process.execPath, ['--input-type=module', '-e', "import { MongoClient } from 'mongodb'; const c = new MongoClient(process.env.MONGODB_URI); await c.db(process.env.MONGODB_DB).dropDatabase(); await c.close();"], { cwd: SERVER, env, windowsHide: true });

let app;
let page;
const errors = [];
const shot = (name) => page?.screenshot({ path: join(ROOT, 'test-results', `store-${name}.png`) });
try {
  for (let i = 0; ; i++) {
    if (serverOver) throw new Error(`The store server did not start. Is MongoDB running at ${MONGO.replace(/\/\/[^@/]*@/, '//')}?\n${serverSaid}`);
    const health = await get('/v1/health').catch(() => null);
    if (health?.ok && health.database) break;
    if (i > 100) throw new Error('The store server does not answer');
    await new Promise((done) => setTimeout(done, 100));
  }
  console.log(tool('tools/seed.ts').trim());
  const all = await get('/v1/plugins');
  assert.deepEqual(all.items.map((p) => p.id).sort(), ['oneclick.green-screen', 'oneclick.own-server', 'oneclick.scene-deck']);

  /* ---------- The app ---------- */
  app = await _electron.launch({
    executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined, ONECLICK_STORE: STORE },
    args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`],
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const have = async (id) => (await page.evaluate(() => window.desktop.pluginsList())).plugins.find((p) => p.id === id);
  const shop = page.getByRole('dialog', { name: 'Plugin store' });
  const card = (name) => shop.getByRole('tabpanel', { name: 'Available' }).getByRole('article', { name, exact: true });
  const row = (name) => shop.getByRole('tabpanel', { name: 'Installed' }).getByRole('article', { name, exact: true });
  const openShop = async () => { await page.getByRole('button', { name: 'Plugins', exact: true }).click(); await shop.waitFor(); };
  const closeShop = async () => { await shop.getByRole('button', { name: 'Close', exact: true }).first().click(); await shop.waitFor({ state: 'detached' }); };

  // In the video editing workspace the store begins with the plugins that work there.
  await openShop();
  assert.equal(await shop.getByRole('radio', { name: 'Where it works: Video editing' }).isChecked(), true);
  await card('Green screen').waitFor();
  assert.deepEqual((await shop.getByRole('article').evaluateAll((list) => list.map((a) => a.getAttribute('aria-label')))).sort(), ['Green screen']);
  await shop.getByRole('radio', { name: 'Where it works: All' }).click();
  await card('Scene deck').waitFor();
  assert.equal(await shop.getByRole('article').count(), 3);
  assert.match(await card('Scene deck').innerText(), /Full access/);
  assert.equal(await card('Own server').getByLabel('Works in: recording', { exact: true }).count(), 1);
  await shot('available');

  // Green screen for video editing only.
  await card('Green screen').getByRole('button', { name: 'Install', exact: true }).click();
  const ask = page.getByRole('dialog', { name: 'Install Green screen?' });
  await ask.getByRole('switch', { name: 'Use in recording' }).click();
  await ask.getByRole('button', { name: 'Install', exact: true }).click();
  await card('Green screen').getByRole('button', { name: 'Installed' }).waitFor();
  const first = await have('oneclick.green-screen');
  assert.deepEqual([first.version, first.places, first.can, first.on, first.errors], ['1.0.0', ['edit'], ['record', 'edit'], true, []]);
  assert.ok(existsSync(join(own, 'data/plugins/oneclick.green-screen/plugin.json')), 'its files are in the folder of the app');
  assert.equal((await get('/v1/plugins/oneclick.green-screen')).downloads, 1, 'the store counted the download');

  // A plugin that only works while you record has one switch in the question.
  await card('Own server').getByRole('button', { name: 'Install', exact: true }).click();
  const askServer = page.getByRole('dialog', { name: 'Install Own server?' });
  await askServer.getByText('It has nothing for video editing').waitFor();
  assert.equal(await askServer.getByRole('switch').count(), 1);
  await askServer.getByRole('button', { name: 'Install', exact: true }).click();
  await card('Own server').getByRole('button', { name: 'Installed' }).waitFor();
  assert.deepEqual((await have('oneclick.own-server')).places, ['record']);
  await closeShop();

  // A new version comes into the store. The app offers it, and the update keeps where the plugin is used.
  const next = join(own, 'green-screen');
  cpSync(join(ROOT, 'docs/plugins/examples/green-screen'), next, { recursive: true });
  writeFileSync(join(next, 'plugin.json'), readFileSync(join(next, 'plugin.json'), 'utf8').replace('"version": "1.0.0"', '"version": "1.1.0"'));
  console.log(tool('tools/publish.ts', next, '--notes', 'A test of the update').trim());
  await openShop();
  await shop.getByRole('tab', { name: /^Installed · \d+, 1 to update/ }).click();
  await shot('update');
  await row('Green screen').getByRole('button', { name: 'Update to 1.1.0' }).click();
  await ask.waitFor();
  assert.match(await ask.innerText(), /1\.1\.0/);
  assert.deepEqual([await ask.getByRole('switch', { name: 'Use in recording' }).isChecked(), await ask.getByRole('switch', { name: 'Use in video editing' }).isChecked()], [false, true]);
  await ask.getByRole('button', { name: 'Update', exact: true }).click();
  await row('Green screen').getByRole('button', { name: /^Update to/ }).waitFor({ state: 'detached' });
  const second = await have('oneclick.green-screen');
  assert.deepEqual([second.version, second.places], ['1.1.0', ['edit']]);
  assert.match(readFileSync(join(own, 'data/plugins/oneclick.green-screen/plugin.json'), 'utf8'), /"version": "1\.1\.0"/);

  // A plugin that the store hides is not offered any more. The installed one stays.
  assert.equal((await change('/v1/plugins/oneclick.scene-deck', 'PATCH', { listed: false })).status, 200);
  // The store is asked again each time that it opens.
  await closeShop();
  await openShop();
  await shop.getByRole('radio', { name: 'Where it works: All' }).click();
  await card('Own server').waitFor();
  await card('Green screen').waitFor();
  assert.equal(await card('Scene deck').count(), 0);
  assert.equal(await card('Green screen').getByRole('button', { name: 'Installed' }).count(), 1);

  // A store that is gone: the installed plugins are still there.
  server.kill();
  await serverEnd;
  await closeShop();
  await openShop();
  await shop.getByRole('alert').getByText(/does not answer/).waitFor();
  await shop.getByRole('tab', { name: /^Installed/ }).click();
  await row('Green screen').waitFor();
  await shot('gone');

  // The store could not be reached on purpose, and Chromium tells that as a failed request.
  assert.deepEqual(errors.filter((e) => !/Failed to load resource|ERR_CONNECTION_REFUSED/.test(e)), []);
  console.log('The plugin store works with the desktop app');
} catch (e) {
  await shot('failed')?.catch(() => {});
  console.error(errors.slice(0, 8));
  throw e;
} finally {
  await app?.close().catch(() => {});
  if (!serverOver) server.kill();
  await serverEnd;
  dropDatabase();
  try { rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (e) { console.warn(`The test folder stays: ${e.message}`); }
}
