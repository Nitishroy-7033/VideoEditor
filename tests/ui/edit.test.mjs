import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { launch, openApp } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

describe('edit', { concurrency: true }, () => {
  test('a speed curve is chosen in the panel, and playback follows it', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.page.getByRole('tab', { name: 'File', exact: true }).click();
    await app.pick('Speed curve', 'up');
    assert.equal((await app.ed((e) => e.project.items[0].ramp)).length, 2);
    // The cut of the file at 3 s is now somewhere else. Before it are bars, behind it is the other scene.
    // From 0.6 to 3 times as fast over 6 s: the time to a place in the file is ln(speed there / 0.6) / 0.4.
    const cut = Math.log(1.8 / 0.6) / 0.4;
    await app.seek(cut - 0.3);
    assert.deepEqual((await app.color(0.08, 0.5)).slice(0, 3).map((v) => v > 128), [true, false, false], 'the red bar before the cut');
    await app.seek(cut + 0.3);
    assert.notDeepEqual((await app.color(0.08, 0.5)).slice(0, 3).map((v) => v > 128), [true, false, false], 'the other scene after it');
    await app.shot('edit-ramp');
    await app.healthy();
  });

  test('numbers change when they are dragged: the box, its label and the time', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.view('Color');
    const { page } = app;
    const brightness = () => app.ed((e) => e.project.items[0].adjust?.brightness ?? 0);
    const drag = async (el, dx, keys = []) => {
      await el.scrollIntoViewIfNeeded(); // the panel is longer than the window
      const box = await el.boundingBox();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (const k of keys) await page.keyboard.down(k);
      for (let i = 1; i <= 5; i++) await page.mouse.move(x + (dx * i) / 5, y);
      for (const k of keys) await page.keyboard.up(k);
      await page.mouse.up();
    };
    await page.getByRole('button', { name: 'Open Advanced' }).click();
    const box = page.getByLabel('Brightness value');
    await drag(box, 40);
    assert.equal(await brightness(), 20, 'one step for each 2 pixels');
    await drag(box, -20, ['Shift']);
    assert.equal(await brightness(), -80, 'Shift: 10 steps for each 2 pixels');
    await drag(page.locator('.srow__label .scrub', { hasText: 'Brightness' }), 400);
    assert.equal(await brightness(), 100, 'the label drags too, and stops at the highest value');
    // A click without a move types, as before.
    await box.click();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Brightness value');
    await page.keyboard.type('5');
    await page.keyboard.press('Enter');
    assert.equal(await brightness(), 5);
    // The time of the playhead moves one frame for each 2 pixels.
    await app.seek(1);
    await drag(page.locator('.timecode .scrub'), 60);
    const t = await app.ed((e) => e.engine.time);
    assert.ok(Math.abs(t - 2) < 0.02, `the playhead is at ${t}, not 2`);
    await app.healthy();
  });

  test('a slider gets keyframes with its diamond', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.view('Color');
    await app.page.getByRole('button', { name: 'Open Advanced' }).click();
    const slider = app.page.getByLabel('Brightness value');
    await app.seek(0.5);
    await app.page.getByLabel('Keyframe for Brightness').click({ force: true });
    await app.seek(2.5);
    await slider.fill('-100');
    await slider.press('Enter');
    assert.equal((await app.ed((e) => e.project.items[0].auto['adjust.brightness'])).length, 2);
    const dark = (await app.color(0.45, 0.2))[0];
    await app.seek(0.5);
    const light = (await app.color(0.45, 0.2))[0];
    assert.ok(light > dark + 50, `${light} is not much lighter than ${dark}`);
    await app.shot('color-keyframes');
    await app.healthy();
  });
});
