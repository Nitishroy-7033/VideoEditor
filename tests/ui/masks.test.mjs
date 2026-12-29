// Several masks on one clip, the size of a clip with a width of its own, and the zoom of the preview.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { launch, openApp } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const button = (app, name) => app.page.getByRole('button', { name, exact: true });
const near = (a, b, by) => Math.abs(a - b) <= by;
const GREEN = [0, 177, 64], BLUE = [0, 0, 255];
const alike = (a, b, by = 12) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= by);

async function open(more) {
  const app = await openApp(browser, { files: ['green.mp4'], ...more });
  await app.ed((e) => { e.change((p) => ({ ...p, background: { ...p.background, color: '#0000FF' } })); e.setSelected(e.project.items[0].id); });
  await app.view('Effects');
  await app.page.getByRole('tab', { name: 'Cutout' }).click();
  return app;
}
/** From the middle of a handle by some pixels. */
async function pull(app, at, dx, dy, key) {
  const box = await at.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await app.page.mouse.move(x, y);
  await app.page.mouse.down();
  if (key) await app.page.keyboard.down(key);
  await app.page.mouse.move(x + dx / 2, y + dy / 2);
  await app.page.mouse.move(x + dx, y + dy);
  await app.page.mouse.up();
  if (key) await app.page.keyboard.up(key);
  await app.page.waitForTimeout(150);
}
const dot = (app, name) => app.page.locator(`.maskdot[data-handle^="${name}"]`).first().locator('rect');
const masks = (app) => app.ed((e) => e.item.masks);

