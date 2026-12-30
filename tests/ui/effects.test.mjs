import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, pixel, saved } from './app.mjs';

let browser;
let person = false; // a real face is needed for some tests. It comes from the internet once
before(async () => {
  browser = await launch();
  const [photo, video] = ['portrait.jpg', 'face.mp4'].map((n) => join(FILES, n));
  if (!existsSync(photo)) {
    const r = await fetch('https://storage.googleapis.com/mediapipe-assets/portrait.jpg').catch(() => null);
    if (r?.ok) writeFileSync(photo, Buffer.from(await r.arrayBuffer()));
  }
  // The face moves to the left, 60 pixels a second.
  if (existsSync(photo) && !existsSync(video)) spawnSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-i', photo, '-vf', "scale=-2:720,crop=360:360:'60*t':60,fps=30", '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
  person = existsSync(video);
});
after(() => browser.close());

const near = (a, b, by) => Math.abs(a - b) <= by;
const alike = (a, b, by = 30) => [0, 1, 2].every((i) => near(a[i], b[i], by));
/** Draws in the picture along places from 0 to 1. */
async function drag(app, points) {
  await app.page.locator('.scene__draw').waitFor();
  const r = await app.page.locator('.scene').boundingBox();
  const at = ([x, y]) => [r.x + x * r.width, r.y + y * r.height];
  await app.page.mouse.move(...at(points[0]));
  await app.page.mouse.down();
  for (const p of points.slice(1)) await app.page.mouse.move(...at(p), { steps: 6 });
  await app.page.mouse.up();
}
const button = (app, name) => app.page.getByRole('button', { name, exact: true });
/** Exports from the Export screen, as a user does (the top bar has no Export button), then goes back to the screen it came from. */
async function export_(app) {
  const back = await app.ed((e) => e.view[0].toUpperCase() + e.view.slice(1));
  const file = await saved(app, async () => {
    await app.view('Export');
    await app.page.getByRole('button', { name: 'Export now' }).click();
  });
  await app.view(back);
  return file;
}

