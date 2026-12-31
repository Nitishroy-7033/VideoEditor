// Tests the built desktop app together with a phone: connects, sends a project over the network, and looks at what opens.
// Run: npm run test:phone. It uses files that npm run test:ui makes, and its own empty storage. The phone is played by tests/phone.mjs.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron, chromium } from 'playwright-core';
import { connect, send, trip } from '../tests/phone.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILES = join(tmpdir(), 'video-editor-tests');
if (!existsSync(join(FILES, 'scenes.mp4'))) { console.error('Run npm run test:ui first, it makes the test files'); process.exit(1); }
const own = mkdtempSync(join(tmpdir(), 'video-editor-phone-'));
const data = join(own, 'data');
const app = await _electron.launch({ executablePath: electronPath, args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${data}`], cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined } });
let chrome;
const shot = (page, name) => page.screenshot({ path: join(ROOT, 'test-results', `${name}.png`) });
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/^INFO: /.test(m.text())) errors.push(m.text()); });
  await page.getByRole('button', { name: 'Connect phone' }).click();
  await page.getByRole('radio', { name: 'CreatorCam: I have the app' }).click();
  await page.getByRole('img', { name: 'Code for the phone' }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'phone-connect');
  const { url } = await page.evaluate(() => window.desktop.linkOpen(false));
  console.log('ok   shows a code');

  const parts = trip((n) => readFileSync(join(FILES, n)));
  assert.deepEqual((await send(url, 'trip', 'Trip from the phone', parts, 1 << 18)).done, { ok: true });
  await page.locator('.clip', { hasText: 'scenes' }).first().waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.clip').count(), 5);
  await page.waitForTimeout(1500);
  await shot(page, 'phone-project');
  assert.deepEqual(readdirSync(join(data, 'from-phone')), [], 'nothing is left behind');
  console.log('ok   a sent project opens');


  const phone = await connect(url);
  const list = (await phone.ask({ do: 'ask', what: 'luts' })).answer;
  assert.deepEqual(list.map((l) => l.name), ['Only red']);
  const { answer } = await phone.ask({ do: 'ask', what: `lut:${list[0].id}` });
  assert.deepEqual([...Buffer.from(answer.rgb, 'base64').subarray(0, 6)], [200, 0, 0, 200, 0, 0]);
  phone.socket.end();
  console.log('ok   the phone gets the LUTs');

  // The shoot list: the phone sees the missing shot, and its clip lands there.
  await page.locator('.clip', { hasText: 'photo' }).first().click();
  await page.keyboard.press('Home');
  await page.getByRole('button', { name: 'More of the library' }).click();
  await page.getByRole('menuitem', { name: 'Phone' }).click();
  await page.getByRole('button', { name: 'Ask for a shot at the playhead' }).click();
  await page.getByRole('textbox', { name: 'What to record in shot 1' }).fill('The sea');
  await page.keyboard.press('Enter');
  const asker = await connect(url);
  const wanted = (await asker.ask({ do: 'ask', what: 'shots' })).answer;
  asker.socket.end();
  assert.equal(wanted.project.name, 'Trip from the phone');
  assert.deepEqual(wanted.shots.map((s) => s.text), ['The sea']);
  const made = { format: 1, app: 'creatorcam', shot: { id: wanted.shots[0].id, project: wanted.project.id }, files: [{ name: 'The sea.mp4' }] };
  await send(url, 'shot1', 'The sea', [['creatorcam.json', Buffer.from(JSON.stringify(made))], ['media/0', readFileSync(join(FILES, 'scenes.mp4'))]]);
  await page.locator('.clip', { hasText: 'The sea' }).first().waitFor({ timeout: 30000 });
  assert.equal(await page.getByRole('textbox', { name: 'What to record in shot 1' }).count(), 0, 'the shot is off the list');
  await shot(page, 'phone-shots');
  console.log('ok   a clip for the shoot list lands at its place');

  // Two phones as live cameras. Chrome plays them: a real connection, with the same sound in both.
  chrome = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const camera = await (await chrome.newContext()).newPage();
  await camera.goto(`file://${join(FILES, 'photo.png').replaceAll('\\', '/')}`);
  const names = ['Phone A', 'Phone B'];
  const offers = await camera.evaluate(async (all) => {
    const mic = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: true }); // also lets the real addresses into the offer
    // Clicks at uneven times, so there is only one place where they fit.
    const ac = new AudioContext();
    const out = ac.createMediaStreamDestination();
    [0.4, 1.1, 1.5, 2.6, 3.0, 3.9, 4.3, 5.7, 6.2, 7.4, 8.1, 9.3, 10, 11.6, 12.1, 13.7, 14.2, 15.8, 17, 18.3, 19.9, 21, 22.6, 24].forEach((t, i) => {
      const [o, g] = [ac.createOscillator(), ac.createGain()];
      o.frequency.value = 300 + ((i * 370) % 1700); g.gain.value = 0.5;
      o.connect(g).connect(out); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.15);
    });
    window.heard = [];
    window.pcs = [];
    return Promise.all(all.map(async (_, n) => {
      const pc = new RTCPeerConnection();
      window.pcs.push(pc);
      pc.addTransceiver(mic.getVideoTracks()[0].clone(), { direction: 'sendonly' });
      pc.addTransceiver(out.stream.getAudioTracks()[0], { direction: 'sendonly' });
      const ctl = pc.createDataChannel('ctl');
      // Phone A is a CreatorCam of today. Phone B is an older one: it does not know a preview, and sends its picture only while it is on air.
      const video = pc.getSenders()[0].track;
      video.enabled = false;
      const tell = (onAir) => ctl.send(JSON.stringify({ state: { camera: { facing: 'back' }, onAir, ...(n === 0 && { held: false }) } }));
      let [onAir, preview] = [false, false];
      ctl.onopen = () => tell(false);
      ctl.onmessage = (e) => {
        const c = JSON.parse(e.data);
        window.heard.push([n, c]);
        if (n === 0 && 'preview' in c) preview = c.preview;
        if ('onAir' in c) tell(onAir = c.onAir);
        video.enabled = onAir || preview;
      };
      await pc.setLocalDescription(await pc.createOffer());
      while (pc.iceGatheringState !== 'complete') await new Promise((r) => setTimeout(r, 50));
      return pc.localDescription.sdp;
    }));
  }, names);
  for (const [n, offer] of offers.entries()) {
    const line = await connect(url);
    const { answer: got } = await line.ask({ do: 'ask', what: `live:${JSON.stringify({ id: `cam${n}`, name: names[n], offer })}` });
    line.socket.end();
    assert.ok(got?.answer, 'OneClick answers the camera');
    await camera.evaluate(([i, sdp]) => window.pcs[i].setRemoteDescription({ type: 'answer', sdp }), [n, got.answer]);
  }
  const record = page.getByRole('button', { name: 'Record 2 cameras' });
  await record.waitFor({ timeout: 15000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.livecam video')].filter((v) => v.videoWidth > 0 && v.currentTime > 0).length === 2, null, { timeout: 15000 });
  /** The last thing each phone heard about its lock. */
  const locks = () => camera.evaluate(() => [0, 1].map((n) => window.heard.filter(([m, c]) => m === n && 'onAir' in c).at(-1)?.[1].onAir));
  assert.deepEqual(await locks(), [undefined, undefined], 'a phone that is only shown is not locked');
  assert.equal(await camera.evaluate(() => window.heard.filter(([, c]) => c.preview).length), 2, 'both are asked for a preview');
  await record.click();
  await page.waitForTimeout(1000);
  assert.deepEqual(await locks(), [true, true], 'the recording locks them');
  await page.locator('.livecam').first().scrollIntoViewIfNeeded();
  await shot(page, 'phone-live');
  await page.waitForTimeout(6000);
  await page.getByRole('button', { name: /^Stop/ }).click();
  await page.getByText(/^Recorded 2 .*in step/).waitFor({ timeout: 40000 });
  const boxes = await page.locator('.clip', { hasText: /^Phone [AB]/ }).evaluateAll((all) => all.map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.top, r.width]; }));
  assert.equal(boxes.length, 2);
  assert.deepEqual(await locks(), [false, false], 'after the recording they are free');
  assert.ok(Math.abs(boxes[0][0] - boxes[1][0]) < 60 && boxes[0][1] !== boxes[1][1] && boxes[0][2] > 20, `one over the other: ${JSON.stringify(boxes)}`);
  await shot(page, 'phone-recorded');
  console.log('ok   two phones are live and recorded in step');

  // The record view: the phones that are live come in by themselves, and their picture is there before anything starts.
  await page.getByRole('button', { name: 'Home: all projects' }).click();
  await page.getByRole('button', { name: 'Record or go live' }).click();
  const side = page.getByRole('region', { name: 'Sources' });
  const props = page.getByRole('region', { name: 'Properties' });
  const row = (name) => side.locator('.srcrow', { hasText: name });
  const older = page.getByText('Update CreatorCam on the phone to see it here');
  for (const name of names) await row(name).waitFor();
  /** A phone that sends nothing is black here. */
  const seen = (count) => page.waitForFunction((n) => [...document.querySelectorAll('.recview__frame video')].filter((v) => {
    if (!v.videoWidth) return false;
    const c = new OffscreenCanvas(32, 18).getContext('2d');
    c.drawImage(v, 0, 0, 32, 18);
    return c.getImageData(0, 0, 32, 18).data.some((x, i) => i % 4 < 3 && x > 60);
  }).length === n, count);
  const lockIs = (n, on) => camera.waitForFunction(([m, v]) => window.heard.filter(([k, c]) => k === m && 'onAir' in c).at(-1)?.[1].onAir === v, [n, on], { timeout: 15000 });
  await seen(1);
  assert.deepEqual(await locks(), [false, false]);
  await shot(page, 'phone-preview');
  console.log('ok   the record view shows a live phone before the start, without a lock');

  // An older CreatorCam cannot send a preview. The picture says so, and the phone can be locked by hand.
  await props.getByRole('group', { name: 'Settings of Phone B' }).waitFor(); // the last one that came in is chosen
  await older.waitFor();
  await row('Phone A').getByRole('switch').click(); // it lies over the other one
  await props.getByRole('button', { name: 'Lock and show' }).scrollIntoViewIfNeeded();
  await shot(page, 'phone-older');
  await row('Phone A').getByRole('switch').click();
  await props.getByRole('button', { name: 'Lock and show' }).click();
  await lockIs(1, true);
  await seen(2);
  await props.getByRole('button', { name: 'Unlock phone' }).click();
  await lockIs(1, false);
  await older.waitFor();
  console.log('ok   an older phone says that it needs an update');

  // A phone that was removed stays away. The window needs no code for a linked phone, and offers it again.
  await props.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.waitForTimeout(500);
  assert.equal(await row('Phone B').count(), 0, 'a removed phone does not come back by itself');
  await side.getByRole('button', { name: 'Add a source' }).click();
  await page.getByRole('radio', { name: 'Kind of source: Phone' }).click();
  await page.getByRole('button', { name: 'Connect phone' }).click();
  const box = page.getByRole('dialog', { name: 'Connect phone' });
  await box.getByText('Connected with Test phone').waitFor();
  assert.equal(await box.getByRole('img', { name: 'Code for the phone' }).count(), 0);
  await shot(page, 'phone-linked');
  await box.getByRole('button', { name: 'Show the code' }).click();
  await box.getByRole('img', { name: 'Code for the phone' }).waitFor();
  await box.getByRole('button', { name: 'Hide the code' }).click();
  assert.equal(await box.getByRole('img', { name: 'Code for the phone' }).count(), 0);
  assert.equal(await box.getByRole('radiogroup', { name: 'Use the phone for' }).count(), 0, 'the choice is in Properties now');
  // A live phone is added with video and audio. Properties chooses what it is used for.
  await box.getByRole('button', { name: 'Add Phone B' }).click();
  await props.getByRole('radio', { name: 'Use the phone for: Both' }).waitFor();
  await props.getByRole('radio', { name: 'Use the phone for: Audio' }).click();
  await props.getByRole('radio', { name: 'Use the phone for: Audio', checked: true }).waitFor();
  await shot(page, 'phone-audio');
  await props.getByRole('radio', { name: 'Use the phone for: Video' }).click();
  await props.getByRole('radio', { name: 'Use the phone for: Video', checked: true }).waitFor();
  console.log('ok   a linked phone hides the code');

  // The recording locks the phones of its scene, and only these. The end gives them back.
  await props.getByRole('button', { name: 'Remove', exact: true }).click();
  const picture = page.getByRole('region', { name: 'Picture' });
  await picture.getByRole('button', { name: 'Record', exact: true }).click();
  await lockIs(0, true);
  await page.waitForTimeout(2000);
  assert.deepEqual(await locks(), [true, false]);
  await picture.getByRole('button', { name: /^Stop/ }).click();
  await lockIs(0, false);
  assert.equal(await row('Phone B').count(), 0, 'the start does not bring a removed phone back');
  console.log('ok   a recording locks the phone, and its end gives it back');

  const fresh = await page.evaluate(() => window.desktop.linkOpen(true));
  assert.notEqual(fresh.url, url);
  const old = new URL(url).searchParams.get('k');
  const stranger = await connect(fresh.url, Buffer.from(old, 'base64url'));
  await assert.rejects(stranger.ask({ do: 'hello' }), /closed/);
  console.log('ok   an old code does not work any more');
  assert.deepEqual(errors, []);
} catch (e) {
  console.error('FAIL', e);
  await shot(app.windows()[0], 'phone-failed').catch(() => {});
  process.exitCode = 1;
} finally {
  await chrome?.close();
  await app.close();
  rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
