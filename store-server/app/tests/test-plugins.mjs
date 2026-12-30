// Tests plugins in the built desktop app: the plugin store with a store on this computer, installing from files and from a folder, where a plugin is used,
// what is told when something is wrong, their panel, source, platform
// and program, an effect on a source in a stream to a server on this computer (ffmpeg), and the remote control. Nothing goes to the internet.
// Run: npm run build, then node scripts/test-plugins.mjs. The camera and the microphone are the test devices of Chromium.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createStore } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-plugins-'));
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
const run = (cmd, args, more) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true, ...more }); if (r.error) throw r.error; return r; };
run('ffmpeg', ['-version']);
/** The address in the plugin "Own server". */
const RTMP = 1935;
await new Promise((ok, bad) => { const s = createServer().once('error', () => bad(new Error(`Port ${RTMP} is in use on this computer. Stop that program first`))).listen(RTMP, '127.0.0.1', () => s.close(ok)); });

/* ---------- The files ---------- */
const EXAMPLES = join(ROOT, 'docs/plugins/examples');
const names = readdirSync(EXAMPLES);
// tar of Windows writes a zip when the name ends with .zip.
const tar = process.platform === 'win32' ? join(process.env.SystemRoot, 'System32/tar.exe') : 'bsdtar';
const pack = (folder, name) => { const zip = join(own, `${name}.zip`); const r = run(tar, ['-a', '-cf', zip, '-C', folder, ...readdirSync(folder)]); assert.equal(r.status, 0, r.stderr); return zip; };
const zips = Object.fromEntries(names.map((n) => [n, pack(join(EXAMPLES, n), n)]));
const ESSENTIALS = join(ROOT, 'electron/essentials');
/** The plugins that are a part of the app, by id and name. */
const essentials = readdirSync(ESSENTIALS).map((n) => JSON.parse(readFileSync(join(ESSENTIALS, n, 'plugin.json'), 'utf8')));
// A plugin with pages and without a program: the clock with another id. The clock itself is a part of the app and cannot be installed.
const pages = join(own, 'pages');
cpSync(join(ESSENTIALS, 'clock'), pages, { recursive: true });
writeFileSync(join(pages, 'plugin.json'), readFileSync(join(pages, 'plugin.json'), 'utf8').replace('oneclick.clock', 'maker.watch').replaceAll('"name": "Clock"', '"name": "Watch"'));
zips.pages = pack(pages, 'pages');
zips.clock = pack(join(ESSENTIALS, 'clock'), 'clock');
// Installed before it became a part of the app: it must not be there twice.
cpSync(join(ESSENTIALS, 'clock'), join(own, 'data/plugins/oneclick.clock'), { recursive: true });
const starter = join(own, 'starter');
cpSync(join(ROOT, 'docs/plugins/starter'), starter, { recursive: true });
// Its program can be made to crash, in the middle of the stream.
writeFileSync(join(starter, 'main.cjs'), `${readFileSync(join(starter, 'main.cjs'), 'utf8').replace('module.exports = (oneclick) => {', "module.exports = (oneclick) => {\n  oneclick.on('message', (m) => { if (m === 'crash') process.abort(); });")}`);
const wrong = join(own, 'wrong');
mkdirSync(wrong);
writeFileSync(join(wrong, 'plugin.json'), JSON.stringify({ id: 'Wrong', name: 'Wrong', version: '1', api: 1, effects: [{ id: 'a', name: 'A', shader: 'no.frag' }] }));

