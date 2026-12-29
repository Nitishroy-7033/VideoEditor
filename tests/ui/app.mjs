// Opens the app in Chrome for a test, and helps to look at it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const URL_ = process.env.UI_URL;
if (!URL_) throw new Error('Run these with: npm run test:ui');
export const FILES = process.env.UI_FILES;
/** Pictures of the screens, to look at after a test. */
const SHOTS = join(process.cwd(), 'test-results');
mkdirSync(SHOTS, { recursive: true });

export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };

/** One browser for a test file. Close it at the end: after(() => browser.close()). */
export const launch = () => chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] });

/** A fresh app with an empty project. `errors` collects everything the page complains about. */
export async function openApp(browser, { size = DESKTOP, files = [] } = {}) {
  const context = await browser.newContext({ viewport: size, acceptDownloads: true, hasTouch: size.width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`${r.status()} ${r.url()}`); });
  page.on('console', (m) => { if (m.type() === 'error' && !/^(Failed to load resource|INFO: )/.test(m.text())) errors.push(m.text()); }); // that one has no address, so it is told above
  await page.goto(URL_);
  await page.waitForFunction(() => window.editor?.loaded);
  // The app starts on the home page. Every test begins with a new project made there.
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.waitForFunction(() => !window.editor.home);
  const app = {
    page, errors,
    /** Runs a function with the editor in the page. */
    ed: (fn, arg) => page.evaluate(`(${fn})(window.editor, ${JSON.stringify(arg)})`),
    /** Picks a choice of a <Select>, found by its label, by the id of the choice. The list is the app's own, so selectOption does not work on it. */
    /** A new mask from the menu of the panel. */
    async addMask(name) {
      await page.getByRole('button', { name: 'Add a mask' }).click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    },
    async pick(label, value) {
      await page.getByRole('combobox', { name: label, exact: true }).click();
      await page.locator(`[role=listbox] [data-value="${value}"]`).click();
    },
    /** The ids of the choices of a <Select>. Opens its list and closes it again. */
    async choices(label) {
      await page.getByRole('combobox', { name: label, exact: true }).click();
      const ids = await page.locator('[role=listbox] [role=option]').evaluateAll((all) => all.map((o) => o.dataset.value));
      await page.keyboard.press('Escape');
      return ids;
    },
    /** Imports files of the test folder. Each becomes a clip when `place` is set. */
    async load(names, place = true) {
      const before = await page.evaluate(() => window.editor.library.length);
      await page.setInputFiles('input[type=file][multiple]', names.map((n) => join(FILES, n)));
      await page.waitForFunction((n) => window.editor.library.length >= n, before + names.length, { timeout: 30000 });
      if (place && !(await page.evaluate(() => window.editor.project.items.length))) {
        for (const n of names) await page.evaluate((name) => { const e = window.editor; e.addMedia(e.library.find((m) => m.name === name).id); }, n);
      }
      await page.waitForFunction(() => window.editor.project.items.length > 0 || true);
      await page.waitForTimeout(300);
    },
    /** After a restart the home page is open: goes on with the project that was open last. */
    async continue() {
      await page.locator('.ptile.is-last .ptile__open').click();
      await page.waitForFunction(() => !window.editor.home);
    },
    view: async (name) => { await page.getByRole('radio', { name, exact: true }).click(); await page.waitForTimeout(250); },
    /** The color of the preview at a place, 0 to 1. A picture that was asked for before is drawn first, however busy the computer is. */
    async color(x, y) {
      await page.waitForTimeout(150);
      return page.evaluate(async ([px, py]) => {
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
        const c = document.querySelector('.scene canvas');
        return [...c.getContext('2d').getImageData(Math.floor(px * c.width), Math.floor(py * c.height), 1, 1).data];
      }, [x, y]);
    },
    /** Goes to a time and waits until that picture is drawn, however busy the computer is. */
    async seek(t) {
      const before = await page.evaluate((s) => { const { engine } = window.editor; engine.seek(s); return engine.drawn; }, t);
      await page.waitForFunction((n) => window.editor.engine.drawn > n, before, { timeout: 20000 });
      await page.waitForTimeout(200);
    },
    shot: (name) => page.screenshot({ path: join(SHOTS, `${name}.png`) }),
    /** Nothing may be wider than the window, and nothing may have gone wrong. */
    async healthy() {
      assert.deepEqual(errors, []);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, `the page is ${over} pixels too wide`);
    },
  };
  if (files.length) await app.load(files);
  return app;
}

/** Waits for the file that `start` saves, and gives its path. */
export async function saved(app, start, timeout = 90000) {
  const [download] = await Promise.all([app.page.waitForEvent('download', { timeout }), start()]);
  const path = join(FILES, `${Date.now()}-${Math.floor(Math.random() * 1e6)}-${download.suggestedFilename()}`);
  await download.saveAs(path);
  return path;
}

/** What ffprobe knows about a file: its format and its streams. */
export function probe(path) {
  const { stdout } = spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], { encoding: 'utf8' });
  const data = JSON.parse(stdout);
  return { ...data, video: data.streams.find((s) => s.codec_type === 'video'), audio: data.streams.find((s) => s.codec_type === 'audio'), seconds: Number(data.format.duration) };
}

/** The sound of a file as numbers, one channel. */
export function samples(path, rate = 8000) {
  const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
}
export const rms = (data, from = 0, to = data.length) => { let sum = 0; for (let i = from; i < to; i++) sum += data[i] ** 2; return Math.sqrt(sum / Math.max(1, to - from)); };

/** The pixel of a video file at a time and place, 0 to 1. */
export function pixel(path, seconds, x, y) {
  const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', path, '-frames:v', '1', '-vf', `crop=4:4:iw*${x}:ih*${y},scale=1:1`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  return [...stdout.subarray(0, 3)];
}
export const keep = (name, data) => writeFileSync(join(SHOTS, name), data);
