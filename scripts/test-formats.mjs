// Tests output formats of the built desktop app: several sizes and layouts at the same time, against servers on this computer (ffmpeg).
// Run: npm run build, then node scripts/test-formats.mjs. It needs ffmpeg. Nothing goes to the internet. The camera and the microphone are the test devices of Chromium.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-formats-'));
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true }); if (r.error) throw r.error; return r; };
run('ffmpeg', ['-version']); // says at once when it is missing
const PORT = 23935 + (process.pid % 400) * 5;
const KEY = 'test-key-1';
const serve = (port, file) => spawn('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-y', '-listen', '1', '-i', `rtmp://127.0.0.1:${port}/live/${KEY}`, '-c', 'copy', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
const over = (p) => (p.exitCode !== null ? Promise.resolve() : new Promise((done) => { const late = setTimeout(() => p.kill(), 15000); p.once('exit', () => { clearTimeout(late); done(); }); }));
const servers = [];
// A film to be sent as a source. It is blue for a moment every 2 seconds, and has a high tone at the same time.
const film = join(own, 'film.mp4');
assert.equal(run('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=40', '-f', 'lavfi', '-i', 'sine=frequency=9000:duration=40:sample_rate=48000', '-vf', "drawbox=color=blue:t=fill:enable='lt(mod(t,2),0.3)'", '-af', "volume='if(lt(mod(t,2),0.3),4,0)':eval=frame", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film]).status, 0);

