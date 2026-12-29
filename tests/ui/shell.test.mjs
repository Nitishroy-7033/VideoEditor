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

test('settings: the design system shows every part and changes nothing of the app', async () => {
  for (const [name, size] of [['desktop', undefined], ['phone', PHONE]]) {
    const app = await openApp(browser, { size });
    const before = await app.ed((e) => e.settings);
    await app.ed((e) => e.setAdjusting(true));
    const box = app.page.getByRole('dialog', { name: 'Settings' });
    await box.getByRole('button', { name: 'Design system' }).click();
    await box.getByRole('heading', { name: 'Panel parts' }).waitFor();
    assert.ok(await box.locator('.setpage__body').evaluate((el) => el.scrollWidth <= el.clientWidth), `${name}: nothing is cut off at the side`);
    await app.shot(`${name}-design-system`);
    await box.getByRole('switch', { name: 'Face tracking' }).click();
    assert.deepEqual(await app.ed((e) => e.settings), before, name);
    await box.getByLabel('Find a setting', { exact: true }).fill('tokens');
    await box.getByRole('button', { name: 'Show', exact: true }).click();
    await box.getByRole('heading', { name: 'Panel parts' }).waitFor();
    await app.healthy();
  }
});

test('color picker: the area, the numbers and the offered colors, one step to undo, also inside the settings', async () => {
  const app = await openApp(browser);
  const { page } = app;
  await app.ed((e) => e.addText());
  await app.ed((e) => e.setSelected(e.project.items[0].id));
  const color = () => app.ed((e) => e.project.items[0].text.color);
  const first = await color();
  const field = page.getByRole('button', { name: 'Text color', exact: true });
  await field.click();
  const picker = page.getByRole('dialog', { name: 'Choose a color' });
  const box = await picker.locator('.picker__area').boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 4 });
  await page.mouse.move(box.x + box.width + 30, box.y - 10, { steps: 4 });
  await page.mouse.up();
  assert.equal(await color(), '#FF0000', 'the corner at the right top is the pure color');
  await app.shot('desktop-color-picker');
  await app.ed((e) => e.undo());
  // On a busy computer the page shows the undo a little later. One undo still has to be enough.
  await page.waitForFunction((c) => window.editor.project.items[0].text.color === c, first, { timeout: 5000 }).catch(() => {});
  assert.equal(await color(), first, 'a drag is one step');
  await picker.getByRole('radio', { name: 'Numbers: HSL' }).click();
  for (const [name, n] of [['Lightness', 50], ['Saturation', 100], ['Hue', 240]]) await picker.getByRole('spinbutton', { name, exact: true }).fill(String(n));
  assert.equal(await color(), '#0000FF');
  await picker.getByRole('group', { name: 'Brand colors' }).getByRole('button').first().click();
  assert.equal(await color(), '#FF7A3D');
  await picker.getByRole('slider', { name: 'Saturation and brightness' }).press('ArrowDown');
  assert.notEqual(await color(), '#FF7A3D', 'the arrow keys move the dot');
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'detached' });
  // The settings cover the page. What opens from them has to lie over them, and Esc closes only that.
  await app.ed((e) => e.setAdjusting(true));
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Appearance' }).click();
  await settings.getByRole('button', { name: 'Own color', exact: true }).click();
  await picker.getByRole('group', { name: 'Brand colors' }).getByRole('button').first().click();
  assert.equal(await app.ed((e) => e.settings.accent), '#FF7A3D');
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'detached' });
  assert.ok(await settings.isVisible(), 'the settings stay open');
  await settings.getByRole('button', { name: 'New clips' }).click();
  await app.pick('Text font', 'Georgia');
  assert.equal(await app.ed((e) => e.settings.font), 'Georgia');
  await app.healthy();
});

test('phone: the color picker fits', async () => {
  const app = await openApp(browser, { size: PHONE });
  await app.ed((e) => e.setAdjusting(true));
  await app.page.getByRole('button', { name: 'Appearance' }).click();
  await app.page.getByRole('button', { name: 'Own color', exact: true }).click();
  const box = await app.page.getByRole('dialog', { name: 'Choose a color' }).boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= PHONE.width && box.y + box.height <= PHONE.height, JSON.stringify(box));
  await app.shot('phone-color-picker');
  await app.healthy();
});

