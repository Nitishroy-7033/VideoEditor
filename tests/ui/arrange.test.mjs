import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE, pixel, probe, rms, samples, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const RED = [true, false, false];
const parts = (color) => color.slice(0, 3).map((v) => v > 128);
const done = (app, timeout = 120000) => app.page.waitForFunction(() => !window.editor.working, null, { timeout });
/** Goes to a time and waits until every video shows its picture there, however slow the computer is. */
async function go(app, time) {
  const before = await app.ed((e, t) => { e.engine.seek(t); return e.engine.drawn; }, time);
  await app.page.waitForFunction((n) => {
    const { engine } = window.editor;
    return engine.drawn > n && [...engine.nodes.values()].every(({ el }) => !el.seeking && el.readyState >= 2);
  }, before, { timeout: 30000 });
  const now = await app.ed((e) => { e.engine.seek(e.engine.time); return e.engine.drawn; });
  await app.page.waitForFunction((n) => window.editor.engine.drawn > n, now);
}
const items = (app) => app.ed((e) => e.project.items);
/** Saves the project as a file, small and quick. */
async function exported(app, fps = 30) {
  await app.ed((e, r) => e.setSettings({ exportShort: 720, exportFps: r }), fps);
  await app.page.waitForFunction((r) => window.editor.settings.exportFps === r && window.editor.settings.exportShort === 720, fps);
  await app.view('Export');
  const path = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 180000);
  await app.ed((e) => e.setExporting(false));
  return path;
}