const errors = [];
const app = await _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
let page;
const shot = (name) => page.screenshot({ path: join(ROOT, 'test-results', `formats-${name}.png`) });
try {
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // It opens to record at first. The side that was used last is there again the next time.
  const tile = page.getByRole('button', { name: 'Record or go live' });
  const goLive = page.getByRole('radio', { name: 'What to do: Go live' });
  await tile.waitFor();
  await tile.click();
  assert.equal(await goLive.getAttribute('aria-checked'), 'false');
  await goLive.click();
  await page.getByRole('button', { name: 'Home' }).first().click();
  await tile.click();
  assert.equal(await goLive.getAttribute('aria-checked'), 'true');
  assert.match(await page.getByLabel('Project name').inputValue(), /^Live stream /);
  const side = page.getByRole('region', { name: 'Sources' });
  const panel = page.getByRole('region', { name: 'Go live' });
  const bar = page.getByRole('group', { name: 'Live stream' });
  await side.getByRole('button', { name: 'Add a source' }).click();
  await page.getByRole('radio', { name: 'Kind of source: Sound' }).click();
  await page.getByRole('menuitem', { name: /^Fake/ }).first().click();
  await page.getByRole('radio', { name: 'Kind of source: Camera' }).click();
  await page.getByRole('menuitem', { name: /fake_device/i }).first().click();
  await page.getByRole('radio', { name: 'Kind of source: Media' }).click();
  await page.getByRole('menuitem', { name: 'Text', exact: true }).click();
  await page.evaluate(() => { document.querySelector('input[aria-label="File over the recording"]').accept = 'video/*,audio/*'; });
  await page.getByRole('menuitem', { name: 'Video or music from a file' }).click();
  await page.setInputFiles('input[aria-label="File over the recording"]', film);
  await page.keyboard.press('Escape');
  await side.getByRole('button', { name: 'film.mp4' }).waitFor();
  await page.locator('.recbox video').first().waitFor();

  /* ---------- The plugin, the formats and the platforms ---------- */
  assert.equal(await page.getByRole('radio', { name: /^Format: / }).count(), 0, 'without the plugin all is as before');
  await page.getByRole('button', { name: 'Plugins', exact: true }).click();
  const manager = page.getByRole('dialog', { name: 'Plugins', exact: true });
  await manager.getByRole('article', { name: 'Output formats', exact: true }).getByRole('switch').click();
  await page.waitForFunction(() => window.desktop.pluginsList().then((l) => l.plugins.find((p) => p.id === 'oneclick.output-formats').on));
  await shot('plugin');
  await manager.getByRole('button', { name: 'Close', exact: true }).click();
  const tab = (name) => page.getByRole('radio', { name: `Format: ${name}` });
  await tab('Vertical').waitFor();

  const add = async (name, port) => {
    await panel.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('radio', { name: 'Other' }).click();
    const form = page.getByRole('form', { name: 'Add Other' });
    await form.getByLabel('Name').fill(name);
    await form.getByLabel('Address').fill(`rtmp://127.0.0.1:${port}/live`);
    await form.getByLabel('Stream key').fill(KEY);
    await form.getByRole('button', { name: 'Save' }).click();
    await form.waitFor({ state: 'detached' });
  };
  await add('Wide', PORT);
  await add('Tall', PORT + 1);
  const pick = async (box, label, option) => { await box.getByRole('combobox', { name: label }).click(); await page.getByRole('listbox', { name: label }).getByRole('option', { name: option }).click(); };
  const settings = page.locator('section[aria-label="Stream settings"]');
  const toSettings = () => panel.getByRole('button', { name: 'Stream settings' }).click();
  const toPlatforms = () => page.locator('.dv-tab', { hasText: 'Where to' }).click();
  await pick(panel, 'Format for Tall', /^Vertical/);
  await toSettings();
  await settings.getByText('1920 × 1080', { exact: true }).waitFor();
  // Horizontal gets smaller, so vertical is the largest one. The third one has a size of its own.
  await settings.getByRole('button', { name: 'Change Horizontal' }).last().click();
  const form = page.getByRole('dialog', { name: 'Change Horizontal' });
  await pick(form, 'Resolution', /720p/);
  await shot('form');
  await form.getByRole('button', { name: 'Save' }).click();
  await settings.getByText('1280 × 720', { exact: true }).waitFor();
  await settings.getByRole('button', { name: 'Add a format' }).click();
  const fresh = page.getByRole('dialog', { name: 'Add a format' });
  await fresh.getByLabel('Name').fill('Square');
  await pick(fresh, 'Resolution', 'Own size');
  const height = fresh.getByRole('spinbutton', { name: 'Height' }).or(fresh.getByLabel('Height')).first();
  await height.fill('1080');
  await height.press('Tab');
  await shot('own-size');
  await fresh.getByRole('button', { name: 'Save' }).click();
  await settings.getByText('1080 × 1080', { exact: true }).waitFor();
  assert.match(await settings.innerText(), /Vertical, 1080 × 1920/, 'it says which one is recorded');
  await shot('settings');
  await toPlatforms();

  /* ---------- A layout for each format ---------- */
  const camera = side.getByRole('switch', { name: /^Show fake_device/ }).first();
  await tab('Vertical').click();
  await camera.click();
  assert.equal(await camera.isChecked(), false);
  await shot('vertical');
  await tab('Horizontal').click();
  assert.equal(await camera.isChecked(), true, 'the camera is only hidden in the vertical one');
  await shot('horizontal');

  /* ---------- Two formats, and one recording ---------- */
  const go = async (record) => {
    await bar.getByRole('button', { name: 'Go live' }).click();
    await page.getByRole('menuitem', { name: record ? 'Yes, record it too' : 'No, only go live' }).click();
    await bar.locator('.recbar__time').waitFor();
  };
  const stop = async () => { await bar.getByRole('button', { name: 'End the stream' }).click(); await page.getByRole('menuitem', { name: 'End it now' }).click(); };
  const files = ['wide', 'tall', 'wide2', 'tall2', 'square2'].map((n) => join(own, `${n}.mkv`));
  servers.push(serve(PORT, files[0]), serve(PORT + 1, files[1]));
  await page.waitForTimeout(500);
  await go(true);
  await page.waitForTimeout(6000);
  assert.equal(await panel.locator('.is-live').count(), 2);
  await shot('live');
  // While it is live the layout of one format is changed: the camera leaves the horizontal one. The microphone goes on.
  await camera.click();
  await page.waitForTimeout(4000);
  await stop();
  await page.getByRole('button', { name: 'Edit this recording' }).waitFor({ timeout: 40000 });
  await Promise.all(servers.map(over));

  const facts = (file, count) => {
    const [w, h, n] = run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-count_packets', '-show_entries', 'stream=width,height,nb_read_packets', '-of', 'csv=p=0', file]).stdout.trim().split(',').map(Number);
    const long = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).stdout);
    const loud = Number(/max_volume: (-?[\d.]+|-inf)/.exec(run('ffmpeg', ['-hide_banner', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-']).stderr)?.[1] ?? -99);
    const times = run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]).stdout.split(/\s+/).map(parseFloat).filter(Number.isFinite);
    // The first seconds are the start, where the encoders wake up.
    const calm = times.filter((t) => t > 3 && t < long - 0.5);
    const f = { steady: +((calm.length - 1) / (calm.at(-1) - calm[0])).toFixed(1), size: `${w}x${h}`, long, perSecond: +(n / long).toFixed(1), loud, mbit: +((statSync(file).size * 8) / long / 1e6).toFixed(1), broken: run('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-']).stderr.trim() };
    console.log(count, f);
    assert.equal(f.broken, '');
    assert.ok(f.steady > 20, 'it goes on without long stops');
    assert.ok(f.loud > -35, 'the sound is in every format');
    return f;
  };
  const pixel = (at, x, y, file) => [...spawnSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `crop=8:8:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true }).stdout];
  const [wide, tall] = [facts(files[0], 'two formats'), facts(files[1], 'two formats')];
  assert.deepEqual([wide.size, tall.size], ['1280x720', '1080x1920']);
  const seen = { wide: pixel(2, 640, 200, files[0]), wideLater: pixel(wide.long - 1.5, 640, 200, files[0]), tall: pixel(2, 540, 960, files[1]), tallLater: pixel(tall.long - 1.5, 540, 960, files[1]) };
  console.log(seen);
  assert.ok(Math.max(...seen.wide) > 60 && Math.max(...seen.wideLater) < 40, 'the camera leaves the horizontal one');
  assert.ok(Math.max(...seen.tall) < 40 && Math.max(...seen.tallLater) < 40, 'the vertical one never has it');

  await page.waitForTimeout(1500);
  const stored = () => page.evaluate(() => new Promise((done, bad) => { const open = indexedDB.open('video-editor'); open.onerror = () => bad(open.error); open.onsuccess = () => { const all = open.result.transaction('projects').objectStore('projects').getAll(); all.onsuccess = () => { open.result.close(); done(all.result.sort((a, b) => b.changed - a.changed)[0].project); }; }; }));
  const p = await stored();
  console.table(p.items.map((i) => { const t = p.tracks.find((x) => x.id === i.track); return { name: i.name, track: t.name, type: i.type, long: +(i.end - i.start).toFixed(1), opacity: i.opacity, hidden: t.hidden }; }));
  assert.equal(p.ratio, '9:16', 'the project has the shape of the largest format');
  assert.equal(p.items.filter((i) => p.tracks.find((t) => t.id === i.track).name === 'Live stream').length, 1, 'one copy of the stream only');

  /* ---------- Three at once ---------- */
  await camera.click();
  await add('Even', PORT + 2);
  await pick(panel, 'Format for Even', /^Square/);
  servers.push(serve(PORT, files[2]), serve(PORT + 1, files[3]), serve(PORT + 2, files[4]));
  await page.waitForTimeout(500);
  await go(false);
  await page.waitForTimeout(8000);
  await shot('three');
  await stop();
  await bar.getByRole('button', { name: 'Go live' }).waitFor({ timeout: 40000 });
  await Promise.all(servers.map(over));
  const all = files.slice(2).map((f) => facts(f, 'three formats'));
  assert.deepEqual(all.map((f) => f.size), ['1280x720', '1080x1920', '1080x1080']);

  /* ---------- Off again ---------- */
  await page.getByRole('button', { name: 'Plugins', exact: true }).click();
  await manager.getByRole('article', { name: 'Output formats', exact: true }).getByRole('switch').click();
  await manager.getByRole('button', { name: 'Close', exact: true }).click();
  await tab('Vertical').waitFor({ state: 'detached' });
  await toSettings();
  await settings.getByRole('radio', { name: 'Shape: Tall' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Output formats work.');
} catch (e) {
  console.log('errors:', errors);
  if (page) await shot('failed').catch(() => {});
  throw e;
} finally {
  for (const s of servers) s.kill();
  await app.close().catch(() => {});
  rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
