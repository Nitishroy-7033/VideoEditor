// Tests plugins in the built desktop app: the plugin manager with the plugins of the app, switching them, where a plugin is used,
// what is told when something is wrong, their panel, source, platform
// and program, an effect on a source in a stream to a server on this computer (ffmpeg), and the remote control. Nothing goes to the internet.
// Run: npm run build, then node scripts/test-plugins.mjs. The camera and the microphone are the test devices of Chromium.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
// The plugins of the app, with two more: the starter, which has one of everything, and one with mistakes.
const PLUGINS = join(own, 'plugins');
cpSync(join(ROOT, 'electron/plugins'), PLUGINS, { recursive: true });
/** The plugins of the app, by id, name and whether they begin switched off. */
const builtIn = readdirSync(PLUGINS).map((n) => JSON.parse(readFileSync(join(PLUGINS, n, 'plugin.json'), 'utf8')));
const starter = join(PLUGINS, 'starter');
cpSync(join(ROOT, 'docs/plugins/starter'), starter, { recursive: true });
// Its program can be made to crash, in the middle of the stream.
writeFileSync(join(starter, 'main.cjs'), `${readFileSync(join(starter, 'main.cjs'), 'utf8').replace('module.exports = (oneclick) => {', "module.exports = (oneclick) => {\n  oneclick.on('message', (m) => { if (m === 'crash') process.abort(); });")}`);
// A mistake in a shader is told with its line, and takes only this effect away.
mkdirSync(join(PLUGINS, 'typo'));
writeFileSync(join(PLUGINS, 'typo/plugin.json'), JSON.stringify({ id: 'maker.typo', name: 'Typo', version: '1.0.0', api: 1, effects: [{ id: 'tint', name: 'Bad tint', shader: 'tint.frag', values: [{ key: 'warm', min: -100, max: 100, normal: 40 }] }] }));
writeFileSync(join(PLUGINS, 'typo/tint.frag'), readFileSync(join(starter, 'effects/tint.frag'), 'utf8').replace('vec3 to = c.rgb', 'vec3 to = colour'));
mkdirSync(join(PLUGINS, 'wrong'));
writeFileSync(join(PLUGINS, 'wrong/plugin.json'), JSON.stringify({ id: 'Wrong', name: 'Wrong', version: '1', api: 1, effects: [{ id: 'a', name: 'A', shader: 'no.frag' }] }));

