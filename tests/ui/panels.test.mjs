// Action finder, history, keyframe editor, gradients, guide lines, overview, right-click in the preview, storage.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE, pixel, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const near = (a, b, by, note = '') => assert.ok(Math.abs(a - b) <= by, `${note} ${a} is not ${b}`);
const alike = (a, b, by, note = '') => [0, 1, 2].forEach((i) => assert.ok(Math.abs(a[i] - b[i]) <= by, `${note}: ${a} is not ${b}`));
async function drag(app, from, to) {
  await app.page.mouse.move(...from); await app.page.mouse.down();
  await app.page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 3 });
  await app.page.mouse.move(...to, { steps: 3 }); await app.page.mouse.up();
  await app.page.waitForTimeout(80);
}
const middle = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const panel = async (app, name) => { await app.page.getByRole('button', { name: 'Layout', exact: true }).click(); await app.page.getByRole('menuitem', { name, exact: true }).click(); await app.page.keyboard.press('Escape'); };

describe('new panels', { concurrency: 2 }, () => {
  test('action finder: keys, typing, Enter, and nothing found', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.seek(1);
    await p.keyboard.press('Control+k');
    const box = p.getByRole('dialog', { name: 'Find an action' });
    await box.waitFor();
    await app.shot('finder');
    await p.keyboard.type('razor');
    assert.match(await box.locator('[aria-selected=true]').textContent(), /cut|split/i);
    await p.getByLabel('What do you want to do?').fill('zzz');
    await box.getByText('Nothing found').waitFor();
    await p.keyboard.press('Enter');
    await p.getByLabel('What do you want to do?').fill('split');
    await p.keyboard.press('Enter');
    await box.waitFor({ state: 'detached' });
    assert.equal(await app.ed((e) => e.project.items.length), 2);
    // Space plays again and does not type into something that is gone.
    await p.keyboard.press('Control+k');
    await p.keyboard.press('Escape');
    await box.waitFor({ state: 'detached' });
    await app.healthy();
  });

  test('history: names, going back several steps and on again', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    for (const volume of [0.2, 0.4, 0.6]) { await app.ed((e, v) => e.edit({ volume: v }), volume); await p.waitForTimeout(30); }
    await panel(app, 'History');
    const rows = p.locator('.steps__row');
    const all = await rows.count();
    assert.equal(await rows.last().locator('span').textContent(), 'Volume');
    await rows.nth(all - 3).click();
    assert.equal(await app.ed((e) => e.project.items[0].volume), 0.2);
    assert.equal(await rows.count(), all);
    await app.shot('history');
    await rows.last().click();
    assert.equal(await app.ed((e) => e.project.items[0].volume), 0.6);
    await app.healthy();
  });

  test('keyframe editor: move two at once, copy, paste, delete and one undo for a drag', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    await app.ed((e) => { const i = e.project.items[0]; e.setSelected(i.id); e.change((q) => ({ ...q, items: q.items.map((x) => ({ ...x, auto: { opacity: [{ at: 0.5, value: 0.2, ease: 'smooth' }, { at: 1, value: 1, ease: 'smooth' }], x: [{ at: 1, value: 0.4, ease: 'smooth' }] } })) })); });
    await panel(app, 'Keyframes');
    const keys = p.locator('.keys__key');
    assert.equal(await keys.count(), 3);
    const auto = () => app.ed((e) => Object.fromEntries(Object.entries(e.project.items[0].auto ?? {}).map(([k, v]) => [k, v.map((s) => s.at)])));
    const start = await auto();
    await p.getByRole('button', { name: /^Position X at/ }).click();
    await p.getByRole('button', { name: /^Opacity at/ }).nth(1).click({ modifiers: ['Control'] });
    await p.getByText('2 chosen').waitFor();
    const from = await middle(p.getByRole('button', { name: /^Position X at/ }));
    await drag(app, from, [from[0] + 60, from[1]]);
    const moved = await auto();
    assert.ok(moved.x[0] > 1.05, `${moved.x}`);
    near(moved.x[0], moved.opacity[1], 1e-6);
    assert.equal(moved.opacity[0], 0.5);
    await app.shot('keyframe-editor');
    await p.keyboard.press('Control+z');
    assert.deepEqual(await auto(), start);
    // Copy both and paste them at another time.
    await p.locator('.keys').focus();
    await p.keyboard.press('Control+a');
    await p.keyboard.press('Control+c');
    await app.seek(2);
    await p.getByRole('button', { name: 'Paste keyframes at the playhead' }).click();
    assert.equal((await auto()).opacity.length, 4);
    await p.locator('.keys').focus();
    await p.keyboard.press('Delete');
    assert.deepEqual(await auto(), start);
    assert.equal(await app.ed((e) => e.project.items.length), 1, 'the clip itself stays');
    await app.healthy();
  });

  test('gradient: background and text, in the picture and in the export', async () => {
    const app = await openApp(browser);
    const p = app.page;
    await app.ed((e) => { e.addText({ content: '█', size: 300, height: 1.2, color: '#FF0000', shadowAlpha: 0 }); });
    await app.ed((e) => e.setSelected(null));
    await app.shot('gradient-start');
    await p.getByRole('radiogroup', { name: 'Background', exact: true }).getByText('Gradient').click();
    await app.ed((e) => e.change((q) => ({ ...q, background: { ...q.background, gradient: { shape: 'line', angle: 90, stops: [{ at: 0, color: '#0000FF' }, { at: 100, color: '#00FF00' }] } } })));
    alike(await app.color(0.01, 0.05), [0, 0, 255], 12, 'left');
    alike(await app.color(0.99, 0.05), [0, 255, 0], 12, 'right');
    alike(await app.color(0.5, 0.05), [0, 128, 128], 8, 'middle');
    // A click on the strip adds a color and the picture stays as it is.
    const strip = await p.locator('.gradient__strip').boundingBox();
    await p.mouse.click(strip.x + strip.width / 2, strip.y + 4);
    assert.equal(await app.ed((e) => e.project.background.gradient.stops.length), 3);
    alike(await app.color(0.5, 0.05), [0, 128, 128], 8, 'middle with a third color');
    await app.shot('gradient-background');
    await app.ed((e) => { const t = e.project.items[0]; e.setSelected(t.id); });
    await p.getByRole('radiogroup', { name: 'Fill of the text' }).getByText('Gradient').click();
    await app.ed((e) => e.edit({ text: { ...e.item.text, gradient: { shape: 'line', angle: 180, stops: [{ at: 0, color: '#FF0000' }, { at: 100, color: '#FFFFFF' }] } } }));
    const [top, bottom] = [await app.color(0.5, 0.47), await app.color(0.5, 0.53)];
    assert.ok(bottom[1] > top[1] + 10, `the text goes from red to white: ${top} ${bottom}`);
    await app.shot('gradient-text');
    await p.getByRole('radiogroup', { name: 'Fill of the text' }).getByText('Color').click();
    alike(await app.color(0.5, 0.5), [255, 0, 0], 6, 'one color again');
    await app.ed((e) => { e.change((q) => ({ ...q, items: q.items.map((i) => ({ ...i, end: i.start + 1 })) })); e.setView('export'); });
    const file = await saved(app, () => p.getByRole('button', { name: /^Export( now| video)?$/ }).last().click());
    alike(pixel(file, 0.3, 0.02, 0.05), [0, 0, 255], 30, 'export left');
    alike(pixel(file, 0.3, 0.96, 0.05), [0, 255, 0], 30, 'export right');
    await app.healthy();
  });

  test('guide lines: pull out, a clip snaps to it, pull back', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    const before = await p.locator('.scene').boundingBox();
    await app.ed((e) => { e.setSettings({ rulers: true }); e.setSelected(e.project.items[0].id); e.edit({ scale: 0.4 }); });
    await p.locator('.ruler--left').waitFor();
    await p.waitForTimeout(100);
    const scene = await p.locator('.scene').boundingBox();
    assert.ok(scene.width <= before.width);
    const ruler = await middle(p.locator('.ruler--left'));
    await drag(app, ruler, [scene.x + scene.width * 0.2, ruler[1]]);
    near(await app.ed((e) => e.project.guides.x[0]), 0.2, 0.01);
    // The left side of the clip is at 0.3 of the picture. Moved near the line it lies on it.
    const c = [scene.x + scene.width / 2, scene.y + scene.height / 2];
    await drag(app, c, [c[0] - scene.width * 0.1 + 4, c[1]]);
    const [line, x] = await app.ed((e) => [e.project.guides.x[0], e.project.items[0].x]);
    near(x - 0.2, line, 0.002, 'left side on the line');
    await app.shot('guide-lines');
    const own = await middle(p.locator('.guide--x'));
    await drag(app, [own[0], scene.y + 20], [scene.x - 12, scene.y + 20]);
    assert.equal(await app.ed((e) => e.project.guides.x.length), 0);
    await app.healthy();
  });

  test('preview: right-click on the clip and beside it', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    await app.ed((e) => { e.setSelected(e.project.items[0].id); e.edit({ scale: 0.4 }); e.setSelected(null); });
    const b = await p.locator('.scene').boundingBox();
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' });
    await p.getByRole('menu', { name: 'Clip in the picture' }).waitFor();
    await app.shot('preview-menu');
    await p.getByRole('button', { name: 'Left side', exact: false }).or(p.locator('.pop .iconrow .ibtn').first()).first().click();
    near(await app.ed((e) => e.project.items[0].x), 0.2, 0.01, 'at the left side');
    await p.mouse.click(b.x + b.width * 0.2, b.y + b.height / 2, { button: 'right' });
    await p.getByRole('menuitem', { name: 'Duplicate' }).click();
    assert.equal(await app.ed((e) => e.project.items.length), 2);
    await p.mouse.click(b.x + b.width * 0.95, b.y + 8, { button: 'right' });
    await p.getByRole('menuitem', { name: 'Thirds' }).click();
    assert.equal(await app.ed((e) => e.settings.guides), 'thirds');
    await app.healthy();
  });

  test('overview: drag scrolls, a side zooms, double-click puts the playhead', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    for (let i = 0; i < 4; i++) await app.ed((e) => e.addMedia(e.library[0].id, 1000));
    await app.ed((e) => e.setZoom(60));
    await p.waitForTimeout(200);
    const o = await p.locator('.overview').boundingBox();
    const left = () => p.locator('.tl').evaluate((el) => el.scrollLeft);
    const at = await left();
    await p.mouse.click(o.x + (at > 100 ? 4 : o.width - 4), o.y + o.height / 2);
    assert.notEqual(Math.round(await left()), Math.round(at));
    await app.shot('overview');
    const zoom = await app.ed((e) => e.zoom);
    const side = await middle(p.locator('.overview [data-grip=to]'));
    await drag(app, side, [side[0] - 25, side[1]]);
    const after = await app.ed((e) => e.zoom);
    assert.notEqual(after, zoom);
    await p.mouse.dblclick(o.x + o.width / 2, o.y + o.height / 2);
    near(await app.ed((e) => e.engine.time / e.total), 0.5, 0.02);
    await app.healthy();
  });

  test('settings: fonts in their own letters, and what fills the storage', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    await app.ed((e) => e.save());
    await app.ed((e) => { e.addText({ content: 'Hello' }); });
    await p.getByRole('combobox', { name: 'Font', exact: true }).click();
    const fonts = await p.locator('[role=option] span').evaluateAll((all) => all.map((s) => [s.textContent, s.style.fontFamily.replaceAll('"', '')]));
    assert.ok(fonts.length > 3 && fonts.every(([name, font]) => name === font), JSON.stringify(fonts.slice(0, 3)));
    await app.shot('font-list');
    await p.keyboard.press('Escape');
    await app.ed((e) => e.setAdjusting(true));
    await p.getByRole('button', { name: 'Storage', exact: true }).click();
    await p.getByRole('group', { name: 'Space of the files' }).getByText('Videos').waitFor();
    await app.shot('storage');
    await app.healthy();
  });

  test('phone: keyframes, history and the finder', async () => {
    const app = await openApp(browser, { size: PHONE, files: ['scenes.mp4'] });
    const p = app.page;
    await app.ed((e) => { e.setSelected(e.project.items[0].id); e.edit({ opacity: 0.5 }); });
    await app.ed((e) => e.toggleStop('opacity'));
    await p.locator('.mb__tool', { hasText: /^Keyframes$/ }).click();
    await p.locator('.keys__key').first().waitFor();
    await p.waitForTimeout(300);
    await app.shot('phone-keyframes');
    await p.getByRole('dialog', { name: 'Keyframes' }).getByRole('button', { name: 'Close' }).click();
    await app.ed((e) => e.setSelected(null));
    await p.locator('.mb__tool', { hasText: /^History$/ }).click();
    await p.locator('.steps__row').first().waitFor();
    await p.waitForTimeout(300);
    await app.shot('phone-history');
    await p.getByRole('dialog', { name: 'History' }).getByRole('button', { name: 'Close' }).click();
    await p.locator('.mb__tool', { hasText: /^Find$/ }).click();
    await p.getByRole('dialog', { name: 'Find an action' }).waitFor();
    await app.shot('phone-finder');
    await app.healthy();
  });
});
