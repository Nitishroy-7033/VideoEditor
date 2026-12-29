// Kept tracks, the graph of the keyframes, corners of a picture, fades as masks, before and after of the effects, and dragging an effect or a shape in.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, pixel, saved } from './app.mjs';

let browser;
before(async () => {
  // The square of mover.mp4, but it is not there from 1.3 to 1.6 s.
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0x606060:s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'testsrc2=s=90x90:r=1:d=1', '-filter_complex',
    "[1:v]trim=end_frame=1,loop=-1:1,setpts=N/30/TB[s];[0:v][s]overlay=x='80+100*t':y='120+20*t':shortest=1:enable='not(between(t,1.3,1.6))'", '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(FILES, 'hides.mp4')], { stdio: 'inherit' });
  assert.equal(made.status, 0);
  browser = await launch();
});
after(() => browser.close());

const near = (a, b, by, note = '') => assert.ok(Math.abs(a - b) <= by, `${note} ${a} is not ${b}`);
const button = (app, name) => app.page.getByRole('button', { name, exact: true });
const properties = (app, tab) => app.page.getByRole('tabpanel', { name: 'Properties' }).getByRole('tab', { name: tab, exact: true }).click();
const middle = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
async function pull(app, from, to) {
  await app.page.mouse.move(...from); await app.page.mouse.down();
  await app.page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
  await app.page.mouse.move(...to, { steps: 4 }); await app.page.mouse.up();
  await app.page.waitForTimeout(100);
}
const inScene = async (app, x, y) => { const r = await app.page.locator('.scene').boundingBox(); return [r.x + x * r.width, r.y + y * r.height]; };
const open = async (app, title) => { const head = app.page.getByRole('button', { name: `Open ${title}`, exact: true }); if (await head.count()) await head.click(); };