/** Where the magenta square is in every picture of a file, in parts of the width and height. */
function marker(path) {
  const [w, h] = [640, 360];
  const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `scale=${w}:${h}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 1e9 });
  const out = [];
  for (let f = 0; f + w * h * 3 <= stdout.length; f += w * h * 3) {
    let [sx, sy, all] = [0, 0, 0];
    for (let i = 0; i < w * h; i++) {
      const o = f + i * 3;
      const much = Math.min(stdout[o], stdout[o + 2]) - stdout[o + 1] - 120;
      if (much > 0) { sx += (i % w) * much; sy += Math.floor(i / w) * much; all += much; }
    }
    out.push([sx / all, sy / all]);
  }
  return out;
}
/** How far it is away from an even way, on average in pixels. */
function shaking(places) {
  const n = places.length;
  const off = [0, 1].map((c) => {
    const list = places.map((p) => p[c]);
    const [mt, mv] = [(n - 1) / 2, list.reduce((a, b) => a + b) / n];
    const slope = list.reduce((s, v, t) => s + (t - mt) * (v - mv), 0) / list.reduce((s, _, t) => s + (t - mt) ** 2, 0);
    return Math.sqrt(list.reduce((s, v, t) => s + (v - mv - slope * (t - mt)) ** 2, 0) / n);
  });
  return Math.hypot(...off);
}

describe('arrange', { concurrency: 2 }, () => {
  test('a scene change is found exactly, and picture and sound are cut there', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.ed((e) => e.detach());
    await app.ed((e) => e.setSelected(e.project.items.find((i) => i.type === 'video').id));
    await app.page.getByRole('button', { name: 'Open Find scenes' }).click();
    await app.page.getByText('Cuts the clip where').scrollIntoViewIfNeeded();
    await app.shot('edit-scenes');
    await app.page.getByRole('button', { name: 'Cut at scene changes' }).click();
    await app.page.waitForFunction(() => window.editor.project.items.length > 2, null, { timeout: 60000 });
    const all = await items(app);
    for (const type of ['video', 'audio']) {
      const own = all.filter((i) => i.type === type).sort((a, b) => a.at - b.at);
      assert.equal(own.length, 2, `one cut in the ${type}`);
      assert.ok(Math.abs(own[1].at - 3) < 1 / 30 && Math.abs(own[0].end - 3) < 1 / 30 && own[1].start === own[0].end, JSON.stringify(own.map((i) => [i.at, i.start, i.end])));
    }
    await done(app);
    await go(app, 2.95);
    assert.deepEqual(parts(await app.color(0.08, 0.8)), RED, 'before the cut');
    await go(app, 3.02);
    assert.notDeepEqual(parts(await app.color(0.08, 0.8)), RED, 'behind it');
    await app.ed((e) => e.undo());
    assert.equal((await items(app)).length, 2, 'one step back');
    await app.healthy();
  });

  test('several clips become one, with sound and see-through parts, and are taken apart again', async () => {
    const app = await openApp(browser, { files: ['photo.png', 'scenes.mp4'] });
    // Below: the photo over the whole time. Above, small and in the middle: two pieces of the video.
    await app.ed((e) => { e.setSettings({ exportShort: 720, exportFps: 30 }); });
    await app.page.waitForFunction(() => window.editor.settings.exportShort === 720);
    await app.ed((e) => e.change((p) => {
      const [photo, video] = p.items;
      const top = p.tracks.find((t) => t.kind === 'video').id;
      return { ...p, ratio: '16:9', items: [{ ...photo, at: 0, end: 7, fit: 'fill' }, { ...video, at: 1, end: 2, track: top, scale: 0.5 }, { ...video, id: 'second', at: 4, start: 4, end: 6, track: top, scale: 0.5 }] };
    }));
    await app.page.waitForFunction(() => window.editor.project.items.length === 3);
    const start = await items(app);
    await app.ed((e) => e.select(e.project.items.filter((i) => i.type === 'video').map((i) => i.id)));
    await go(app, 1.5);
    const [middle, side] = [await app.color(0.28, 0.65), await app.color(0.1, 0.2)];
    await app.shot('edit-many');
    await app.page.getByRole('button', { name: 'Merge into one clip' }).click();
    await app.page.waitForFunction(() => window.editor.project.items.some((i) => i.merged), null, { timeout: 120000 });
    await done(app);
    const all = await items(app);
    assert.equal(all.length, 2);
    const one = all.find((i) => i.merged);
    assert.equal(one.at, 1);
    assert.ok(Math.abs(one.end - one.start - 5) < 0.02, `${one.end - one.start} s long`);
    // The same picture as before: the video in the middle, the photo around it and in the gap.
    // The player and the reader of files do not agree on the exact color of this small file, so there is some room.
    const close = (a, b, note) => a.slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 32, `${note}: ${a} is not ${b}`));
    await go(app, 1.52);
    close(await app.color(0.28, 0.65), middle, 'in the video');
    close(await app.color(0.1, 0.2), side, 'beside it');
    await go(app, 3.5);
    const gap = await app.color(0.28, 0.65);
    await app.shot('edit-merged');
    await app.page.locator('.clip', { hasText: 'Merged clip 1' }).click({ button: 'right' });
    await app.shot('edit-menu');
    await app.page.mouse.click(5, 500);
    // And the same in the file.
    const path = await exported(app);
    close(pixel(path, 1.52, 0.28, 0.65), middle, 'in the video of the file');
    close(pixel(path, 1.52, 0.1, 0.2), side, 'beside it in the file');
    close(pixel(path, 3.5, 0.28, 0.65), gap, 'in the gap of the file');
    const sound = samples(path);
    const loud = (a, b) => rms(sound, a * 8000, b * 8000);
    assert.ok(loud(1.1, 1.9) > 0.05 && loud(4.2, 5.8) > 0.05, 'the sound of both pieces');
    assert.ok(loud(3.1, 3.9) < 0.005 && loud(0.1, 0.9) < 0.005, 'nothing in between');
    const first = sound.findIndex((v) => Math.abs(v) > 0.03) / 8000;
    assert.ok(Math.abs(first - 1) < 0.03, `the sound begins at ${first}`);
    // Its files stay after it was closed and opened again.
    await app.view('Edit');
    await app.ed((e) => { const m = e.library.find((x) => x.name === 'scenes.mp4'); e.removeMedia(m.id); });
    await app.ed(async (e) => { await e.save(); await e.cleanStorage(); await e.openProject(e.project.id); });
    await app.page.waitForFunction(() => window.editor.media.length === 3 && window.editor.media.every((m) => m.url));
    await app.ed((e) => e.setSelected(e.project.items.find((i) => i.merged).id));
    await app.page.getByRole('tab', { name: 'File', exact: true }).click();
    await app.page.getByRole('button', { name: 'Take apart' }).click();
    const shown = (list) => list.map((i) => [i.type, i.at, i.start, i.end, i.scale, i.track].join()).sort();
    assert.deepEqual(shown(await items(app)), shown(start));
    await go(app, 1.5);
    close(await app.color(0.28, 0.65), middle, 'taken apart');
    await app.healthy();
  });

  test('an effect looks the same after merging, and turned around the clip stays see-through', async () => {
    const app = await openApp(browser, { files: ['green.mp4', 'photo.png'] });
    await app.ed((e) => { e.setSettings({ exportShort: 720, exportFps: 30 }); });
    await app.page.waitForFunction(() => window.editor.settings.exportShort === 720);
    // Half as large as the scene, everything turned into its negative.
    await app.ed((e) => e.change((p) => {
      const [green, photo] = p.items;
      const effect = p.tracks.find((t) => t.kind === 'effect').id;
      return { ...p, ratio: '16:9', background: { kind: 'color', color: '#204060' }, items: [{ ...green, scale: 0.5 }, { ...photo, id: 'fx', type: 'effect', media: undefined, name: 'Negative', track: effect, at: 0, end: 3, effects: [{ id: 'e', kind: 'invert', amount: 100 }] }] };
    }));
    const merge = async () => {
      await app.page.getByRole('button', { name: 'Merge into one clip' }).click();
      await app.page.waitForFunction(() => window.editor.item?.merged, null, { timeout: 120000 });
      await done(app);
    };
    const near = (a, b, note) => a.slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 32, `${note}: ${a} is not ${b}`));
    await go(app, 1);
    await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
    const [inside, beside] = [await app.color(0.3, 0.3), await app.color(0.1, 0.1)];
    near(beside, [223, 191, 159], 'the negative of the scene');
    await merge();
    await go(app, 1.02);
    near(await app.color(0.3, 0.3), inside, 'the clip');
    near(await app.color(0.1, 0.1), beside, 'the scene beside it');
    await app.ed((e) => { e.undo(); });
    // Two clips above a photo, then backwards.
    await app.ed((e) => e.change((p) => {
      const [green] = p.items;
      const [top, low] = p.tracks.filter((t) => t.kind === 'video').map((t) => t.id);
      const photo = e.library.find((m) => m.name === 'photo.png');
      return { ...p, items: [{ ...green, scale: 0.3, track: top }, { ...green, id: 'b', at: 3, scale: 0.3, track: top }, { ...green, id: 'low', type: 'image', media: photo.id, source: 3600, end: 6, scale: 1, fit: 'fill', track: low }] };
    }));
    await go(app, 1);
    const photo = await app.color(0.1, 0.2);
    await app.ed((e) => e.select(e.project.items.filter((i) => i.id !== 'low').map((i) => i.id)));
    await merge();
    await app.page.getByRole('tab', { name: 'File', exact: true }).click();
    await app.page.getByRole('button', { name: 'Reverse', exact: true }).click();
    await app.page.waitForFunction(() => window.editor.item?.forward, null, { timeout: 60000 });
    await done(app);
    await go(app, 1.02);
    near(await app.color(0.1, 0.2), photo, 'the photo below');
    assert.ok((await app.color(0.5, 0.5))[0] > 200, 'the red square in the middle');
    await app.healthy();
  });

  test('sounds alone become one sound', async () => {
    const app = await openApp(browser, { files: ['pauses.wav'] });
    await app.ed((e) => e.change((p) => ({ ...p, items: [{ ...p.items[0], end: 1 }, { ...p.items[0], id: 'b', at: 2, start: 2, end: 3 }] })));
    await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
    await app.page.getByRole('button', { name: 'More tools' }).click();
    await app.page.getByRole('menuitem', { name: 'Merge into one clip' }).click();
    await app.page.waitForFunction(() => window.editor.project.items.some((i) => i.merged), null, { timeout: 60000 });
    const [one] = await items(app);
    assert.equal(one.type, 'audio');
    assert.ok(Math.abs(one.end - 3) < 0.05);
    await app.page.waitForFunction(() => window.editor.media.at(-1).peaks.length > 60);
    const peaks = await app.ed((e) => e.media.at(-1).peaks);
    assert.ok(peaks[12] > 0.02 && peaks[37] < 0.01 && peaks[62] > 0.02, JSON.stringify(peaks));
    await app.healthy();
  });

  test('clips after each other are shown side by side, in one step', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4', 'green.mp4'] });
    await app.ed((e) => { e.change((p) => ({ ...p, items: p.items.map((i) => (i.at ? { ...i, at: 6 } : i)) })); e.select(e.project.items.map((i) => i.id)); });
    await app.page.getByRole('button', { name: 'Side by side' }).click();
    const [a, b] = await items(app);
    assert.ok(a.at === 0 && b.at === 0 && a.track !== b.track);
    await go(app, 1);
    const green = (c) => c[1] > 120 && c[0] < 60 && c[2] < 110;
    assert.ok(green(await app.color(0.52, 0.05)) && green(await app.color(0.98, 0.95)), 'the second one fills the right half');
    // The cut out red square of the second one is in its middle, and as high as before.
    assert.ok((await app.color(0.75, 0.5))[0] > 200);
    assert.ok(!green(await app.color(0.48, 0.05)) && (await app.color(0.02, 0.5))[3] === 255);
    await app.shot('edit-layouts');
    await app.page.getByRole('button', { name: 'In a corner' }).click();
    await go(app, 1.1);
    assert.ok(green(await app.color(0.95, 0.93)) && !green(await app.color(0.5, 0.93)), 'small, bottom right');
    await app.ed((e) => { e.undo(); e.undo(); });
    assert.deepEqual((await items(app)).map((i) => [i.at, i.scale]), [[0, 1], [6, 1]]);
    // One clip to a corner.
    await app.ed((e) => e.setSelected(e.project.items[1].id));
    await go(app, 6.5);
    await app.page.getByRole('button', { name: 'Small, top left' }).click();
    await app.page.waitForTimeout(200);
    assert.ok(green(await app.color(0.05, 0.08)));
    assert.deepEqual((await app.color(0.5, 0.5)).slice(0, 3), [0, 0, 0]);
    await app.healthy();
  });

  test('the anchor point does not move the picture, and size works around it', async () => {
    const app = await openApp(browser, { files: ['green.mp4'] });
    await app.ed((e) => { e.setSelected(e.project.items[0].id); });
    await app.ed((e) => e.edit({ scale: 0.5, turn: 20 }));
    const frame = async () => { await app.page.waitForTimeout(250); return app.page.locator('.handles').evaluate((el) => [el.style.left, el.style.top, el.style.width].map(parseFloat)); };
    /** Keeps the picture as it is now, or tells which part of it is different from then. */
    const looks = (keep) => app.page.evaluate((first) => {
      const c = document.querySelector('.scene canvas');
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      if (first) { window.picture = data; return 0; }
      return data.reduce((n, v, i) => n + (Math.abs(v - window.picture[i]) > 40), 0) / data.length;
    }, keep);
    await go(app, 1);
    const was = await frame();
    await looks(true);
    await app.page.getByRole('button', { name: 'Open Anchor point' }).click();
    for (const name of ['Left / right value', 'Up / down value']) { await app.page.getByLabel(name).fill('0'); await app.page.getByLabel(name).press('Enter'); }
    const now = await frame();
    assert.deepEqual(await app.ed((e) => [e.item.ax, e.item.ay]), [0, 0]);
    now.forEach((v, i) => assert.ok(Math.abs(v - was[i]) < 0.6, `the frame moved from ${was} to ${now}`));
    const changed = await looks(false);
    assert.ok(changed < 0.001, `${changed * 100} % of the picture changed`);
    await app.shot('edit-anchor');
    // The upper left corner stays when the clip is made smaller and turned back.
    const anchor = await app.ed((e) => [e.item.x, e.item.y]);
    await app.ed((e) => e.edit({ scale: 0.25, turn: 0 }));
    await app.page.waitForTimeout(250);
    assert.deepEqual(await app.ed((e) => [e.item.x, e.item.y]), anchor);
    const green = (c) => c[1] > 120 && c[0] < 60;
    assert.ok(green(await app.color(anchor[0] + 0.02, anchor[1] + 0.02)) && !green(await app.color(anchor[0] - 0.02, anchor[1] - 0.02)));
    assert.ok(green(await app.color(anchor[0] + 0.23, anchor[1] + 0.23)) && !green(await app.color(anchor[0] + 0.27, anchor[1] + 0.27)));
    // The handle at the other end makes it larger, away from the anchor point.
    await app.ed((e) => e.edit({ scale: 0.25, turn: 0 }));
    await app.page.waitForTimeout(250);
    const [grip, scene] = [await app.page.locator('.handles__dot--br').boundingBox(), await app.page.locator('.scene canvas').boundingBox()];
    const from = [grip.x + grip.width / 2, grip.y + grip.height / 2];
    await app.page.mouse.move(...from);
    await app.page.mouse.down();
    await app.page.mouse.move(from[0] + scene.width / 4, from[1] + scene.height / 4, { steps: 5 });
    await app.page.mouse.up();
    const pulled = await app.ed((e) => [e.item.x, e.item.y, e.item.scale]);
    assert.deepEqual(pulled.slice(0, 2), anchor);
    assert.ok(Math.abs(pulled[2] - 0.5) < 0.02, `${pulled[2]}`);
    // Reset puts the point back too, and takes the keyframes of the place away. Those of the opacity stay.
    await app.ed((e) => { e.engine.seek(2); e.toggleKey(); });
    await go(app, 2);
    const later = await frame();
    await go(app, 0);
    await app.ed((e) => e.toggleKey());
    await app.page.locator('.sect', { has: app.page.getByRole('heading', { name: 'Transform' }) }).first().getByRole('button', { name: 'Reset' }).first().click();
    assert.deepEqual(await app.ed((e) => [e.item.ax, Object.keys(e.item.auto), e.item.x, e.item.scale]), [undefined, ['opacity'], 0.5, 1]);
    await app.ed((e) => e.undo());
    await go(app, 2);
    (await frame()).forEach((v, i) => assert.ok(Math.abs(v - later[i]) < 0.6, 'undo brings the later keyframe back'));
    await app.healthy();
  });

  test('an own ratio changes the scene and the file', async () => {
    const app = await openApp(browser, { files: ['green.mp4'] });
    await app.ed((e) => e.setSelected(null));
    await app.page.getByRole('radio', { name: 'Own ratio' }).click();
    await app.page.getByLabel('Own width').fill('1000');
    await app.page.getByLabel('Own height').fill('5000');
    assert.ok(await app.page.getByRole('button', { name: 'Use', exact: true }).isDisabled(), 'too narrow');
    await app.page.getByLabel('Own height').fill('1500');
    await app.page.getByRole('button', { name: 'Use', exact: true }).click();
    assert.equal(await app.ed((e) => e.project.ratio), '1000:1500');
    await app.page.waitForFunction(() => { const c = document.querySelector('.scene canvas'); return Math.abs(c.width / c.height - 2 / 3) < 0.003; });
    await app.shot('edit-ratio');
    const { video } = probe(await exported(app));
    assert.deepEqual([video.width, video.height], [720, 1080]);
    await app.healthy();
  });

  test('a shaky picture becomes steady, in the preview and in the file', async () => {
    const app = await openApp(browser, { files: ['shaky.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    const shaky = shaking(marker(await exported(app)));
    await app.view('Edit');
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    const began = Date.now();
    await app.page.getByRole('switch', { name: 'Steady picture on' }).click();
    await app.page.waitForFunction(() => window.editor.project.items[0].steady, null, { timeout: 120000 });
    const took = (Date.now() - began) / 1000;
    await done(app);
    await app.page.getByText('The picture is a little larger').scrollIntoViewIfNeeded();
    await app.shot('edit-steady');
    const { zoom, at } = await app.ed((e) => e.item.steady);
    const path = await exported(app);
    const calm = shaking(marker(path));
    console.log(`shaking: ${shaky.toFixed(2)} px before, ${calm.toFixed(2)} px after, ${(100 - (calm / shaky) * 100).toFixed(0)} % less, ${zoom} times as large, ${at.length} pictures in ${took.toFixed(1)} s`);
    assert.ok(calm < shaky * 0.4, `${calm} px of ${shaky} px are left`);
    assert.ok(zoom < 1.15);
    // No empty edge.
    for (const [x, y] of [[0.003, 0.003], [0.99, 0.003], [0.003, 0.985], [0.99, 0.985]]) for (const t of [0.5, 1.7, 3.1]) assert.ok(Math.max(...pixel(path, t, x, y)) > 4, `an edge at ${x} ${y}, ${t} s`);
    // The preview shows the same place as the file, also while it plays.
    await app.view('Edit');
    await app.page.evaluate(() => {
      window.square = () => {
        const c = document.querySelector('.scene canvas');
        const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        let [sx, sy, all] = [0, 0, 0];
        for (let i = 0; i < width * height; i++) { const much = Math.min(data[i * 4], data[i * 4 + 2]) - data[i * 4 + 1] - 120; if (much > 0) { sx += (i % width) * much; sy += Math.floor(i / width) * much; all += much; } }
        return [(sx / all / width) * 640, (sy / all / height) * 360];
      };
    });
    const inFile = marker(path);
    for (const n of [30, 41, 77]) {
      await go(app, n / 30 + 0.005);
      const [x, y] = await app.page.evaluate(() => window.square());
      assert.ok(Math.hypot(x - inFile[n][0], y - inFile[n][1]) < 1, `picture ${n}: ${[x, y]} in the preview, ${inFile[n]} in the file`);
    }
    await go(app, 0);
    const played = await app.page.evaluate(() => new Promise((done) => {
      const { engine } = window.editor;
      const [out, start] = [[], performance.now()];
      engine.play();
      const next = () => {
        out.push([engine.time, ...window.square()]);
        if (engine.time > 3.5 || performance.now() - start > 30000) { engine.pause(); done(out); } else requestAnimationFrame(next);
      };
      requestAnimationFrame(next);
    }));
    // The slow pan is the same in both, so what is left is only a wrong correction.
    const wrong = played.map(([t, x, y]) => { const f = inFile[Math.min(inFile.length - 1, Math.round(t * 30))]; return Math.hypot(x - f[0], y - f[1]); });
    const usual = Math.sqrt(wrong.reduce((sum, v) => sum + v * v, 0) / wrong.length);
    console.log(`playing: ${played.length} pictures, ${usual.toFixed(2)} px away from the file`);
    assert.ok(played.length > 20 && usual < shaky * 0.4, `${usual} px away in ${played.length} pictures`);
    await app.healthy();
  });

  test('phone: the new parts fit', async () => {
    const app = await openApp(browser, { size: PHONE, files: ['scenes.mp4', 'green.mp4'] });
    await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
    await app.page.locator('.mb__tool', { hasText: 'Video' }).click();
    await app.page.waitForTimeout(400);
    await app.shot('phone-many');
    await app.healthy();
  });
});
