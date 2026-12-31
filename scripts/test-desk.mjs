// Tests the phone desk of the built desktop app: a phone (Chrome in the size of a phone) comes in over the network card of this computer, and controls a stream to ffmpeg.
// Run: npm run test:desk. It needs ffmpeg, Chrome and a network. The camera and the microphone are the test devices of Chromium.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron, chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-desk-'));
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
mkdirSync(join(own, 'data'));
writeFileSync(join(own, 'data', 'plugins.json'), JSON.stringify({ on: { 'oneclick.output-formats': false } }));
const PORT = 22935 + (process.pid % 500);
const KEY = 'test-key-1';
const file = join(own, 'one.mkv');
const server = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-listen', '1', '-i', `rtmp://127.0.0.1:${PORT}/live/${KEY}`, '-c', 'copy', file], { windowsHide: true, stdio: 'ignore' });
const app = await _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
const listen = (page, who) => { page.setDefaultTimeout(20000); page.on('pageerror', (e) => errors.push(`${who}: ${e}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${who}: ${m.text()}`); }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let page, phone;
const shot = (p, name) => p.screenshot({ path: join(ROOT, 'test-results', `desk-${name}.png`) });
try {
  page = await app.firstWindow();
  listen(page, 'computer');
  await page.getByRole('button', { name: 'Record or go live' }).click();
  await page.getByRole('radio', { name: 'What to do: Go live' }).click();

  // A camera, a microphone, and a second scene.
  const side = page.getByRole('region', { name: 'Sources' });
  await side.getByRole('button', { name: 'Add a source' }).click();
  await page.getByRole('radio', { name: 'Kind of source: Sound' }).click();
  await page.getByRole('menuitem', { name: /^Fake/ }).first().click();
  await page.getByRole('radio', { name: 'Kind of source: Camera' }).click();
  await page.getByRole('menuitem', { name: /fake_device/i }).first().click();
  await page.keyboard.press('Escape');
  const scenes = page.locator('section[aria-label="Scenes"]');
  await scenes.getByRole('option', { selected: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await scenes.getByRole('option', { name: /copy/, selected: true }).waitFor();

  // Settings: off at first, then on, a code, and the question.
  await page.getByRole('button', { name: 'Settings' }).first().click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Phone desk' }).click();
  assert.equal(await settings.getByRole('switch', { name: 'Phone desk' }).getAttribute('aria-checked'), 'false', 'it is off until it is wanted');
  assert.equal(await page.evaluate(() => window.desktop.deskCode()), null);
  await settings.getByRole('switch', { name: 'Phone desk' }).click();
  await settings.getByRole('button', { name: 'Show a code' }).click();
  await settings.getByRole('img', { name: 'Code for the phone' }).waitFor();
  await shot(page, 'settings');
  await settings.getByRole('button', { name: 'Hide the code' }).click();
  const { url } = await page.evaluate(() => window.desktop.deskCode());
  console.log(url.split('#')[0]);
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 16; TECNO LJ7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36' });
  phone = await context.newPage();
  listen(phone, 'phone');
  await phone.goto(url.split('#')[0]);
  await phone.getByRole('heading', { name: 'Connect to OneClick' }).waitFor();
  await shot(phone, 'welcome');
  await phone.goto(url);
  const ask = page.getByRole('dialog', { name: 'Allow this phone?' });
  await ask.getByText('"TECNO LJ7"').waitFor();
  const number = await ask.locator('strong').innerText();
  await phone.getByText(number, { exact: true }).waitFor();
  await shot(page, 'ask');
  await shot(phone, 'asking');
  assert.equal(new URL(phone.url()).hash, '', 'the code is not left in the address');
  await ask.getByRole('button', { name: 'Allow', exact: true }).click();
  await phone.getByText('Connected', { exact: true }).waitFor();
  await settings.getByText(/Connected now/).waitFor();

  // Buttons.
  const mic = phone.getByRole('button', { name: /^Fake/ }).first();
  await mic.tap();
  await phone.getByRole('button', { name: /Fake.*Muted/ }).first().waitFor();
  await mic.tap();
  await phone.getByRole('button', { name: /Muted/ }).waitFor({ state: 'detached' });
  const list = phone.getByRole('region', { name: 'Scenes' });
  assert.equal(await list.getByRole('button').count(), 2);
  await list.getByRole('button').first().tap();
  await list.locator('button[aria-pressed=true]').first().waitFor();
  await scenes.getByRole('option', { selected: true }).first().waitFor();
  await phone.waitForFunction(() => document.querySelector('.deskscenes button')?.getAttribute('aria-pressed') === 'true');
  const camera = phone.getByRole('button', { name: /Shown$/ });
  await camera.tap();
  await phone.getByRole('button', { name: /Hidden$/ }).tap();
  await camera.waitFor();
  const fader = phone.getByRole('slider').first();
  await fader.evaluate((el) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '0.5'); el.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(1200);
  assert.equal(Number(await fader.inputValue()), 0.5, 'the volume came back from the computer');

  // The live picture is really the picture: it moves and is not one color.
  await phone.locator('.deskpicture img').waitFor();
  const look = () => phone.evaluate(async () => { const i = document.querySelector('.deskpicture img'); await i.decode().catch(() => {}); const c = document.createElement('canvas'); [c.width, c.height] = [i.naturalWidth, i.naturalHeight]; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let [low, high] = [255, 0]; for (let n = 0; n < d.length; n += 4) { low = Math.min(low, d[n + 1]); high = Math.max(high, d[n + 1]); } return { w: c.width, h: c.height, range: high - low }; });
  const seen = await look();
  console.log(seen);
  assert.deepEqual([seen.w, seen.h], [640, 360]);
  assert.ok(seen.range > 60, 'the camera is seen');
  await shot(phone, 'upright');

  // Edit on the phone: it shows on the computer. Edit on the computer: it shows on the phone.
  await phone.getByRole('button', { name: 'Edit' }).tap();
  await phone.getByRole('button', { name: 'Remove Mark a moment' }).tap();
  await phone.getByRole('button', { name: 'Add', exact: true }).tap();
  await shot(phone, 'add');
  await phone.getByRole('button', { name: /^Scene: .*copy/ }).tap();
  await settings.locator('.deskgrid__tile', { hasText: /copy.*Scene/ }).first().waitFor();
  const tile = phone.getByRole('group', { name: /^.*copy\. Arrow keys/ });
  const from = await tile.boundingBox();
  await phone.mouse.move(from.x + 20, from.y + 20);
  await phone.mouse.down();
  await phone.mouse.move(from.x - from.width + 14, from.y + 20, { steps: 5 });
  await shot(phone, 'drag');
  await phone.mouse.up();
  await wait(300);
  assert.ok((await tile.boundingBox()).x < from.x - 40, 'it changed places with the part beside it');
  await phone.getByRole('button', { name: 'Done' }).tap();
  await settings.getByRole('radio', { name: 'How the phone is held: On its side' }).click();
  await settings.locator('.deskedit').scrollIntoViewIfNeeded();
  await settings.getByRole('group', { name: /^Live picture/ }).focus();
  await settings.getByRole('group', { name: /^Live picture/ }).press('Delete');
  await shot(page, 'editor');
  await phone.setViewportSize({ width: 844, height: 390 });
  await phone.locator('.deskgrid--l').waitFor();
  assert.equal(await phone.locator('.deskpicture').count(), 0);
  await shot(phone, 'side');
  // Nobody shows the picture now, so none is made.
  await wait(500);
  assert.deepEqual((await page.evaluate(() => window.desktop.deskState())).wants, ['chat']);
  await settings.getByRole('button', { name: 'Close' }).click();

  // Live, by a long press. A short one does nothing.
  const panel = page.getByRole('region', { name: 'Go live' });
  await panel.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('radio', { name: 'Other' }).click();
  const form = page.getByRole('form', { name: 'Add Other' });
  await form.getByLabel('Name').fill('One');
  await form.getByLabel('Address').fill(`rtmp://127.0.0.1:${PORT}/live`);
  await form.getByLabel('Stream key').fill(KEY);
  await form.getByRole('button', { name: 'Save' }).click();
  await form.waitFor({ state: 'detached' });
  const hold = async (name, ms) => { const b = await phone.getByRole('button', { name }).boundingBox(); await phone.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await phone.mouse.down(); await wait(ms); await phone.mouse.up(); };
  await hold(/^Go live/, 300);
  await wait(500);
  assert.equal((await page.evaluate(() => window.desktop.deskState())).view.live.phase, 'off');
  await hold(/^Go live/, 1200);
  await phone.getByRole('button', { name: /^End the stream/ }).waitFor();
  await wait(2000);
  const part = async (name) => { const a = (await page.evaluate(() => window.desktop.deskState())).view.live; const t = Date.now(); await wait(12000); const b = (await page.evaluate(() => window.desktop.deskState())).view.live; return { name, seconds: (Date.now() - t) / 1000, lost: b.left - a.left, fps: b.fps }; };
  const without = await part('no picture on the phone');
  await phone.setViewportSize({ width: 390, height: 780 });
  await phone.locator('.deskpicture img').waitFor();
  const before = await phone.evaluate(() => { window.pictures = 0; new MutationObserver((l) => { window.pictures += l.length; }).observe(document.querySelector('.deskpicture img'), { attributes: true, attributeFilter: ['src'] }); return performance.now(); });
  const withIt = await part('live picture on the phone');
  const rate = await phone.evaluate((t) => (window.pictures / (performance.now() - t)) * 1000, before);
  console.log(without, withIt, { picturesASecond: +rate.toFixed(1) });
  assert.ok(rate > 2.5, 'the picture moves');
  assert.ok(withIt.lost <= without.lost + 3, 'the stream loses no frames because of the picture');
  await shot(phone, 'live');

  // The network of the phone goes away and comes back. Then the computer removes the phone.
  await context.setOffline(true);
  await phone.evaluate(() => 0);
  await context.setOffline(false);
  await phone.reload();
  await phone.getByText('Connected', { exact: true }).waitFor();
  await hold(/^End the stream/, 1200);
  await phone.getByRole('button', { name: /^Go live/ }).waitFor({ timeout: 40000 });
  // A recording: hold to begin, pause, go on, hold to stop.
  await hold(/^Record/, 1200);
  await phone.getByRole('button', { name: /^Stop recording/ }).waitFor();
  await phone.getByRole('button', { name: /^Pause/ }).tap();
  await phone.getByRole('heading', { name: 'Paused' }).waitFor();
  const time = () => phone.locator('.deskpart__time').innerText();
  const stood = await time();
  await wait(1500);
  assert.equal(await time(), stood, 'the time stands still in a pause');
  await phone.getByRole('button', { name: /^Go on/ }).tap();
  await phone.getByRole('heading', { name: 'Recording' }).waitFor();
  await hold(/^Stop recording/, 1200);
  await phone.getByRole('button', { name: /^Record/ }).waitFor();
  await page.evaluate(async () => { const s = await window.desktop.deskState(); window.desktop.deskRemove(s.phones[0].id); });
  await phone.getByText('This phone is not allowed any more').waitFor();
  await page.evaluate(() => window.desktop.deskSwitch(false));
  await assert.rejects(fetch(url.split('#')[0]), 'off means that nothing answers');

  await wait(500);
  const times = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 64e6 }).stdout).packets.map((p) => Number(p.pts_time)).sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const longest = Math.max(...gaps);
  console.log('longest gap at second', (times[gaps.indexOf(longest)] - times[0]).toFixed(1));
  console.log({ seconds: +(times.at(-1) - times[0]).toFixed(1), perSecond: +((times.length - 1) / (times.at(-1) - times[0])).toFixed(2), longestGap: +longest.toFixed(3) });
  assert.deepEqual(errors, []);
  console.log('The phone desk works.');
} catch (e) {
  if (page) await shot(page, 'failed-computer').catch(() => {});
  if (phone) await shot(phone, 'failed-phone').catch(() => {});
  console.error(errors);
  throw e;
} finally {
  await browser.close();
  await app.close().catch(() => {});
  server.kill();
  await wait(500);
  try { rmSync(own, { recursive: true, force: true }); } catch { /* Windows still holds a file */ }
}
