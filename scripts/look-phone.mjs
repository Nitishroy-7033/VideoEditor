// Quick look at the phone as a source of the record view: its audio only, its video only, and both, with screenshots. Run: npm run build, then node scripts/look-phone.mjs
// The phone is played by Chrome.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron, chromium } from 'playwright-core';
import { connect } from '../tests/phone.mjs';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-phone-'));
const app = await _electron.launch({ executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [];
let chrome;
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 1400, height: 1000 }).catch(() => {});
  const shot = (n) => page.screenshot({ path: join(ROOT, 'test-results', `phone-${n}.png`) });
  chrome = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const camera = await (await chrome.newContext({ permissions: ['camera', 'microphone'] })).newPage();
  await camera.goto(`file://${join(ROOT, 'index.html').replaceAll('\\', '/')}`).catch(() => {});
  const goLive = async (url, id, name) => {
    const offer = await camera.evaluate(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      const pc = window.pc = new RTCPeerConnection();
      window.all = [...(window.all ?? []), pc];
      for (const t of stream.getTracks()) pc.addTransceiver(t, { direction: 'sendonly' });
      const ctl = pc.createDataChannel('ctl');
      ctl.onopen = () => ctl.send(JSON.stringify({ state: { camera: { facing: 'back' }, records: false } }));
      await pc.setLocalDescription(await pc.createOffer());
      while (pc.iceGatheringState !== 'complete') await new Promise((r) => setTimeout(r, 50));
      return pc.localDescription.sdp;
    });
    const line = await connect(url);
    const { answer } = await line.ask({ do: 'ask', what: `live:${JSON.stringify({ id, name, offer })}` });
    line.socket.end();
    await camera.evaluate((sdp) => window.pc.setRemoteDescription({ type: 'answer', sdp }), answer.answer);
  };
  await page.getByRole('button', { name: 'Record or go live' }).click();
  const side = page.getByRole('region', { name: 'Sources' });
  const dialog = page.getByRole('dialog', { name: 'Connect phone' });
  const openPage = async () => { await side.getByRole('button', { name: 'Add a source' }).click(); await page.getByRole('radio', { name: 'Kind of source: Phone' }).click(); };
  const row = (name) => side.locator('.srcrow', { hasText: name });

  await openPage();
  await page.waitForTimeout(400);
  await shot('page');
  assert.equal(await page.getByRole('radio', { name: /^Use the phone for/ }).count(), 0, 'the choice is only in the window');
  await page.getByRole('menu').getByRole('button', { name: 'Connect phone' }).click();
  await dialog.getByRole('img', { name: 'Code to get CreatorCam' }).waitFor();
  await shot('get');
  await app.evaluate(({ shell }) => { shell.openExternal = async (u) => { globalThis.opened = u; }; });
  await dialog.getByRole('button', { name: 'Open the download page' }).click();
  await page.waitForTimeout(300);
  assert.match(await app.evaluate(() => globalThis.opened), /CreatorCam/, 'the browser of the computer opens the page');
  await dialog.getByRole('button', { name: 'I have the app' }).click();
  await dialog.getByRole('radio', { name: 'Use the phone for: Audio', exact: true }).click();
  await dialog.getByRole('img', { name: 'Code for the phone' }).waitFor();
  assert.equal(await page.getByRole('menu').count(), 0, 'the menu is closed');
  await shot('code');
  const { url } = await page.evaluate(() => window.desktop.linkOpen(false));
  await goLive(url, 'a', 'Phone A');
  await dialog.waitFor({ state: 'hidden' });
  await row('Phone A').locator('.level').waitFor();
  await page.getByText('Phone A is added, with its audio only').waitFor();
  const props = page.getByRole('region', { name: 'Properties' });
  assert.equal(await props.getByText(/^Comes in as/).count(), 0, 'no picture');
  await shot('audio');

  // The phone comes in after the window was closed.
  await openPage();
  await page.getByRole('menu').getByRole('button', { name: 'Connect phone' }).click();
  await dialog.getByRole('radio', { name: 'Use the phone for: Video', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await goLive(url, 'b', 'Phone B');
  await row('Phone B').waitFor();
  assert.equal(await row('Phone B').locator('.level').count(), 0, 'no sound');
  await props.getByText(/^Comes in as/).waitFor();

  // One that is already live is added with a click.
  await goLive(url, 'c', 'Phone C');
  await page.waitForTimeout(1500);
  assert.equal(await row('Phone C').count(), 0, 'nobody asked for it');
  await openPage();
  await page.getByRole('menu').getByRole('button', { name: 'Connect phone' }).click();
  await dialog.getByRole('radio', { name: 'Use the phone for: Video and audio' }).click();
  await shot('add');
  await dialog.getByRole('button', { name: 'Add Phone C' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await row('Phone C').locator('.level').waitFor();
  await shot('all');
  await page.keyboard.press('Escape');

  const files = () => page.evaluate(() => new Promise((done) => { const o = indexedDB.open('video-editor'); o.onsuccess = () => { const q = o.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { const p = q.result.sort((a, b) => b.changed - a.changed)[0]?.project; o.result.close(); done(p?.items.map((i) => ({ type: i.type, silent: i.volume === 0, source: p.tracks.find((t) => t.id === i.track)?.source })) ?? []); }; }; }));
  const settings = page.getByRole('button', { name: 'Record', exact: true });
  await settings.click();
  await page.waitForTimeout(8000);
  await page.getByRole('button', { name: /^Stop/ }).first().click();
  let items = [];
  for (let i = 0; i < 40 && items.length < 3; i++) { await page.waitForTimeout(500); items = await files(); }
  const of = (n) => items.find((i) => i.source?.name === n);
  assert.equal(of('Phone A')?.type, 'audio');
  assert.equal(of('Phone B')?.type, 'video');
  assert.equal(of('Phone B').source.sound, false);
  assert.equal(of('Phone C')?.type, 'video');
  assert.equal(of('Phone C').source.sound, true);
  assert.deepEqual(errors, []);
  console.log('A phone gives its audio, its video, or both, also in the recording.');
} finally { await chrome?.close(); await app.close(); }
