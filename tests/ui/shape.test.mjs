import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, pixel, probe, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const near = (a, b, by = 40) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= by), `${a} is not about ${b}`);
/** Red on green, 16:9, exported small. */
async function start(output = {}) {
  const app = await openApp(browser, { files: ['green.mp4'] });
  await app.ed((e, o) => {
    e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, end: 1 })) }));
    e.setSelected(null);
    e.setSettings({ exportShort: 180, exportFps: 12, output: { preset: 'custom', ...o } });
  }, output);
  await app.view('Export');
  return app;
}
const now = (app) => saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click());
const finished = (app) => app.page.evaluate(async () => (await import('/src/engine/queue.ts')).queue.finished.map(({ name, log, warnings }) => ({ name, log, warnings })));

describe('another shape', { concurrency: true }, () => {
  test('fill cuts the sides, the others keep the whole scene, and nothing is stretched', async () => {
    const app = await start();
    await app.pick('Shape', '9:16');
    await app.pick('How it fits', 'crop');
    await app.shot('export-shape');
    let file = await now(app);
    let { video } = probe(file);
    assert.deepEqual([video.width, video.height], [180, 320]);
    near(pixel(file, 0.5, 0.5, 0.5), [255, 0, 0]);
    near(pixel(file, 0.5, 0.5, 0.05), [0, 177, 64]);

    await app.pick('How it fits', 'color');
    await app.page.getByRole('textbox', { name: 'Color of the sides' }).fill('#0000FF');
    await app.page.keyboard.press('Enter');
    file = await now(app);
    near(pixel(file, 0.5, 0.5, 0.1), [0, 0, 255]);
    near(pixel(file, 0.5, 0.5, 0.5), [255, 0, 0]);
    near(pixel(file, 0.5, 0.1, 0.5), [0, 177, 64]);

    await app.pick('How it fits', 'blur');
    file = await now(app);
    const [r, g, b] = pixel(file, 0.5, 0.05, 0.05);
    assert.ok(g > 60 && r < 90 && b < 90, `behind it is the soft green: ${r} ${g} ${b}`);

    await app.pick('How it fits', 'manual');
    await app.page.getByRole('slider', { name: 'Left, right' }).fill('0');
    file = await now(app);
    near(pixel(file, 0.5, 0.5, 0.5), [0, 177, 64]);
    const [done] = await finished(app);
    assert.match(done.log, /Checked: MP4, H\.264, 180 x 320/);
    assert.equal(done.warnings, 0);
    await app.healthy();
  });

  test('it follows what is in the picture, and the project keeps that', async () => {
    const app = await openApp(browser, { files: ['mover.mp4'] });
    await app.view('Export');
    await app.pick('Shape', '9:16');
    await app.page.getByRole('button', { name: 'Look for them now' }).click();
    await app.page.waitForFunction(() => window.editor.project.looks?.length > 1 || window.editor.toast?.ok === false, null, { timeout: 60000 });
    const looks = await app.ed((e) => e.project.looks);
    assert.ok(looks.at(-1).x > looks[0].x + 0.1, `it moves to the right with the square: ${JSON.stringify([looks[0], looks.at(-1)])}`);
    await app.healthy();
  });

  test('several places at once, each in its own shape, with files for the subtitles', async () => {
    const app = await start({ subs: 'srt' });
    await app.ed((e) => { e.captionText('hello there', 40); e.setSelected(null); });
    await app.page.getByRole('button', { name: 'Open Several places at once' }).click();
    for (const name of ['TikTok', 'Instagram Feed']) await app.page.getByRole('button', { name, exact: true }).click();
    const files = [];
    app.page.on('download', (d) => files.push(d));
    await app.page.getByRole('button', { name: 'Make 2 now' }).click();
    await app.page.evaluate(async () => { window.exportQueue = (await import('/src/engine/queue.ts')).queue; });
    await app.page.waitForFunction(() => window.exportQueue.finished.length === 2, null, { timeout: 90000 });
    await app.page.waitForTimeout(500);
    const made = Object.fromEntries(await Promise.all(files.map(async (d) => [d.suggestedFilename(), await d.path()])));
    const names = Object.keys(made).sort();
    assert.equal(names.length, 4, names.join());
    const size = (part) => { const { video } = probe(made[names.find((n) => n.includes(part) && n.endsWith('.mp4'))]); return [video.width, video.height]; };
    assert.deepEqual(size('TikTok'), [1080, 1920]);
    assert.deepEqual(size('Feed'), [1080, 1350]);
    assert.match(readFileSync(made[names.find((n) => n.endsWith('.srt'))], 'utf8'), /hello there/);
    await app.healthy();
  });

  test('own presets, no sound, a profile for old devices, and MP3', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, end: 1 })) })));
    await app.ed((e) => e.setSettings({ exportShort: 180, exportFps: 12, output: { preset: 'custom', silent: true, profile: 'base' } }));
    await app.view('Export');
    let got = probe(await now(app));
    assert.equal(got.audio, undefined);
    assert.match(got.video.profile, /Baseline/);
    await app.page.getByRole('button', { name: 'Open Own choices' }).click();
    await app.page.getByRole('textbox', { name: 'Name of the choices' }).fill('Tiny');
    await app.page.locator('.exportform').getByRole('button', { name: 'Save', exact: true }).click();
    await app.ed((e) => e.setSettings({ exportShort: 360, output: { preset: 'custom', sound: 'mp3' } }));
    got = probe(await now(app));
    assert.equal(got.audio.codec_name, 'mp3');
    await app.page.getByRole('button', { name: /^Tiny/ }).click();
    assert.equal(await app.ed((e) => e.settings.exportShort), 180);
    await app.healthy();
  });

  test('a damaged file does not count as done', async () => {
    const app = await start();
    const said = await app.page.evaluate(async () => {
      const { checkFile } = await import('/src/engine/check.ts');
      const { NORMAL } = await import('/src/model/output.ts');
      const data = new Uint8Array(5000).fill(7);
      const read = async (at, long) => data.subarray(at, at + long);
      return checkFile({ read }, data.length, { output: NORMAL, width: 320, height: 180, seconds: 1, sound: false }).then(() => 'fine', (e) => e.message);
    });
    assert.match(said, /cannot be opened/);
  });
});
