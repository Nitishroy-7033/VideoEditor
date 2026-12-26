import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

// Every test has its own page, so they run at the same time.
describe('shell', { concurrency: true }, () => {

test('every screen opens and keeps the project, the time and the selection', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  const id = await app.ed((e) => { e.setSelected(e.project.items[0].id); return e.project.items[0].id; });
  await app.seek(2);
  assert.equal(await app.ed((e) => e.view), 'edit', 'Edit is the first screen');
  for (const [name, view] of [['Audio', 'audio'], ['Color', 'color'], ['Effects', 'effects'], ['Export', 'export'], ['Edit', 'edit']]) {
    await app.view(name);
    const now = await app.ed((e) => ({ view: e.view, id: e.item?.id, time: e.engine.time, count: e.project.items.length }));
    assert.deepEqual(now, { view, id, time: 2, count: 1 }, name);
    assert.ok(await app.page.locator('.scene canvas').isVisible(), `${name} shows the preview`);
    assert.ok(await app.page.locator('.tl').isVisible(), `${name} shows the timeline`);
    await app.shot(`desktop-${view}`);
    await app.healthy();
  }
});

test('J, K and L play backwards, stop and play', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  await app.ed((e) => e.setSelected(null));
  await app.seek(3);
  const at = () => app.ed((e) => ({ time: e.engine.time, playing: e.engine.playing, rate: e.engine.rate }));
  await app.page.keyboard.press('l');
  // On a busy computer the first picture takes longer, so this waits for the time of the project, not for a clock.
  await app.page.waitForFunction(() => window.editor.engine.time > 3.1, null, { timeout: 15000 });
  await app.page.keyboard.press('k');
  const on = await at();
  assert.ok(on.time > 3.1 && !on.playing, JSON.stringify(on));
  await app.page.keyboard.press('j');
  await app.page.keyboard.press('j');
  assert.equal((await at()).rate, -2);
  await app.page.waitForFunction((t) => window.editor.engine.time < t, on.time - 0.3, { timeout: 15000 });
  await app.page.keyboard.press('k');
  const back = await at();
  assert.ok(back.time < on.time - 0.3 && !back.playing, JSON.stringify([on, back]));
  await app.healthy();
});

test('phone: every screen and every tool opens and fits', async () => {
  const app = await openApp(browser, { size: PHONE, files: ['scenes.mp4'] });
  await app.page.waitForFunction(() => { const c = document.querySelector('.scene canvas'); return c.getContext('2d').getImageData(c.width * 0.08, c.height / 2, 1, 1).data[0] > 128; }, null, { timeout: 15000 });
  await app.shot('phone-edit');
  const id = await app.ed((e) => e.project.items[0].id);
  for (const name of ['Edit', 'Audio', 'Color', 'Effects', 'Export']) {
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.view(name);
    assert.equal(await app.ed((e) => e.selected), id, `${name} keeps the selection`);
    await app.shot(`phone-${name.toLowerCase()}-clip`);
    const seen = ['Done', 'Split', 'Duplicate', 'Take sound', 'Copy colors', 'Delete', 'Settings'];
    // First the tools of the clip, then those that are there without one.
    for (const own of [true, false]) {
      if (!own) await app.ed((e) => e.setSelected(null));
      await app.page.waitForFunction((v) => !!window.editor.selected === v, own);
      const tools = await app.page.locator('.mb__tool span').allTextContents();
      for (const tool of tools.filter((t) => !seen.includes(t))) {
        seen.push(tool);
        const sheet = app.page.locator('.sheet');
        if (await sheet.count()) await sheet.getByRole('button', { name: 'Close', exact: true }).click();
        await app.page.locator('.mb__tool', { hasText: new RegExp(`^${tool}$`) }).click();
        await sheet.waitFor();
        assert.ok((await sheet.locator('.sheet__body').innerHTML()).length > 50, `${name} / ${tool} is empty`);
        const wide = await sheet.locator('.sheet__body').evaluate((b) => b.scrollWidth - b.clientWidth);
        assert.ok(wide <= 0, `${name} / ${tool} is ${wide} pixels too wide`);
        await app.page.waitForTimeout(250); // the sheet slides in
        await app.shot(`phone-${name}-${tool}`.toLowerCase().replaceAll(' ', '-'));
      }
      const sheet = app.page.locator('.sheet');
      if (await sheet.count()) await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    }
  }
  await app.healthy();
});
});
