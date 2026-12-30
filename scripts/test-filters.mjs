// Tests the filters of the record view in the built desktop app: a voice preset and colors for one scene, seen in the preview,
// in a live stream to a server on this computer (ffmpeg), and in the recording that is kept beside it. Nothing goes to the internet.
// Run: npm run build, then node scripts/test-filters.mjs. The camera and the microphone are the test devices of Chromium.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-filters-'));
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true }); if (r.error) throw r.error; return r; };
run('ffmpeg', ['-version']);
const PORT = 23935 + (process.pid % 500) * 2;
const KEY = 'test-key-1';
const file = join(own, 'stream.mkv');
const server = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-y', '-listen', '1', '-i', `rtmp://127.0.0.1:${PORT}/live/${KEY}`, '-c', 'copy', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
const log = [];
server.stderr.on('data', (d) => log.push(String(d)));
const over = (p) => (p.exitCode !== null ? Promise.resolve() : new Promise((done) => { const late = setTimeout(() => p.kill(), 15000); p.once('exit', () => { clearTimeout(late); done(); }); }));

const errors = [];
const app = await _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
let page;
const shot = (name) => page.screenshot({ path: join(ROOT, 'test-results', `filters-${name}.png`) });
try {
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.getByRole('button', { name: 'Record or go live' }).click();
  const goLive = page.getByRole('radio', { name: 'What to do: Go live' });
  if ((await goLive.getAttribute('aria-checked')) !== 'true') await goLive.click();
  const side = page.getByRole('region', { name: 'Sources' });
  const panel = page.getByRole('region', { name: 'Go live' });
  const bar = page.getByRole('group', { name: 'Live stream' });
  const scenes = page.locator('section[aria-label="Scenes"]');
  await side.getByRole('button', { name: 'Add a source' }).click();
  await page.getByRole('radio', { name: 'Kind of source: Sound' }).click();
  await page.getByRole('menuitem', { name: /^Fake/ }).first().click();
  await page.getByRole('radio', { name: 'Kind of source: Camera' }).click();
  await page.getByRole('menuitem', { name: /fake_device/i }).first().click();
  await page.keyboard.press('Escape');
  const camera = page.locator('.recbox video').first();
  await camera.waitFor();

  await panel.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('radio', { name: 'Other' }).click();
  const form = page.getByRole('form', { name: 'Add Other' });
  await form.getByLabel('Name').fill('Here');
  await form.getByLabel('Address').fill(`rtmp://127.0.0.1:${PORT}/live`);
  await form.getByLabel('Stream key').fill(KEY);
  await form.getByRole('button', { name: 'Save' }).click();
  await form.waitFor({ state: 'detached' });

  // A second scene: the same sources, with filters. The first one stays without.
  await scenes.getByRole('option', { selected: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await scenes.getByRole('option', { name: /copy/, selected: true }).waitFor();
  const settings = (name) => page.getByRole('group', { name: new RegExp(`^Settings of ${name}`) });
  const pick = async (box, label, option) => { await box.getByRole('combobox', { name: label }).click(); await page.getByRole('listbox', { name: label }).getByRole('option', { name: option }).click(); };

  // A source that was just added is chosen already, and a click would close its settings.
  const cam = settings('fake_device');
  if (!(await cam.count())) await side.getByRole('button', { name: /fake_device/i }).first().click();
  await cam.getByText('Colors', { exact: true }).waitFor();
  assert.equal(await cam.getByText('Voice', { exact: true }).count(), 0, 'a camera without its sound has no voice');
  await pick(cam, 'Look', 'Black and white');
  await cam.getByRole('slider', { name: 'Warmth' }).focus();
  await page.keyboard.press('End');
  assert.match(await camera.getAttribute('style'), /grayscale\(1\)/, 'the preview shows the look');
  assert.equal(await page.locator('.recbox__tint').count(), 1, 'and the warmth');
  await shot('camera');

  await side.getByRole('button', { name: /^Fake/ }).first().click();
  const mic = settings('Fake');
  assert.equal(await mic.getByText('Colors', { exact: true }).count(), 0, 'a microphone has no colors');
  await pick(mic, 'Voice preset', 'Radio');
  for (const name of ['Noise removal', 'Low cut', 'Even level', 'Clear voice']) assert.equal(await mic.getByRole('switch', { name }).getAttribute('aria-checked'), 'true', `${name} is on with Radio`);
  await mic.getByRole('switch', { name: 'Low cut' }).click();
  assert.equal(await mic.getByRole('switch', { name: 'Low cut' }).getAttribute('aria-checked'), 'false', 'a switch changes alone');
  await shot('mic');

  // The first scene keeps its plain picture.
  await scenes.getByRole('option').first().click();
  await page.waitForTimeout(500);
  assert.doesNotMatch((await camera.getAttribute('style')) ?? '', /grayscale/, 'filters belong to their scene');
  assert.equal(await page.locator('.recbox__tint').count(), 0);

  // Live with a recording: plain at first, then the scene with filters.
  await bar.getByRole('button', { name: 'Go live' }).click();
  await page.getByRole('menuitem', { name: 'Yes, record it too' }).click();
  await bar.locator('.recbar__time').waitFor();
  await page.waitForTimeout(5000);
  await scenes.getByRole('option', { name: /copy/ }).click();
  const changed = Date.now();
  await page.waitForTimeout(5000);
  await shot('live');
  const since = (Date.now() - changed) / 1000;
  await bar.getByRole('button', { name: 'End the stream' }).click();
  await page.getByRole('menuitem', { name: 'End it now' }).click();
  await page.getByRole('button', { name: 'Edit this recording' }).waitFor({ timeout: 40000 });
  await over(server);

  // The stream: colors at first, grey after the change. Sound all the time.
  assert.equal(run('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-']).stderr.trim(), '', 'the stream plays without an error');
  const last = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).stdout);
  const m3 = (a) => (a[0] + a[1] + a[2]) / 3;
  const colors = (at) => {
    const raw = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=64:36', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true }).stdout;
    // color: the largest gap between the channels of one point, apart from the same warm shift that every point has.
    const n = raw.length / 3, all = [0, 0, 0];
    for (let i = 0; i < raw.length; i++) all[i % 3] += raw[i] / n;
    let most = 0;
    for (let i = 0; i < raw.length; i += 3) { const l = (raw[i] + raw[i + 1] + raw[i + 2]) / 3 || 1, m = (all[0] + all[1] + all[2]) / 3 || 1; most = Math.max(most, ...[0, 1, 2].map((c) => Math.abs(raw[i + c] / l - all[c] / m) * 100)); }
    return { color: Math.round(most), light: Math.round(m3(all)), warm: Math.round(all[0] - all[2]) };
  };
  const [before, after] = [colors(2), colors(last - Math.min(2, since / 2))];
  const loud = (from, seconds) => Number(/mean_volume: (-?[\d.]+|-inf)/.exec(run('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', String(seconds), '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-']).stderr)?.[1] ?? -99);
  const heard = { plain: loud(1, 3), radio: loud(last - 3.5, 3) };
  console.log({ last, before, after, heard });
  assert.ok(before.color > 60 && before.light > 20, 'the camera is seen in color first');
  assert.ok(after.color < 25 && after.light > 20 && after.warm > 10, 'then in black and white, and warm');
  assert.ok(heard.plain > -60 && heard.radio > -60, 'the microphone is heard with and without its filter');
  assert.ok(Math.abs(heard.plain - heard.radio) > 0.5, 'the voice filter changes the sound');

  // The recording: each source is cut where the scene changed, and the part of the second scene has its filters.
  await page.waitForTimeout(1500);
  const p = await page.evaluate(() => new Promise((done, bad) => { const open = indexedDB.open('video-editor'); open.onerror = () => bad(open.error); open.onsuccess = () => { const all = open.result.transaction('projects').objectStore('projects').getAll(); all.onsuccess = () => { open.result.close(); done(all.result.sort((a, b) => b.changed - a.changed)[0].project); }; }; }));
  const parts = p.items.map((i) => { const t = p.tracks.find((x) => x.id === i.track); return { type: i.type, track: t.name, at: +i.at.toFixed(2), filter: i.filter, temperature: i.adjust?.temperature, denoise: i.denoise, wind: i.fx?.wind, press: i.fx?.press, eq: i.eq && `${i.eq.low}/${i.eq.mid}/${i.eq.high}` }; }).filter((i) => i.track !== 'Live stream');
  console.table(parts);
  const video = parts.filter((i) => i.type === 'video').sort((a, b) => a.at - b.at);
  const audio = parts.filter((i) => i.type === 'audio').sort((a, b) => a.at - b.at);
  assert.equal(video.length, 2, 'the camera is cut where the scene changed');
  assert.ok(video[0].filter === 'none' && !video[0].temperature, 'the first part is plain');
  assert.ok(video[1].filter === 'mono' && video[1].temperature === 50, 'the second part has the look and the warmth');
  assert.equal(audio.length, 2, 'the microphone is cut too');
  assert.ok(!audio[0].denoise && !audio[0].press, 'its first part is plain');
  assert.ok(audio[1].denoise === 50 && audio[1].press === 80 && !audio[1].wind && audio[1].eq === '4/3/3', 'its second part has Radio without the low cut');
  assert.deepEqual(errors, []);
  console.log('Filters work.');
} catch (e) {
  console.log('errors:', errors, log.join('').slice(-1500));
  if (page) await shot('failed').catch(() => {});
  throw e;
} finally {
  server.kill();
  await app.close().catch(() => {});
  rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
