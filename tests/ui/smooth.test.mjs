import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

describe('smooth', { concurrency: 2 }, () => {
  test('a part is rendered, plays from its file, and is given up after a change', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSettings({ previewShort: 480, frameMeter: true }));
    await app.ed((e) => e.change((p) => ({ ...p, range: { from: 1, to: 4 } })));
    await app.ed((e) => e.setSelected(null));
    await app.page.getByRole('button', { name: 'More tools', exact: true }).click();
    await app.page.getByText('Render for smooth playback').click();
    await app.page.waitForFunction(() => window.editor.engine.readyParts().length === 1, null, { timeout: 90000 });
    assert.deepEqual(await app.ed((e) => e.engine.readyParts()), [{ from: 1, to: 4 }]);
    assert.equal(await app.page.locator('.tl__ready').count(), 1);

    // While the part plays, its file is the one that runs and the clip waits. The picture and the clock go on behind it.
    await app.seek(0.5);
    await app.ed((e) => e.engine.play());
    await app.page.waitForFunction(() => window.editor.engine.ready.some((r) => r.on), null, { timeout: 20000 });
    const inside = await app.ed((e) => ({ time: e.engine.time, off: e.engine.ready[0].el.currentTime - (e.engine.time - 1), clip: [...e.engine.nodes.values()].map((n) => n.el.paused) }));
    assert.ok(Math.abs(inside.off) < 0.35, `the file is ${inside.off} s away from the clock`);
    assert.deepEqual(inside.clip, [true]);
    await app.page.waitForFunction(() => window.editor.engine.time > 4.3, null, { timeout: 20000 });
    assert.equal(await app.ed((e) => e.engine.ready[0].on), false);
    assert.deepEqual(await app.ed((e) => [...e.engine.nodes.values()].map((n) => n.el.paused)), [false]);
    assert.match(await app.page.locator('.scene__meter').innerText(), /\d+ fps/);
    await app.shot('smooth-meter');
    await app.ed((e) => e.engine.pause());

    await app.ed((e) => e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, opacity: 0.5 })) })));
    assert.equal(await app.ed((e) => e.engine.readyParts().length), 0);
    await app.ed((e) => e.undo());
    assert.equal(await app.ed((e) => e.engine.readyParts().length), 1, 'after undo it fits again');
    await app.healthy();
  });

  test('the quality is chosen under the picture, and the preview is rendered again in it', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    const { page } = app;
    const menu = async (name) => { await page.getByRole('button', { name: 'Preview quality', exact: true }).click(); await page.getByRole('menuitem', { name }).click(); };
    const parts = () => app.ed((e) => e.engine.readyParts());
    const high = () => page.locator('.scene canvas').first().evaluate((c) => c.height);
    await menu('Draft, 360p');
    await page.waitForFunction(() => document.querySelector('.scene canvas').height === 360);
    await menu('Render the preview');
    await page.waitForFunction(() => window.editor.engine.readyParts().length === 1 && !window.editor.working, null, { timeout: 90000 });
    assert.equal((await parts())[0].from, 0);
    assert.ok(Math.abs((await parts())[0].to - 6) < 0.1);
    await page.getByRole('button', { name: 'Preview quality', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Render the preview again' }).waitFor();
    await app.shot('smooth-quality');
    await page.keyboard.press('Escape');

    // The rendered part belongs to its quality. Another quality is seen at once, and the first one is ready when it is chosen again.
    await menu('Fast, 480p');
    await page.waitForFunction(() => document.querySelector('.scene canvas').height === 480);
    assert.equal((await parts()).length, 0);
    assert.equal(await page.locator('.tl__ready').count(), 0);
    await menu('Render the preview');
    await page.waitForFunction(() => window.editor.engine.readyParts().length === 1, null, { timeout: 90000 });
    assert.equal(await app.ed((e) => e.engine.ready.length), 2);
    await menu('Draft, 360p');
    assert.equal((await parts()).length, 1);
    assert.equal(await high(), 360);
    await app.healthy();
  });

  test('phone: the quality is beside the ratio, and everything fits', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'], size: PHONE });
    await app.page.getByRole('button', { name: 'Preview quality', exact: true }).click();
    await app.shot('smooth-quality-phone');
    await app.page.getByRole('menuitem', { name: 'Sharp, 1080p' }).click();
    assert.equal(await app.ed((e) => e.settings.previewShort), 1080);
    const [play, end] = await app.page.evaluate(() => ['.mb__play', '.mb__end'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
    assert.ok(end.left >= play.right, 'the buttons do not lie over the play button');
    await app.healthy();
  });

  test('a clip runs already before its cut, and nothing of it is heard or seen', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.splitOne(e.project.items[0].id, 3));
    await app.seek(1.5);
    await app.ed((e) => e.engine.play());
    const cut = await app.page.evaluate(() => new Promise((done) => {
      const { engine, project } = window.editor;
      const next = project.items.find((i) => i.at > 2);
      let early = false;
      const look = () => {
        const node = engine.nodes.get(next.id);
        if (engine.time < next.at && node && !node.el.paused) early ||= node.chain.gain.gain.value === 0;
        if (engine.time > next.at + 0.05) return done({ early, off: node.el.currentTime - (next.start + engine.time - next.at), paused: node.el.paused });
        requestAnimationFrame(look);
      };
      look();
    }));
    assert.ok(cut.early, 'it ran before the cut, without sound');
    assert.equal(cut.paused, false);
    assert.ok(Math.abs(cut.off) < 0.2, `it is ${cut.off} s away from the clock at the cut`);
    await app.healthy();
  });

  test('colors are the same when they are made at the size of the preview', async () => {
    const app = await openApp(browser, { files: ['photo.png'] });
    await app.ed((e) => { const { id } = e.project.items[0]; e.change((p) => ({ ...p, items: p.items.map((i) => (i.id === id ? { ...i, scale: 0.5, adjust: { ...i.adjust, highlights: 40, shadows: 30 } } : i)) })); });
    const off = await app.page.evaluate(async () => {
      const { engine } = window.editor;
      await new Promise((done) => setTimeout(done, 400));
      const read = async (blob) => { const c = new OffscreenCanvas(160, 90).getContext('2d'); c.drawImage(await createImageBitmap(blob), 0, 0, 160, 90); return c.getImageData(0, 0, 160, 90).data; };
      const [full, fast] = [await read(await engine.still(720)), await read(await new Promise((done) => document.querySelector('.scene canvas').toBlob(done)))];
      return full.reduce((n, v, i) => n + Math.abs(v - fast[i]), 0) / full.length;
    });
    assert.ok(off < 2, `the colors differ by ${off} of 255`);
    await app.healthy();
  });

  test('of a long timeline only the clips near the visible part are made, and a scroll brings the others', async () => {
    const app = await openApp(browser, { files: ['photo.png'] });
    await app.ed((e) => e.change((p) => ({ ...p, items: Array.from({ length: 600 }, (_, n) => ({ ...p.items[0], id: `c${n}`, at: n * 4 })) })));
    const count = () => app.page.locator('.tl .clip').count();
    assert.ok((await count()) < 40, `${await count()} clips`);
    assert.equal(await app.page.locator('[data-item=c500]').count(), 0);
    await app.page.evaluate(() => { document.querySelector('.tl').scrollLeft = 500 * 4 * window.editor.zoom; });
    await app.page.locator('[data-item=c500]').waitFor();
    await app.page.locator('[data-item=c501]').click();
    assert.deepEqual(await app.ed((e) => e.selection), ['c501']);
    await app.healthy();
  });
});
