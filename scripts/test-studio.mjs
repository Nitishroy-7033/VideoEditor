// Tests the live studio of the built desktop app: phones, a camera and a microphone recorded together, a lost connection, the originals, and a crash.
// Run: npm run test:studio. The phones are played by Chrome, the camera and the microphone by the test devices of Chromium.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron, chromium } from 'playwright-core';
import { connect, send } from '../tests/phone.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-studio-'));
const data = join(own, 'data');
const recordings = join(data, 'recordings');
const launch = () => _electron.launch({
  executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${data}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
let app = await launch();
let chrome;
const errors = [];
// On a busy computer the next message can take the place of one before it was looked at, so all of them are noted.
const said = [];
const told = async (words, wait = 60000) => {
  for (const end = Date.now() + wait; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    const found = said.find((t) => words.test(t));
    if (found) return found;
  }
  throw new Error(`No message like ${words}. There were: ${said.join(' | ')}`);
};
const watch = async (page) => {
  await page.exposeFunction('noteToast', (text) => { said.push(text); });
  await page.evaluate(() => {
    let last = '';
    new MutationObserver(() => { const text = document.querySelector('.toast')?.textContent ?? ''; if (text && text !== last) window.noteToast(text); last = text; }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/^INFO: /.test(m.text())) errors.push(m.text()); });
};
const shot = (page, name) => page.screenshot({ path: join(ROOT, 'test-results', `${name}.png`) });
/** The project as it is stored. */
const saved = (page) => page.evaluate(() => new Promise((done, bad) => {
  const open = indexedDB.open('video-editor');
  open.onerror = () => bad(open.error);
  open.onsuccess = () => { const all = open.result.transaction('projects').objectStore('projects').getAll(); all.onsuccess = () => { open.result.close(); done(all.result.sort((a, b) => b.changed - a.changed)[0]); }; };
}));

/** For a closer look at what was recorded: all files of the app go to test-results. */
const keep = async (page) => {
  const all = await page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open('video-editor');
    open.onsuccess = () => {
      const store = open.result.transaction('files').objectStore('files');
      const [keys, files] = [store.getAllKeys(), store.getAll()];
      files.onsuccess = async () => done(await Promise.all(files.result.map(async (b, i) => { const a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let k = 0; k < a.length; k += 32768) s += String.fromCharCode(...a.subarray(k, k + 32768)); return [keys.result[i], b.name ?? '', btoa(s)]; })));
    };
  }));
  for (const [id, name, bytes] of all) writeFileSync(join(process.env.KEEP_FILES, `${name || id}`), Buffer.from(bytes, 'base64'));
};

/** The phones, in a page of Chrome. All of them hear the same clicks. */
const players = async () => {
  const mic = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); // also lets the real addresses into the offer
  window.mic = mic;
  const ac = new AudioContext();
  const out = ac.createMediaStreamDestination();
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0.3; t < 150; t += 0.25 + next() * 1.1) {
    const [o, g] = [ac.createOscillator(), ac.createGain()];
    o.frequency.value = 300 + next() * 1700; g.gain.value = 0.3 + next() * 0.4;
    o.connect(g).connect(out); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.12);
  }
  const film = (w, h, hue) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const x = c.getContext('2d', { willReadFrequently: true }); // in memory, because pictures from the graphics card pile up when the computer is busy
    setInterval(() => { x.fillStyle = `hsl(${hue} 60% 40%)`; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = `${h / 4}px sans-serif`; x.fillText((performance.now() / 1000).toFixed(1), w / 8, h / 2); }, 66);
    return c.captureStream(15);
  };
  window.phones = {};
  window.offer = async (id, keeps) => {
    const old = window.phones[id];
    const p = window.phones[id] = { id, heard: [], small: old?.small ?? film(640, 360, id * 110), big: old?.big ?? (keeps ? film(1280, 720, id * 110) : undefined), rec: old?.rec, own: old?.own };
    const pc = p.pc = new RTCPeerConnection();
    pc.addTransceiver(p.small.getVideoTracks()[0], { direction: 'sendonly' });
    pc.addTransceiver(out.stream.getAudioTracks()[0], { direction: 'sendonly' });
    const ctl = p.ctl = pc.createDataChannel('ctl');
    const say = (x) => ctl.send(JSON.stringify(x));
    ctl.onopen = () => { say({ state: { camera: { facing: 'back' }, records: keeps, power: { battery: 15 + id * 30, charging: false, free: 3e9 + id * 4e9 } } }); if (p.rec) say({ recording: { take: p.own.take, on: true, at: p.own.at } }); };
    ctl.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.clock !== undefined) return say({ clock: m.clock, at: performance.now() });
      p.heard.push(m);
      if (m.record?.on) {
        const parts = [];
        const stream = new MediaStream([...p.big.getVideoTracks(), ...out.stream.getAudioTracks()]);
        const rec = p.rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 3e6 });
        rec.ondataavailable = (d) => parts.push(d.data);
        rec.onstop = () => { p.own.file = new Blob(parts); p.rec = undefined; };
        rec.onstart = () => { p.own = { take: m.record.take, project: m.record.project, at: performance.now() }; say({ recording: { take: m.record.take, on: true, at: p.own.at } }); };
        rec.start();
      } else if (m.record) p.rec?.stop();
    };
    await pc.setLocalDescription(await pc.createOffer());
    while (pc.iceGatheringState !== 'complete') await new Promise((r) => setTimeout(r, 50));
    return pc.localDescription.sdp;
  };
};
const NAMES = ['Phone A', 'Phone B', 'Phone C'];
const goLive = async (url, camera, n, keeps = true) => {
  const offer = await camera.evaluate(([id, k]) => window.offer(id, k), [n, keeps]);
  const line = await connect(url);
  const { answer } = await line.ask({ do: 'ask', what: `live:${JSON.stringify({ id: `cam${n}`, name: NAMES[n], offer })}` });
  line.socket.end();
  assert.ok(answer?.answer, 'OneClick answers the camera');
  await camera.evaluate(([id, sdp]) => window.phones[id].pc.setRemoteDescription({ type: 'answer', sdp }), [n, answer.answer]);
};