/* ---------- A plugin store on this computer ---------- */
// It answers as store-server/ does (its openapi.json), with two of the examples. `store.asked` remembers the addresses.
const KINDS = ['effects', 'moves', 'looks', 'sounds', 'sources', 'panels', 'platforms'];
const offers = ['green-screen', 'own-server'].map((n) => {
  const m = JSON.parse(readFileSync(join(EXAMPLES, n, 'plugin.json'), 'utf8'));
  const bytes = readFileSync(zips[n]);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const listed = { id: m.id, name: m.name, by: m.by ?? '', about: m.about ?? '', version: m.version, api: m.api, places: m.effects || m.moves || m.looks || m.sounds ? ['record', 'edit'] : ['record'], full: !!m.main, count: Object.fromEntries(KINDS.map((k) => [k, m[k]?.length ?? 0])), size: bytes.length, sha256, downloads: 0, updatedAt: new Date().toISOString() };
  return { bytes, listed, detail: { ...listed, versions: [{ version: m.version, api: m.api, size: bytes.length, sha256, notes: '', publishedAt: listed.updatedAt }] } };
});
const store = { asked: [], broken: false };
const storeServer = createStore((req, res) => {
  const url = new URL(req.url, 'http://store');
  store.asked.push(url.pathname + url.search);
  const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const [, id, , version, last] = /^\/v1\/plugins\/?([^/]*)\/?(versions\/([^/]+)\/(file))?$/.exec(url.pathname) ?? [];
  const one = offers.find((o) => o.listed.id === id);
  if (url.pathname === '/v1/plugins') {
    const [place, words, ids] = [url.searchParams.get('place'), (url.searchParams.get('search') ?? '').toLowerCase(), url.searchParams.get('ids')?.split(',')];
    const items = offers.map((o) => o.listed).filter((p) => (!place || p.places.includes(place)) && (!ids || ids.includes(p.id)) && `${p.name} ${p.about}`.toLowerCase().includes(words));
    json(200, { items, total: items.length, page: 1, limit: 24 });
  } else if (one && last === 'file' && version === one.listed.version) {
    // A store that was changed by somebody gives other bytes than it listed.
    const bytes = store.broken ? Buffer.concat([one.bytes, Buffer.from('x')]) : one.bytes;
    res.writeHead(200, { 'content-type': 'application/zip', 'content-length': bytes.length });
    res.end(bytes);
  } else if (one && !last) json(200, one.detail);
  else json(404, { error: 'It is not in the store', code: 'not_found' });
});
await new Promise((ok) => storeServer.listen(0, '127.0.0.1', ok));
const STORE = `http://127.0.0.1:${storeServer.address().port}`;