const errors = [];
const launch = (...more) => _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined, ONECLICK_PLUGINS: PLUGINS },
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

  /* ---------- The plugin manager ---------- */
  const settings = (name) => page.locator('dialog, .settings, [role=dialog]').getByRole('button', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first();
  const manager = page.getByRole('dialog', { name: 'Plugins', exact: true });
  const openManager = async () => { await page.getByRole('button', { name: 'Plugins', exact: true }).click(); await manager.waitFor(); };
  const closeManager = async () => { await manager.getByRole('button', { name: 'Close', exact: true }).click(); await manager.waitFor({ state: 'detached' }); };
  const card = (name) => manager.getByRole('article', { name, exact: true });
  const onSwitch = (name) => card(name).getByRole('switch', { name, exact: true });
  const state = async () => (await page.evaluate(() => window.desktop.pluginsList())).plugins.map((p) => [p.id, p.on, p.program, p.errors.length]);
  const keptFile = () => { try { return JSON.parse(readFileSync(join(own, 'data/plugins.json'), 'utf8')); } catch { return {}; } };
  const until = async (test, what) => { for (let i = 0; i < 100; i++) { if (await test()) return; await page.waitForTimeout(100); } assert.fail(what); };
  await openManager();
  // The first start: most are on, and four begin switched off.
  for (const { name, off } of builtIn) assert.equal(await onSwitch(name).isChecked(), !off, `${name} begins ${off ? 'off' : 'on'}`);
  assert.equal(builtIn.filter((p) => p.off).length, 4);
  assert.equal((await state()).find(([id]) => id === 'oneclick.scene-deck')[2], 'off', 'the program of a plugin that is off does not run');
  await shot('manager');
  // One with mistakes says so, and has no switch.
  assert.match(await card('wrong').innerText(), /yourname\.glow-pack/);
  assert.match(await card('wrong').innerText(), /no\.frag" is not there/);
  assert.equal(await card('wrong').getByRole('switch').count(), 0);
  // Nothing from outside can be put in any more.
  assert.deepEqual(await page.evaluate(() => ['pluginInstall', 'pluginChoose', 'pluginRemove', 'storeList', 'storeOffer'].filter((k) => k in window.desktop)), []);

  for (const { name, off } of builtIn) if (off) { await onSwitch(name).click(); await until(() => onSwitch(name).isChecked(), `${name} is switched on`); }
  await until(async () => (await state()).filter(([, , program]) => program === 'on').length === 2, 'the two programs run');
  console.table(await state());
  assert.ok((await state()).every((p) => p[0] === 'wrong' || (p[1] && !p[3])), 'all of them are on, without errors');
  assert.deepEqual(keptFile().on, { 'oneclick.green-screen': true, 'oneclick.output-formats': true, 'oneclick.own-server': true, 'oneclick.scene-deck': true });
  // One for recording only has no switch for video editing.
  await card('Scene deck').getByText('Works in recording', { exact: true }).waitFor();
  assert.equal(await card('Scene deck').getByRole('switch').count(), 1);
  // The green screen is used for video editing only.
  await card('Green screen').getByRole('switch', { name: 'Use in recording: Green screen' }).click();
  await until(() => keptFile().places?.['oneclick.green-screen']?.join() === 'edit', 'the choice is kept');
  // Every one can be switched off, also one that is on from the start.
  await onSwitch('Clock').click();
  await until(async () => !(await state()).find(([id]) => id === 'oneclick.clock')[1], 'the clock is off');
  await onSwitch('Clock').click();
  await until(async () => (await state()).find(([id]) => id === 'oneclick.clock')[1], 'the clock is on again');

  // The real graphics card compiles the shaders, and tells how long they take.
  for (const name of ['Green screen', 'Background blur', 'Starter']) {
    await card(name).getByRole('button', { name: `Test the speed of ${name}` }).click();
    await card(name).locator('.plug__speeds').waitFor();
    console.log(name, (await card(name).locator('.plug__speeds').innerText()).replace(/\n/g, ' '));
  }
  await card('Typo').getByRole('button', { name: 'Test the speed of Typo' }).click();
  await card('Typo').getByText(/Bad tint: .*:3: .*colour/).waitFor();
  await shot('mistake');
  await closeManager();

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
  // The green screen is used for video editing: the recording workspace does not offer it, until its switch for recording is on.
  await cam.getByRole('button', { name: 'Add an effect' }).click();
  await page.getByRole('menuitem').first().waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Green screen' }).count(), 0, 'a plugin for video editing is not offered while you record');
  await page.keyboard.press('Escape');
  await openManager();
  await card('Green screen').getByRole('switch', { name: 'Use in recording: Green screen' }).click();
  await page.waitForFunction(async () => (await window.desktop.pluginsList()).plugins.find((p) => p.id === 'oneclick.green-screen').places.length === 2);
  await closeManager();
  await until(() => !keptFile().places?.['oneclick.green-screen'], 'everywhere is the normal case and is not kept');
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
  // Two other pages: the text moves, and the countdown runs when its panel starts it.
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
  await panel.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('radio', { name: 'Server on this computer' }).click();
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

  // A choice is still there after the app was closed.
  await page.evaluate(() => window.desktop.pluginSwitch('oneclick.clock', false));
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page.getByRole('button', { name: 'Record or go live' }).waitFor();
  const later = Object.fromEntries((await state()).map(([id, on]) => [id, on]));
  assert.deepEqual([later['oneclick.clock'], later['oneclick.countdown'], later['oneclick.scene-deck']], [false, true, true]);
  // A safe start loads no plugin, and only this once.
  await app.close();
  app = await launch('--no-plugins');
  page = await app.firstWindow();
  await page.getByRole('button', { name: 'Record or go live' }).waitFor();
  const safely = await state();
  console.table(safely);
  assert.ok(safely.length > builtIn.length && safely.every(([, on]) => !on));
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.getByRole('button', { name: 'Record or go live' }).waitFor();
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
  await app.close().catch(() => {});
  // Windows can still hold a file of the app for a moment. That must not hide what went wrong above.
  try { rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (e) { console.warn(`The test folder stays: ${e.message}`); }
}
