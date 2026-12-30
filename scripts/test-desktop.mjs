// Tests the built desktop app: what works in Chrome can still be missing behind the address app://.
// Run: npm run test:desktop. It uses files that npm run test:ui makes, and its own empty storage.
// With the app.asar of a finished package it tests that one: node scripts/test-desktop.mjs release/win-unpacked/resources/app.asar
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILES = join(tmpdir(), 'video-editor-tests');
const video = ['face.mp4', 'scenes.mp4'].map((n) => join(FILES, n)).find(existsSync);
if (!video) { console.error('Run npm run test:ui first, it makes the test files'); process.exit(1); }
const voice = join(FILES, 'voice.wav');
const person = video.endsWith('face.mp4');

const own = mkdtempSync(join(tmpdir(), 'video-editor-desktop-'));
const app = await _electron.launch({ executablePath: electronPath, args: ['-r', './scripts/builtin-screen.cjs', process.argv[2] ?? '.', `--user-data-dir=${join(own, 'data')}`], cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined } });
const step = async (name, run) => { const from = Date.now(); const more = await run(); console.log(`ok   ${name}${more ? `: ${more}` : ''} (${((Date.now() - from) / 1000).toFixed(1)} s)`); };
const probe = (path) => {
  const { stdout } = spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], { encoding: 'utf8' });
  const data = JSON.parse(stdout);
  return `${data.streams.map((s) => s.codec_name).join(' + ')}, ${Number(data.format.duration).toFixed(2)} s`;
};
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/^INFO: /.test(m.text())) errors.push(m.text()); });
  await app.evaluate(({ dialog }, folder) => {
    dialog.showSaveDialog = async (_w, { defaultPath }) => ({ canceled: false, filePath: `${folder}/${defaultPath.split(/[\\/]/).pop()}` });
  }, own);
  const view = async (name) => { await page.getByRole('radio', { name, exact: true }).click(); await page.waitForTimeout(400); };
  const number = async (label, value) => { const box = page.getByLabel(`${label} value`, { exact: true }); await box.fill(String(value)); await box.press('Enter'); };
  const corner = () => page.evaluate(() => { const c = document.querySelector('.scene canvas'); return [...c.getContext('2d').getImageData(Math.round(c.width * 0.5) - Math.round(c.height * 0.45), Math.round(c.height * 0.1), 1, 1).data]; });

  await step('starts from the built files', async () => {
    assert.match(page.url(), /^app:/);
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    await page.locator('.scene canvas').waitFor();
  });
  await step('imports a video', async () => {
    await page.setInputFiles('input[type=file][multiple]', existsSync(voice) ? [video, voice] : [video]);
    await page.getByRole('button', { name: /^Add .*(face|scenes)/ }).first().click({ timeout: 15000 });
    await page.locator('.clip').first().waitFor();
    await page.locator('.clip').first().click();
  });
  if (person) {
    await step('finds the person', async () => {
      await view('Effects');
      await page.getByRole('tab', { name: 'Cutout' }).click();
      const before = await corner();
      await page.getByRole('switch', { name: 'Find the person' }).click();
      for (let i = 0; ; i++) {
        const now = await corner();
        if (now.some((v, k) => Math.abs(v - before[k]) > 20)) return `${before.slice(0, 3)} is ${now.slice(0, 3)} now`;
        assert.ok(i < 60, `the background is still ${now}`);
        await page.waitForTimeout(500);
      }
    });
  }
  await step('adds a sound of the starter pack', async () => {
    await view('Audio');
    await page.getByRole('button', { name: 'Add Doorbell', exact: true }).click();
    await page.locator('.clip', { hasText: 'Doorbell' }).waitFor();
  });
  await step('exports with sound effects', async () => {
    await view('Audio');
    if (existsSync(voice)) {
      await view('Edit');
      await page.getByRole('button', { name: /^Add .*voice/ }).first().click();
      await view('Audio');
      await page.locator('.clip', { hasText: 'voice' }).first().click();
      await page.getByRole('radio', { name: 'Sound controls: Advanced' }).click();
      await page.getByRole('button', { name: 'Open Sound effects' }).click();
      await number('Reverb', 40);
      await number('Pitch', 3);
    }
    await view('Export');
    await page.getByRole('button', { name: 'Export now' }).click();
    await page.getByText('made in').waitFor({ timeout: 120000 });
    const file = join(own, 'Project 1.mp4');
    assert.ok(existsSync(file), 'the file is there');
    assert.ok(!existsSync(`${file}.part`), 'the half file is gone');
    return probe(file);
  });
  if (existsSync(voice)) {
    await step('writes captions from the voice', async () => {
      await view('Edit');
      await page.getByRole('tab', { name: 'Captions', exact: true }).first().click();
      await page.getByRole('radio', { name: 'Quality: Fast' }).click();
      await page.getByRole('button', { name: 'Write what is said' }).click();
      const clip = page.locator('.clip', { hasText: /quick|fox/i }).first();
      await clip.waitFor({ timeout: 240000 });
      return (await clip.innerText()).trim();
    });
  }
  await page.screenshot({ path: join(ROOT, 'test-results', 'desktop-app.png') });
  assert.deepEqual(errors, []);
  console.log('ok   nothing went wrong in the page');
} catch (e) {
  await app.windows()[0]?.screenshot({ path: join(ROOT, 'test-results', 'desktop-app.png') }).catch(() => {});
  console.error('FAIL', e.message);
  process.exitCode = 1;
} finally {
  await app.close();
  rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
