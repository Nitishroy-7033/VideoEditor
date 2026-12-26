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
    await app.page.getByLabel('Speed curve', { exact: true }).selectOption('up');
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

  test('a slider gets keyframes with its diamond', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.view('Color');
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