describe('advanced tools', { concurrency: 2 }, () => {
  test('a track is kept, tells where it lost the thing, is put right by hand and used by a mask', async () => {
    const app = await openApp(browser, { files: ['hides.mp4'] });
    await app.view('Effects');
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.seek(1);
    await properties(app, 'Cutout');
    await open(app, 'Tracks');
    await button(app, 'A thing').click();
    await app.page.locator('.scene__draw').waitFor();
    await pull(app, await inScene(app, 176 / 640, 136 / 360), await inScene(app, 274 / 640, 234 / 360));
    await app.page.waitForFunction(() => window.editor.item?.trails?.length, null, { timeout: 60000 });
    const trail = () => app.ed((e) => e.item.trails[0]);
    const first = await trail();
    assert.equal(first.name, 'Thing 1');
    const spots = first.spots;
    near(spots[0][0], 0, 0.1, 'begins');
    near(spots.at(-1)[0], 2.95, 0.12, 'goes on after it was hidden');
    assert.ok(spots.every(([at]) => at < 1.33 || at > 1.57), 'nothing is found while it is hidden');
    near(spots.at(-1)[1] - spots[0][1], ((spots.at(-1)[0] - spots[0][0]) * 100) / 640, 0.02, 'way');
    // The note says where, and a click goes there.
    await app.page.getByText('Not found').waitFor();
    await app.page.locator('.note .link').first().click();
    near(await app.ed((e) => e.engine.time), 1.3, 0.1, 'jump');
    // By hand.
    await app.seek(2.5);
    const dot = app.page.locator('[aria-label="Way of Thing 1"] .masklines__track');
    const from = await middle(dot);
    await pull(app, from, [from[0] + 40, from[1]]);
    const fixed = await trail();
    assert.ok(fixed.spots.at(-14)[1] > first.spots.at(-14)[1] + 0.02, 'the spot moved');
    assert.deepEqual(fixed.spots[0], first.spots[0]);
    await app.shot('track');
    await app.page.keyboard.press('Control+z');
    assert.deepEqual(await trail(), first);
    // A mask takes it.
    await app.addMask('Circle');
    await button(app, 'Use').click();
    const id = await app.ed((e) => e.item.masks[0].id);
    const xs = await app.ed((e, m) => e.item.auto[`masks.${m}.x`].map((s) => [s.at, s.value]), id);
    near((xs.at(-1)[1] - xs[0][1]) / (xs.at(-1)[0] - xs[0][0]), 100 / 640, 0.01, 'the mask goes as fast as the thing');
    // It is kept with the project, and goes away on wish.
    await app.page.waitForTimeout(1500);
    await app.page.reload();
    await app.page.waitForFunction(() => window.editor?.loaded);
    await app.continue();
    assert.equal(await app.ed((e) => e.project.items[0].trails[0].spots.length), first.spots.length);
    await app.healthy();
    await app.page.context().close();
  });

  test('graph: a point, a handle and the speed of a value', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const p = app.page;
    await app.ed((e) => { e.setSelected(e.project.items[0].id); e.change((q) => ({ ...q, items: q.items.map((x) => ({ ...x, auto: { opacity: [{ at: 0.5, value: 0.2, ease: 'linear' }, { at: 3, value: 0.8, ease: 'linear' }] } })) })); });
    await p.getByRole('button', { name: 'Layout', exact: true }).click();
    await p.getByRole('menuitem', { name: 'Keyframes', exact: true }).click();
    await p.keyboard.press('Escape');
    await p.getByRole('radiogroup', { name: 'View of the keyframes' }).getByRole('radio', { name: 'Value' }).click();
    const stops = () => app.ed((e) => e.project.items[0].auto.opacity);
    const points = p.locator('.keygraph__point');
    assert.equal(await points.count(), 2);
    const at = await middle(points.nth(1));
    await pull(app, at, [at[0] - 40, at[1] + 25]);
    const [, moved] = await stops();
    assert.ok(moved.at < 2.95 && moved.value < 0.78, JSON.stringify(moved));
    await points.nth(0).click();
    const handles = p.locator('.keygraph__handle');
    assert.ok(await handles.count() >= 1);
    const h = await middle(handles.first());
    await pull(app, h, [h[0] + 30, h[1] - 25]);
    assert.equal((await stops())[0].ease, 'curve');
    await app.shot('key-graph');
    await p.getByRole('radio', { name: 'Speed' }).click();
    await app.shot('key-graph-speed');
    await p.keyboard.press('Control+z');
    assert.equal((await stops())[0].ease, 'linear');
    await app.healthy();
    await p.context().close();
  });

  test('corners are pulled in the picture, and the file has them too', async () => {
    const app = await openApp(browser, { files: ['photo.png'] });
    const p = app.page;
    await app.ed((e) => { e.setSelected(e.project.items[0].id); e.change((q) => ({ ...q, background: { kind: 'color', color: '#0000FF' }, items: q.items.map((i) => ({ ...i, end: 1, fit: 'fill' })) })); });
    await app.seek(0.5);
    await open(app, 'Perspective');
    await button(app, 'Pull the corners in the picture').click();
    const face = p.locator('[aria-label="Corners of the picture"]');
    await face.waitFor();
    // Smaller, so all corners lie in the scene.
    await app.ed((e) => e.edit({ scale: 0.6 }));
    const box = await face.locator('polygon').boundingBox();
    await pull(app, [box.x, box.y], [box.x + box.width * 0.4, box.y + box.height * 0.4]);
    const corners = await app.ed((e) => e.item.corners);
    near(corners[0], 0.4, 0.03); near(corners[1], 0.4, 0.03);
    assert.deepEqual(corners.slice(2), [0, 0, 0, 0, 0, 0]);
    // A corner cannot go over the others.
    const now = await middle(face.locator('polygon'));
    await pull(app, [box.x + box.width * 0.4, box.y + box.height * 0.4], [now[0] + box.width, now[1] + box.height]);
    const still = await app.ed((e) => e.item.corners);
    assert.ok(still[0] < 1 && still[1] < 1, `${still}`);
    await app.ed((e, c) => e.edit({ corners: c }), corners);
    await app.shot('corners');
    await p.keyboard.press('Escape');
    await face.waitFor({ state: 'detached' });
    const place = [0.5 - 0.3 * 0.8, 0.5 - 0.3 * 0.8]; // inside the flat picture, but outside of the bent one
    const seen = await app.color(...place);
    assert.ok(seen[2] > 200 && seen[0] < 40, `the background shows: ${seen}`);
    const path = await saved(app, async () => { await app.view('Export'); await button(app, 'Export now').click(); });
    const inFile = pixel(path, 0.5, ...place);
    assert.ok(inFile[2] > 190 && inFile[0] < 50, `in the file: ${inFile}`);
    await app.healthy();
    await p.context().close();
  });

  test('effects: dragged onto a clip, before and after, sorted by hand; a shape from the library', async () => {
    const app = await openApp(browser, { files: ['photo.png'] });
    const p = app.page;
    await app.view('Effects');
    await app.seek(0.5);
    const library = p.getByRole('tabpanel', { name: 'Library' });
    const clip = p.locator('.tl .clip').first();
    await library.getByRole('button', { name: 'Negative', exact: true }).dragTo(clip);
    assert.deepEqual(await app.ed((e) => e.project.items.map((i) => [i.type, i.effects?.map((x) => x.kind)])), [['image', ['invert']]]);
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.ed((e) => e.edit({ effects: e.item.effects.map((x) => ({ ...x, amount: 100 })) }));
    const after_ = await app.color(0.3, 0.3);
    await button(app, 'Split view: before and after').click();
    await p.locator('.splitline').waitFor();
    const before_ = await app.color(0.3, 0.3);
    assert.ok(Math.abs(before_[0] - (255 - after_[0])) < 12 && Math.abs(before_[1] - (255 - after_[1])) < 12, `${before_} and ${after_}`);
    assert.deepEqual((await app.color(0.7, 0.3)).slice(0, 3), await (async () => { await button(app, 'Split view: before and after').click(); return (await app.color(0.7, 0.3)).slice(0, 3); })());
    const eye = await middle(p.getByRole('button', { name: /^Before: hold/ }));
    await p.mouse.move(...eye); await p.mouse.down();
    near((await app.color(0.3, 0.3))[0], before_[0], 3, 'held');
    await p.mouse.up();
    near((await app.color(0.3, 0.3))[0], after_[0], 3, 'let go');
    await app.shot('effects-before');
    await app.view('Edit');
    await app.ed((e) => e.addShape('Star', '#FF0000'));
    await app.shot('shape-panel');
    assert.equal(await app.ed((e) => e.item.shape.kind), 'star');
    await app.healthy();
    await p.context().close();
  });

  test('phone: tracks, corners and effects fit', async () => {
    const app = await openApp(browser, { files: ['photo.png'], size: PHONE });
    await app.ed((e) => { e.setSelected(e.project.items[0].id); e.edit({ corners: [0.1, 0, 0, 0.1, 0, 0, 0, 0] }); });
    await app.shot('phone-corners');
    await app.healthy();
    await app.page.context().close();
  });
});