const errors = [];
const launch = (...more) => _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined, ONECLICK_STORE: STORE },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...more],
});
let app = await launch();
let server;
let page;
const shot = (name) => page.screenshot({ path: join(ROOT, 'test-results', `plugins-${name}.png`) });
try {
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.getByRole('button', { name: 'Record or go live' }).click();
  const goLive = page.getByRole('radio', { name: 'What to do: Go live' });
  if ((await goLive.getAttribute('aria-checked')) !== 'true') await goLive.click();

  /* ---------- Installing ---------- */
  const settings = (name) => page.locator('dialog, .settings, [role=dialog]').getByRole('button', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first();
  // The plugin store opens from the top bar of the recording workspace. It begins with the plugins for recording.
  const shop = page.getByRole('dialog', { name: 'Plugin store' });
  const openShop = async (tab) => { await page.getByRole('button', { name: 'Plugins', exact: true }).click(); await shop.getByRole('tab', { name: new RegExp(`^${tab}`) }).click(); };
  const closeShop = async () => { await shop.getByRole('button', { name: 'Close', exact: true }).first().click(); await shop.waitFor({ state: 'detached' }); };
  await page.getByRole('button', { name: 'Plugins', exact: true }).click();
  assert.equal(await shop.getByRole('radio', { name: 'Where it works: Recording' }).isChecked(), true);
  await shop.getByRole('article', { name: 'Green screen', exact: true }).getByRole('button', { name: 'Install', exact: true }).waitFor();
  assert.ok(store.asked.some((a) => a.startsWith('/v1/plugins?') && a.includes('place=record')), 'the store was asked for the plugins for recording');
  assert.match(await shop.locator('.store__foot').innerText(), new RegExp(STORE.replace('http://', '')));
  await shot('store');
  await shop.getByRole('tab', { name: /^Installed/ }).click();
  /** The dialog of Windows cannot be used by a test, so it gives this path at once. */
  const pick = async (path, folder) => {
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, path);
    await shop.getByRole('button', { name: 'Add a plugin from your computer' }).click();
    await page.getByRole('menuitem', { name: folder ? /^From a folder/ : 'From a file' }).click();
  };
  // The essentials are there from the start, without a way to remove them or to switch them off.
  const isEssential = (id) => essentials.some((e) => e.id === id);
  for (const { id, name } of essentials) {
    const row = page.getByRole('article', { name, exact: true });
    await row.getByText('Essential', { exact: true }).waitFor();
    assert.equal(await row.count(), 1, `${name} is there once`);
    assert.equal(await row.getByRole('switch').count() + await row.getByRole('button', { name: /^Remove/ }).count(), 0, `${name} has no switch and no remove`);
    for (const refused of await page.evaluate((id) => Promise.all([window.desktop.pluginRemove(id), window.desktop.pluginSwitch(id, false)]), id)) assert.match(refused.error, /part of OneClick/);
  }
  await shot('essentials');
  await pick(wrong, true);
  const bad = page.getByRole('dialog', { name: 'This plugin cannot be used' });
  await bad.waitFor();
  assert.match(await bad.innerText(), /yourname\.glow-pack/);
  assert.match(await bad.innerText(), /no\.frag" is not there/);
  await shot('wrong');
  await bad.getByRole('button', { name: 'Close', exact: true }).last().click();

  await pick(zips.clock);
  await bad.getByText('Clock is already a part of OneClick').waitFor();
  await bad.getByRole('button', { name: 'Close', exact: true }).last().click();

  const install = async (path, title, folder) => {
    await pick(path, folder);
    const ask = page.getByRole('dialog', { name: `Install ${title}?` });
    await ask.waitFor();
    const text = await ask.innerText();
    assert.equal(await ask.locator('.btn--primary').innerText(), 'Do not install', 'the main button is the safe one');
    if (title === 'Scene deck') await shot('ask');
    await ask.getByRole('button', { name: 'Install', exact: true }).click();
    await page.getByRole('article', { name: title, exact: true }).waitFor();
    return text;
  };
  const WARN = /can read your files and use the internet. Install it only if you trust who made it/;
  // "Do not install" leaves nothing.
  await pick(zips['green-screen']);
  await page.getByRole('dialog', { name: 'Install Green screen?' }).getByRole('button', { name: 'Do not install' }).click();
  assert.equal(await page.getByRole('article').count(), essentials.length);
  const told = {};
  for (const [file, title] of [['pages', 'Watch'], ['own-server', 'Own server'], ['scene-deck', 'Scene deck']]) told[file] = await install(zips[file], title);

  // From the store. Bytes that are not the ones that the store listed are not installed.
  const places = async (id) => (await page.evaluate(() => window.desktop.pluginsList())).plugins.find((p) => p.id === id)?.places;
  await shop.getByRole('tab', { name: /^Available/ }).click();
  const offer = shop.getByRole('article', { name: 'Green screen', exact: true });
  store.broken = true;
  await offer.getByRole('button', { name: 'Install', exact: true }).click();
  await bad.getByText(/not the one that the store listed/).waitFor();
  await bad.getByRole('button', { name: 'Close', exact: true }).last().click();
  store.broken = false;
  assert.equal(await places('oneclick.green-screen'), undefined);
  // It is installed for video editing only: the question has a switch for each workspace.
  await offer.getByRole('button', { name: 'Install', exact: true }).click();
  const question = page.getByRole('dialog', { name: 'Install Green screen?' });
  await question.waitFor();
  told['green-screen'] = await question.innerText();
  assert.deepEqual([await question.getByRole('switch', { name: 'Use in recording' }).isChecked(), await question.getByRole('switch', { name: 'Use in video editing' }).isChecked()], [true, true]);
  await question.getByRole('switch', { name: 'Use in recording' }).click();
  await shot('store-question');
  await question.getByRole('button', { name: 'Install', exact: true }).click();
  await offer.getByRole('button', { name: 'Installed' }).waitFor();
  assert.deepEqual(await places('oneclick.green-screen'), ['edit']);
  assert.deepEqual(JSON.parse(readFileSync(join(own, 'data/plugins.json'), 'utf8')).places, { 'oneclick.green-screen': ['edit'] }, 'only a choice that is not everything is kept');
  // The one that came from a file is as new as the store: nothing to update.
  assert.equal(await shop.getByRole('article', { name: 'Own server', exact: true }).getByRole('button', { name: 'Installed' }).count(), 1);
  // A plugin without anything for video editing says so, and has one switch.
  await shop.getByRole('tab', { name: /^Installed/ }).click();
  const deckRow = shop.getByRole('article', { name: 'Scene deck', exact: true });
  await deckRow.getByText('It has nothing for video editing').waitFor();
  assert.equal(await deckRow.getByRole('switch').count(), 1);
  await shot('store-installed');
  told.starter = await install(starter, 'Starter', true);
  for (const full of ['scene-deck', 'starter']) assert.match(told[full], WARN, `${full} has a program`);
  assert.match(told.pages, /cannot read your files/);
  assert.match(told['green-screen'], /cannot read your files or use the internet/);
  const state = async () => (await page.evaluate(() => window.desktop.pluginsList())).plugins.map((p) => [p.id, p.on, p.program, p.errors.length]);
  for (let i = 0; i < 40 && (await state()).some((p) => p[2] === 'starting'); i++) await page.waitForTimeout(100);
  console.table(await state());
  assert.ok((await state()).every((p) => p[1] && !p[3]), 'all of them are on, without errors');
  assert.ok(existsSync(join(own, 'data/plugins/oneclick.green-screen/key.frag')), 'its files are in the folder of the app');

  // The real graphics card compiles the shaders, and tells how long they take.
  for (const name of ['Green screen', 'Background blur', 'Starter']) {
    const row = page.getByRole('article', { name, exact: true });
    await row.getByRole('button', { name: 'Test the speed' }).click();
    await row.locator('.plug__speeds').waitFor();
    console.log(name, (await row.locator('.plug__speeds').innerText()).replace(/\n/g, ' '));
  }
  // A mistake in a file of the folder is seen at once, with its line. So is the repair.
  const frag = join(starter, 'effects/tint.frag');
  const good = readFileSync(frag, 'utf8');
  const row = page.getByRole('article', { name: 'Starter', exact: true });
  writeFileSync(frag, good.replace('vec3 to = c.rgb', 'vec3 to = colour'));
  await page.waitForTimeout(1500);
  await row.getByRole('button', { name: 'Test the speed' }).click();
  await row.getByText(/Tint: .*:3: .*colour/).waitFor();
  await shot('mistake');
  writeFileSync(frag, good);
  await row.getByText(/Tint: .*colour/).waitFor({ state: 'detached' });
  await shot('list');

  await closeShop();

  /* ---------- Remote control ---------- */
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings('Remote control').click();
  await page.getByRole('switch', { name: 'Remote control', exact: true }).click();
  // A port of its own, so a running OBS does not disturb the test.
  const port = 24455 + (process.pid % 500);
  const remote = await page.evaluate((port) => window.desktop.remoteSet({ port }), port);
  await page.getByText(/Waiting for a tool/).waitFor();
  await shot('remote');
  await page.getByRole('button', { name: /^Close/ }).last().click();

  const hash = (t) => createHash('sha256').update(t).digest('base64');
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, 'obswebsocket.json');
  const heard = [];
  const waiting = new Map();
  await new Promise((ok, fail) => {
    socket.onerror = () => fail(new Error('The remote control does not answer'));
    socket.onclose = (e) => fail(new Error(`Closed: ${e.code} ${e.reason}`));
    socket.onmessage = ({ data }) => {
      const { op, d } = JSON.parse(data);
      if (op === 0) socket.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, authentication: hash(hash(remote.password + d.authentication.salt) + d.authentication.challenge) } }));
      else if (op === 2) ok();
      else if (op === 5) heard.push(d.eventType);
      else if (op === 7) waiting.get(d.requestId)?.(d);
    };
  });
  let n = 0;
  const ask = (requestType, requestData = {}) => new Promise((done) => { const requestId = String(n++); waiting.set(requestId, done); socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } })); });

  /* ---------- Sources, effects, panel ---------- */
  const side = page.getByRole('region', { name: 'Sources' });
  const scenes = page.locator('section[aria-label="Scenes"]');
  await side.getByRole('button', { name: 'Add a source' }).click();
  await page.getByRole('radio', { name: 'Kind of source: Sound' }).click();
  await page.getByRole('menuitem', { name: /^Fake/ }).first().click();
  await page.getByRole('radio', { name: 'Kind of source: Camera' }).click();
  await page.getByRole('menuitem', { name: /fake_device/i }).first().click();
  await page.keyboard.press('Escape');
  await page.locator('.recbox video').first().waitFor();
  await scenes.getByRole('option', { selected: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await scenes.getByRole('option', { name: /copy/, selected: true }).waitFor();

  // The second scene: the green of the test camera is made see-through, the microphone is a robot, and the clock lies over it.
  // A new source is chosen by itself; a click on a chosen one would close its settings.
  const camRow = side.getByRole('button', { name: /fake_device/i }).first();
  if ((await camRow.getAttribute('aria-pressed')) !== 'true') await camRow.click();
  const cam = page.getByRole('group', { name: /^Settings of fake_device/ });
  const open = async (box, name) => { const b = box.getByRole('button', { name: new RegExp(`^(Open|Close) ${name}$`) }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); };
  await open(cam, 'Effects');
  // The green screen is installed for video editing: the recording workspace does not offer it, until its switch for recording is on.
  await cam.getByRole('button', { name: 'Add an effect' }).click();
  await page.getByRole('menuitem').first().waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Green screen' }).count(), 0, 'a plugin for video editing is not offered while you record');
  await page.keyboard.press('Escape');
  await openShop('Installed');
  await shop.getByRole('switch', { name: 'Use in recording: Green screen' }).click();
  await page.waitForFunction(async () => (await window.desktop.pluginsList()).plugins.find((p) => p.id === 'oneclick.green-screen').places.length === 2);
  await closeShop();
  const keptPlaces = () => JSON.parse(readFileSync(join(own, 'data/plugins.json'), 'utf8')).places?.['oneclick.green-screen'];
  for (let i = 0; i < 50 && keptPlaces(); i++) await page.waitForTimeout(100); // the file is written a moment after the switch
  assert.equal(keptPlaces(), undefined, 'everywhere is the normal case and is not kept');
  await cam.getByRole('button', { name: 'Add an effect' }).click();
  await page.getByRole('menuitem', { name: 'Green screen' }).click();
  await cam.getByRole('slider', { name: 'How much' }).focus();
  await page.keyboard.press('End');
  await page.locator('.recbox canvas').first().waitFor();
  await side.getByRole('button', { name: /^Fake/ }).first().click();
  const mic = page.getByRole('group', { name: /^Settings of Fake/ });
  await open(mic, 'Sound plugins');
  await mic.getByRole('button', { name: 'Add a sound effect' }).click();
  await page.getByRole('menuitem', { name: 'Robot' }).click();
  await side.getByRole('button', { name: 'Add a source' }).click();
  await page.getByRole('radio', { name: 'Kind of source: Media' }).click();
  await page.getByRole('menuitem', { name: 'Clock', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  const clockSeen = await page.evaluate(() => { const c = [...document.querySelectorAll('.recbox canvas')].at(-1); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let solid = 0; for (let i = 3; i < d.length; i += 4) solid += d[i] > 200; return solid / (d.length / 4); });
  assert.ok(clockSeen > 0.002 && clockSeen < 0.5, `the clock is drawn with a clear background: ${clockSeen}`);
  // The two other pages of the essentials: the text moves, and the countdown runs when its panel starts it.
  const addPage = async (name) => {
    await side.getByRole('button', { name: 'Add a source' }).click();
    await page.getByRole('radio', { name: 'Kind of source: Media' }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);
  };
  const drawn = () => page.evaluate(() => { const c = [...document.querySelectorAll('.recbox canvas')].at(-1); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let sum = 0; let solid = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) { solid++; sum = (sum * 31 + d[i]) % 1000003; } return { solid: solid / (d.length / 4), sum }; });
  for (const name of ['Moving text', 'Countdown']) {
    await addPage(name);
    if (name === 'Countdown') await page.evaluate(() => window.desktop.pluginAsk('oneclick.countdown', 'save', { patch: { until: Date.now() + 60000 } }));
    await page.waitForTimeout(1200);
    const first = await drawn();
    await page.waitForTimeout(1500);
    const second = await drawn();
    assert.ok(first.solid > 0.01 && first.solid < 0.6, `${name} is drawn with a clear background: ${first.solid}`);
    assert.notEqual(first.sum, second.sum, `${name} moves`);
  }
  await shot('scene');

  await page.getByRole('button', { name: 'Layout', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Scene deck' }).click();
  await page.keyboard.press('Escape');
  const deck = page.frameLocator('iframe[title="Scene deck"]');
  await deck.locator('#scenes button').nth(1).waitFor();
  await shot('panel');
  const active = () => scenes.getByRole('option', { selected: true }).innerText();
  const second = await active();
  await deck.locator('#scenes button').first().click();
  await page.waitForFunction((was) => document.querySelector('section[aria-label="Scenes"] [role=option][aria-selected=true]')?.innerText !== was, second);
  // Its program changes the scenes also when the panel is closed.
  await deck.locator('#seconds').fill('2');
  await deck.locator('#seconds').dispatchEvent('change');
  await deck.locator('#turning').check();
  await page.waitForFunction((was) => document.querySelector('section[aria-label="Scenes"] [role=option][aria-selected=true]')?.innerText === was, second, { timeout: 8000 });
  await deck.locator('#turning').uncheck();
  await page.waitForTimeout(2500);

  const list = await ask('GetSceneList');
  assert.equal(list.responseData.scenes.length, 2);
  const [one, two] = [...list.responseData.scenes].sort((a, b) => a.sceneName.length - b.sceneName.length).map((s) => s.sceneName);
  assert.equal((await ask('SetCurrentProgramScene', { sceneName: one })).requestStatus.result, true);
  await page.waitForFunction((name) => document.querySelector('section[aria-label="Scenes"] [role=option][aria-selected=true]')?.innerText.includes(name), one);
  assert.ok(heard.includes('CurrentProgramSceneChanged'));

  /* ---------- Live, on the platform of a plugin ---------- */
  const KEY = 'test-key-1';
  const file = join(own, 'stream.mkv');
  server = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-y', '-listen', '1', '-i', `rtmp://127.0.0.1:${RTMP}/live/${KEY}`, '-c', 'copy', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  const panel = page.getByRole('region', { name: 'Go live' });
  await panel.getByRole('button', { name: 'Add a platform' }).click();
  await page.getByRole('menuitem', { name: 'Server on this computer' }).click();
  const form = page.getByRole('form', { name: 'Add Server on this computer' });
  assert.equal(await form.getByLabel('Address').count(), 0, 'the plugin knows the address');
  await form.getByLabel('Stream key').fill(KEY);
  await form.getByRole('button', { name: 'Save' }).click();
  await form.waitFor({ state: 'detached' });
  assert.equal((await ask('StartStream')).requestStatus.result, true);
  await page.getByRole('group', { name: 'Live stream' }).locator('.recbar__time').waitFor();
  assert.equal((await ask('GetStreamStatus')).responseData.outputActive, true);
  const locked = await page.evaluate(() => window.desktop.pluginSwitch('oneclick.own-server', false));
  assert.ok(locked.error, 'plugins cannot be changed while you are live');
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.desktop.pluginAsk('yourname.starter', 'send', { message: 'crash' }));
  for (let i = 0; i < 40 && !(await state()).some((p) => p[0] === 'yourname.starter' && ['failed', 'ended'].includes(p[2])); i++) await page.waitForTimeout(100);
  assert.ok(['failed', 'ended'].includes((await state()).find((p) => p[0] === 'yourname.starter')[2]), 'the program of the plugin crashed');
  assert.equal((await ask('GetStreamStatus')).responseData.outputActive, true, 'and the stream goes on');
  await page.waitForTimeout(1000);
  await ask('SetCurrentProgramScene', { sceneName: two });
  await page.waitForTimeout(5000);
  await shot('live');
  assert.equal((await ask('StopStream')).requestStatus.result, true);
  await new Promise((done) => { const late = setTimeout(() => server.kill(), 15000); if (server.exitCode !== null) { clearTimeout(late); done(); } else server.once('exit', () => { clearTimeout(late); done(); }); });
  socket.close();

  const last = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).stdout);
  /** The part of the picture that is green, and the brightest value in the corner of the clock. */
  const look = (at) => {
    const raw = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=320:180', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true, maxBuffer: 1e8 }).stdout;
    let green = 0; let white = 0;
    for (let i = 0; i < raw.length; i += 3) { const [r, g, b] = [raw[i], raw[i + 1], raw[i + 2]]; if (g > 90 && g > r * 1.5 && g > b * 1.5) green++; const p = i / 3; if (p % 320 > 200 && p / 320 < 50 && Math.min(r, g, b) > 200) white++; }
    return { green: +(green / 57600).toFixed(3), white };
  };
  const [before, after] = [look(2), look(last - 1.5)];
  console.log({ last, before, after });
  assert.ok(before.green > 0.2, 'the camera is green first');
  assert.ok(after.green < before.green / 5, 'then the green is gone');
  assert.ok(after.white > before.white + 20, 'and the clock is in the stream');
  const loud = (from) => Number(/mean_volume: (-?[\d.]+)/.exec(run('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', '3', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-']).stderr)?.[1]);
  const sound = { plain: loud(1), robot: loud(last - 3.5) };
  console.log(sound);
  assert.ok(sound.plain > -60 && sound.robot > -60 && Math.abs(sound.plain - sound.robot) > 0.5, 'the sound effect is heard');

  // Removing takes the files away, and the folder of a maker stays.
  await page.evaluate(() => window.desktop.pluginRemove('oneclick.green-screen'));
  assert.ok(!existsSync(join(own, 'data/plugins/oneclick.green-screen')));
  await page.evaluate(() => window.desktop.pluginRemove('yourname.starter'));
  assert.ok(existsSync(join(starter, 'plugin.json')));
  // A safe start leaves out the plugins of the user, and keeps the essentials.
  await app.close();
  app = await launch('--no-plugins');
  page = await app.firstWindow();
  await page.getByRole('button', { name: 'Record or go live' }).waitFor();
  const safely = await state();
  console.table(safely);
  assert.ok(safely.length > essentials.length && safely.every(([id, on]) => on === isEssential(id)));
  // The looks of the Look pack are with the others, for everybody.
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('button', { name: 'More of the library' }).click();
  await page.getByRole('menuitem', { name: 'Presets', exact: true }).click();
  await page.getByLabel('Find a preset').fill('Look pack');
  await page.getByRole('button', { name: 'Open Look pack (4)', exact: true }).click();
  await page.getByRole('button', { name: 'Warm film', exact: true }).waitFor();
  await shot('look-pack');
  assert.deepEqual(errors.filter((e) => !/colour|Failed to load resource/.test(e)), []);
  console.log('Plugins work in the desktop app');
} catch (e) {
  await shot('failed').catch(() => {});
  console.error(errors.slice(0, 8));
  throw e;
} finally {
  server?.kill();
  storeServer.close();
  await app.close().catch(() => {});
  // Windows can still hold a file of the app for a moment. That must not hide what went wrong above.
  try { rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (e) { console.warn(`The test folder stays: ${e.message}`); }
}
