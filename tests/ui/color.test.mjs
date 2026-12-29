import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, pixel, probe, saved } from './app.mjs';

/** A pixel of an exported file, read with the colors of HD that the file says it has. */
const pixelHd = (path, seconds, x, y) => [...spawnSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', path, '-frames:v', '1', '-vf', `scale=in_color_matrix=bt709,format=rgb24,crop=4:4:iw*${x}:ih*${y},scale=1:1`, '-f', 'rawvideo', '-']).stdout.subarray(0, 3)];

// Eight columns: greys from black to white above, clear colors below.
const GREYS = [0, 36, 73, 109, 146, 182, 219, 255];
const COLORS = { red: [200, 40, 40], skin: [224, 172, 140], yellow: [220, 200, 40], green: [40, 180, 60], cyan: [40, 180, 200], blue: [50, 70, 210], magenta: [190, 50, 190], grey: [128, 128, 128] };
const hex = (c) => `0x${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
/** Where a patch is in the picture. */
const grey = (i) => [(i + 0.5) / 8, 0.25];
const patch = (name) => [(Object.keys(COLORS).indexOf(name) + 0.5) / 8, 0.75];

let browser;
before(async () => {
  const box = (i, y, c) => `drawbox=x=${i * 80}:y=${y}:w=80:h=180:color=${hex(c)}:t=fill`;
  const boxes = [...GREYS.map((v, i) => box(i, 0, [v, v, v])), ...Object.values(COLORS).map((c, i) => box(i, 180, c))].join(',');
  const make = (name, args) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', ...args, join(FILES, name)], { stdio: 'inherit' }).status, 0);
  make('patches.png', ['-f', 'lavfi', '-i', 'color=black:s=640x360,format=rgb24', '-vf', boxes, '-frames:v', '1']);
  // The same picture as a video, in the colors of HD.
  make('patches.mp4', ['-loop', '1', '-i', join(FILES, 'patches.png'), '-t', '2', '-r', '30', '-vf', 'scale=1280:720:flags=neighbor:out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-crf', '4']);
  // The same picture, much too dark and orange.
  make('warm.png', ['-i', join(FILES, 'patches.png'), '-vf', 'colorchannelmixer=rr=.5:gg=.4:bb=.28', '-frames:v', '1']);
  browser = await launch();
});
after(() => browser.close());

const near = (now, want, by, text) => now.forEach((v, i) => { if (i < 3) assert.ok(Math.abs(v - want[i]) <= by, `${text}: ${now.slice(0, 3)} is not near ${want}`); });
const open = async (files) => {
  const app = await openApp(browser, { files });
  await app.ed((e) => e.setSelected(e.project.items[0].id));
  await app.view('Color');
  await app.page.waitForFunction(() => { const c = document.querySelector('.scene canvas'); return c.getContext('2d').getImageData(c.width - 9, 9, 1, 1).data[0] > 200; });
  return app;
};
const edit = (app, change) => app.ed((e, c) => e.edit(c), change);
/** Opens a tool of the Color screen, on the desktop with the rail and on the phone with the row of tools. */
const tool = (app, name) => app.page.locator('.rail__tool, .mb__tool').filter({ hasText: new RegExp(`^${name}$`) }).click();
const type = async (app, label, value) => { const box = app.page.getByLabel(label, { exact: true }); await box.fill(String(value)); await box.press('Enter'); };
const cubeText = (n, make) => {
  const out = [`LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) out.push(make(r / (n - 1), g / (n - 1), b / (n - 1)).join(' '));
  return out.join('\n');
};

