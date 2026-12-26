import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, pixel, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

/** The files of the speech model are loaded from the internet once and then kept in the test folder. */
async function keepModel(page) {
  await page.context().route('https://huggingface.co/**', async (route) => {
    const file = join(FILES, `model-${route.request().url().replace(/[^\w.]+/g, '_').slice(-120)}`);
    if (!existsSync(file)) {
      const answer = await fetch(route.request().url());
      if (!answer.ok) return route.fulfill({ status: answer.status });
      writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
    }
    await route.fulfill({ body: readFileSync(file), headers: { 'access-control-allow-origin': '*' } });
  });
}
const lib = (app, name) => app.page.getByRole('tab', { name, exact: true }).first().click();
/** How many pixels of the picture have about this color. */
const count = (app, rgb) => app.page.evaluate((want) => {
  const c = document.querySelector('.scene canvas');
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (want.every((v, k) => Math.abs(data[i + k] - v) < 40)) n++;
  return n;
}, rgb);

describe('text', { concurrency: true }, () => {
  test('captions are written from a voice, word by word', { skip: !existsSync(join(FILES, 'voice.wav')) && 'no voice on this computer', timeout: 110000 }, async () => {
    const app = await openApp(browser, { files: ['voice.wav'] });
    await keepModel(app.page);
    await lib(app, 'Captions');
    await app.page.getByRole('radio', { name: 'Quality: Fast' }).click();
    await app.shot('captions-start');
    await app.page.getByRole('button', { name: 'Write what is said' }).click();
    await app.page.waitForFunction(() => window.editor.project.items.some((i) => i.caption) || window.editor.toast, null, { timeout: 100000 });
    const items = await app.ed((e) => e.project.items.filter((i) => i.caption).map((i) => ({ at: i.at, text: i.text.content, words: i.words })));
    const text = items.map((i) => i.text).join(' ').toLowerCase();
    assert.match(text, /quick brown fox/);
    assert.match(text, /video editor/);
    assert.ok(items.every((i) => i.words.length === i.text.split(/\s+/).length && i.words.every((w, k) => !k || w >= i.words[k - 1])));
    await app.page.getByRole('button', { name: 'Sing along' }).click();
    await app.seek(items[0].at + items[0].words[1] + 0.05);
    assert.ok(await count(app, [255, 225, 77]) > 100, 'the said word is yellow');
    await app.shot('captions-done');
    await app.healthy();
  });

  test('every look of a caption draws, and the said word moves', async () => {
    const app = await openApp(browser);
    await app.ed((e) => e.captionText('one two three four', 40));
    await lib(app, 'Captions');
    const length = await app.ed((e) => e.total);
    for (const [name, color] of [['Sing along', [255, 225, 77]], ['Highlight', [124, 58, 237]], ['Grow', [74, 222, 128]]]) {
      await app.page.getByRole('button', { name, exact: true }).click();
      const middle = async (t) => {
        await app.seek(t);
        return app.page.evaluate((want) => {
          const c = document.querySelector('.scene canvas');
          const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
          let [n, sum] = [0, 0];
          for (let i = 0; i < data.length; i += 4) if (want.every((v, k) => Math.abs(data[i + k] - v) < 40)) { n++; sum += (i / 4) % c.width; }
          return n ? sum / n : -1;
        }, color);
      };
      const [a, b] = [await middle(0.05), await middle(length - 0.1)];
      assert.ok(a > 0 && b > a + 50, `${name}: ${a} to ${b}`);
      await app.shot(`caption-${name.toLowerCase().replace(' ', '-')}`);
    }
    await app.page.getByRole('button', { name: 'One word', exact: true }).click();
    await app.seek(0.1);
    await app.shot('caption-one-word');
    await app.healthy();
  });

  test('names, stickers and emoji come with their own look and movement', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await lib(app, 'Text');
    await app.page.getByRole('button', { name: 'News', exact: true }).click();
    await app.seek(1);
    assert.ok(await count(app, [200, 16, 46]) > 1000, 'the red box of the name');
    await app.shot('text-name');
    await app.page.getByRole('button', { name: 'More of the library' }).click();
    await app.page.getByRole('menuitem', { name: 'Assets' }).or(app.page.getByRole('button', { name: 'Assets', exact: true })).first().click();
    await app.page.getByRole('button', { name: 'Sale', exact: true }).click();
    await app.page.waitForFunction(() => window.editor.project.items.some((i) => i.name === 'Sale.svg'));
    await app.page.getByRole('button', { name: 'Add 🔥' }).click();
    const items = await app.ed((e) => e.project.items.map((i) => [i.name, i.loop?.kind]));
    assert.ok(items.some(([n, l]) => n === 'Sale.svg' && l === 'swing') && items.some(([n, l]) => n === 'Emoji' && l === 'float'), JSON.stringify(items));
    await app.page.waitForTimeout(500);
    assert.ok(await count(app, [255, 194, 61]) > 500, 'the sticker is in the picture');
    await app.shot('stickers');
    await app.healthy();
  });

  test('the new transitions change the picture and end clean, also in the exported file', async () => {
    const app = await openApp(browser, { files: ['photo.png', 'green.mp4'] });
    const at = await app.ed((e) => { const i = e.project.items.find((x) => x.type === 'video'); e.setSelected(i.id); return i.at; });
    const scene = () => app.page.evaluate(() => { const c = document.querySelector('.scene canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 404) s = (s * 31 + d[i] * 3 + d[i + 1] * 5 + d[i + 2]) % 1e9; return s; });
    await app.seek(at + 1.5);
    for (const kind of ['whip', 'flash', 'glitch', 'pixels']) {
      await app.ed((e, k) => e.edit({ tIn: { kind: k, seconds: 1 } }), kind);
      await app.seek(at + 1.2);
      const after_ = await scene();
      await app.seek(at + 0.45);
      await app.shot(`transition-${kind}`);
      assert.notEqual(await scene(), after_, `${kind} ${JSON.stringify(await app.ed((e) => [e.engine.time, e.item?.tIn, e.item?.at]))}`);
      await app.seek(at + 1.2);
      assert.deepEqual((await app.color(0.05, 0.5)).slice(0, 3).map((v) => Math.round(v / 40)), [0, 4, 2], `${kind} ends with the clip as it is`);
    }
    await app.ed((e) => e.edit({ tIn: { kind: 'flash', seconds: 1 } }));
    await app.ed((e) => e.setExporting(true));
    const file = await saved(app, () => app.page.getByRole('dialog').getByRole('button', { name: 'Choose where to save' }).click());
    assert.ok(pixel(file, at + 0.42, 0.5, 0.5).every((v) => v > 215), 'white in the middle of the flash');
    await app.healthy();
  });

  test('phone: captions and stickers fit', async () => {
    const app = await openApp(browser, { size: PHONE, files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(null));
    for (const tool of ['Captions', 'Shapes', 'Text']) {
      await app.page.locator('.mb__tool', { hasText: tool }).click();
      await app.page.waitForTimeout(250);
      await app.shot(`phone-${tool.toLowerCase()}`);
      assert.ok(await app.page.locator('.sheet__body').evaluate((b) => b.scrollWidth <= b.clientWidth), tool);
      await app.page.locator('.sheet').getByRole('button', { name: 'Close', exact: true }).click();
    }
    await app.healthy();
  });
});
