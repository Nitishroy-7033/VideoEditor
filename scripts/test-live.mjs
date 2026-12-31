// Tests live streaming of the built desktop app against servers on this computer (ffmpeg). Nothing goes to the internet.
// Run: npm run test:live. It needs ffmpeg. The camera and the microphone are the test devices of Chromium.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-live-'));
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64e6, windowsHide: true }); if (r.error) throw r.error; return r; };
run('ffmpeg', ['-version']); // says at once when it is missing
const PORT = 21935 + (process.pid % 500) * 2;
const KEY = 'test-key-1';
const serve = (port, file) => spawn('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-y', '-listen', '1', '-i', `rtmp://127.0.0.1:${port}/live/${KEY}`, '-c', 'copy', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
const over = (p) => (p.exitCode !== null ? Promise.resolve() : new Promise((done) => { const late = setTimeout(() => p.kill(), 15000); p.once('exit', () => { clearTimeout(late); done(); }); }));
const [one, two] = [join(own, 'one.mkv'), join(own, 'two.mkv')];
const servers = [serve(PORT, one), serve(PORT + 1, two)];
const logs = servers.map((p) => { const l = []; p.stderr.on('data', (d) => l.push(String(d))); return l; });
// A film to be sent as a source. It is blue for a moment every 2 seconds, and has a high tone at the same time.
const film = join(own, 'film.mp4');
assert.equal(run('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=40', '-f', 'lavfi', '-i', 'sine=frequency=9000:duration=40:sample_rate=48000', '-vf', "drawbox=color=blue:t=fill:enable='lt(mod(t,2),0.3)'", '-af', "volume='if(lt(mod(t,2),0.3),4,0)':eval=frame", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film]).status, 0);

// Here a stream has one shape for all platforms. The output formats have a test of their own.
mkdirSync(join(own, 'data'));
writeFileSync(join(own, 'data', 'plugins.json'), JSON.stringify({ on: { 'oneclick.output-formats': false } }));