describe('color', { concurrency: 2 }, () => {
  test('tone sliders change their own part of the light, also with keyframes', async () => {
    const app = await open(['patches.png']);
    near(await app.color(...grey(2)), [73, 73, 73], 1, 'before');
    await app.page.getByRole('button', { name: 'Open Advanced' }).click();
    await type(app, 'Shadows value', 80);
    assert.ok((await app.color(...grey(2)))[0] > 88);
    near(await app.color(...grey(6)), [219, 219, 219], 5, 'light parts stay');
    await type(app, 'Shadows value', 0);
    near(await app.color(...grey(2)), [73, 73, 73], 1, 'back');
    await type(app, 'Highlights value', -80);
    assert.ok((await app.color(...grey(5)))[0] < 168);
    near(await app.color(...grey(1)), [36, 36, 36], 5, 'dark parts stay');
    await type(app, 'Highlights value', 0);
    await type(app, 'Vibrance value', 80);
    const [r, , b] = await app.color(...patch('skin'));
    assert.ok(r - b > 100, 'a pale color becomes stronger');
    near(await app.color(...grey(4)), [146, 146, 146], 1, 'grey stays grey');
    await type(app, 'Vibrance value', 0);
    await app.seek(0);
    await app.page.getByLabel('Keyframe for Blacks').click({ force: true });
    await app.seek(2);
    await type(app, 'Blacks value', 100);
    const late = (await app.color(...grey(0)))[0];
    await app.seek(1);
    const middle = (await app.color(...grey(0)))[0];
    assert.ok(late > 30 && middle > 8 && middle < late - 8, `${middle} and ${late}`);
    await app.shot('color-tone');
    await app.healthy();
  });

  test('wheels: everything, and the split by brightness of Log', async () => {
    const app = await open(['patches.png']);
    await tool(app, 'Wheels');
    await app.page.getByLabel('Light of the everything').fill('40');
    const add = Math.round(0.35 * 0.4 * 255);
    near(await app.color(...grey(1)), [36 + add, 36 + add, 36 + add], 2, 'dark');
    near(await app.color(...grey(5)), [182 + add, 182 + add, 182 + add], 2, 'light');
    await app.shot('color-wheels');
    await app.ed((e) => e.edit({ wheels: undefined }));
    await app.page.getByRole('radio', { name: 'Wheels: Log', exact: true }).click();
    await app.page.getByLabel('Light of the shadows').fill('50');
    assert.ok((await app.color(...grey(1)))[0] > 75);
    near(await app.color(...grey(4)), [146, 146, 146], 1, 'the middle does not move');
    await app.page.getByRole('radio', { name: 'Wheels: Normal', exact: true }).click();
    assert.ok((await app.color(...grey(4)))[0] > 155, 'normal reaches into the middle');
    await app.page.waitForFunction(() => !('log' in window.editor.project.items[0].wheels));
    await app.healthy();
  });

  test('curves: points are added, dragged and removed, and each curve does its job', async () => {
    const app = await open(['patches.png']);
    await tool(app, 'Curves');
    const box = app.page.getByRole('group', { name: 'All curve' });
    const area = await app.page.locator('.curve__area').boundingBox();
    const at = (x, y) => [area.x + x * area.width, area.y + (1 - y) * area.height];
    await app.page.mouse.dblclick(...at(0.5, 0.5));
    assert.equal(await box.locator('.curve__dot').count(), 3);
    await app.page.mouse.move(...at(0.5, 0.5));
    await app.page.mouse.down();
    await app.page.mouse.move(...at(0.5, 0.6), { steps: 4 });
    await app.page.mouse.move(...at(0.5, 0.75), { steps: 4 });
    await app.page.mouse.up();
    await app.page.waitForFunction(() => window.editor.project.items[0].grade.curves.all[1][1] > 0.72);
    const [, middle] = await app.ed((e) => e.project.items[0].grade.curves.all);
    assert.ok(Math.abs(middle[1] - 0.75) < 0.03, `the point is at ${middle}`);
    assert.ok(Math.abs((await app.color(...grey(4)))[0] - 210) < 12);
    near(await app.color(...grey(0)), [0, 0, 0], 1, 'black stays');
    await app.shot('color-curves');
    await app.page.mouse.click(...at(...middle), { button: 'right' });
    await app.page.waitForFunction(() => !window.editor.project.items[0].grade);
    near(await app.color(...grey(4)), [146, 146, 146], 1, 'without the point');
    // One undo is one drag.
    await app.ed((e) => { e.undo(); });
    await app.page.waitForFunction(() => window.editor.project.items[0].grade?.curves.all.length === 3);
    await app.ed((e) => { e.redo(); });
    await app.page.waitForFunction(() => !window.editor.project.items[0].grade);

    await app.page.getByRole('radio', { name: 'Curve: Red', exact: true }).click();
    await app.page.mouse.dblclick(...at(0.5, 0.8));
    const [r, g, b] = await app.color(...grey(4));
    assert.ok(r > g + 40 && g === b, `red ${[r, g, b]}`);
    await app.page.getByText('Reset this curve').click();

    await app.page.getByRole('radio', { name: 'Curve by color: Saturation', exact: true }).click();
    const green = app.page.getByRole('button', { name: /^Point 3 of 6/ });
    await green.focus();
    for (let i = 0; i < 50; i++) await green.press('ArrowDown');
    const pale = await app.color(...patch('green'));
    assert.ok(Math.max(...pale.slice(0, 3)) - Math.min(...pale.slice(0, 3)) < 25, `green is pale: ${pale}`);
    near(await app.color(...patch('red')), COLORS.red, 3, 'red stays');
    near(await app.color(...patch('grey')), COLORS.grey, 1, 'grey stays');
    await app.shot('color-curves-hue');
    await app.healthy();
  });

  test('curves by color: one color gets another hue, or gets darker, and the others stay', async () => {
    const app = await open(['patches.png']);
    const curve = (key, at, y) => edit(app, { grade: { curves: { [key]: [0, 1, 2, 3, 4, 5].map((i) => [i / 6, i === at ? y : 0.5]) } } });
    await curve('hueHue', 2, 0.9);
    const [r, g, b] = await app.color(...patch('green'));
    assert.ok(g > r + 60 && b > 130, `green goes to cyan: ${[r, g, b]}`);
    near(await app.color(...patch('red')), COLORS.red, 2, 'red stays');
    await curve('hueLight', 4, 0.1);
    const blue = await app.color(...patch('blue'));
    assert.ok(blue[2] < COLORS.blue[2] - 60, `blue is darker: ${blue}`);
    near(await app.color(...patch('yellow')), COLORS.yellow, 2, 'yellow stays');
    // An end of a value curve cannot be taken away, and trying it is no step to undo.
    await app.ed((e) => e.edit({ grade: undefined }));
    await tool(app, 'Curves');
    const old = await app.ed((e) => e.project.changed);
    await app.page.getByRole('button', { name: /^Point 1 of 2/ }).click({ button: 'right' });
    await app.page.waitForTimeout(200);
    assert.equal(await app.ed((e) => e.project.changed), old);
    await app.healthy();
  });

  test('one color only: picked in the picture, shown, and changed', async () => {
    const app = await open(['patches.png']);
    await tool(app, 'HSL');
    await app.page.getByRole('button', { name: 'Pick', exact: true }).click();
    const scene = await app.page.locator('.scene canvas').boundingBox();
    const [x, y] = patch('blue');
    await app.page.mouse.click(scene.x + x * scene.width, scene.y + y * scene.height);
    await app.page.waitForFunction(() => window.editor.project.items[0].grade?.only?.hue > 200);
    await type(app, 'Shift hue value', 120);
    const [r, g, b] = await app.color(...patch('blue'));
    assert.ok(r > g + 100 && r > b + 100, `blue became ${[r, g, b]}`);
    near(await app.color(...patch('red')), COLORS.red, 1, 'red stays');
    near(await app.color(...patch('skin')), COLORS.skin, 1, 'skin stays');
    await app.page.getByRole('button', { name: 'Show', exact: true }).click();
    near(await app.color(...patch('blue')), COLORS.blue, 1, 'the selection has its color');
    const other = await app.color(...patch('red'));
    assert.ok(other[0] === other[1] && other[1] === other[2], 'everything else is grey');
    await app.shot('color-only');
    // What is kept and measured is the real picture, also while the selection is shown.
    assert.ok((await app.ed((e, [px, py]) => { const [cr, , cb] = e.engine.colorAt(px, py); return cr - cb; }, patch('red'))) > 100, 'the picker sees the real picture');
    await app.page.getByRole('button', { name: 'Skin', exact: true }).click();
    near(await app.color(...patch('skin')), COLORS.skin, 1, 'skin is chosen');
    await app.page.getByRole('button', { name: 'Show', exact: true }).click();
    await type(app, 'Lightness value', 60);
    const skin = await app.color(...patch('skin'));
    assert.ok(skin[1] > COLORS.skin[1] + 15, 'skin is lighter');
    near(await app.color(...patch('yellow')), COLORS.yellow, 1, 'yellow stays');
    await app.healthy();
  });

  test('LUTs: a file is imported, checked, mixed in exactly, and is there after a restart', async () => {
    const app = await open(['patches.png']);
    await tool(app, 'LUTs');
    const file = (name, text) => app.page.getByLabel('LUT file').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    await file('broken.cube', 'LUT_3D_SIZE 4\n0 0 0');
    await app.page.getByText(/"broken.cube" was not imported\. It has 1 colors, but 64 are needed/).waitFor();
    // Green and blue change places, and red is bent. Between its places it has to be mixed.
    const bend = (r) => r * r;
    await file('swap.cube', cubeText(17, (r, g, b) => [bend(r), b, g]));
    await app.page.waitForFunction(() => window.editor.project.items[0].grade?.lut);
    for (const name of ['skin', 'cyan', 'yellow', 'blue']) {
      const [r, g, b] = COLORS[name];
      near(await app.color(...patch(name)), [bend(r / 255) * 255, b, g], 2, name);
    }
    await type(app, 'Amount value', 50);
    const [r, g, b] = COLORS.cyan;
    near(await app.color(...patch('cyan')), [(r + bend(r / 255) * 255) / 2, (g + b) / 2, (g + b) / 2], 2, 'half of it');
    await app.shot('color-luts');
    await file('line.cube', `LUT_1D_SIZE 3\n1 1 1\n.5 .5 .5\n0 0 0`);
    await type(app, 'Amount value', 100);
    near(await app.color(...patch('skin')), COLORS.skin.map((v) => 255 - v), 2, '1D');
    // Dropped on the window, it goes to the library and no clip is made.
    await app.page.evaluate((text) => {
      const data = new DataTransfer();
      data.items.add(new File([text], 'dropped.cube'));
      document.querySelector('.app').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, `LUT_1D_SIZE 2\n0 0 0\n1 1 1`);
    await app.page.waitForFunction(() => window.editor.color.luts.some((l) => l.name === 'dropped') && window.editor.project.items.length === 1);
    // The largest size, and every ready look can be drawn.
    await file('large.cube', cubeText(65, (r, g, b) => [b, r, g]));
    await app.page.waitForFunction(() => window.editor.color.luts.length === 4);
    near(await app.color(...patch('skin')), [140, 224, 172], 2, '65 places');
    for (const name of ['Teal and orange', 'Silver', 'Moonlight']) {
      await app.page.getByRole('button', { name, exact: true }).click();
      assert.notDeepEqual((await app.color(...patch('skin'))).slice(0, 3), COLORS.skin);
      // Every slice of the table is found: a lighter grey is lighter in each look, and stays nearly grey.
      const row = [];
      for (let i = 0; i < 8; i++) row.push((await app.color(...grey(i))).slice(0, 3));
      row.forEach((c, i) => assert.ok(Math.max(...c) - Math.min(...c) < 60 && (!i || c[1] > row[i - 1][1]), `${name}: ${row.join(' | ')}`));
    }
    await app.page.getByRole('button', { name: 'swap', exact: true }).click();
    // Taken out of the library, but the clip still needs it.
    await app.page.getByRole('button', { name: 'Remove', exact: true }).click();
    await app.page.waitForFunction(() => window.editor.color.luts.length === 3);
    const want = await app.color(...patch('skin'));
    await app.page.waitForTimeout(1500); // the project is saved a moment after the last change
    await app.page.reload();
    await app.page.waitForFunction(() => window.editor?.loaded);
    await app.continue();
    await app.page.waitForFunction(() => window.editor.project.items[0]?.grade?.lut && window.editor.engine.colorAt(0.99, 0.02)?.[0] > 200);
    await app.page.waitForTimeout(500);
    near(await app.color(...patch('skin')), want, 1, 'after the restart');
    await app.healthy();
  });

  test('colors are copied to several clips, and kept under a name', async () => {
    const app = await open(['patches.png', 'photo.png', 'scenes.mp4']);
    await type(app, 'Saturation value', -100);
    await edit(app, { grade: { lut: { id: 'look:teal', amount: 0.7 } } });
    await app.page.keyboard.press('Control+Alt+c');
    await app.page.waitForFunction(() => window.editor.color.hasCopy);
    await app.ed((e) => { e.select(e.project.items.map((i) => i.id)); });
    await app.page.waitForFunction(() => window.editor.selection.length === 3);
    await app.page.keyboard.press('Control+Alt+v');
    await app.page.waitForFunction(() => window.editor.project.items.every((i) => i.adjust.saturation === -100 && i.grade?.lut?.amount === 0.7));
    await app.ed((e) => { e.undo(); });
    // One undo takes it back everywhere.
    await app.page.waitForFunction(() => window.editor.project.items.filter((i) => i.grade).length === 1);

    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await tool(app, 'LUTs');
    await app.page.getByLabel('Preset name').fill('Cold day');
    await app.page.getByLabel('Preset name').press('Enter');
    await app.page.locator('.prow__open', { hasText: 'Cold day' }).waitFor();
    await app.shot('color-presets');
    await app.ed((e) => e.setSelected(e.project.items[1].id));
    await app.page.locator('.prow__open', { hasText: 'Cold day' }).click();
    await app.page.waitForFunction(() => window.editor.project.items[1].grade?.lut?.id === 'look:teal');
    await app.page.reload();
    await app.page.waitForFunction(() => window.editor?.color.presets.length === 1);
    await app.ed((e) => e.color.removeSaved(e.color.presets[0].id));
    await app.page.waitForFunction(() => window.editor.color.presets.length === 0);
    await app.healthy();
  });

  test('the colors of a clip go to all others, and its own keyframes stay', async () => {
    const app = await open(['patches.png', 'photo.png']);
    await app.ed((e) => { e.setSelected(null); e.addText({ content: 'Hello' }); });
    await app.page.waitForFunction(() => window.editor.project.items.length === 3);
    await app.ed((e) => { const [i] = e.project.items; e.change((p) => ({ ...p, items: p.items.map((x) => (x.id !== i.id ? x : { ...x, adjust: { ...x.adjust, saturation: -50 }, grade: { lut: { id: 'look:teal', amount: 1 } }, auto: { 'grade.lut.amount': [{ at: 0, value: 0, ease: 'linear' }, { at: 2, value: 1, ease: 'linear' }] } })) })); e.setSelected(i.id); });
    await app.seek(0);
    near(await app.color(...patch('grey')), COLORS.grey, 1, 'no LUT at the start');
    await app.seek(1);
    await tool(app, 'Wheels');
    await app.page.getByRole('button', { name: 'Use on all' }).click();
    await app.page.waitForFunction(() => window.editor.project.items[1].grade?.lut.amount === 0.5);
    const [own, , text] = await app.ed((e) => e.project.items);
    assert.equal(own.auto['grade.lut.amount'].length, 2, 'the clip itself is not changed');
    assert.equal(text.adjust.saturation, 0, 'texts are left out');
    // Several selected clips, with a text: it takes the colors that a text can have.
    await app.ed((e) => { e.select(e.project.items.map((i) => i.id)); });
    await tool(app, 'Basic');
    await app.page.getByRole('button', { name: 'Use the colors of the first clip' }).click();
    await app.page.waitForFunction(() => window.editor.project.items[2].adjust.saturation === -50);
    assert.equal(await app.ed((e) => e.project.items[2].grade), undefined);
    await app.healthy();
  });

  test('white balance: a click on something grey takes the cast away, one on white also makes it white, and it finds grey by itself', async () => {
    const app = await openApp(browser, { files: ['warm.png'] });
    await app.view('Color');
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.page.waitForTimeout(300);
    const { page } = app;
    const cast = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
    const click = async (i) => { const b = await page.locator('.scene canvas').boundingBox(); const [x, y] = grey(i); await page.mouse.click(b.x + b.width * x, b.y + b.height * y); await page.waitForTimeout(300); };
    const pick = (name) => page.getByRole('button', { name, exact: true }).click();
    const adjust = () => app.ed((e) => e.item.adjust);
    assert.ok(cast(await app.color(...grey(5))) > 35, 'the picture has a cast');

    // With other colors on it: they are taken away while it waits, so they do not change what is measured.
    await edit(app, { filter: 'mono', adjust: { ...(await adjust()), saturation: -100 } });
    await pick('Grey');
    await page.getByText('Click something grey in the picture').waitFor();
    assert.ok(cast(await app.color(...grey(5))) > 35, 'the file is shown');
    await app.shot('color-pick-grey');
    await click(5);
    await edit(app, { filter: 'none', adjust: { ...(await adjust()), saturation: 0 } });
    for (const i of [3, 5, 7]) { const c = await app.color(...grey(i)); assert.ok(cast(c) <= 6, `grey ${i} is ${c}`); }
    const first = await adjust();
    assert.equal(first.exposure, 0, 'the light stays');
    await pick('Grey');
    await click(5);
    assert.deepEqual(await adjust(), first, 'a second click changes nothing');

    await edit(app, { adjust: { ...first, contrast: 20 } });
    await pick('White');
    await click(7);
    const white = await app.color(...grey(7));
    assert.ok(cast(white) <= 6 && Math.abs(white[1] - 242) <= 4, `white is ${white}`);
    assert.ok((await adjust()).exposure > 20);
    await app.ed((e) => { e.undo(); });
    assert.equal((await adjust()).exposure, 0, 'one step to undo');

    // Too dark to measure, and a color that is not grey.
    const kept = await adjust();
    await pick('Grey');
    await click(0);
    await page.getByText('This place is too dark').waitFor();
    assert.deepEqual(await adjust(), kept);

    await page.getByRole('button', { name: 'Reset White Balance' }).click();
    await page.getByLabel('Keyframe for Temperature').click({ force: true });
    await pick('Auto');
    await page.waitForFunction(() => window.editor.item.adjust.temperature && !window.editor.color.busy);
    await page.waitForTimeout(300);
    const auto = await app.color(...grey(5));
    assert.ok(cast(auto) <= 16, `by itself: ${auto}`);
    assert.deepEqual(await app.ed((e) => [e.item.auto ?? null, e.item.adjust.exposure, e.item.wheels ?? null]), [null, 0, null], 'only temperature and tint');
    await app.shot('color-balance');
    await app.healthy();
  });

  test('basic: kelvin, stops, and lift, gamma and gain are the light of the wheels', async () => {
    const app = await open(['patches.png']);
    const { page } = app;
    const value = (name) => page.getByLabel(name, { exact: true });
    assert.equal(await value('Temperature value').inputValue(), '6500');
    await type(app, 'Temperature value', 3200);
    assert.equal(await value('Temperature value').inputValue(), '3200');
    const [r, , b] = await app.color(...grey(4));
    assert.ok(b > r + 40, 'light of a lamp is taken away');
    await page.getByRole('button', { name: 'Reset Temperature', exact: true }).click();
    assert.equal(await value('Temperature value').inputValue(), '6500');
    await type(app, 'Exposure value', 1);
    near(await app.color(...grey(3)), [150, 150, 150], 2, 'twice the light');
    await type(app, 'Exposure value', 0);

    assert.equal(await value('Lift value').count(), 0, 'Advanced is closed');
    await page.getByRole('button', { name: 'Open Advanced' }).click();
    await app.shot('color-advanced');
    await edit(app, { wheels: { low: { x: 0.2, y: 0, light: 0 }, mid: { x: 0, y: 0, light: 0 }, high: { x: 0, y: 0, light: 0 } } });
    await type(app, 'Lift value', 30);
    await type(app, 'Gain value', -20);
    await type(app, 'Gamma value', 10);
    assert.deepEqual(await app.ed((e) => [e.item.wheels.low, e.item.wheels.mid.light, e.item.wheels.high.light]), [{ x: 0.2, y: 0, light: 0.3 }, 0.1, -0.2]);
    await app.seek(0);
    await page.getByLabel('Keyframe for Lift').click({ force: true });
    await app.seek(2);
    await type(app, 'Lift value', 60);
    await app.seek(1);
    assert.equal(await value('Lift value').inputValue(), '45', 'half way between two keyframes');
    await tool(app, 'Wheels');
    assert.equal(await page.getByLabel(/^Keyframe for the shadows wheel$/).getAttribute('aria-pressed'), 'false');
    await tool(app, 'Basic');
    assert.equal(await value('Gain value').inputValue(), '-20', 'it opens by itself when something in it is changed');
    await page.getByRole('button', { name: 'Reset Advanced' }).click();
    assert.deepEqual(await app.ed((e) => [e.item.wheels.low.x, e.item.wheels.low.light, e.item.auto['wheels.low'].map((s) => s.value.light)]), [0.2, 0, [0, 0]], 'the color of the wheel stays');
    await app.healthy();
  });

  test('auto color makes a dark orange picture neutral, and match gives the look of another clip', async () => {
    const app = await openApp(browser, { files: ['warm.png', 'scenes.mp4'] });
    await app.view('Color');
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    const mean = () => app.page.evaluate(() => {
      const from = document.querySelector('.scene canvas');
      const c = document.createElement('canvas'); [c.width, c.height] = [96, 54];
      const g = c.getContext('2d'); g.drawImage(from, 0, 0, 96, 54);
      const d = g.getImageData(24, 0, 48, 54).data; const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i++) if (i % 4 < 3) sum[i % 4] += d[i];
      return sum.map((s) => s / (d.length / 4));
    });
    await app.seek(1);
    const old = await mean();
    const cast = async () => { const all = []; for (const i of [2, 4, 6]) { const [cr, , cb] = await app.color(...grey(i)); all.push(Math.abs(cr - cb)); } return Math.max(...all); };
    const orange = await cast();
    await app.page.getByRole('button', { name: 'Auto color' }).click();
    await app.page.waitForFunction(() => window.editor.project.items[0].adjust.exposure > 0 && !window.editor.color.busy);
    await app.page.waitForTimeout(300);
    const now = await mean();
    assert.ok(now[1] > old[1] * 1.3, `lighter: ${old} to ${now}`);
    const left = await cast();
    assert.ok(orange > 40 && left < 10, `grey is grey again: ${orange} became ${left}`);
    await app.shot('color-auto');
    await app.ed((e) => { e.undo(); });

    await app.page.getByRole('button', { name: 'Match the colors to another picture' }).click();
    await app.shot('color-match');
    await app.page.getByRole('menuitem', { name: /^scenes/ }).click();
    await app.page.waitForFunction(() => window.editor.project.items[0].grade?.curves?.red && !window.editor.color.busy);
    await app.page.waitForTimeout(300);
    const like = await mean();
    // The middle of the other clip, where it was measured.
    await app.ed((e) => { const i = e.project.items[1]; e.engine.seek(i.at + 3); });
    await app.page.waitForTimeout(700);
    const target = await mean();
    const far = (v) => Math.hypot(...v.map((x, i) => x - target[i]));
    assert.ok(far(like) < far(old) * 0.5, `${old} became ${like}, and should be like ${target}`);

    // The same with a still of the other clip. A narrow clip in it leaves black sides, and they must not count.
    await app.ed((e) => { e.undo(); const i = e.project.items[1]; e.change((p) => ({ ...p, items: p.items.map((x) => (x.id === i.id ? { ...x, scale: 0.4 } : x)) })); e.setSelected(i.id); });
    await app.page.waitForTimeout(300);
    await app.page.getByRole('button', { name: 'Save still' }).click();
    await app.page.waitForFunction(() => window.editor.color.stills.length === 1);
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.seek(1);
    await app.page.getByRole('button', { name: 'Match the colors to another picture' }).click();
    await app.page.getByRole('menuitem', { name: 'Still 1' }).click();
    await app.page.waitForFunction(() => window.editor.project.items[0].grade?.curves?.red && !window.editor.color.busy);
    await app.page.waitForTimeout(300);
    const second = await mean();
    assert.ok(far(second) < far(old) * 0.5, `${old} became ${second} with the still, and should be like ${target}`);
    await app.healthy();
  });

  test('split view, stills and false colors are only for looking', async () => {
    const app = await open(['patches.png']);
    await type(app, 'Saturation value', -100);
    const tools = app.page.getByRole('group', { name: 'Look at the colors' });
    await tools.getByRole('button', { name: 'Save still' }).click();
    await app.page.waitForFunction(() => window.editor.color.stills.length === 1);
    await tools.getByRole('button', { name: /^Split view/ }).click();
    near(await app.color(...patch('red')), COLORS.red, 1, 'left is before');
    const right = await app.color(...patch('magenta'));
    assert.ok(Math.abs(right[0] - right[1]) < 3, 'right is after');
    await app.shot('color-split');
    // Before: only while it is held. A pointer that moves over it changes nothing.
    const eye = tools.getByRole('button', { name: /^Before/ });
    await eye.hover();
    await app.page.mouse.down();
    near(await app.color(...patch('magenta')), COLORS.magenta, 1, 'without color changes');
    await app.page.mouse.up();
    assert.ok(Math.abs((await app.color(...patch('magenta')))[0] - right[0]) < 2, 'and back');
    // The line is dragged over the magenta.
    const line = app.page.getByRole('slider', { name: 'Line between before and after' });
    const box = await app.page.locator('.scene canvas').boundingBox();
    await app.page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3);
    await app.page.mouse.down();
    await app.page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3, { steps: 3 });
    await app.page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.3, { steps: 3 });
    await app.page.mouse.up();
    assert.equal(Math.round(Number(await line.getAttribute('aria-valuenow')) / 2), 45);
    near(await app.color(...patch('magenta')), COLORS.magenta, 1, 'now it is left of the line');
    // Beside the still: grey left, and now the clip itself has its colors again.
    await type(app, 'Saturation value', 0);
    await tools.getByRole('button', { name: 'Stills' }).click();
    await app.page.getByRole('button', { name: 'Compare with Still 1' }).click();
    await app.page.waitForTimeout(300);
    const still = await app.color(...patch('red'));
    assert.ok(Math.abs(still[0] - still[1]) < 8, `the still is grey: ${still}`);
    near(await app.color(...patch('grey')), COLORS.grey, 1, 'right is the clip');
    await app.shot('color-stills');
    await app.page.getByRole('button', { name: 'Use the colors of Still 1' }).click();
    await app.page.waitForFunction(() => window.editor.project.items[0].adjust.saturation === -100);
    await app.page.keyboard.press('Escape');
    await app.ed((e) => { e.undo(); });
    await tools.getByRole('button', { name: /^Split view/ }).click();
    await tools.getByRole('button', { name: /^False colors/ }).click();
    near(await app.color(...grey(7)), [235, 40, 30], 2, 'white is too bright');
    near(await app.color(...grey(0)), [96, 32, 160], 2, 'black has no detail');
    assert.ok((await app.ed((e) => e.engine.colorAt(7.5 / 8, 0.25))).slice(0, 3).every((v) => v > 253), 'the scopes and the picker see the real picture');
    await app.shot('color-false');
    const path = await saved(app, () => app.ed((e) => { void e.snapshot(); }));
    near(pixel(path, 0, ...grey(7)), [255, 255, 255], 3, 'not in a saved picture');
    await app.view('Edit');
    near(await app.color(...grey(7)), [255, 255, 255], 1, 'gone on the other screens');
    await app.healthy();
  });

  test('the panels fit in a small window and on a phone', async () => {
    const app = await openApp(browser, { size: { width: 1024, height: 700 }, files: ['patches.png'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.view('Color');
    await app.shot('color-small-wheels');
    await tool(app, 'Curves');
    await app.page.getByRole('radio', { name: 'Curve by color: Light', exact: true }).click();
    await app.shot('color-small-curves');
    await app.healthy();
    const phone = await openApp(browser, { size: PHONE, files: ['patches.png'] });
    await phone.ed((e) => e.setSelected(e.project.items[0].id));
    await phone.view('Color');
    await tool(phone, 'HSL');
    await phone.page.getByRole('button', { name: 'Skin', exact: true }).click();
    await phone.shot('color-phone');
    await phone.healthy();
    await app.page.goto(new URL('/design.html', app.page.url()).href);
    await app.page.getByRole('group', { name: 'Curve', exact: true }).scrollIntoViewIfNeeded();
    await app.shot('color-gallery');
  });

  test('an old storage keeps its projects and gets the new stores', async () => {
    const app = await openApp(browser);
    // As the first version made it, with one project in it. Another tab of the app is not needed for that.
    await app.page.route('**/old.html', (r) => r.fulfill({ contentType: 'text/html', body: '<p>old</p>' }));
    await app.page.goto(new URL('/old.html', app.page.url()).href);
    await app.page.evaluate(() => new Promise((done, fail) => {
      const gone = indexedDB.deleteDatabase('video-editor');
      gone.onerror = fail;
      gone.onsuccess = () => {
        const req = indexedDB.open('video-editor', 1);
        req.onupgradeneeded = () => { req.result.createObjectStore('projects', { keyPath: 'id' }); req.result.createObjectStore('files'); };
        req.onsuccess = () => {
          const tx = req.result.transaction(['projects', 'files'], 'readwrite');
          tx.objectStore('projects').put({ id: 'old', name: 'My old one', changed: 5, media: [{ id: 'f', name: 'f' }], project: { items: [] } });
          tx.objectStore('files').put(new Blob(['data']), 'f');
          tx.oncomplete = () => { req.result.close(); done(); };
        };
      };
    }));
    const now = await app.page.evaluate(async () => {
      const db = await import('/src/model/db.ts');
      await db.saveLut({ id: 'l', name: 'l', removed: true, cube: true, size: 2, data: new Uint8Array(32), low: [0, 0, 0], high: [1, 1, 1] });
      const luts = (await db.listLuts()).length;
      await db.cleanFiles();
      return { projects: (await db.listProjects()).map((p) => p.name ?? p.id), file: await (await db.loadFile('f')).text(), luts, left: (await db.listLuts()).length };
    });
    assert.deepEqual(now, { projects: ['My old one'], file: 'data', luts: 1, left: 0 });
  });

  test('an exported file has the colors of the preview, with several clips and grades at once', { timeout: 420000 }, async () => {
    const app = await open(['patches.mp4']);
    // Three times the same video, each with other colors, side by side.
    await app.ed((e) => {
      const base = { ...e.project.items[0], end: 1 };
      const [track] = [e.project.items[0].track];
      e.change((p) => ({
        ...p,
        tracks: [...p.tracks, { ...p.tracks.find((t) => t.id === track), id: 'two' }, { ...p.tracks.find((t) => t.id === track), id: 'three' }],
        items: [
          { ...base, scale: 0.5, x: 0.25, y: 0.25, adjust: { ...base.adjust, shadows: 60, vibrance: 40 }, grade: { curves: { all: [[0, 0], [0.4, 0.5], [1, 1]] } } },
          { ...base, id: 'b', track: 'two', scale: 0.5, x: 0.75, y: 0.25, grade: { lut: { id: 'look:teal', amount: 0.8 } } },
          { ...base, id: 'c', track: 'three', scale: 0.5, x: 0.25, y: 0.75, wheels: { low: { x: 0.3, y: 0, light: 0 }, mid: { x: 0, y: 0, light: 0 }, high: { x: 0, y: 0, light: 0 }, all: { x: 0, y: 0, light: 0.1 }, log: true }, grade: { only: { hue: 230, width: 30, sat: [20, 100], light: [10, 90], soft: 20, toHue: -110, toSat: 0, toLight: 0 }, curves: { hueSat: [[0, 0.2], [0.33, 0.5], [0.66, 0.5]] } } },
        ],
      }));
    });
    await app.seek(0.5);
    const places = [];
    for (const [x, y] of [[0, 0], [0.5, 0], [0, 0.5]]) for (const name of ['red', 'skin', 'green', 'blue', 'grey']) { const [px, py] = patch(name); places.push([x + px / 2, y + py / 2, name]); }
    const preview = [];
    for (const [x, y] of places) preview.push((await app.color(x, y)).slice(0, 3));
    assert.equal(new Set([preview[0], preview[5], preview[10]].map(String)).size, 3, 'each clip has its own colors');
    await app.shot('color-many');
    await app.view('Export');
    const path = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 300000);
    assert.ok(probe(path).video);
    places.forEach(([x, y, name], i) => near(pixelHd(path, 0.5, x, y), preview[i], 5, `${name} at ${x.toFixed(2)}, ${y.toFixed(2)}`));
    await app.healthy();
  });
});
