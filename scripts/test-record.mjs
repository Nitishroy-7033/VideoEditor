// Tests the record view of the built desktop app: home, sources, record, pause, stop, and the way into the editor.
// Run: npm run test:record. The camera and the microphone are the test devices of Chromium.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-record-'));
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
const errors = [];
const site = createServer((q, a) => a.setHeader('content-type', 'text/html').end(`<title>${q.url === '/second' ? 'Second' : 'My'} page</title><body style="background:teal">Hello`)).listen(0, '127.0.0.1');
// A program of its own that plays a quiet tone. Its sound is recorded alone, with the helper for Windows.
const HELPER = process.platform === 'win32' && existsSync(join(ROOT, 'electron/bin/capture.exe'));
let player;
if (HELPER) {
  const wav = Buffer.alloc(44 + 48000 * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(96000, 40);
  for (let i = 0; i < 48000; i++) wav.writeInt16LE(Math.round(Math.sin((i * 440 * 2 * Math.PI) / 48000) * 600), 44 + i * 2);
  writeFileSync(join(own, 'tone.wav'), wav);
  player = spawn('powershell', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${join(own, 'tone.wav')}').PlayLooping(); Start-Sleep 150`], { windowsHide: true, stdio: 'ignore' });
  await new Promise((done) => setTimeout(done, 3000));
}
const app = await _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const saved = (page) => page.evaluate(() => new Promise((done, bad) => {
  const open = indexedDB.open('video-editor');
  open.onerror = () => bad(open.error);
  open.onsuccess = () => { const all = open.result.transaction('projects').objectStore('projects').getAll(); all.onsuccess = () => { open.result.close(); done(all.result.sort((a, b) => b.changed - a.changed)[0]); }; };
}));
let page;
const shot = (name) => page.screenshot({ path: join(ROOT, 'test-results', `record-${name}.png`) });
try {
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.getByRole('button', { name: 'Record or go live' }).waitFor();
  await shot('home');
  await page.getByRole('button', { name: 'Record or go live' }).click();
  const side = page.getByRole('region', { name: 'Sources' });
  // The list begins empty: every source, also a microphone, is added from the menu.
  await side.getByText('Nothing yet.', { exact: false }).waitFor();
  await shot('empty');
  // Two microphones, the sound of the computer, a camera and two windows at once.
  await side.getByRole('button', { name: 'Add a source' }).click();
  const kind = (name) => page.getByRole('radio', { name: `Kind of source: ${name}` }).click();
  await kind('Sound');
  const mics = page.getByRole('menuitem', { name: /^Fake/ });
  await mics.nth(1).waitFor(); // the first look for devices can take a few seconds
  await mics.nth(0).click();
  await mics.nth(1).click();
  await page.getByRole('menuitem', { name: 'Sound of the computer' }).click();
  await kind('Camera');
  await page.getByRole('menuitem', { name: /fake_device/i }).first().click();
  await kind('Sound');
  if (HELPER) await page.getByRole('menuitem', { name: /PowerShell/ }).click();
  await shot('add-sound');
  await kind('Media');
  await page.getByRole('menuitem', { name: 'Text', exact: true }).click();
  await page.setInputFiles('input[aria-label="File over the recording"]', { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="90" fill="#ff8800"/></svg>') });
  await shot('add-media');
  await kind('Screen');
  await page.getByLabel('Address of the page').fill(`http://127.0.0.1:${site.address().port}`);
  await page.getByLabel('Address of the page').press('Enter');
  await side.getByRole('button', { name: 'My page' }).waitFor();
  // Two windows of the test itself, never the desktop: the helper records what is really there, also in this test.
  await page.getByLabel('Address of the page').fill(`http://127.0.0.1:${site.address().port}/second`);
  await page.getByLabel('Address of the page').press('Enter');
  await side.getByRole('button', { name: 'Second page' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.recbox video').nth(2).waitFor();
  // Scenes: a copy of this one is made and shown, then the first one again.
  const scenes = page.locator('section[aria-label="Scenes"]');
  await scenes.getByRole('option', { selected: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await scenes.getByRole('option', { name: /^Scene copy/, selected: true }).waitFor();
  await scenes.getByRole('option', { name: /^Scene copy/ }).dblclick();
  await scenes.getByLabel('Name of the scene').fill('Tutorial');
  await scenes.getByLabel('Name of the scene').press('Enter');
  await scenes.getByRole('option', { name: /^Tutorial/ }).waitFor();
  await scenes.getByRole('option', { name: /^Scene/ }).click();
  await scenes.getByRole('option', { name: /^Scene/, selected: true }).waitFor();
  await shot('scenes');
  await page.waitForFunction((n) => document.querySelectorAll('.srcrow .level').length >= n, HELPER ? 4 : 3);
  await page.waitForTimeout(1500);
  await shot('ready');
  // The app looks at the computer, and one click uses what fits it. Then one value by hand.
  await page.getByRole('button', { name: 'Recording settings' }).click();
  const set = page.getByRole('dialog', { name: 'Settings' }); // the settings open on the page Recording
  await set.getByRole('button', { name: 'Recording', exact: true }).and(set.locator('[aria-current=true]')).waitFor();
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('video-editor:record') ?? '{}'));
  await set.getByText('Recommended for this computer').or(set.getByText('You use the recommended settings')).waitFor({ timeout: 30000 });
  await shot('settings');
  const all = set.getByRole('button', { name: 'Use all' });
  if (await all.isVisible()) await all.click();
  await set.getByRole('button', { name: 'In use' }).waitFor();
  console.log('recommended:', await settings(), await set.locator('.setrow__text p').first().innerText(), await set.locator('.note').allInnerTexts());
  await set.getByRole('heading', { name: 'Tracks' }).scrollIntoViewIfNeeded();
  await shot('settings-tracks');
  await set.getByRole('combobox', { name: 'Output resolution' }).click();
  await page.locator('[role=listbox] [data-value="720"]').click();
  await set.getByRole('radio', { name: 'Frames a second: 60', exact: true }).click(); // the bundles above have a 60 in their names too
  await shot('settings-picture');
  await set.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(2500); // a camera with another size opens again
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  const bar = page.getByRole('group', { name: 'Recording' });
  await bar.getByRole('button', { name: 'Pause' }).waitFor();
  const begun = Date.now();
  await page.waitForTimeout(4000);
  await bar.getByRole('button', { name: 'Pause' }).click();
  const time = () => bar.locator('.recbar__time').innerText();
  const half = Date.now() - begun;
  const before = await time();
  await shot('paused');
  await page.waitForTimeout(3000);
  assert.equal(await time(), before, 'the clock stands still while it is paused');
  await bar.getByRole('button', { name: 'Resume' }).click();
  const again = Date.now();
  await page.waitForTimeout(4000);
  await shot('running');
  await bar.getByRole('button', { name: 'Stop' }).click();
  const long = (half + Date.now() - again) / 1000; // without the pause of at least 3 seconds
  await page.getByRole('button', { name: 'Edit this recording' }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await shot('done');
  await page.getByRole('button', { name: 'Edit this recording' }).click();
  await page.locator('.dk').waitFor();
  await page.waitForTimeout(1500);
  await shot('editor');
  const p = (await saved(page)).project;
  const rows = p.items.map((i) => ({ type: i.type, name: i.name, at: +i.at.toFixed(3), long: +((i.end - i.start) / i.speed).toFixed(3), scale: i.scale }));
  console.table(rows);
  const count = HELPER ? 9 : 8;
  assert.equal(p.items.length, count, 'every source has its clip');
  assert.equal(new Set(p.items.map((i) => i.track)).size, count, 'each on its own layer');
  const longs = rows.map((r) => r.long);
  for (const l of longs) assert.ok(Math.abs(l - long) < 1.5, `about ${long} seconds without the pause, not ${l}`);
  assert.ok(Math.max(...longs) - Math.min(...longs) < 0.3, `all are equally long: ${longs}`);
  for (const { at } of rows) assert.equal(at, 0, 'all begin at the same moment');
  const seen = await page.evaluate(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width - a.width)[0]; const t = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d'); t.drawImage(c, 0, 0, 8, 8); return Math.max(...[...t.getImageData(0, 0, 8, 8).data].filter((_, i) => i % 4 !== 3)); });
  assert.ok(seen > 60, `the first picture is there, not black: ${seen}`);
  assert.equal(p.markers.length, 1, 'a mark where it was paused');
  const sizes = await page.evaluate(async (ids) => {
    const db = await new Promise((done) => { const open = indexedDB.open('video-editor'); open.onsuccess = () => done(open.result); });
    const files = await Promise.all(ids.map((id) => new Promise((done) => { const r = db.transaction('files').objectStore('files').get(id); r.onsuccess = () => done(r.result); })));
    db.close();
    return Promise.all(files.map((f) => new Promise((done, no) => { const v = document.createElement('video'); v.onloadedmetadata = () => done([v.videoWidth, v.videoHeight]); v.onerror = () => no(new Error('cannot be played')); v.src = URL.createObjectURL(f.blob ?? f); })));
  }, p.items.filter((i) => i.type === 'video').map((i) => i.media));
  console.log('sizes:', sizes);
  for (const [w, h] of sizes) assert.ok(Math.min(w, h) <= 720 && w % 2 === 0 && h % 2 === 0, `the output resolution was used: ${w} x ${h}`);
  if (HELPER) {
    // The tone of the other program is in its own clip, and the helper recorded the screen, not the browser.
    const tone = p.items.find((i) => /PowerShell/.test(i.name));
    const loud = await page.evaluate(async (id) => {
      const db = await new Promise((done) => { const open = indexedDB.open('video-editor'); open.onsuccess = () => done(open.result); });
      const file = await new Promise((done) => { const r = db.transaction('files').objectStore('files').get(id); r.onsuccess = () => done(r.result); });
      db.close();
      const sound = await new AudioContext().decodeAudioData(await (file.blob ?? file).arrayBuffer());
      const data = sound.getChannelData(0);
      return [0.25, 0.5, 0.75].map((part) => { const at = Math.floor(data.length * part); return Math.max(...data.slice(at, at + 4800)); });
    }, tone.media);
    console.log('sound of the program:', loud);
    for (const x of loud) assert.ok(x > 0.001, 'the sound of the program was recorded');
  }
  assert.deepEqual(errors, []);
  console.log('The record view works.');
} catch (e) {
  console.log('errors:', errors);
  if (page) await shot('failed').catch(() => {});
  throw e;
} finally {
  player?.kill();
  await app.close().catch(() => {});
  site.close();
  rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
