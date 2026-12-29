// Colors only in a part of the picture, clips that become like another one, a layer over everything, camera colors and film.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, probe, saved } from './app.mjs';

const pixelHd = (path, seconds, x, y) => [...spawnSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', path, '-frames:v', '1', '-vf', `scale=in_color_matrix=bt709,format=rgb24,crop=4:4:iw*${x}:ih*${y},scale=1:1`, '-f', 'rawvideo', '-']).stdout.subarray(0, 3)];
const near = (now, want, by, text) => [0, 1, 2].forEach((i) => assert.ok(Math.abs(now[i] - want[i]) <= by, `${text}: ${now.slice(0, 3)} is not near ${want.slice(0, 3)}`));

let browser;
let person = false;
before(async () => {
  const make = (name, ...args) => { const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', ...args, join(FILES, name)], { stdio: 'inherit' }); assert.equal(made.status, 0); };
  make('flat.png', 'color=0x606060:s=640x360,format=rgb24', '-frames:v', '1');
  // Blue sky above, a brown ground below.
  make('sky.png', 'color=0x5078c8:s=640x360,format=rgb24,drawbox=x=0:y=200:w=640:h=160:color=0xa07850:t=fill', '-frames:v', '1');
  // The same scene in three kinds of light: greys from dark to light, and skin.
  const scene = (gain) => [40, 80, 120, 160].map((v, i) => { const c = gain.map((g) => Math.round(Math.min(255, v * g)).toString(16).padStart(2, '0')).join(''); return `drawbox=x=${i * 160}:y=0:w=160:h=360:color=0x${c}:t=fill`; }).join(',');
  for (const [name, gain] of [['shot-a.png', [1, 1, 1]], ['shot-b.png', [1.35, 1.05, 0.7]], ['shot-c.png', [0.55, 0.65, 0.85]]]) make(name, `color=black:s=640x360,format=rgb24,${scene(gain)}`, '-frames:v', '1');
  const [photo, video] = ['portrait.jpg', 'face.mp4'].map((n) => join(FILES, n));
  if (!existsSync(photo)) {
    const r = await fetch('https://storage.googleapis.com/mediapipe-assets/portrait.jpg').catch(() => null);
    if (r?.ok) writeFileSync(photo, Buffer.from(await r.arrayBuffer()));
  }
  if (existsSync(photo) && !existsSync(video)) spawnSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-i', photo, '-vf', "scale=-2:720,crop=360:360:'60*t':60,fps=30", '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
  person = existsSync(video);
  browser = await launch();
});
after(() => browser.close());

const open = async (files, size) => {
  const app = await openApp(browser, { files, size });
  await app.ed((e) => e.setSelected(e.project.items[0].id));
  await app.view('Color');
  await app.seek(0.5);
  return app;
};
const tool = (app, name) => app.page.locator('.rail__tool, .mb__tool').filter({ hasText: new RegExp(`^${name}$`) }).click();
const type = async (app, label, value) => { const box = app.page.getByLabel(label, { exact: true }); await box.fill(String(value)); await box.press('Enter'); await app.page.waitForTimeout(150); };
const addPart = async (app, name) => { await app.page.getByRole('button', { name: 'Add a part' }).click(); await app.page.getByRole('menuitem', { name, exact: true }).click(); await app.page.waitForFunction(() => !!window.editor.part); };
const drag = async (app, points) => {
  const b = await app.page.locator('.scene canvas').first().boundingBox();
  const at = ([x, y]) => [b.x + x * b.width, b.y + y * b.height];
  await app.page.mouse.move(...at(points[0])); await app.page.mouse.down();
  for (const p of points.slice(1)) await app.page.mouse.move(...at(p), { steps: 8 });
  await app.page.mouse.up(); await app.page.waitForTimeout(250);
};

describe('parts of a grade, matching, camera colors and film', { concurrency: 2 }, () => {
  test('a circle gets brighter, the rest and the clip stay as they were, and undo works', async () => {
    const app = await open(['flat.png']);
    await tool(app, 'Masks');
    await addPart(app, 'Circle');
    await tool(app, 'Basic');
    assert.ok(await app.page.getByText('These colors are only for "Circle"').isVisible());
    await type(app, 'Exposure value', 1);
    const [inside, outside] = [await app.color(0.5, 0.5), await app.color(0.03, 0.05)];
    assert.ok(inside[0] > 125, `inside ${inside}`);
    near(outside, [96, 96, 96], 1, 'outside');
    const item = await app.ed((e) => { const i = e.now().items[0]; return { whole: i.adjust.exposure, part: i.parts[0].adjust.exposure, lens: i.lens }; });
    assert.equal(item.whole, 0);
    assert.ok(item.part > 0 && !item.lens, 'the project keeps the part, and no trace of the open one');
    await app.shot('part-circle');
    await app.page.getByRole('button', { name: 'Back to the whole picture' }).click();
    near(await app.color(0.5, 0.5), inside, 1, 'closed');
    await app.ed((e) => e.undo());
    near(await app.color(0.5, 0.5), [96, 96, 96], 1, 'undo');
    await app.ed((e) => e.redo());
    near(await app.color(0.5, 0.5), inside, 1, 'redo');
    await tool(app, 'Masks');
    await app.shot('part-list');
    await app.healthy();
  });

  test('the sky part changes blue above and not the ground', async () => {
    const app = await open(['sky.png']);
    await tool(app, 'Masks');
    await addPart(app, 'Sky');
    await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, saturation: 60 } }));
    const [sky, ground] = [await app.color(0.5, 0.1), await app.color(0.5, 0.9)];
    assert.ok(sky[2] - sky[0] > 200 - 80 + 15, `the sky is stronger: ${sky}`);
    near(ground, [160, 120, 80], 2, 'the ground');
    await app.healthy();
  });

  test('a mask is painted, painted on and rubbed out', async () => {
    const app = await open(['flat.png']);
    await tool(app, 'Masks');
    await addPart(app, 'Brush');
    await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, exposure: 40 } }));
    await drag(app, [[0.2, 0.3], [0.4, 0.3]]);
    await drag(app, [[0.6, 0.7], [0.8, 0.7]]);
    assert.equal(await app.ed((e) => e.item.masks.length), 1, 'both lines are one mask');
    const lit = async (x, y) => (await app.color(x, y))[0] > 110;
    assert.deepEqual([await lit(0.3, 0.3), await lit(0.7, 0.7), await lit(0.3, 0.7), await lit(0.5, 0.5)], [true, true, false, false]);
    await app.shot('part-brush');
    await app.page.getByRole('switch', { name: 'Take away' }).click();
    await drag(app, [[0.7, 0.5], [0.7, 0.9]]);
    assert.deepEqual([await lit(0.7, 0.7), await lit(0.3, 0.3)], [false, true]);
    await app.healthy();
  });

  test('a mask follows a thing, and the colors of the part stay on it, also in the exported file', { timeout: 300000 }, async () => {
    const app = await open(['mover.mp4']);
    await app.seek(0);
    await tool(app, 'Masks');
    await addPart(app, 'Rectangle');
    // At 0 s the square is at 80, 120 and 90 wide.
    await app.ed((e) => { const m = e.item.masks[0]; e.edit({ masks: [{ ...m, x: 125 / 640, y: 165 / 360, w: 150 / 640, h: 150 / 360, feather: 0 }], adjust: { ...e.item.adjust, exposure: 40 } }); e.setMaskId(m.id); });
    await app.page.getByRole('button', { name: 'A thing' }).click();
    await drag(app, [[78 / 640, 118 / 360], [172 / 640, 212 / 360]]);
    await app.page.waitForFunction(() => Object.keys(window.editor.now().items[0].auto ?? {}).some((k) => /^parts\..*\.x$/.test(k)), null, { timeout: 90000 });
    // Just outside the square, where the grey is brighter only while the mask is there.
    const places = [0.2, 1.5, 2.7].map((t) => [t, (80 + 100 * t - 15) / 640, (165 + 20 * t) / 360]);
    const seen = [];
    for (const [t, x, y] of places) { await app.seek(t); seen.push(await app.color(x, y)); assert.ok(seen.at(-1)[0] > 115, `at ${t} s: ${seen.at(-1)}`); }
    await app.seek(2.7);
    near(await app.color(...places[0].slice(1)), [96, 96, 96], 3, 'where it was before');
    await app.view('Export');
    const path = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 200000);
    assert.ok(probe(path).video);
    for (const [i, [t, x, y]] of places.entries()) near(pixelHd(path, t, x, y), seen[i], 6, `exported at ${t}`);
    await app.healthy();
  });

  test('a person is found and stays brighter while they move', { timeout: 240000 }, async (t) => {
    if (!person) return t.skip('no picture of a person');
    const app = await open(['face.mp4']);
    const face = async (s) => { await app.seek(s); return app.color(0.5 + (0.27 - (60 * s) / 360) * (9 / 16), 0.4); };
    const back = async () => app.color(0.5 - 0.48 * (9 / 16), 0.04);
    await app.seek(0.2);
    const before = [await face(0.2), await face(1.6)];
    const wall = await back();
    await tool(app, 'Masks');
    await addPart(app, 'Person');
    await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, exposure: 30 } }));
    await app.page.waitForTimeout(6000);
    const now = [await face(0.2), await face(1.6)];
    await app.shot('part-person');
    now.forEach((c, i) => assert.ok(c[0] + c[1] + c[2] > before[i][0] + before[i][1] + before[i][2] + 40, `the face at ${i}: ${before[i]} became ${c}`));
    near(await back(), wall, 12, 'the wall behind');
    await app.healthy();
  });

  test('three clips of other light look like one shoot after one click', async () => {
    const app = await open(['shot-a.png', 'shot-b.png', 'shot-c.png']);
    const at = async () => { const all = []; for (const i of [0, 1, 2]) { await app.seek(await app.ed((e, n) => { const [c] = [[...e.project.items].sort((a, b) => a.at - b.at)[n]]; return c.at + 0.5; }, i)); all.push([await app.color(0.375, 0.5), await app.color(0.625, 0.5)]); } return all; };
    const before = await at();
    assert.ok(Math.abs(before[0][0][2] - before[1][0][2]) > 15, 'they are different first');
    await app.ed((e) => { const ids = [...e.project.items].sort((a, b) => a.at - b.at).map((i) => i.id); e.select(ids); });
    await app.page.getByRole('button', { name: 'Match the colors to another picture' }).first().click();
    await app.page.getByRole('menuitem', { name: /shot-a/ }).click();
    await app.page.waitForFunction(() => window.editor.project.items.filter((i) => i.grade).length === 2, null, { timeout: 30000 });
    const now = await at();
    for (const i of [1, 2]) for (const k of [0, 1]) near(now[i][k], now[0][k], 6, `clip ${i}`);
    near(now[0][0], before[0][0], 1, 'the reference');
    await app.ed((e) => e.undo());
    assert.equal(await app.ed((e) => e.project.items.filter((i) => i.grade).length), 0, 'one step for undo');
    await app.healthy();
  });

  test('the layer for the whole project changes every clip, there is one, and before and after stand side by side', async () => {
    const app = await open(['shot-a.png', 'shot-b.png']);
    await app.page.getByTitle(/^A layer over the whole project/).click();
    await app.page.waitForFunction(() => window.editor.item?.type === 'effect');
    await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, saturation: -100 } }));
    await app.seek(await app.ed((e) => Math.max(...e.project.items.filter((i) => i.type === 'image').map((i) => i.at)) + 0.5));
    const c = await app.color(0.6, 0.5);
    assert.ok(Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) <= 2, `no color: ${c}`);
    await app.page.getByTitle(/^A layer over the whole project/).click();
    assert.equal(await app.ed((e) => e.project.items.filter((i) => i.type === 'effect').length), 1);
    await app.page.getByRole('button', { name: /^Side by side/ }).click();
    const [left, right, above] = [await app.color(0.3, 0.5), await app.color(0.8, 0.5), await app.color(0.3, 0.1)];
    assert.ok(left[0] - left[2] > 30, `before: ${left}`);
    assert.ok(Math.abs(right[0] - right[2]) <= 2, `after: ${right}`);
    near(above, [0, 0, 0], 2, 'above');
    await app.shot('color-beside');
    await app.healthy();
  });

  test('a log file is right after its color space is chosen, and only that clip changes', async () => {
    const app = await open(['flat.png']);
    await app.page.getByRole('button', { name: 'Open Camera color' }).click();
    await app.pick('Color space of the file', 'slog3');
    // 96 of 255 is close to the middle grey of S-Log3 (0.41). On the screen that is far darker than white and a real grey.
    const made = await app.ed((e) => ({ input: e.item.grade.input, knee: e.item.grade.knee }));
    assert.deepEqual(made, { input: 'slog3', knee: 70 });
    const c = await app.color(0.5, 0.5);
    assert.ok(Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) <= 1, `grey stays grey: ${c}`);
    assert.ok(c[0] > 60 && c[0] < 130 && Math.abs(c[0] - 96) > 3, `it is changed to the screen: ${c}`);
    await app.shot('color-camera');
    await app.pick('Color space of the file', '');
    near(await app.color(0.5, 0.5), [96, 96, 96], 0, 'normal again');
    assert.equal(await app.ed((e) => e.item.grade), undefined);
    await app.healthy();
  });

  test('film: grain, dark corners, a red edge around light, and a reset', async () => {
    const app = await open(['flat.png']);
    await tool(app, 'Film');
    const spread = () => app.page.evaluate(() => { const c = document.querySelector('.scene canvas'); const d = c.getContext('2d').getImageData(c.width / 2 - 40, c.height / 2 - 40, 80, 80).data; let [s, q, n] = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { s += d[i]; q += d[i] ** 2; n++; } return [s / n, Math.sqrt(q / n - (s / n) ** 2)]; });
    const [, still] = await spread();
    await type(app, 'Grain value', 60);
    const [mean, rough] = await spread();
    assert.ok(rough > still + 2 && Math.abs(mean - 96) < 4, `grain: ${mean}, ${rough}`);
    await type(app, 'Grain value', 0);
    await type(app, 'Dark corners value', 80);
    assert.ok((await app.color(0.01, 0.02))[0] < (await app.color(0.5, 0.5))[0] - 25, 'dark corners');
    await app.page.getByRole('button', { name: 'Cinema', exact: true }).click();
    await app.page.waitForTimeout(200);
    await app.shot('color-film');
    await app.page.getByRole('button', { name: 'Reset ready looks' }).click();
    near(await app.color(0.5, 0.5), [96, 96, 96], 0, 'reset');
    assert.equal(await app.ed((e) => e.item.grade), undefined);

    const edge = await app.page.evaluate(async () => {
      const { recolor } = await import('/src/engine/chroma.ts');
      const c = document.createElement('canvas'); [c.width, c.height] = [960, 540];
      const g = c.getContext('2d'); g.fillRect(0, 0, 960, 540); g.fillStyle = '#fff'; g.fillRect(400, 200, 160, 140);
      const back = document.createElement('canvas').getContext('2d'); [back.canvas.width, back.canvas.height] = [960, 540];
      back.drawImage(recolor(c, 960, 540, undefined, undefined, { grade: { film: { halation: 100, bloom: 0, mist: 0, contrast: 0, bleach: 0, fade: 0, vignette: 0, grain: 0, grainSize: 30 } } }), 0, 0);
      return [[392, 270], [10, 10], [480, 270]].map(([x, y]) => [...back.getImageData(x, y, 1, 1).data]);
    });
    assert.ok(edge[0][0] > 25 && edge[0][0] > edge[0][2] * 1.5, `red beside the light: ${edge[0]}`);
    assert.ok(edge[1][0] < 6 && edge[2][0] > 250, `far away and inside: ${edge}`);
    await app.healthy();
  });

  test('every codec gives a file with the colors of the preview, and says which colors it has', { timeout: 300000 }, async () => {
    const app = await open(['sky.png']);
    await app.ed((e) => e.edit({ end: 0.6, adjust: { ...e.item.adjust, saturation: 30, contrast: 10 }, grade: { film: { halation: 0, bloom: 0, mist: 0, contrast: 40, bleach: 20, fade: 10, vignette: 0, grain: 0, grainSize: 30 } } }));
    await app.seek(0.3);
    const want = [await app.color(0.5, 0.2), await app.color(0.5, 0.8)];
    await app.view('Export');
    const kinds = [['mp4', 'avc'], ['webm', 'vp9'], ['webm', 'av1']];
    if (await app.page.evaluate(async () => (await (await import('/src/engine/exporter.ts')).whatWorks('16:9', (await import('/src/model/output.ts')).NORMAL)).codecs.includes('hevc'))) kinds.push(['mov', 'hevc']);
    for (const [kind, codec] of kinds) {
      await app.ed((e, output) => e.setSettings({ exportShort: 360, exportFps: 30, exportQuality: 'best', output }), { kind, codec });
      await app.page.waitForFunction((c) => window.editor.settings.output.codec === c, codec);
      const path = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 120000);
      const { video } = probe(path);
      assert.equal(video.color_space, 'bt709', `${codec} says its colors`);
      want.forEach((c, i) => near(pixelHd(path, 0.3, 0.5, i ? 0.8 : 0.2), c, 5, `${codec}, place ${i}`));
    }
    console.log(`  codecs with right colors: ${kinds.map(([, c]) => c).join(', ')}`);
    await app.healthy();
  });

  test('phone: masks and film in their sheets', async () => {
    const app = await open(['flat.png'], PHONE);
    for (const name of ['Masks', 'Film']) {
      await tool(app, name);
      if (name === 'Masks') { await addPart(app, 'Circle'); await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, exposure: 40 } })); }
      await app.page.waitForTimeout(300);
      await app.shot(`phone-${name.toLowerCase()}`);
      await app.page.getByRole('dialog').getByRole('button', { name: /^Close/ }).first().click();
    }
    assert.ok((await app.color(0.5, 0.5))[0] > 115);
    await app.healthy();
  });
});