const errors = [];
const app = await _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
let page;
const shot = (name) => page.screenshot({ path: join(ROOT, 'test-results', `live-${name}.png`) });
try {
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // It opens to record at first. The side that was used last is there again the next time.
  const tile = page.getByRole('button', { name: 'Record or go live' });
  const goLive = page.getByRole('radio', { name: 'What to do: Go live' });
  await tile.waitFor();
  await shot('home');
  await tile.click();
  assert.equal(await goLive.getAttribute('aria-checked'), 'false');
  await goLive.click();
  await page.getByRole('button', { name: 'Home' }).first().click();
  await tile.click();
  assert.equal(await goLive.getAttribute('aria-checked'), 'true');
  assert.match(await page.getByLabel('Project name').inputValue(), /^Live stream /);
  await shot('empty');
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

  // Two platforms, and a third one that cannot be reached.
  const add = async (name, port) => {
    await panel.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('radio', { name: 'Other' }).click();
    const form = page.getByRole('form', { name: 'Add Other' });
    await form.getByLabel('Name').fill(name);
    await form.getByLabel('Address').fill('https://wrong');
    await form.getByLabel('Stream key').fill(KEY);
    await form.getByRole('button', { name: 'Save' }).click();
    await form.getByRole('alert').waitFor();
    await form.getByLabel('Address').fill(`rtmp://127.0.0.1:${port}/live`);
    if (name === 'One') await shot('form');
    await form.getByRole('button', { name: 'Save' }).click();
    await form.waitFor({ state: 'detached' });
  };
  await add('One', PORT);
  await add('Two', PORT + 1);
  await add('Gone', PORT + 1000);
  await shot('ready');
  // It asks first whether a recording is kept. Without one only the stream is made.
  await bar.getByRole('button', { name: 'Go live' }).click();
  await shot('ask');
  await page.getByRole('menuitem', { name: 'No, only go live' }).click();
  await bar.locator('.recbar__time').waitFor();
  const begun = Date.now();
  await panel.locator('.is-failed').waitFor();
  assert.equal(await panel.locator('.is-live').count(), 2, 'two are live, although one failed');
  await page.waitForTimeout(3000);
  await shot('live');
  // The internet gets slow: the app is told that much waits, and has to send less.
  const id = (await page.evaluate(() => window.desktop.liveList()))[0].id;
  await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html')).webContents.send('live', { look: [{ id, state: 'live', waiting: 2e6, out: 0, dropped: 0 }] }), id);
  await bar.getByRole('status').waitFor();
  await panel.getByText('Gone').waitFor();
  assert.match(await bar.getByRole('status').getAttribute('title'), /goes up again/);
  // Changes while it is live: the camera goes and comes back, everything is muted while the film plays on, then the film goes.
  await bar.getByRole('button', { name: 'Hide camera' }).click();
  const off = Date.now();
  await page.waitForTimeout(3000);
  const middle = (off + Date.now()) / 2; // the camera is away at this moment
  await bar.getByRole('button', { name: 'Show camera' }).click();
  await bar.getByRole('button', { name: 'Mute' }).click();
  const mutedAt = Date.now();
  await page.waitForTimeout(4000); // the film is still seen, but not heard
  await side.getByRole('switch', { name: 'Show film.mp4' }).click();
  await page.waitForTimeout(4000); // nothing to hear now
  await shot('muted');
  const status = await bar.getByRole('status').innerText();
  await bar.getByRole('button', { name: 'End the stream' }).click();
  await page.getByRole('menuitem', { name: 'End it now' }).click();
  const long = (Date.now() - begun) / 1000;
  const since = (Date.now() - middle) / 1000;
  const silent = (Date.now() - mutedAt) / 1000;
  await bar.getByRole('button', { name: 'Go live' }).waitFor({ timeout: 40000 });
  await Promise.all(servers.map(over));
  await shot('ended');
  console.log({ status, long });

  for (const file of [one, two]) {
    const facts = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_entries', 'packet=stream_index,pts_time,flags', '-of', 'json', file]).stdout);
    const [video, audio] = ['video', 'audio'].map((t) => facts.streams.find((s) => s.codec_type === t));
    assert.deepEqual([video.codec_name, video.width, video.height, audio.codec_name, audio.sample_rate, audio.channels], ['h264', 1920, 1080, 'aac', '48000', 2]);
    const times = (s) => facts.packets.filter((p) => p.stream_index === s.index).map((p) => Number(p.pts_time));
    const [v, a] = [times(video), times(audio)];
    const whole = facts.packets.filter((p) => p.stream_index === video.index && p.flags.startsWith('K')).map((p) => Number(p.pts_time));
    const gaps = whole.slice(1).map((t, i) => +(t - whole[i]).toFixed(2));
    console.log({ file: file.slice(-7), mb: +(statSync(file).size / 1e6).toFixed(2), pictures: v.length, perSecond: +((v.length - 1) / (v.at(-1) - v[0])).toFixed(1), from: [v[0], a[0]], to: [v.at(-1), a.at(-1)], gaps, longestStop: +Math.max(...v.slice(1).map((t, i) => t - v[i])).toFixed(2) });
    assert.ok(v.at(-1) - v[0] > long - 3, 'it has everything');
    assert.ok(Math.abs(v.at(-1) - a.at(-1)) < 0.5 && Math.abs(v[0] - a[0]) < 0.3, 'picture and sound are equally long');
    assert.ok(gaps.every((g) => g <= 2.3), 'a whole picture at least every 2 seconds');
    assert.ok(v.slice(1).every((t, i) => t > v[i]) && a.slice(1).every((t, i) => t > a[i]), 'the times only go up');
    assert.equal(run('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-']).stderr.trim(), '', 'it can be played without an error');
  }
  // What is seen: the red film in its corner at first, and only the color behind everything while the camera is off.
  const pixel = (at, x, y, file = one) => [...spawnSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `crop=8:8:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true }).stdout];
  const last = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', one]).stdout);
  const seen = { film: pixel(3, 268, 928), later: pixel(last - 1.5, 268, 928), camera: pixel(2, 960, 300), noCamera: pixel(last - since, 960, 300) };
  console.log(seen);
  assert.ok(seen.film[0] > 180 && seen.film[1] < 80, 'the film is seen');
  assert.ok(!(seen.later[0] > 180 && seen.later[1] < 80), 'the film was switched off');
  assert.ok(Math.max(...seen.camera) > 60, 'the camera is seen');
  assert.ok(Math.max(...seen.noCamera) < 40, 'the camera was switched off');
  // Picture and sound in step: when the film turns blue, and when its tone begins.
  const onsets = (args, value, on) => { let was = true; return [...run('ffmpeg', ['-hide_banner', '-t', '7', '-i', one, ...args, '-f', 'null', '-']).stdout.matchAll(/pts_time:([\d.]+)[\s\S]*?=(-?[\d.]+|-inf)/g)].flatMap(([, t, v]) => { const now = on(Number(v)); const begins = now && !was; was = now; return begins ? [Number(t)] : []; }); };
  // The sound of a stream begins a moment after its first picture, so the first second does not count.
  const blue = onsets(['-an', '-vf', 'crop=32:32:256:912,signalstats,metadata=print:key=lavfi.signalstats.UAVG:file=-'], 0, (v) => v > 180);
  const tone = onsets(['-vn', '-af', 'highpass=f=7000,highpass=f=7000,highpass=f=7000,asetnsamples=480,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-'], 0, (v) => v > -40);
  const apart = blue.filter((t) => t > 1).map((t) => tone.reduce((best, x) => (Math.abs(x - t) < Math.abs(best) ? x - t : best), Infinity));
  console.log({ blue, tone, apart: apart.map((x) => +x.toFixed(3)) });
  assert.ok(apart.length >= 2 && apart.every((x) => Math.abs(x) < 0.12), 'picture and sound are in step');
  const loud = (from, seconds) => Number(/max_volume: (-?[\d.]+|-inf)/.exec(run('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', String(seconds), '-i', one, '-vn', '-af', 'volumedetect', '-f', 'null', '-']).stderr)?.[1] ?? -99);
  const heard = { first: loud(1, 3), muted: loud(last - 2, 1.5), film: loud(last - silent + 1, 2.5) };
  console.log(heard);
  assert.ok(heard.first > -35, 'the film and the microphone are heard');
  assert.ok(heard.film < -60, 'Mute silences the film too, not only the microphone');
  assert.ok(heard.muted < -60, 'nothing is heard while it is muted');

  // Nothing was kept, so the timeline is still empty.
  await page.waitForTimeout(1500);
  const stored = () => page.evaluate(() => new Promise((done, bad) => { const open = indexedDB.open('video-editor'); open.onerror = () => bad(open.error); open.onsuccess = () => { const all = open.result.transaction('projects').objectStore('projects').getAll(); all.onsuccess = () => { open.result.close(); done(all.result.sort((a, b) => b.changed - a.changed)[0].project); }; }; }));
  const p = await stored();
  const copy = p.items.map((i) => ({ type: i.type, name: i.name, at: i.at, long: i.end - i.start }));
  console.log(copy);
  assert.equal(copy.length, 0, 'without a recording nothing comes into the project');
  assert.ok(!p.tracks.some((t) => t.name === 'Live stream'), 'and no empty layer is left');

  // Once more: tall, and every source on its own layer too.
  const three = join(own, 'three.mkv');
  servers.push(serve(PORT, three));
  await page.waitForTimeout(500);
  await panel.getByRole('switch', { name: 'Go live on Two' }).click();
  await panel.getByRole('switch', { name: 'Go live on Gone' }).click();
  await panel.getByRole('button', { name: 'Stream settings' }).click();
  await page.getByRole('region', { name: 'Stream settings' }).getByRole('radio', { name: 'Shape: Tall' }).click();
  await shot('settings');
  await page.locator('.dv-tab', { hasText: 'Where to' }).click();
  // A second scene with the camera. The first one goes on without it, and the second is chosen while live.
  const scenes = page.locator('section[aria-label="Scenes"]');
  await scenes.getByRole('option', { selected: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await scenes.getByRole('option', { name: /copy/, selected: true }).waitFor();
  await scenes.getByRole('option').first().click();
  await scenes.getByRole('option', { selected: true }).first().waitFor();
  await side.getByRole('switch', { name: /^Show fake_device/ }).first().click(); // begins without the camera
  await bar.getByRole('button', { name: 'Unmute' }).click();
  await bar.getByRole('button', { name: 'Go live' }).click();
  await page.getByRole('menuitem', { name: 'Yes, record it too' }).click();
  await bar.locator('.recbar__time').waitFor();
  await page.waitForTimeout(3000);
  // Studio mode: the scene is made ready beside the live one, then switched to.
  await scenes.getByRole('button', { name: /^Studio mode/ }).click();
  await scenes.getByRole('option', { name: /copy/ }).click();
  await page.getByText(/^Next: /).waitFor();
  await page.waitForTimeout(1000);
  await shot('studio');
  await page.getByRole('button', { name: 'Switch', exact: true }).click();
  await scenes.getByRole('button', { name: /^Studio mode/ }).click();
  await page.waitForTimeout(4000);
  await shot('tall');
  await bar.getByRole('button', { name: 'End the stream' }).click();
  await page.getByRole('menuitem', { name: 'End it now' }).click();
  await page.getByRole('button', { name: 'Edit this recording' }).waitFor({ timeout: 40000 });
  await over(servers[2]);
  assert.equal(run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', three]).stdout.trim(), '1080,1920');
  const long3 = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', three]).stdout);
  const setup = { before: pixel(1, 540, 850, three), after: pixel(long3 - 1.5, 540, 850, three) };
  console.log(setup);
  assert.ok(Math.max(...setup.before) < 40 && setup.after[1] > 100, 'the change of scene changed what is seen while live');
  assert.equal(run('ffmpeg', ['-v', 'error', '-i', three, '-f', 'null', '-']).stderr.trim(), '');
  await page.waitForTimeout(1500);
  const q = await stored();
  const second = q.items.map((i) => { const t = q.tracks.find((x) => x.id === i.track); return { name: i.name, track: t.name, at: +i.at.toFixed(2), long: +(i.end - i.start).toFixed(2), hidden: t.hidden, muted: t.muted }; });
  console.table(second);
  const [whole, parts] = [second.filter((i) => i.track === 'Live stream'), second.filter((i) => i.track !== 'Live stream')];
  // Each scene has its own text, so there is one for each part. The sound is in both scenes, so it is not cut.
  assert.ok(whole.length === 1 && whole[0].hidden && whole[0].muted, 'the copy is hidden');
  assert.equal(parts.filter((i) => i.track === 'Audio 1').length, 1, 'the sound of both scenes is one clip');
  assert.equal(parts.filter((i) => i.track === 'Text').length, 2, 'each scene laid its own text for its part');
  assert.equal(parts.length, 3, 'nothing else: the camera was not on at the start');
  // A pause: the first click asks for its scene and links it, the end goes back. The scene of the pause has no camera.
  const four = join(own, 'four.mkv');
  servers.push(serve(PORT, four));
  await page.waitForTimeout(500);
  const shownNow = () => scenes.getByRole('option', { selected: true }).innerText();
  const usual = await shownNow();
  await bar.getByRole('button', { name: 'Go live' }).click();
  await page.getByRole('menuitem', { name: 'No, only go live' }).click();
  await bar.locator('.recbar__time').waitFor();
  const began = Date.now();
  await page.waitForTimeout(3000);
  await bar.getByRole('button', { name: 'Pause', exact: true }).click();
  await shot('break-ask');
  await page.getByRole('menu').getByRole('menuitem').first().click();
  await bar.getByRole('button', { name: 'Resume' }).waitFor();
  await bar.getByText('Paused', { exact: true }).waitFor();
  assert.notEqual(await shownNow(), usual, 'the scene of the pause is shown');
  await page.waitForTimeout(3500);
  const paused = (Date.now() - began) / 1000 - 1;
  await shot('break');
  await bar.getByRole('button', { name: 'Resume' }).click();
  await bar.getByRole('button', { name: 'Mute', exact: true }).waitFor();
  assert.equal(await shownNow(), usual, 'back to the scene from before');
  await shot('break-linked');
  // Linked now: one click is enough. A scene chosen by hand ends the pause too.
  await bar.getByRole('button', { name: 'Pause', exact: true }).click();
  await bar.getByRole('button', { name: 'Resume' }).waitFor();
  await scenes.getByRole('option', { name: /copy/ }).waitFor();
  await bar.getByRole('group', { name: 'Change the scene' }).getByRole('button', { name: /copy/ }).click();
  await bar.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  await bar.getByRole('button', { name: 'Mute', exact: true }).waitFor();
  await page.waitForTimeout(3000);
  await bar.getByRole('button', { name: 'End the stream' }).click();
  await page.getByRole('menuitem', { name: 'End it now' }).click();
  await bar.getByRole('button', { name: 'Go live' }).waitFor({ timeout: 40000 });
  await over(servers[3]);
  const rest = { usual: pixel(1, 540, 850, four), paused: pixel(paused, 540, 850, four) };
  console.log(rest);
  assert.ok(rest.usual[1] > 100 && Math.max(...rest.paused) < 40, 'viewers see the scene of the pause');
  // The key is nowhere in plain text.
  const kept = join(own, 'data', 'live-platforms.json');
  assert.ok(existsSync(kept) && !readFileSync(kept, 'utf8').includes(KEY));
  await page.getByRole('button', { name: 'Edit this recording' }).click();
  await page.locator('.dk').waitFor();
  await page.waitForTimeout(1000);
  await shot('editor');
  assert.deepEqual(errors, []);
  console.log('Live streaming works.');
} catch (e) {
  console.log('errors:', errors, logs.map((l) => l.join('').slice(-1500)));
  if (page) await shot('failed').catch(() => {});
  throw e;
} finally {
  for (const s of servers) s.kill();
  await app.close().catch(() => {});
  rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