describe('effects', { concurrency: 3 }, () => {
  test('green screen: a shadow on the green stays as a shadow, and the edge can be cut, also in the file', async () => {
    const app = await openApp(browser, { files: ['shadow.png'] });
    await app.ed((e) => { e.change((p) => ({ ...p, background: { kind: 'color', color: '#FFFFFF' } })); e.setSelected(e.project.items[0].id); e.setSettings({ exportShort: 720, exportFps: 30 }); });
    await app.view('Effects');
    await app.page.getByRole('tab', { name: 'Cutout' }).click();
    await app.page.getByRole('switch', { name: 'Remove one color' }).click();
    const light = async (x, y) => { const c = await app.color(x, y); return (c[0] + c[1] + c[2]) / 3; };
    const wait = (x, y, body) => app.page.waitForFunction(([px, py, b]) => { const c = document.querySelector('.scene canvas'); const d = c.getContext('2d').getImageData(Math.round(px * c.width), Math.round(py * c.height), 1, 1).data; return new Function('d', `return ${b}`)(d); }, [x, y, body], { timeout: 10000 });
    await wait(0.9, 0.9, 'd[0] > 245 && d[1] > 245 && d[2] > 245');
    const put = async (name, value) => { const box = app.page.getByLabel(`${name} value`, { exact: true }); await box.fill(String(value)); await box.press('Enter'); };
    await put('Shadows', 100);
    // Half of the light is gone there, so the white below gets grey, not green.
    await wait(0.734, 0.5, 'd[0] < 190 && d[0] > 90 && Math.abs(d[0] - d[1]) < 12 && Math.abs(d[1] - d[2]) < 12');
    assert.ok((await light(0.9, 0.9)) > 245, 'the bright green is still gone');
    const [r, g] = await app.color(0.5, 0.5);
    assert.ok(r > 200 && g < 60, 'the red box is still there');
    assert.ok((await app.color(0.3477, 0.5))[1] < 90, 'red up to its edge');
    await put('Cut the edge', 100);
    await wait(0.3477, 0.5, 'd[1] > 200');
    await app.shot('green-shadow');
    const file = await export_(app);
    const [a, b, c] = pixel(file, 0.5, 0.734, 0.5);
    assert.ok(a < 195 && a > 85 && Math.abs(a - b) < 15 && Math.abs(b - c) < 15, `the shadow in the file is ${[a, b, c]}`);
    await app.healthy();
  });

  test('chroma key on an effect layer: the background of the project shows, the same in the file', async () => {
    const app = await openApp(browser, { files: ['green.mp4'] });
    await app.page.evaluate(async () => {
      const { newItem } = await import('/src/model/project.ts');
      const { newEffect } = await import('/src/model/effects.ts');
      const e = window.editor;
      e.setSettings({ exportShort: 360, exportFps: 30, previewShort: 360, autoQuality: false });
      const track = e.project.tracks.find((t) => t.kind === 'effect').id;
      const layer = (name, at, more) => newItem({ type: 'effect', name, track, at, end: 1, effects: [newEffect('key')], ...more });
      const left = { id: 'm', name: 'Mask 1', how: 'add', shape: 'rect', x: 0.25, y: 0.5, w: 0.5, h: 1, turn: 0, feather: 0, invert: false };
      e.change((p) => ({ ...p, background: { kind: 'color', color: '#2040C0' }, items: [...p.items, layer('whole', 0), layer('half', 1, { opacity: 0.5 }), layer('masked', 2, { masks: [left] })] }));
    });
    const blue = [32, 64, 192];
    const green = [0, 177, 64];
    const mixed = blue.map((v, i) => (v + green[i]) / 2);
    const looks = [[0.5, 0.1, blue], [0.5, 0.9, blue], [1.5, 0.1, mixed], [2.5, 0.1, blue], [2.5, 0.9, green]];
    for (const [time, x, want] of looks) {
      await app.ed((e, t) => e.engine.seek(t), time);
      let got = await app.color(x, 0.5);
      for (let i = 0; i < 40 && !alike(got, want, 14); i++) got = await app.color(x, 0.5); // the video needs a moment to get there
      assert.ok(alike(got, want, 14), `preview at ${time} s: ${got}, not ${want}`);
    }
    const file = await export_(app);
    for (const [time, x, want] of looks) assert.ok(alike(pixel(file, time, x, 0.5), want, 20), `file at ${time} s: ${pixel(file, time, x, 0.5)}, not ${want}`);
    await app.healthy();
  });

  test('a person is cut out and the background is blurred, also in the exported file', async (t) => {
    if (!person) return t.skip('no picture of a person');
    const app = await openApp(browser, { files: ['face.mp4'] });
    await app.ed((e) => { e.change((p) => ({ ...p, ratio: '1:1', background: { ...p.background, color: '#0000FF' } })); e.setSelected(e.project.items[0].id); });
    await app.view('Effects');
    await app.page.getByRole('tab', { name: 'Cutout' }).click();
    await app.seek(0.5);
    const face = await app.color(0.66, 0.3);
    await app.page.getByRole('switch', { name: 'Find the person' }).click();
    await app.page.waitForFunction(() => { const c = document.querySelector('.scene canvas'); const d = c.getContext('2d').getImageData(6, 6, 1, 1).data; return d[2] > 200 && d[0] < 40; }, null, { timeout: 30000 });
    await app.shot('person-removed');
    const kept = await app.color(0.66, 0.3);
    assert.ok(alike(kept, face, 12), `the face stays: ${face} became ${kept}`);
    const file = await export_(app);
    assert.ok(alike(pixel(file, 1, 0.03, 0.03), [0, 0, 255], 40), `the corner is ${pixel(file, 1, 0.03, 0.03)}`);
    await app.page.keyboard.press('Escape');
    await app.ed((e) => e.setExporting(false));
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.page.getByRole('radio', { name: 'Background: Blur' }).click();
    await app.seek(0.6);
    await app.shot('person-blur');
    assert.ok(!alike(await app.color(0.03, 0.03), [0, 0, 255], 40), 'the background is there again');
    await app.healthy();
    await app.page.context().close();
  });

  test('a text follows a thing, and a hidden face stays hidden', async (t) => {
    const app = await openApp(browser, { files: ['mover.mp4'] });
    await app.view('Effects');
    await app.seek(1);
    await app.ed((e) => e.addText({ content: 'Hi' }));
    await app.ed((e) => e.edit({ x: 0.35, y: 0.2 }));
    await app.page.getByRole('tab', { name: 'Animate' }).click();
    await button(app, 'Open Follow').click();
    await button(app, 'A thing').click();
    // At 1 s the square is at 180, 140 and 90 wide, in a picture of 640 x 360.
    await drag(app, [[176 / 640, 136 / 360], [274 / 640, 234 / 360]]);
    await app.page.waitForFunction(() => window.editor.item?.auto?.x?.length > 1, null, { timeout: 60000 });
    const ways = await app.ed((e) => { const k = e.item.auto.x.map((s, n) => ({ at: s.at, x: s.value, y: e.item.auto.y[n].value })); const v = e.project.items.find((i) => i.type === 'video'); return { first: k[0], last: k.at(-1), v: v.at, text: e.item.at }; });
    // The text begins at 1 s and the square goes 100 pixels a second to the right, 20 down.
    const seconds = ways.last.at - ways.first.at;
    assert.ok(seconds > 1.8, `followed for ${seconds} s`);
    assert.ok(near(ways.last.x - ways.first.x, (seconds * 100) / 640, 0.015), `x ${ways.last.x - ways.first.x}`);
    assert.ok(near(ways.last.y - ways.first.y, (seconds * 20) / 360, 0.015), `y ${ways.last.y - ways.first.y}`);
    await app.shot('follow-thing');
    await app.healthy();
    await app.page.context().close();

    if (!person) return t.diagnostic('no picture of a person');
    const two = await openApp(browser, { files: ['face.mp4'] });
    await two.ed((e) => e.change((p) => ({ ...p, ratio: '1:1' })));
    await two.view('Effects');
    await two.seek(0);
    await two.ed((e) => e.setEffectTo('layer'));
    await two.ed((e) => e.addEffect('pixel'));
    await two.addMask('Circle');
    await two.seek(1);
    await button(two, 'A face').click();
    const path = await two.ed((e) => `masks.${e.item.masks[0].id}`);
    await two.page.waitForFunction((p) => window.editor.item?.auto?.[`${p}.x`]?.length > 1, path, { timeout: 60000 });
    const xs = await two.ed((e, p) => e.item.auto[`${p}.x`].map((s) => s.value), path);
    assert.ok(near(xs[0] - xs.at(-1), (60 * 1.9) / 360, 0.05), `the face goes left by ${xs[0] - xs.at(-1)}`);
    const place = await two.ed((e, p) => [e.item.auto[`${p}.x`][0].value, e.item.auto[`${p}.y`][0].value], path);
    assert.ok(near(place[0], 0.77, 0.1) && near(place[1], 0.3, 0.12), `the mask went to the face: ${place}`);
    await two.shot('follow-face');
    await two.healthy();
    await two.page.context().close();
  });

  test('a mask is drawn with a free line and corner by corner', async () => {
    const app = await openApp(browser, { files: ['green.mp4'] });
    await app.ed((e) => { e.change((p) => ({ ...p, background: { ...p.background, color: '#0000FF' } })); e.setSelected(e.project.items[0].id); });
    await app.view('Effects');
    await app.page.getByRole('tab', { name: 'Cutout' }).click();
    await button(app, 'Draw a mask').click();
    await app.page.keyboard.down('Alt');
    await drag(app, [[0.1, 0.1], [0.5, 0.1], [0.5, 0.9], [0.1, 0.9], [0.1, 0.15]]);
    await app.page.keyboard.up('Alt');
    await app.page.waitForFunction(() => window.editor.item.masks?.[0].shape === 'path');
    assert.ok(alike(await app.color(0.2, 0.5), [0, 177, 64]), 'inside stays');
    assert.ok(alike(await app.color(0.8, 0.5), [0, 0, 255]), 'outside is gone');
    await app.ed((e) => e.edit({ masks: undefined }));
    await button(app, 'Draw a mask').click();
    await app.page.locator('.scene__draw').waitFor();
    const r = await app.page.locator('.scene').boundingBox();
    for (const [x, y] of [[0.6, 0.2], [0.95, 0.2], [0.95, 0.9], [0.6, 0.9], [0.6, 0.2]]) await app.page.mouse.click(r.x + x * r.width, r.y + y * r.height);
    await app.page.waitForFunction(() => window.editor.item.masks?.[0].points.length === 4);
    assert.ok(alike(await app.color(0.8, 0.5), [0, 177, 64]), 'the new shape shows');
    assert.ok(alike(await app.color(0.2, 0.5), [0, 0, 255]));
    assert.ok(alike(await app.color(0.56, 0.5), [0, 0, 255]));
    await app.ed((e) => e.edit({ masks: [{ ...e.item.masks[0], grow: 60 }] }));
    await app.page.waitForTimeout(300);
    assert.ok(!alike(await app.color(0.56, 0.5), [0, 0, 255]), 'the edge moved out');
    await app.shot('mask-drawn');
    await app.healthy();
    await app.page.context().close();
  });

  test('a clip takes a drawn way, smears while it moves, and has its own curve', async () => {
    const app = await openApp(browser, { files: ['green.mp4'] });
    await app.ed((e) => { e.setSelected(e.project.items[0].id); e.edit({ scale: 0.3 }); });
    await app.view('Effects');
    await app.page.getByRole('tab', { name: 'Animate' }).click();
    await button(app, 'Draw the way in the picture').click();
    await drag(app, [[0.1, 0.5], [0.5, 0.2], [0.9, 0.5]]);
    await app.page.waitForFunction(() => window.editor.item.auto?.x?.length >= 3);
    await app.seek(1.5);
    await app.shot('drawn-way');
    const sharp = await app.color(0.5, 0.36);
    // 80 % of the picture in 3 s is slow. Half a second makes the smear easy to see.
    await app.ed((e) => e.edit({ auto: { x: [{ at: 0, value: 0.1, ease: 'linear' }, { at: 0.5, value: 0.9, ease: 'linear' }], y: [{ at: 0, value: 0.5, ease: 'linear' }] } }));
    await app.seek(0.25);
    const edge = await app.color(0.36, 0.42);
    await app.ed((e) => e.edit({ smear: 100 }));
    await app.page.waitForTimeout(300);
    const soft = await app.color(0.36, 0.42);
    assert.ok(soft[1] > 5 && soft[1] < 172 && !alike(edge, soft, 5), `${edge} became ${soft}, before ${sharp}`);
    await app.shot('motion-blur');
    await app.seek(0);
    await app.pick('Speed to the next keyframe', 'curve');
    const box = app.page.getByRole('slider', { name: /to the next keyframe: start/ });
    await box.focus();
    for (let i = 0; i < 6; i++) await app.page.keyboard.press('ArrowRight');
    assert.ok(near(await app.ed((e) => e.item.auto.x[0].curve[0]), 0.55, 0.011));
    await app.shot('own-curve');
    await app.healthy();
    await app.page.context().close();
  });

  test('the lens effects change the picture, and a flare can be moved', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.view('Effects');
    await app.seek(1);
    const spots = [[0.2, 0.2], [0.31, 0.27], [0.8, 0.8], [0.5, 0.5]];
    const look = async () => { const out = []; for (const [x, y] of spots) out.push(await app.color(x, y)); return JSON.stringify(out); };
    const plain = await look();
    for (const [id, name] of [['flare', 'Lens flare'], ['fisheye', 'Fisheye'], ['lens', 'Color fringe']]) {
      await app.page.getByRole('button', { name, exact: true }).click();
      await app.ed((e) => e.edit({ effects: [{ ...e.item.effects.at(-1), amount: 100 }] })); // only the new one
      await app.seek(1.02);
      assert.notEqual(await look(), plain, name);
      await app.shot(`effect-${id}`);
    }
    await app.healthy();
    await app.page.context().close();
  });

  test('phone: the panels of the effects fit', async () => {
    const app = await openApp(browser, { size: PHONE, files: ['green.mp4'] });
    await app.view('Effects');
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.page.waitForTimeout(300);
    await app.page.getByRole('button', { name: 'Cutout' }).click();
    await app.addMask('Circle');
    await app.page.waitForTimeout(300);
    await app.shot('phone-cutout');
    await button(app, 'Draw a mask').click();
    await app.shot('phone-draw');
    await drag(app, [[0.1, 0.1], [0.5, 0.1], [0.5, 0.9], [0.1, 0.9], [0.1, 0.15]]);
    await app.page.waitForFunction(() => window.editor.item.masks.length === 2);
    await app.healthy();
    await app.page.context().close();
  });
});
