// The tools for film work on the Color screen: wheels as numbers, curves by brightness, one color with its area, split toning.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { parseCube } from '../../src/model/lut.ts';
import { FILES, launch, openApp, PHONE, saved } from './app.mjs';

// Eight columns: greys from black to white above, clear colors below.
const GREYS = [0, 36, 73, 109, 146, 182, 219, 255];
const COLORS = { red: [200, 40, 40], skin: [224, 172, 140], yellow: [220, 200, 40], green: [40, 180, 60], cyan: [40, 180, 200], blue: [50, 70, 210], magenta: [190, 50, 190], grey: [128, 128, 128] };
const hex = (c) => `0x${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const grey = (i) => [(i + 0.5) / 8, 0.25];
const patch = (name) => [(Object.keys(COLORS).indexOf(name) + 0.5) / 8, 0.75];

let browser;
before(async () => {
  const box = (i, y, c) => `drawbox=x=${i * 80}:y=${y}:w=80:h=180:color=${hex(c)}:t=fill`;
  const boxes = [...GREYS.map((v, i) => box(i, 0, [v, v, v])), ...Object.values(COLORS).map((c, i) => box(i, 180, c))].join(',');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=640x360,format=rgb24', '-vf', boxes, '-frames:v', '1', join(FILES, 'swatches.png')], { stdio: 'inherit' }).status, 0);
  browser = await launch();
});
after(() => browser.close());

const near = (now, want, by, text) => now.forEach((v, i) => { if (i < 3) assert.ok(Math.abs(v - want[i]) <= by, `${text}: ${now.slice(0, 3)} is not near ${want}`); });
const open = async (size) => {
  const app = await openApp(browser, { files: ['swatches.png'], size });
  await app.ed((e) => e.setSelected(e.project.items[0].id));
  await app.view('Color');
  await app.page.waitForFunction(() => { const c = document.querySelector('.scene canvas'); return c.getContext('2d').getImageData(c.width - 9, 9, 1, 1).data[0] > 200; });
  return app;
};
const tool = (app, name) => app.page.locator('.rail__tool, .mb__tool').filter({ hasText: new RegExp(`^${name}$`) }).click();
const type = async (app, label, value) => { const box = app.page.getByLabel(label, { exact: true }); await box.fill(String(value)); await box.press('Enter'); };
/** Clicks the picture at a place, 0 to 1. */
const click = async (app, [x, y]) => { const b = await app.page.locator('.scene canvas').boundingBox(); await app.page.mouse.click(b.x + x * b.width, b.y + y * b.height); await app.page.waitForTimeout(100); };

describe('grading', { concurrency: 2 }, () => {
  test('wheels: numbers for each channel, and contrast around a pivot', async () => {
    const app = await open();
    await tool(app, 'Wheels');
    await type(app, 'Red of the highlights', 30);
    const [r, g, b] = await app.color(...grey(5));
    assert.ok(r > 190 && Math.abs(g - 182) <= 1 && Math.abs(b - 182) <= 1, `only red moves: ${[r, g, b]}`);
    assert.ok(await app.ed((e) => { const w = e.project.items[0].wheels.high; return w.light > 0 && Math.hypot(w.x, w.y) > 0; }), 'the dot and the light follow');
    await app.shot('color-wheels-numbers');
    await app.page.getByRole('button', { name: 'Reset highlights' }).click();
    near(await app.color(...grey(5)), [182, 182, 182], 1, 'reset');

    await type(app, 'Contrast value', 50);
    const middle = (await app.color(...grey(4)))[0];
    await type(app, 'Pivot value', 75);
    assert.ok((await app.color(...grey(4)))[0] < middle - 10, 'a higher pivot makes the middle darker');
    await app.page.getByRole('button', { name: 'Reset Pivot' }).click();
    near(await app.color(...grey(4)), [middle, middle, middle], 1, 'pivot is back');
    await app.healthy();
  });

  test('curves by brightness, ready shapes, and the measurement behind them', async () => {
    const app = await open();
    await tool(app, 'Curves');
    const drawn = () => app.page.locator('.curve__behind canvas').evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v > 0));
    assert.ok(await drawn(), 'something is behind the curve');
    await app.page.getByRole('button', { name: 'Ready shapes' }).click();
    await app.page.getByRole('menuitem').first().click();
    assert.ok(await app.ed((e) => e.project.items[0].grade?.curves.all.length > 2));
    await app.shot('color-curves-shape');
    await app.page.getByText('Reset this curve').click();

    await app.page.getByRole('radio', { name: 'Curve by brightness: Strength', exact: true }).click();
    const area = await app.page.locator('.curve__area').boundingBox();
    const last = app.page.locator('.curve__dot').last();
    await last.focus();
    for (let i = 0; i < 50; i++) await last.press('ArrowDown');
    await app.page.waitForTimeout(200);
    const red = await app.color(...patch('red'));
    assert.ok(Math.max(...red.slice(0, 3)) - Math.min(...red.slice(0, 3)) < 140, `a strong color is paler: ${red}`);
    near(await app.color(...patch('grey')), COLORS.grey, 1, 'grey stays');
    assert.ok(area.height > 200, 'a large curve');
    await app.shot('color-curves-level');
    await app.healthy();
  });

  test('one color only: the sky gets stronger and the skin stays; add, remove, turn around, matte', async () => {
    const app = await open();
    await tool(app, 'HSL');
    await app.page.getByRole('button', { name: 'Pick', exact: true }).click();
    await click(app, patch('blue'));
    await type(app, 'Lightness value', -60);
    assert.ok((await app.color(...patch('blue')))[2] < 150);
    near(await app.color(...patch('skin')), COLORS.skin, 1, 'skin');
    near(await app.color(...patch('cyan')), COLORS.cyan, 1, 'cyan is not chosen');

    await app.page.getByRole('button', { name: 'Add', exact: true }).click();
    await click(app, patch('cyan'));
    assert.ok((await app.color(...patch('cyan')))[2] < 150, 'cyan is chosen too');
    near(await app.color(...patch('skin')), COLORS.skin, 1, 'skin after adding');
    await app.page.getByRole('button', { name: 'Remove', exact: true }).click();
    await click(app, patch('cyan'));
    near(await app.color(...patch('cyan')), COLORS.cyan, 2, 'cyan is out again');
    assert.ok((await app.color(...patch('blue')))[2] < 150, 'blue is still in');

    await app.page.getByRole('button', { name: 'Matte', exact: true }).click();
    near(await app.color(...patch('blue')), [255, 255, 255], 2, 'matte of blue');
    near(await app.color(...patch('red')), [0, 0, 0], 2, 'matte of red');
    await app.shot('color-hsl-matte');
    await app.page.getByRole('switch', { name: 'Turn around: all but this color' }).click();
    near(await app.color(...patch('blue')), [0, 0, 0], 2, 'turned around');
    await app.page.getByRole('button', { name: 'Matte', exact: true }).click();
    near(await app.color(...patch('blue')), COLORS.blue, 2, 'now everything else changes');
    assert.ok((await app.color(...patch('skin')))[0] < 200);
    await app.healthy();
  });

  test('split toning: ready tints, one part, and keyframes', async () => {
    const app = await open();
    await tool(app, 'Toning');
    await app.page.getByRole('button', { name: 'Teal and orange' }).click();
    const [dark, light] = [await app.color(...grey(2)), await app.color(...grey(6))];
    assert.ok(dark[2] > dark[0] + 5 && light[0] > light[2] + 5, `${dark} and ${light}`);
    await app.shot('color-toning');
    await app.seek(0);
    await app.page.getByLabel('Keyframe for Strength').click({ force: true });
    await app.seek(2);
    await type(app, 'Strength value', 0);
    near(await app.color(...grey(2)), [73, 73, 73], 1, 'nothing is left');
    await app.seek(1);
    const half = await app.color(...grey(2));
    assert.ok(half[2] - half[0] > 2 && half[2] - half[0] < dark[2] - dark[0], `half: ${half}`);
    await app.healthy();
  });

  test('LUTs: strength, off, favorites, groups, and all colors as a file for other programs', async () => {
    const app = await open();
    await tool(app, 'LUTs');
    await app.page.getByRole('button', { name: 'Night city to the favorites' }).click({ force: true });
    await app.page.getByRole('radio', { name: 'LUTs that are shown: Favorites' }).click();
    assert.equal(await app.page.locator('.lutcard').count(), 1);
    await app.page.locator('.lutcard .filter').click();
    const full = await app.color(...patch('skin'));
    await type(app, 'Amount value', 50);
    const half = await app.color(...patch('skin'));
    half.slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - (full[i] + COLORS.skin[i]) / 2) <= 1.5, `half of it: ${half} between ${full} and ${COLORS.skin}`));
    await app.page.getByRole('switch', { name: 'Night city' }).click();
    near(await app.color(...patch('skin')), COLORS.skin, 1, 'switched off');
    await app.page.getByRole('switch', { name: 'Night city' }).click();
    near(await app.color(...patch('skin')), half, 1, 'and on, still at 50');

    const path = await saved(app, () => app.page.getByRole('button', { name: 'Export colors' }).click());
    const lut = parseCube(readFileSync(path, 'utf8'), 'x.cube');
    assert.equal(lut.size, 33);
    const at = (32 * 33 * 33 + 32 * 33 + 32) * 4;
    assert.ok(lut.data[at] > 0.9, 'white is still light');

    await app.page.getByRole('radio', { name: 'LUTs that are shown: Technical' }).click();
    assert.ok(await app.page.getByRole('button', { name: 'ARRI LogC3 (EI 800)', exact: true }).isVisible());
    assert.equal(await app.page.getByRole('button', { name: 'Night city', exact: true }).count(), 0);
    await app.shot('color-luts-technical');
    await app.healthy();
  });

  test('scopes: every kind is drawn, comes closer, has a scale, warns, and keeps up while playing', async () => {
    const app = await open();
    const lit = () => app.page.locator('.scopes canvas').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
    for (const kind of ['wave', 'rgb', 'parade', 'bars', 'vector', 'cie']) {
      await app.pick('Scope', kind);
      await app.page.waitForTimeout(200);
      assert.ok(await lit() > 500, kind);
      await app.page.locator('.scopes').screenshot({ path: `test-results/scope-${kind}.png` });
    }
    await app.page.getByRole('button', { name: 'Closer: 1 times' }).click();
    assert.ok(await app.page.getByRole('button', { name: 'Closer: 2 times' }).isVisible());
    await app.pick('Scope', 'wave');
    assert.equal(await app.page.locator('.scopes__scale li').first().textContent(), '100');
    await app.page.getByRole('button', { name: 'Options of the scopes' }).click();
    await app.page.getByRole('menuitem', { name: '10 bit', exact: true }).click();
    await app.page.keyboard.press('Escape');
    assert.equal(await app.page.locator('.scopes__scale li').first().textContent(), '1023');
    const lost = (await app.page.locator('.scopes__lost .is-lost').allTextContents()).map((t) => Number(/[\d.]+/.exec(t)[0]));
    assert.ok(lost.length === 2 && lost.every((v) => v > 5 && v < 8), `one of 16 patches is black and one is white: ${lost}`);
    await app.shot('color-scopes');
    // While it plays, with colors that change all the time.
    await app.seek(0);
    await app.ed((e) => { e.edit({ adjust: { ...e.item.adjust, exposure: -50 } }); });
    await app.page.evaluate(() => { const c = document.querySelector('.scopes canvas').getContext('2d'); const put = c.putImageData.bind(c); window.drawings = 0; c.putImageData = (...a) => { window.drawings++; return put(...a); }; window.editor.engine.play(); });
    await app.page.waitForTimeout(2000);
    const drawings = await app.page.evaluate(() => { window.editor.engine.pause(); return window.drawings; });
    assert.ok(drawings >= 10, `${drawings} drawings in 2 seconds`);
    await app.healthy();
  });

  test('phone: the new tools fit in their sheets', async () => {
    const app = await open(PHONE);
    for (const name of ['Wheels', 'Curves', 'HSL', 'Toning', 'LUTs', 'Scopes']) {
      await tool(app, name);
      const sheet = app.page.getByRole('dialog', { name });
      const over = await sheet.evaluate((s) => [...s.querySelectorAll('.sheet__body, .screen, .wheels, .curves, .panel-body')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className));
      assert.deepEqual(over, [], name);
      await app.page.waitForTimeout(250);
      await app.shot(`grading-phone-${name.toLowerCase()}`);
      await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    }
    await app.healthy();
  });
});