describe('masks and size', { concurrency: 3 }, () => {
  test('masks are added, combined, sorted, switched off, copied and taken away', async () => {
    const app = await open();
    await app.addMask('Rectangle');
    await app.ed((e) => e.edit({ masks: [{ ...e.item.masks[0], x: 0.3, w: 0.4, h: 0.9 }] }));
    await app.addMask('Rectangle');
    await app.ed((e) => e.edit({ masks: [e.item.masks[0], { ...e.item.masks[1], x: 0.5, w: 0.4, h: 0.4 }] }));
    // Left only in the first, middle in both, right only in the second.
    const look = async () => { await app.page.waitForTimeout(250); const out = []; for (const x of [0.15, 0.33, 0.68]) out.push(alike(await app.color(x, 0.5), BLUE) ? 0 : 1); return out.join(''); };
    assert.equal(await look(), '111');
    const how = app.page.getByRole('radiogroup', { name: 'With the masks above' }).or(app.page.getByRole('group', { name: 'With the masks above' })).first();
    await how.getByText('Take away').click();
    assert.equal(await look(), '100');
    await how.getByText('Only both').click();
    assert.equal(await look(), '010');
    await app.shot('masks-both');
    assert.equal(await app.page.locator('.masklines__other').count(), 1);
    await app.page.getByRole('switch', { name: 'Show the other outlines' }).click();
    assert.equal(await app.page.locator('.masklines__other').count(), 0);
    await button(app, 'Switch off Mask 2').click();
    assert.equal(await look(), '110');
    await button(app, 'Switch on Mask 2').click();
    await how.getByText('Take away').click();
    await button(app, 'More for Mask 2').click();
    await app.page.getByRole('menuitem', { name: 'Move up' }).click();
    assert.equal(await look(), '110', 'taken away first, then the other is added again');
    await app.page.keyboard.press('Control+z');
    assert.equal(await look(), '100');
    await button(app, 'More for Mask 1').click();
    await app.page.getByRole('menuitem', { name: 'Duplicate' }).click();
    assert.deepEqual((await masks(app)).map((m) => m.name), ['Mask 1', 'Mask 3', 'Mask 2']);
    await button(app, 'Copy masks').click();
    await app.ed((e) => e.edit({ masks: undefined }));
    await button(app, 'Paste masks').click();
    assert.equal((await masks(app)).length, 3);
    assert.equal(await look(), '100');
    await button(app, 'More for Mask 3').click();
    await app.page.getByRole('menuitem', { name: 'Delete' }).click();
    assert.equal((await masks(app)).length, 2);
    // The same after a new start.
    await app.ed((e) => e.save());
    const kept = await app.ed((e) => e.project.items);
    await app.page.reload();
    await app.page.waitForFunction(() => window.editor?.loaded);
    await app.continue();
    assert.deepEqual(await app.ed((e) => e.project.items), kept);
    await app.healthy();
    await app.page.context().close();
  });

  test('a mask is moved, sized, turned and made soft in the picture', async () => {
    const app = await open();
    await app.addMask('Rectangle');
    const [first] = await masks(app);
    await pull(app, dot(app, 'Width of the mask'), -30, 0);
    let [m] = await masks(app);
    assert.ok(m.w !== first.w && m.h === first.h, 'only the width');
    await pull(app, dot(app, 'Size of the mask'), 20, 20);
    const [sized] = await masks(app);
    assert.ok(near(sized.w / sized.h, m.w / m.h, 0.01) && sized.w < m.w, 'a corner keeps the shape');
    await pull(app, dot(app, 'Soft edge'), 0, -25);
    [m] = await masks(app);
    assert.ok(near(m.feather, 31, 4), `soft ${m.feather}`);
    await pull(app, dot(app, 'Turn the mask'), -70, -20, 'Shift');
    [m] = await masks(app);
    assert.ok(m.turn > 0 && m.turn % 15 === 0, `turn ${m.turn}`);
    await app.shot('mask-handles');
    const r = await app.page.locator('.scene').boundingBox();
    await pull(app, app.page.locator('.masklines__edge'), r.width * 0.1, 0);
    assert.ok(near((await masks(app))[0].x, 0.6, 0.01), 'moved in the picture');
    for (let i = 0; i < 5; i++) await app.page.keyboard.press('Control+z');
    assert.deepEqual((await masks(app))[0], first, 'each drag is one step');
    // A click beside the mask shows the handles of the clip again.
    await app.page.mouse.click(r.x + 5, r.y + 5);
    await app.page.locator('.handles').waitFor();
    // A change at another time makes a keyframe when there is one already.
    await app.page.locator('.sortlist__name').click();
    await app.ed((e) => e.edit({ auto: { [`masks.${e.item.masks[0].id}.x`]: [{ at: 0, value: 0.5, ease: 'linear' }] } }));
    await app.seek(1);
    await pull(app, app.page.locator('.masklines__edge'), -r.width * 0.1, 0);
    const keys = await app.ed((e) => Object.values(e.item.auto).map((s) => s.map((k) => k.value)));
    assert.ok(keys.length === 1 && keys[0].length === 2 && near(keys[0][1], 0.4, 0.01), JSON.stringify(keys));
    await app.healthy();
    await app.page.context().close();
  });

  test('the pen makes corners and curves, and a point can be changed', async () => {
    const app = await open();
    await button(app, 'Draw a mask').click();
    const r = await app.page.locator('.scene').boundingBox();
    const at = (x, y) => [r.x + x * r.width, r.y + y * r.height];
    await app.page.mouse.click(...at(0.3, 0.8));
    await app.page.mouse.move(...at(0.5, 0.3));
    await app.page.mouse.down();
    await app.page.mouse.move(...at(0.6, 0.3));
    await app.page.mouse.move(...at(0.7, 0.3));
    await app.page.mouse.up();
    await app.page.mouse.click(...at(0.7, 0.8));
    await app.page.mouse.click(...at(0.1, 0.1));
    await app.page.keyboard.press('Backspace');
    assert.equal(await app.ed((e) => e.project.items.length), 1, 'the clip is still there');
    await app.page.keyboard.press('Enter');
    await app.page.waitForFunction(() => window.editor.item.masks?.length === 1);
    const { points } = (await masks(app))[0];
    assert.deepEqual(points.map((p) => p.length), [2, 4, 2]);
    await app.page.waitForTimeout(250);
    assert.ok(!alike(await app.color(0.62, 0.45), BLUE), 'the curve is wider than a straight line');
    await app.shot('mask-pen');
    const top = app.page.locator('.maskdot.is-gold').nth(2).locator('rect'); // after the turn dot and the first point
    const b = await top.boundingBox();
    await app.page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    await app.page.waitForTimeout(250);
    assert.deepEqual((await masks(app))[0].points.map((p) => p.length), [2, 2, 2], 'a corner now');
    assert.ok(alike(await app.color(0.62, 0.45), BLUE));
    await app.healthy();
    await app.page.context().close();
  });

  test('a clip has a width of its own, a slant, and fills the scene without its shape', async () => {
    const app = await open();
    await app.ed((e) => e.edit({ scale: 0.5 }));
    await app.view('Edit');
    const r = await app.page.locator('.scene').boundingBox();
    await pull(app, app.page.locator('.handles__side--r'), r.width * 0.1, 0);
    let i = await app.ed((e) => e.item);
    assert.ok(near(i.scaleX, 1.4, 0.03) && i.scaleY === 1 && i.scale === 0.5, `${i.scaleX} ${i.scaleY}`);
    assert.ok(alike(await app.color(0.83, 0.5), GREEN), 'wider now');
    await pull(app, app.page.locator('.handles__dot--br'), 0, r.height * 0.1, 'Shift');
    i = await app.ed((e) => e.item);
    assert.ok(near(i.scaleY, 1.4, 0.04), `${i.scaleY}`);
    await app.page.getByRole('switch', { name: 'Keep the shape' }).click();
    i = await app.ed((e) => e.item);
    assert.deepEqual([i.scaleX, i.scaleY], [undefined, undefined]);
    // The corner at the top left moves to the left and the one below to the right... or the other way round.
    const corner = async () => alike(await app.color(0.28, 0.28), GREEN);
    assert.ok(await corner());
    await app.ed((e) => e.edit({ skewX: -40 }));
    await app.page.waitForTimeout(250);
    assert.ok(!(await corner()), 'the corner went away');
    assert.ok(alike(await app.color(0.8, 0.3), GREEN) || alike(await app.color(0.2, 0.3), GREEN));
    await app.shot('clip-slant');
    // Places in the scene and in the picture go together.
    const off = await app.page.evaluate(async () => {
      const { inPicture, onScene } = await import('/src/engine/draw.ts');
      const e = window.editor;
      const media = e.media[0];
      let most = 0;
      for (const more of [{}, { turn: 30, scaleX: 0.5 }, { skewX: 25, skewY: -10, turn: 70, scaleY: 1.4, flipX: true, ax: 0.2, ay: 0.9 }, { fit: 'stretch', crop: { l: 0.2, t: 0, r: 0, b: 0.1 } }]) {
        const item = { ...e.item, ...more };
        for (const [x, y] of [[0, 0], [1, 0.3], [0.5, 0.5]]) { const [a, b] = inPicture(item, media, 1920, 1080, ...onScene(item, media, 1920, 1080, x, y)); most = Math.max(most, Math.abs(a - x), Math.abs(b - y)); }
      }
      return most;
    });
    assert.ok(off < 1e-6, `${off}`);
    await app.healthy();
    await app.page.context().close();
  });

  test('the preview zooms at the pointer, moves, and Space still plays', async () => {
    const app = await open();
    await app.view('Edit');
    const scene = app.page.locator('.scene');
    const fit = await scene.boundingBox();
    const at = [fit.x + fit.width * 0.25, fit.y + fit.height * 0.25];
    await app.page.mouse.move(...at);
    await app.page.keyboard.down('Control');
    await app.page.mouse.wheel(0, -300);
    await app.page.keyboard.up('Control');
    await app.page.waitForTimeout(200);
    const big = await scene.boundingBox();
    assert.ok(big.width > fit.width * 1.8, `${fit.width} became ${big.width}`);
    assert.ok(near((at[0] - big.x) / big.width, 0.25, 0.01) && near((at[1] - big.y) / big.height, 0.25, 0.01), 'the place under the pointer stays');
    await app.page.keyboard.down('Space');
    await app.page.mouse.down();
    await app.page.mouse.move(at[0] + 40, at[1] + 20, { steps: 3 });
    await app.page.mouse.up();
    await app.page.keyboard.up('Space');
    await app.page.waitForTimeout(150);
    const moved = await scene.boundingBox();
    assert.ok(near(moved.x - big.x, 40, 2) && near(moved.y - big.y, 20, 2), 'moved with Space');
    assert.equal(await app.ed((e) => e.engine.playing), false);
    assert.equal(await app.ed((e) => e.item.x), 0.5, 'the clip did not move');
    await app.page.keyboard.press('Space');
    await app.page.waitForFunction(() => window.editor.engine.playing);
    await app.page.keyboard.press('Space');
    await app.page.waitForFunction(() => !window.editor.engine.playing);
    await app.shot('preview-zoom');
    // The clip follows the pointer in the zoomed picture too.
    await app.page.mouse.move(...at);
    await app.page.mouse.down();
    await app.page.mouse.move(at[0] + moved.width * 0.05, at[1], { steps: 4 });
    await app.page.mouse.up();
    assert.ok(near(await app.ed((e) => e.item.x), 0.55, 0.01));
    await app.page.keyboard.press('0');
    await app.page.waitForTimeout(150);
    assert.ok(near((await scene.boundingBox()).width, fit.width, 1), 'fits again');
    await app.healthy();
    await app.page.context().close();
  });
});