try {
  let page = await app.firstWindow();
  await watch(page);
  const { url } = await page.evaluate(() => window.desktop.linkOpen(false));
  chrome = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const camera = await (await chrome.newContext({ permissions: ['camera', 'microphone'] })).newPage();
  await camera.goto('chrome://version');
  await camera.goto(`file://${join(ROOT, 'index.html').replaceAll('\\', '/')}`).catch(() => {});
  await camera.evaluate(players);

  await page.getByRole('button', { name: /^New project/ }).click();
  await page.getByRole('button', { name: /^Live studio/ }).click();
  const studio = page.getByRole('region', { name: 'Live studio' });
  await studio.waitFor();
  for (const n of [0, 1, 2]) await goLive(url, camera, n, n !== 1);
  const add = studio.getByRole('button', { name: 'Add a camera or microphone' });
  await page.waitForTimeout(500);
  for (const name of NAMES) { await add.click(); await page.getByRole('menuitem', { name }).click(); }
  await add.click();
  await shot(page, 'studio-sources');
  await page.getByRole('menuitem', { name: /fake_device|fake device/i }).first().click();
  await add.click();
  await page.getByRole('menuitem', { name: /^Fake Audio Input|fake.*(audio|mic)/i }).first().click();
  await page.waitForFunction(() => [...document.querySelectorAll('.studio__tile video')].filter((v) => v.videoWidth > 0).length === 4);
  await page.waitForTimeout(500);
  await shot(page, 'studio-ready');
  console.log('ok   phones, a camera and a microphone are linked to layers');

  await studio.getByRole('button', { name: 'Record', exact: true }).click();
  await page.locator('.clip--live').nth(4).waitFor();
  await page.waitForTimeout(3000);
  await page.keyboard.press('2');
  await page.waitForTimeout(2000);
  assert.equal(readdirSync(recordings).filter((f) => f.endsWith('.part')).length, 5, 'every source writes to the disk');
  // Phone C loses its connection and comes back.
  await camera.evaluate(() => window.phones[2].pc.close());
  await page.waitForTimeout(2000);
  await goLive(url, camera, 2);
  await page.locator('.clip--live[aria-label="Phone C, recorded"]').waitFor({ timeout: 45000 });
  await page.locator('.clip--live[aria-label="Phone C, recording"]').waitFor({ timeout: 45000 });
  await page.keyboard.press('3');
  await page.waitForTimeout(4000);
  await shot(page, 'studio-recording');
  await studio.getByRole('button', { name: /^Stop/ }).click();
  console.log(`     ${await told(/^Recorded/)}`);
  await page.waitForTimeout(1500);
  await shot(page, 'studio-recorded');
  let now = await saved(page);
  const trackOf = (name) => now.project.tracks.find((t) => t.source?.name === name);
  const on = (id) => now.project.items.filter((i) => i.track === id).sort((a, b) => a.at - b.at);
  assert.equal(on(trackOf('Phone A').id).length, 1);
  assert.equal(on(trackOf('Phone C').id).length, 2, 'the time without a connection is a hole');
  const cut = now.project.tracks.find((t) => t.cut);
  assert.equal(now.project.tracks[now.project.tracks.indexOf(cut) + 1].id, trackOf('Phone A').id, 'the cut lies over the cameras');
  assert.deepEqual([...new Set(on(cut.id).map((i) => i.name.slice(0, 7)))], ['Phone B', 'Phone C']);
  const mic = now.project.tracks.find((t) => t.kind === 'audio' && t.source);
  assert.ok(on(mic.id)[0].volume > 0 && on(trackOf('Phone A').id)[0].volume === 0, 'the microphone is heard, the cameras are not');
  assert.deepEqual(readdirSync(recordings), [], 'nothing is left behind on the disk');
  console.log('ok   everything is on its layer, in step, with the cut');

  // The originals. B has none, C was away in between, so its one original replaces both parts.
  for (const n of [0, 2]) {
    await camera.waitForFunction((id) => window.phones[id].own?.file, n);
    const { take, project, bytes } = await camera.evaluate(async (id) => { const { own } = window.phones[id]; const b = new Uint8Array(await own.file.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return { take: own.take, project: own.project, bytes: btoa(s) }; }, n);
    const head = { format: 1, app: 'creatorcam', take: { id: take, project, device: `cam${n}` }, files: [{ name: `${NAMES[n]} full.webm` }] };
    await send(url, `take${n}`, NAMES[n], [['creatorcam.json', Buffer.from(JSON.stringify(head))], ['media/0', Buffer.from(bytes, 'base64')]]);
    console.log(`     ${await told(new RegExp(`${NAMES[n]} full`))}`);
  }
  await page.waitForTimeout(1000);
  if (process.env.KEEP_FILES) await keep(page);
  now = await saved(page);
  const file = (i) => now.media.find((m) => m.id === i.media);
  for (const name of ['Phone A', 'Phone C']) assert.ok(on(trackOf(name).id).every((i) => file(i).width === 1280), `${name} has its original. There is: ${on(trackOf(name).id).map((i) => `${i.name} (${file(i).width} wide) at ${i.at.toFixed(2)} from ${i.start.toFixed(2)}`).join(', ')}`);
  assert.ok(on(cut.id).filter((i) => i.name.startsWith('Phone C')).every((i) => file(i).width === 1280), 'also in the cut');
  // The same moment of the phones has to be at the same moment of the timeline. Both heard the same clicks, so their files tell how far they are apart.
  const lag = await camera.evaluate(async () => {
    const [a, b] = await Promise.all([0, 2].map(async (n) => {
      const sound = (await new OfflineAudioContext(1, 8000, 8000).decodeAudioData(await window.phones[n].own.file.arrayBuffer())).getChannelData(0);
      return Float32Array.from({ length: Math.floor(sound.length / 16) }, (_, i) => { let sum = 0; for (let k = i * 16; k < i * 16 + 16; k++) sum += Math.abs(sound[k]); return sum; });
    }));
    const guess = Math.round((window.phones[2].own.at - window.phones[0].own.at) / 2);
    let best = [-1, 0];
    for (let d = guess - 300; d <= guess + 300; d++) { let sum = 0; for (let i = Math.max(0, -d); i < b.length && i + d < a.length; i++) sum += b[i] * a[i + d]; if (sum > best[0]) best = [sum, d]; }
    return best[1] / 500; // second 0 of phone C is this second of phone A
  });
  const zero = [on(trackOf('Phone A').id)[0], ...on(trackOf('Phone C').id)].map((i, k) => (k ? lag : 0) + i.start - i.at);
  console.log(`     apart: ${zero.map((z) => Math.round((z - zero[0]) * 1000)).join(', ')} ms`);
  assert.ok(zero.every((z) => Math.abs(z - zero[0]) < 0.03), 'the originals are in step');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await shot(page, 'studio-originals');
  console.log('ok   the originals take the place of the live copies');

  // The keys after the recording: with the studio closed they change the cut at the playhead.
  await studio.getByRole('button', { name: 'Close the live studio' }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowRight'); // no two devices start in the same moment
  await page.keyboard.press('1');
  await page.waitForTimeout(1200);
  now = await saved(page);
  assert.ok(on(cut.id)[0].name.startsWith('Phone A') && on(cut.id)[0].at < 6);
  console.log('ok   a key changes the camera of the cut');

  // The app dies in the middle of a recording.
  await page.getByRole('button', { name: /^Live studio/ }).click();
  await studio.getByRole('button', { name: 'Record', exact: true }).click();
  await page.locator('.clip--live').first().waitFor();
  await page.waitForTimeout(5000);
  const before = now.project.items.length;
  // The whole tree: Playwright only knows the starter, and the app would live on behind it.
  execFileSync('taskkill', ['/PID', String(await app.evaluate(() => process.pid)), '/T', '/F'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 3000)); // its helpers end a moment later, and until then the app counts as open
  assert.ok(readdirSync(recordings).length >= 2, 'the recording is on the disk');
  app = await launch();
  page = await app.firstWindow();
  await watch(page);
  await page.getByText('A recording that was cut off is on the timeline again').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  now = await saved(page);
  assert.ok(now.project.items.length > before);
  assert.deepEqual(readdirSync(recordings), []);
  await shot(page, 'studio-back');
  console.log('ok   a recording survives a crash');
  assert.deepEqual(errors, []);
} catch (e) {
  console.error('FAIL', e, errors);
  await shot(app.windows()[0], 'studio-failed').catch(() => {});
  process.exitCode = 1;
} finally {
  await chrome?.close();
  // During a recording the app would ask before it closes, and a failed test would hang there.
  if (process.exitCode) try { execFileSync('taskkill', ['/PID', String(await app.evaluate(() => process.pid)), '/T', '/F'], { stdio: 'ignore' }); } catch { /* it is gone already */ }
  await app.close().catch(() => {});
  try { rmSync(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch { /* Windows still holds a file of it */ }
}