test('place: buttons put a clip at the edges and in the middle of the picture', async () => {
  const app = await openApp(browser, { files: ['photo.png'] });
  await app.ed((e) => { e.setSelected(e.project.items[0].id); e.edit({ scale: 0.5, turn: 90 }); });
  const place = (name) => app.page.getByRole('group', { name: 'Place in the picture' }).getByRole('button', { name }).click();
  const at = () => app.ed((e) => [e.project.items[0].x, e.project.items[0].y]);
  await app.shot('desktop-place');
  await place('To the left edge');
  await place('To the bottom edge');
  const [x, y] = await at();
  assert.ok(x < 0.5 && y > 0.5, `${x}, ${y}`);
  await place('To the right edge');
  assert.ok(Math.abs((await at())[0] - (1 - x)) < 1e-6, 'as far from the right as from the left');
  await place('To the middle, sideways');
  await place('To the middle, up and down');
  assert.deepEqual(await at(), [0.5, 0.5]);
  await app.healthy();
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
    const seen = ['Done', 'Split', 'Duplicate', 'Take sound', 'Copy colors', 'Bypass', 'Reset colors', 'Delete', 'Settings', 'Find']; // the last two open a window, not a sheet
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

test('home page: new projects in a shape, rename, duplicate, search, sort, delete and open', async () => {
  const app = await openApp(browser);
  const { page } = app;
  await page.getByRole('button', { name: 'Home: all projects' }).click();
  await page.locator('.home').waitFor();
  assert.equal(await page.locator('.ptile').count(), 1, 'the project of openApp is there');
  await page.getByRole('button', { name: 'New vertical project, 9:16' }).click();
  await page.waitForFunction(() => !window.editor.home && window.editor.project.ratio === '9:16');
  await app.ed((e) => e.goHome());
  await page.locator('.ptile').nth(1).waitFor();
  assert.equal(await page.locator('.ptile.is-last .ptile__name').textContent(), 'Project 2', 'the last open one is marked');

  await page.getByRole('button', { name: 'More for Project 1' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Project name').fill('Holiday');
  await page.getByLabel('Project name').press('Enter');
  await page.getByRole('article', { name: 'Holiday', exact: true }).waitFor();
  await page.getByRole('button', { name: 'More for Holiday' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await page.getByRole('article', { name: 'Holiday copy' }).waitFor();

  await page.getByLabel('Search projects').fill('holi');
  await page.waitForFunction(() => document.querySelectorAll('.ptile').length === 2);
  await page.getByLabel('Search projects').fill('nothing like this');
  await page.getByText('No project matches').waitFor();
  await page.getByRole('button', { name: 'Show all projects' }).click();
  await app.pick('Sort projects', 'name');
  assert.deepEqual(await page.locator('.ptile__name').allTextContents(), ['Project 2', 'Holiday', 'Holiday copy'], 'the last open one is first, the rest by name');
  await app.shot('home');

  await page.getByRole('button', { name: 'More for Holiday copy' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await page.waitForFunction(() => window.editor.projects.length === 2 && document.querySelectorAll('.ptile').length === 2);
  await page.getByRole('button', { name: 'Open Holiday' }).click();
  await page.waitForFunction(() => !window.editor.home && window.editor.project.name === 'Holiday' && window.editor.project.ratio === '16:9');
  await app.healthy();
});

test('home page: deleting every project leaves none, also when the open one goes first', async () => {
  const app = await openApp(browser);
  const { page } = app;
  await page.getByRole('button', { name: 'Home: all projects' }).click();
  await page.getByRole('button', { name: 'New vertical project, 9:16' }).click();
  await page.waitForFunction(() => !window.editor.home && window.editor.project.name === 'Project 2');
  await app.ed((e) => e.goHome());
  for (const name of ['Project 2', 'Project 1']) {
    await page.getByRole('button', { name: `More for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('article', { name, exact: true }).waitFor({ state: 'detached' });
  }
  await page.waitForFunction(() => window.editor.projects.length === 0);
  await app.healthy();
});

test('phone: the home page fits and opens a project', async () => {
  const app = await openApp(browser, { size: PHONE });
  await app.page.getByRole('button', { name: 'Home: all projects' }).click();
  await app.page.locator('.home--phone .ptile').waitFor();
  await app.shot('phone-home');
  // Search, sort and backup wrap to a second line instead of going out of the page.
  const over = await app.page.locator('.home__head').evaluate((h) => h.scrollWidth - h.clientWidth);
  assert.ok(over <= 0, `the tools of the projects are ${over} pixels too wide`);
  await app.healthy();
  await app.page.getByRole('button', { name: 'Open Project 1' }).click();
  await app.page.waitForFunction(() => !window.editor.home);
  await app.healthy();
});
test('phone, sideways and tablet: a sheet keeps the picture, the play button and the screens, and can be made larger', async () => {
  for (const size of [PHONE, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
    const app = await openApp(browser, { size });
    const p = app.page;
    const name = `${size.width}x${size.height}`;
    await p.getByRole('button', { name: 'Add a video' }).waitFor();
    await app.load(['scenes.mp4']);
    await app.ed((e) => e.setSelected(null));
    await p.locator('.mb__tool', { hasText: /^Media$/ }).click();
    const sheet = p.getByRole('dialog', { name: 'Media' });
    await sheet.waitFor();
    await p.waitForTimeout(300); // the sheet slides in
    await app.shot(`sheet-${name}`);
    // Nothing lies over the picture, the play button or the screens.
    const free = (sel) => p.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
    for (const sel of ['.mb__stage canvas', '.mb__play', '.mb__views [aria-checked=true]']) assert.ok(await free(sel), `${name}: the sheet covers ${sel}`);
    await sheet.getByRole('button', { name: 'Larger sheet' }).click();
    assert.equal(await p.locator('.mb__stage').isVisible(), false, `${name}: a larger sheet covers the picture`);
    await app.shot(`sheet-${name}-larger`);
    await sheet.getByRole('button', { name: 'Show the picture' }).click();
    await p.locator('.mb__stage').waitFor();
    if (size === PHONE) {
      // Pulling the head up makes it larger, down makes it smaller, and down again closes it.
      const pull = async (dy) => {
        const head = await sheet.locator('.sheet__head').boundingBox();
        await p.mouse.move(head.x + head.width / 3, head.y + head.height / 2);
        await p.mouse.down(); await p.mouse.move(head.x + head.width / 3, head.y + head.height / 2 + dy, { steps: 4 }); await p.mouse.up();
      };
      await pull(-80);
      await p.locator('.mb--tall').waitFor();
      await pull(80);
      await p.locator('.mb__stage').waitFor();
      await pull(80);
      await sheet.waitFor({ state: 'detached' });
    }
    // The screens can be changed while a sheet is open.
    if (!(await p.locator('.sheet').count())) await p.locator('.mb__tool', { hasText: /^Text$/ }).click();
    await app.view('Export');
    await p.getByRole('dialog', { name: 'Export' }).waitFor();
    await app.view('Edit');
    await app.healthy();
    await p.context().close();
  }
});
});
