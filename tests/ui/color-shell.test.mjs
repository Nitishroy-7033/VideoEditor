// The Color screen: its tools as panels that can stand anywhere, the bar over the preview, "Bypass", and the same tools on the phone.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const open = async (size) => {
  const app = await openApp(browser, { size, files: ['photo.png'] });
  await app.ed((e) => e.setSelected(e.project.items[0].id));
  await app.view('Color');
  return app;
};
const rail = (app, name) => app.page.getByRole('toolbar', { name: 'Color tools' }).getByRole('button', { name, exact: true });
const tab = (app, name) => app.page.locator('.dv-tab', { hasText: name });
const near = (a, b, by, text) => a.slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${text}: ${a} is not near ${b}`));
/** Nothing of a panel is cut off at its side. */
const fits = async (app, name, selector) => assert.ok(await app.page.locator(selector).first().evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${name} fits`);

describe('color workspace', { concurrency: 2 }, () => {
  test('a tool of the rail opens its panel, and only that one', async () => {
    const app = await open();
    assert.equal(await rail(app, 'Basic').getAttribute('aria-pressed'), 'true', 'Basic is the first one');
    const own = { Wheels: '.wheels', Curves: '.curves', HSL: '.panel-body--flow', LUTs: '.filters', Basic: '.panel-body--flow' };
    for (const [name, selector] of Object.entries(own)) {
      await rail(app, name).click();
      await app.page.locator(selector).first().waitFor();
      const lit = await app.page.locator('.rail__tool[aria-pressed=true]').allTextContents();
      assert.deepEqual(lit.sort(), [name, 'Scopes'].sort());
      await fits(app, name, selector);
      await app.shot(`color-tool-${name.toLowerCase()}`);
    }
    assert.equal(await app.page.getByLabel('Exposure value').count(), 1);
    assert.equal(await app.page.getByRole('button', { name: 'Skin', exact: true }).count(), 0, 'HSL is not in Basic');
    // Closed with the Layout menu, the rail brings it back.
    await app.page.getByRole('button', { name: 'Layout', exact: true }).click();
    await app.page.getByRole('menuitem', { name: 'Scopes', exact: true }).or(app.page.locator('.pop, .menu').getByRole('button', { name: 'Scopes', exact: true })).first().click();
    await app.page.keyboard.press('Escape');
    assert.equal(await rail(app, 'Scopes').getAttribute('aria-pressed'), 'false');
    await rail(app, 'Scopes').click();
    await app.page.locator('.scopes').waitFor();
    await app.healthy();
  });

  test('a tool can stand below the preview by itself, the rail lies down, and both are kept', async () => {
    const app = await open();
    const drag = async (from, x, y) => {
      const b = await from.boundingBox();
      await app.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await app.page.mouse.down();
      await app.page.mouse.move(b.x + b.width / 2 + 12, b.y + b.height / 2 + 6, { steps: 3 });
      await app.page.mouse.move(x, y, { steps: 8 });
      await app.page.waitForTimeout(200);
      await app.page.mouse.up();
      await app.page.waitForTimeout(400);
    };
    const stage = await app.page.locator('.stagecard').boundingBox();
    await drag(tab(app, 'Wheels'), stage.x + stage.width / 2, stage.y + stage.height * 0.93);
    // Now the wheels and Basic can be seen at the same time.
    await app.page.locator('.wheels').waitFor();
    assert.ok(await app.page.getByLabel('Exposure value').isVisible());
    assert.deepEqual((await app.page.locator('.rail__tool[aria-pressed=true]').allTextContents()).sort(), ['Basic', 'Scopes', 'Wheels']);
    const tops = await app.page.locator('.wheel').evaluateAll((all) => all.map((w) => Math.round(w.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, 1, 'four wheels beside each other');
    await fits(app, 'Wheels', '.wheels');
    await app.shot('color-wheels-below');
    // Basic becomes a tab of the wheels: its groups stand beside each other.
    const below = await app.page.locator('.wheels').boundingBox();
    await drag(tab(app, 'Basic'), below.x + below.width / 2, below.y + below.height / 2);
    await rail(app, 'Basic').click();
    const lefts = await app.page.locator('.panel-body--flow > .sect').evaluateAll((all) => all.map((s) => Math.round(s.getBoundingClientRect().left)));
    assert.ok(new Set(lefts).size > 1, `columns in a wide panel: ${lefts}`);
    await app.shot('color-basic-below');
    // The rail over the preview is a row.
    const grip = await app.page.locator('.dv-groupview:has(.rail) .dv-tab').boundingBox();
    assert.ok(grip);
    const top = await app.page.locator('.stagecard').boundingBox();
    await drag(app.page.locator('.dv-groupview:has(.rail) .dv-tab'), top.x + top.width / 2, top.y + top.height * 0.06);
    const row = await app.page.locator('.rail__tool').evaluateAll((all) => new Set(all.map((b) => Math.round(b.getBoundingClientRect().top))).size);
    assert.equal(row, 1, 'the tools lie beside each other');
    assert.ok((await app.page.locator('.rail').boundingBox()).height < 90, 'the rail takes only one row');
    await app.shot('color-rail-row');
    await app.view('Edit');
    await app.view('Color');
    assert.equal(await app.page.locator('.rail__tool').evaluateAll((all) => new Set(all.map((b) => Math.round(b.getBoundingClientRect().top))).size), 1, 'kept');
    await app.healthy();
  });

  test('a tool floats, and works in its own window', async () => {
    const app = await open();
    await rail(app, 'Wheels').click();
    await tab(app, 'Wheels').dblclick();
    await app.page.locator('.dv-resize-container .wheels, .dv-render-overlay .wheels').first().waitFor();
    assert.ok(await app.page.getByLabel('Light of the everything').isVisible());
    const before = await app.color(0.546, 0.5);
    await app.page.getByLabel('Light of the everything').fill('-60');
    assert.ok((await app.color(0.546, 0.5))[0] < before[0] - 20, 'the floating wheel changes the picture');
    await fits(app, 'floating wheels', '.wheels');
    await app.shot('color-wheels-floating');
    await tab(app, 'Curves').click({ button: 'right' });
    const [own] = await Promise.all([app.page.waitForEvent('popup'), app.page.getByText('Open in its own window', { exact: true }).click()]);
    await own.locator('.curves').waitFor();
    await own.setViewportSize({ width: 900, height: 420 });
    await own.waitForTimeout(400);
    const [side, curve] = [await own.locator('.curves__side').boundingBox(), await own.locator('.curves > .curve').boundingBox()];
    assert.ok(curve.x >= side.x + side.width - 1, 'side by side in a wide window');
    await rail(app, 'Basic').click();
    assert.equal(await rail(app, 'Curves').getAttribute('aria-pressed'), 'true');
    await own.screenshot({ path: 'test-results/color-curves-window.png' });
    await app.healthy();
  });

  test('"Bypass" switches the colors off in the preview and in the saved picture, and keeps the values', async () => {
    const app = await open();
    const { page } = app;
    const at = [0.546, 0.5]; // in the middle of the yellow stripe
    const plain = await app.color(...at);
    await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, exposure: -60, temperature: 50 }, filter: 'golden' }));
    const changed = await app.color(...at);
    assert.ok(Math.abs(changed[0] - plain[0]) + Math.abs(changed[2] - plain[2]) > 30, 'the colors change something');
    await page.getByRole('button', { name: 'Bypass', exact: true }).click();
    near(await app.color(...at), plain, 1, 'off');
    assert.deepEqual(await app.ed((e) => [e.item.gradeOff, e.item.adjust.exposure, e.item.filter]), [true, -60, 'golden']);
    await page.getByText('The colors of this clip are off.').waitFor();
    const still = await saved(app, () => app.ed((e) => { void e.snapshot(); }));
    const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', still, '-vf', 'crop=2:2:iw*0.546:ih/2,scale=1:1,format=rgb24', '-f', 'rawvideo', '-']);
    near([...stdout], plain, 3, 'the saved picture');
    await app.shot('color-bypass');
    await app.ed((e) => e.undo());
    near(await app.color(...at), changed, 1, 'undo');
    await page.getByRole('button', { name: 'Bypass', exact: true }).click();
    await page.getByRole('button', { name: 'Switch on', exact: true }).click();
    near(await app.color(...at), changed, 1, 'on again');
    // Saved under a name, taken away, and used again. A clip that is off is on after that.
    await page.getByRole('button', { name: 'Save preset', exact: true }).click();
    await page.getByLabel('Preset name').fill('Warm night');
    await page.getByLabel('Preset name').press('Enter');
    await page.waitForFunction(() => window.editor.color.presets.length === 1);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Reset colors', exact: true }).click();
    near(await app.color(...at), plain, 1, 'reset');
    await page.getByRole('button', { name: 'Bypass', exact: true }).click();
    await app.ed((e) => e.color.applyGrade(e.color.presets[0]));
    near(await app.color(...at), changed, 1, 'the preset');
    await app.healthy();
  });

  test('small window: the bar and the tools stay in reach', async () => {
    const app = await open({ width: 1024, height: 700 });
    await fits(app, 'the bar', '.colorbar');
    for (const name of ['Wheels', 'Curves', 'HSL', 'LUTs', 'Basic']) assert.ok(await rail(app, name).isVisible(), name);
    const scene = await app.page.locator('.scene canvas').boundingBox();
    assert.ok(scene.height > 150, `the preview is ${scene.height} high`);
    await app.shot('color-shell-small');
    await app.healthy();
  });

  test('the gallery shows the rail as a row and as a column', async () => {
    const app = await openApp(browser);
    await app.page.goto(new URL('/design.html', app.page.url()).href);
    const lines = (name) => app.page.getByRole('toolbar', { name, exact: true }).getByRole('button').evaluateAll((all) => new Set(all.map((b) => Math.round(b.getBoundingClientRect().top))).size);
    await app.page.getByRole('toolbar', { name: 'Tools in a column' }).scrollIntoViewIfNeeded();
    assert.deepEqual([await lines('Tools'), await lines('Tools in a column')], [1, 3]);
    await app.shot('color-rail-gallery');
  });

  test('phone: the same tools in a row, each in a sheet under the picture', async () => {
    const app = await open(PHONE);
    const tools = app.page.getByRole('navigation', { name: 'Tools' });
    for (const [name, selector] of [['Basic', '.panel-body--flow'], ['Wheels', '.wheels'], ['Curves', '.curves'], ['HSL', '.panel-body--flow'], ['LUTs', '.filters'], ['Scopes', '.scopes']]) {
      await tools.getByRole('button', { name, exact: true }).click();
      const sheet = app.page.getByRole('dialog', { name });
      await sheet.locator(selector).first().waitFor();
      await fits(app, name, `.sheet ${selector}`);
      const [picture, box] = [await app.page.locator('.scene canvas').boundingBox(), await sheet.boundingBox()];
      assert.ok(picture.y + picture.height <= box.y + 1, `${name} does not cover the picture`);
      await app.page.waitForTimeout(300);
      await app.shot(`color-phone-${name.toLowerCase()}`);
      await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    }
    await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, exposure: -60 } }));
    const dark = await app.color(0.5, 0.5);
    await tools.getByRole('button', { name: 'Bypass', exact: true }).click();
    assert.ok((await app.color(0.5, 0.5))[0] > dark[0]);
    await tools.getByRole('button', { name: 'Reset colors', exact: true }).click();
    assert.deepEqual(await app.ed((e) => [e.item.gradeOff ?? null, e.item.adjust.exposure]), [null, 0]);
    await app.healthy();
  });
});
