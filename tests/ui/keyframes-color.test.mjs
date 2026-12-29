import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, saved } from './app.mjs';

/** A pixel of an exported file, read with the colors of HD that the file says it has. */
const pixelHd = (path, seconds, x, y) => [...spawnSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', path, '-frames:v', '1', '-vf', `scale=in_color_matrix=bt709,format=rgb24,crop=4:4:iw*${x}:ih*${y},scale=1:1`, '-f', 'rawvideo', '-']).stdout.subarray(0, 3)];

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
  const make = (name, args) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', ...args, join(FILES, name)], { stdio: 'inherit' }).status, 0);
  make('keyed-patches.png', ['-f', 'lavfi', '-i', 'color=black:s=640x360,format=rgb24', '-vf', boxes, '-frames:v', '1']);
  make('keyed-patches.mp4', ['-loop', '1', '-i', join(FILES, 'keyed-patches.png'), '-t', '2', '-r', '30', '-vf', 'scale=1280:720:flags=neighbor:out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-crf', '4']);
  browser = await launch();
});
after(() => browser.close());

const near = (now, want, by, text) => now.forEach((v, i) => { if (i < 3) assert.ok(Math.abs(v - want[i]) <= by, `${text}: ${now.slice(0, 3)} is not near ${want}`); });
const open = async (files = ['keyed-patches.png'], view = 'Color', size = undefined) => {
  const app = await openApp(browser, { files, size });
  await app.ed((e) => e.setSelected(e.project.items[0].id));
  await app.view(view);
  await app.seek(0);
  return app;
};
/** Opens a tool of the Color screen, on the desktop with the rail and on the phone with the row of tools. */
const tool = (app, name) => app.page.locator('.rail__tool, .mb__tool').filter({ hasText: new RegExp(`^${name}$`) }).click();
/** The diamond of a control. It can be in a group that has to be scrolled to. */
const key = (app, name) => app.page.getByRole('button', { name: `Keyframe for ${name}`, exact: true });
const state = async (app, name) => /is-(\w+)/.exec(await key(app, name).getAttribute('class'))[1];
const stops = (app, path) => app.ed((e, p) => (e.item.auto?.[p] ?? []).map((s) => [Math.round(s.at * 100) / 100, s.value]), path);
const group = async (app, name) => { await app.page.getByRole('button', { name: `Open ${name}`, exact: true }).click(); await app.page.getByRole('button', { name: `Close ${name}`, exact: true }).scrollIntoViewIfNeeded(); };
const type = async (app, label, value) => { const box = app.page.getByLabel(label, { exact: true }); await box.fill(String(value)); await box.press('Enter'); await box.blur(); };
const undo = async (app) => { await app.ed((e) => e.undo()); await app.page.waitForTimeout(150); };

describe('keyframes of colors', { concurrency: 2 }, () => {
  test('a wheel: a diamond, a value at another time, the way between, undo and reset', async () => {
    const app = await open();
    const name = 'the everything wheel';
    await tool(app, 'Wheels');
    assert.equal(await state(app, name), 'none');
    await key(app, name).click();
    assert.equal(await state(app, name), 'here');
    await app.seek(2);
    assert.equal(await state(app, name), 'other');
    await app.page.getByLabel('Light of the everything').fill('40');
    await app.page.getByLabel('Light of the everything').blur();
    const add = 0.35 * 0.4 * 255;
    near(await app.color(...grey(3)), Array(3).fill(109 + add), 2, 'at the second one');
    await app.seek(1);
    near(await app.color(...grey(3)), Array(3).fill(109 + add / 2), 2, 'half way');
    assert.equal(await app.page.getByLabel('Light of the everything').inputValue(), '20', 'the panel shows it as it is now');
    await app.seek(0);
    near(await app.color(...grey(3)), [109, 109, 109], 1, 'at the start');
    // The dot is dragged in between: only the keyframe here gets it.
    await app.seek(1);
    const disc = await app.page.getByRole('application', { name: /^Color of the everything/ }).boundingBox();
    await app.page.mouse.move(disc.x + disc.width / 2, disc.y + disc.height / 2);
    await app.page.mouse.down();
    await app.page.mouse.move(disc.x + disc.width * 0.7, disc.y + disc.height / 2, { steps: 4 });
    await app.page.mouse.move(disc.x + disc.width * 0.9, disc.y + disc.height / 2, { steps: 4 });
    await app.page.mouse.up();
    const all = await stops(app, 'wheels.all');
    assert.deepEqual(all.map((s) => s[0]), [0, 1, 2]);
    assert.ok(all[1][1].x > 0.4 && Math.abs(all[1][1].light - 0.2) < 1e-6 && !all[0][1].x && !all[2][1].x, JSON.stringify(all));
    const [r, g] = await app.color(...grey(3));
    assert.ok(r > g + 30, `red now: ${r}, ${g}`);
    await app.shot('keyframes-wheels');
    await undo(app);
    assert.equal((await stops(app, 'wheels.all')).length, 2, 'one drag is one step');
    near(await app.color(...grey(3)), Array(3).fill(109 + add / 2), 2, 'after the undo');
    // While it plays, the panel goes along.
    await app.seek(0.4);
    await app.ed((e) => e.engine.play());
    await app.page.waitForFunction(() => Number(document.querySelector('[aria-label="Light of the everything"]').value) > 10, null, { timeout: 15000 });
    await app.ed((e) => e.engine.pause());
    // Another wheel stays without. The small reset takes its own keyframes away, the large one all.
    await key(app, 'the shadows wheel').click();
    await app.page.getByRole('button', { name: 'Reset Everything', exact: true }).click();
    assert.deepEqual(await app.ed((e) => Object.keys(e.item.auto)), ['wheels.low']);
    near(await app.color(...grey(3)), [109, 109, 109], 1, 'without the wheel');
    await app.page.locator('.screen__head').getByRole('button', { name: 'Reset', exact: true }).click();
    assert.deepEqual(await app.ed((e) => [e.item.auto ?? null, e.item.wheels ?? null]), [null, null]);
    await app.healthy();
  });

  test('a curve: points of two keyframes, a drag in between, a straight one, and resets', async () => {
    const app = await open();
    await tool(app, 'Curves');
    await app.page.getByRole('radio', { name: 'Curve: Red', exact: true }).click();
    await key(app, 'Red curve').click();
    assert.ok(await app.page.getByRole('radio', { name: 'Curve: Red', exact: true }).evaluate((b) => b.classList.contains('is-used')), 'a curve with keyframes is used');
    const area = await app.page.locator('.curve__area').boundingBox();
    const at = (x, y) => [area.x + x * area.width, area.y + (1 - y) * area.height];
    const dots = app.page.locator('.curve__dot');
    await app.seek(2);
    await app.page.mouse.dblclick(...at(0.5, 0.8));
    assert.deepEqual((await stops(app, 'grade.curves.red')).map(([t, v]) => [t, v.length]), [[0, 2], [2, 3]]);
    const mid = 128 / 255; // the patch of grey, below
    const late = (await app.color(...patch('grey')))[0];
    assert.ok(Math.abs(late - 204) < 6, `${late}`);
    await app.seek(1);
    assert.equal(await dots.count(), 3);
    near(await app.color(...patch('grey')), [(late + 128) / 2, 128, 128], 5, 'half way');
    // This point is only there because of the second keyframe.
    await app.page.mouse.move(...at(0.5, 0.65));
    await app.page.mouse.down();
    await app.page.mouse.move(...at(0.5, 0.4), { steps: 4 });
    await app.page.mouse.move(...at(mid, 0.2), { steps: 4 });
    await app.page.mouse.up();
    const three = await stops(app, 'grade.curves.red');
    assert.deepEqual(three.map(([t, v]) => [t, v.length]), [[0, 2], [1, 3], [2, 3]]);
    assert.ok(Math.abs(three[1][1][1][1] - 0.2) < 0.03 && Math.abs(three[2][1][1][1] - 0.8) < 0.03, JSON.stringify(three));
    near(await app.color(...patch('grey')), [51, 128, 128], 8, 'the dragged one');
    await app.shot('keyframes-curve');
    await undo(app);
    near(await app.color(...patch('grey')), [(late + 128) / 2, 128, 128], 5, 'after the undo');
    // Another curve is changed at this moment. The red one does not get a keyframe for that.
    await app.page.getByRole('radio', { name: 'Curve: Blue', exact: true }).click();
    await app.page.mouse.dblclick(...at(0.5, 0.7));
    assert.equal((await stops(app, 'grade.curves.red')).length, 2);
    await app.page.getByRole('button', { name: 'Reset this curve' }).click();
    // The point goes away: a straight line at 2 s, and the keyframe stays.
    await app.page.getByRole('radio', { name: 'Curve: Red', exact: true }).click();
    await app.seek(2);
    await app.page.mouse.click(...at(0.5, 0.8), { button: 'right' });
    await app.page.waitForFunction(() => window.editor.item.auto['grade.curves.red'][1].value.length === 2);
    near(await app.color(...patch('grey')), [128, 128, 128], 1, 'straight again');
    assert.equal(await state(app, 'Red curve'), 'here');
    await app.page.getByRole('button', { name: 'Reset this curve' }).click();
    assert.deepEqual(await app.ed((e) => [e.item.auto ?? null, e.item.grade ?? null]), [null, null]);
    // A curve by color, and all at once.
    await app.page.getByRole('radio', { name: 'Curve by color: Saturation', exact: true }).click();
    await key(app, 'Saturation curve').click();
    await app.seek(0);
    const green = app.page.getByRole('button', { name: /^Point 3 of 6/ });
    await green.focus();
    for (let i = 0; i < 50; i++) await green.press('ArrowDown');
    const chroma = async () => { const c = (await app.color(...patch('green'))).slice(0, 3); return Math.max(...c) - Math.min(...c); };
    const pale = await chroma();
    await app.seek(1);
    const half = await chroma();
    await app.seek(2);
    assert.ok(pale < 25 && half > pale + 30 && (await chroma()) > half + 30, `${pale}, ${half}`);
    await app.page.getByRole('button', { name: 'Reset all', exact: true }).first().click();
    assert.deepEqual(await app.ed((e) => [e.item.auto ?? null, e.item.grade ?? null]), [null, null]);
    await app.healthy();
  });

  test('a curve that moves makes no new textures for ever, and keeps the LUTs', async () => {
    const app = await open();
    await app.ed((e) => e.edit({ grade: { lut: { id: 'look:teal', amount: 0.5 } }, auto: { 'grade.curves.all': [{ at: 0, value: [[0, 0], [1, 1]], ease: 'linear' }, { at: 3, value: [[0, 0], [0.3, 0.6], [1, 1]], ease: 'linear' }] } }));
    const made = await app.page.evaluate(async () => {
      const own = WebGLRenderingContext.prototype;
      const { createTexture, texImage2D } = own;
      const count = { textures: 0, looks: 0 };
      own.createTexture = function (...a) { count.textures++; return createTexture.apply(this, a); };
      own.texImage2D = function (...a) { if (a.length === 9 && a[4] > 3) count.looks++; return texImage2D.apply(this, a); };
      const { engine } = window.editor;
      const frame = () => new Promise((go) => requestAnimationFrame(go));
      engine.seek(0.01); await frame(); await frame();
      Object.assign(count, { textures: 0, looks: 0 });
      for (let i = 1; i <= 90; i++) { engine.seek(i / 31); await frame(); }
      Object.assign(own, { createTexture, texImage2D });
      return { ...count, drawn: engine.drawn };
    });
    assert.ok(made.drawn > 60, `${made.drawn} pictures`);
    assert.ok(made.textures <= 24, `${made.textures} textures for 90 pictures`);
    assert.equal(made.looks, 0, 'the LUT was sent only once');
    await app.healthy();
  });

  test('one color only: the width and its view, and the presets', async () => {
    const app = await open();
    await tool(app, 'HSL');
    await app.page.getByRole('button', { name: 'Skin', exact: true }).click();
    await key(app, 'Width').click();
    await key(app, 'Saturated').click();
    await app.seek(2);
    await type(app, 'Width value', 180);
    await app.page.getByRole('button', { name: 'Show', exact: true }).click();
    const colored = async (name) => { const c = await app.color(...patch(name)); return Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) > 30; };
    assert.ok(await colored('red') && await colored('green'), 'every color is chosen at 2 s');
    await app.shot('keyframes-only');
    await app.seek(0);
    assert.ok(await colored('skin') && !(await colored('green')) && !(await colored('yellow')), 'only skin at the start');
    await app.seek(1);
    assert.equal(await app.page.getByLabel('Width', { exact: true }).inputValue(), '98');
    assert.ok(await colored('yellow') && await colored('magenta') && !(await colored('cyan')), 'half of the circle in between');
    await app.page.getByRole('button', { name: 'Show', exact: true }).click();
    await type(app, 'Shift hue value', 180);
    near(await app.color(...patch('cyan')), COLORS.cyan, 1, 'cyan is not chosen');
    assert.ok((await app.color(...patch('yellow')))[2] > 150, 'yellow is changed');
    // "Skin" is meant for the whole clip.
    await app.page.getByRole('button', { name: 'Skin', exact: true }).click();
    assert.deepEqual(await app.ed((e) => [e.item.auto ?? null, e.item.grade.only.width, e.item.grade.only.toHue]), [null, 16, 180]);
    // Picked at two times: with keyframes the choice goes from one color to the other.
    await key(app, 'Color').click();
    await app.seek(2);
    await app.page.getByRole('button', { name: 'Pick', exact: true }).click();
    const scene = await app.page.locator('.scene canvas').boundingBox();
    const [x, y] = patch('blue');
    await app.page.mouse.click(scene.x + x * scene.width, scene.y + y * scene.height);
    await app.page.waitForFunction(() => window.editor.item.auto['grade.only.hue'].length === 2);
    const hues = (await stops(app, 'grade.only.hue')).map((s) => s[1]);
    assert.ok(hues[0] === 22 && Math.abs(hues[1] - 232) < 6, hues.join());
    await app.healthy();
  });

  test('opacity and filter, "Reset colors", automatic color and match', async () => {
    const app = await open(['keyed-patches.png', 'photo.png']);
    await group(app, 'Detail');
    await key(app, 'Opacity').click();
    await app.seek(2);
    await type(app, 'Opacity value', 50);
    await app.seek(1);
    near(await app.color(...grey(7)), [191, 191, 191], 2, 'three quarters of white');
    await tool(app, 'LUTs');
    const filters = app.page.locator('.sect').filter({ has: app.page.getByRole('heading', { name: 'Filters' }) }).locator('.filter');
    await filters.nth(3).click();
    const filter = await app.ed((e) => e.item.filter);
    assert.notEqual(filter, 'none');
    await app.page.locator('.srow', { hasText: 'Strength' }).last().getByRole('button', { name: 'Keyframe for Strength' }).click();
    assert.equal((await stops(app, 'filterAmount')).length, 1);
    await filters.first().click();
    assert.equal((await stops(app, 'filterAmount')).length, 0, '"None" takes them away');
    await app.page.getByRole('button', { name: 'Reset colors', exact: true }).click();
    assert.deepEqual(await app.ed((e) => [e.item.auto ?? null, e.item.opacity]), [null, 1]);

    await tool(app, 'Wheels');
    await key(app, 'the highlights wheel').click();
    await key(app, 'the shadows wheel').click();
    await tool(app, 'Basic');
    await key(app, 'Exposure').click();
    await key(app, 'Contrast').click();
    await app.page.getByRole('button', { name: 'Auto color' }).click();
    await app.page.waitForFunction(() => !window.editor.color.busy && !window.editor.item.auto['adjust.exposure'], null, { timeout: 20000 });
    assert.deepEqual(await app.ed((e) => Object.keys(e.item.auto).sort()), ['adjust.contrast', 'wheels.low'], 'what it does not set stays');
    await app.ed((e) => e.edit({ auto: { 'grade.curves.red': [{ at: 0, value: [[0, 0], [1, 0.2]], ease: 'linear' }], 'grade.curves.all': [{ at: 0, value: [[0, 0], [1, 1]], ease: 'linear' }] } }));
    await app.page.waitForTimeout(200);
    await app.page.getByRole('button', { name: 'Match the colors to another picture' }).click();
    await app.page.getByRole('menuitem', { name: /^photo/ }).click();
    await app.page.waitForFunction(() => !window.editor.color.busy && !window.editor.item.auto['grade.curves.red'], null, { timeout: 20000 });
    assert.deepEqual(await app.ed((e) => [Object.keys(e.item.auto), Object.keys(e.item.grade.curves).includes('red')]), [['grade.curves.all'], true]);
    await app.healthy();
  });

  test('cutout: the color to remove, the outside of a mask and its edge', async () => {
    const app = await open(['keyed-patches.png'], 'Effects');
    await app.ed((e) => e.change((p) => ({ ...p, background: { kind: 'color', color: '#FFFFFF' } })));
    await app.page.getByRole('tab', { name: 'Cutout' }).click();
    await app.page.getByRole('switch', { name: 'Remove one color' }).click();
    await type(app, 'Color to remove hex', '#28B43C');
    await type(app, 'Strength value', 15);
    await key(app, 'Color to remove').click();
    near(await app.color(...patch('green')), [255, 255, 255], 3, 'green is gone');
    await app.seek(2);
    await type(app, 'Color to remove hex', '#3246D2');
    near(await app.color(...patch('blue')), [255, 255, 255], 3, 'blue is gone');
    near(await app.color(...patch('green')), COLORS.green, 3, 'green is back');
    await app.seek(1);
    assert.equal(await app.page.getByLabel('Color to remove hex').inputValue(), '#2D7D87', 'the color between');
    await app.shot('keyframes-cutout-color');
    await undo(app);
    assert.equal((await stops(app, 'chroma.color')).length, 1);
    await app.page.getByRole('switch', { name: 'Remove one color' }).click();
    assert.equal(await app.ed((e) => e.item.auto ?? null), null, 'switched off, it has no keyframes');

    await app.seek(0);
    await app.addMask('Circle');
    await key(app, 'Show the outside').click();
    await key(app, 'Edge in / out').click();
    const [inside, outside] = [[0.56, 0.4], [0.05, 0.75]];
    near(await app.color(...inside), [146, 146, 146], 2, 'inside');
    near(await app.color(...outside), [255, 255, 255], 2, 'no outside');
    await app.seek(2);
    await app.page.getByRole('switch', { name: 'Show the outside' }).click();
    near(await app.color(...outside), COLORS.red, 2, 'the outside');
    near(await app.color(...inside), [255, 255, 255], 2, 'a hole');
    await app.seek(1.9);
    near(await app.color(...outside), [255, 255, 255], 2, 'it jumps at the keyframe, not before');
    assert.equal(await app.page.getByRole('switch', { name: 'Show the outside' }).getAttribute('aria-checked'), 'false');
    await app.seek(2);
    await type(app, 'Edge in / out value', 80);
    await app.seek(1);
    assert.equal(await app.page.getByLabel('Edge in / out', { exact: true }).inputValue(), '40');
    await app.page.getByRole('switch', { name: 'Show the outside' }).scrollIntoViewIfNeeded();
    await app.shot('keyframes-cutout');

    // A person: the blur is shown as long as one of the keyframes blurs.
    await app.page.getByRole('switch', { name: 'Find the person' }).click();
    await key(app, 'Background').click();
    assert.equal(await app.page.getByLabel('Blur', { exact: true }).count(), 0);
    await app.seek(0);
    await app.page.getByRole('radio', { name: 'Background: Blur' }).click();
    await app.seek(1);
    assert.equal(await app.page.getByRole('radio', { name: 'Background: Remove' }).getAttribute('aria-checked'), 'true');
    await app.page.getByLabel('Blur', { exact: true }).waitFor();
    await app.page.getByRole('switch', { name: 'Find the person' }).scrollIntoViewIfNeeded();
    await app.shot('keyframes-person');
    await app.healthy();
  });

  test('a flare moves, and another effect from the library keeps the way', async () => {
    const app = await open(['keyed-patches.png'], 'Effects');
    await app.ed((e) => e.setEffectTo('layer'));
    await app.page.waitForFunction(() => window.editor.effectTo === 'layer');
    await app.ed((e) => e.addEffect('flare'));
    await app.page.getByLabel('Up / down', { exact: true }).waitFor();
    await key(app, 'Left / right').first().click();
    await key(app, 'Up / down').first().click();
    const early = await app.color(0.6, 0.52);
    await app.seek(2);
    await type(app, 'Left / right value', 90);
    await type(app, 'Up / down value', 75);
    await app.seek(1);
    assert.equal(await app.page.getByLabel('Left / right', { exact: true }).inputValue(), '60');
    const now = await app.color(0.6, 0.52);
    assert.ok(now[0] > early[0] + 100, `the light is in the middle of the way: ${early} became ${now}`);
    await app.shot('keyframes-flare');
    const way = `effects.${await app.ed((e) => e.item.effects[0].id)}.x`;
    await app.ed((e) => e.addEffectTo(e.item.id, 'glow'));
    await app.page.waitForTimeout(150);
    assert.deepEqual(await app.ed((e) => e.item.effects.map((x) => x.kind)), ['flare', 'glow']);
    assert.deepEqual((await stops(app, way)).map((s) => s[0]), [0, 2], 'no keyframe comes from another effect');
    // It is made longer to both sides. The keyframes stay where they are in the video.
    await app.ed((e) => e.change((p) => ({ ...p, items: p.items.map((i) => (i.effects ? { ...i, at: 1 } : i)) })));
    await app.page.getByRole('button', { name: 'Use for the whole video' }).click();
    assert.deepEqual([await app.ed((e) => e.item.at), (await stops(app, way)).map((s) => s[0])], [0, [1, 3]]);
    await app.healthy();
  });

  test('phone: the wheels, the curves, one color only and the cutout', async () => {
    const app = await open(['keyed-patches.png'], 'Color', PHONE);
    const sheet = async (name) => { await app.page.getByRole('button', { name, exact: true }).click(); await app.page.waitForTimeout(400); };
    const close = () => app.page.getByRole('button', { name: 'Close', exact: true }).click();
    await sheet('Wheels');
    await key(app, 'the shadows wheel').click();
    await app.seek(1);
    await app.page.getByLabel('Light of the shadows').fill('40');
    await app.shot('phone-keyframes-wheels');
    await close();
    await sheet('Curves');
    await app.page.getByRole('radio', { name: 'Curve by color: Saturation', exact: true }).click();
    await key(app, 'Saturation curve').click();
    await app.shot('phone-keyframes-curve');
    await close();
    await tool(app, 'HSL');
    await app.page.getByRole('button', { name: 'Skin', exact: true }).click();
    await key(app, 'Width').click();
    await key(app, 'Bright').click();
    await app.page.getByLabel('Soft edge', { exact: true }).scrollIntoViewIfNeeded();
    await app.shot('phone-keyframes-only');
    assert.deepEqual(await app.ed((e) => Object.keys(e.item.auto)), ['wheels.low', 'grade.curves.hueSat', 'grade.only.width', 'grade.only.light']);
    await close();
    await app.view('Effects');
    await sheet('Cutout');
    await app.page.getByRole('switch', { name: 'Remove one color' }).click();
    await key(app, 'Color to remove').click();
    await app.page.getByLabel('Shadows', { exact: true }).scrollIntoViewIfNeeded();
    await app.shot('phone-keyframes-chroma');
    await app.addMask('Circle');
    await key(app, 'Show the outside').click();
    await app.shot('phone-keyframes-mask');
    await app.healthy();
  });

  test('an exported file follows the cutout, after a cut, another speed and a new start of the app', { timeout: 420000 }, async () => {
    const app = await open(['keyed-patches.mp4'], 'Effects');
    const line = (a, b) => [{ at: 0, value: a, ease: 'linear' }, { at: 2, value: b, ease: 'linear' }];
    await app.ed((e, auto) => {
      e.change((p) => ({ ...p, background: { kind: 'color', color: '#FFFFFF' } }));
      e.edit({
        chroma: { color: '#28B43C', amount: 15, soft: 10, spill: 0 }, masks: [{ id: 'm', name: 'Mask 1', how: 'add', shape: 'rect', x: 0.5, y: 0.5, w: 1, h: 1, turn: 0, feather: 0, invert: false }],
        grade: { only: { hue: 22, width: 16, sat: [15, 90], light: [15, 92], soft: 15, toHue: 0, toSat: -100, toLight: 0 } }, wheels: { low: { x: 0, y: 0, light: 0 }, mid: { x: 0, y: 0, light: 0 }, high: { x: 0, y: 0, light: 0 }, log: true }, auto,
      });
    }, {
      'chroma.color': line('#28B43C', '#3246D2'), 'chroma.amount': line(15, 25), 'grade.only.width': line(16, 180), 'grade.only.sat': line([15, 90], [0, 100]), opacity: line(1, 0.6),
      'masks.m.grow': line(0, -30), 'masks.m.invert': [{ at: 0, value: false, ease: 'hold' }, { at: 1.5, value: true, ease: 'hold' }], 'wheels.mid': line({ x: 0, y: 0, light: 0 }, { x: 0.5, y: 0, light: 0.3 }),
    });
    const places = [grey(1), grey(3), patch('skin'), patch('green'), patch('blue'), patch('grey'), [0.02, 0.6]]; // the last one is near the edge of the mask, and not on the line between two patches
    const look = async (times) => { const all = []; for (const t of times) { await app.seek(t); const row = []; for (const [x, y] of places) row.push((await app.color(x, y)).slice(0, 3)); all.push(row); } return all; };
    const plain = await look([0.3, 1.1, 1.7]);
    assert.ok(plain[0][3][1] > 240 && plain[0][3][0] > 240, `green is cut out at first: ${plain[0]}`);
    assert.ok(plain[2][5][0] > 240 && plain[0][5][0] < 240, `the mask is turned around at the end: ${plain[2]}`);
    // Cut at 1 s, and the second part plays at half its speed: 1.1 is at 1.2 now, and 1.7 at 2.4.
    await app.seek(1);
    await app.ed((e) => e.split());
    const second = await app.ed((e) => { const i = e.project.items.reduce((a, b) => (a.at > b.at ? a : b)); e.setSelected(i.id); return i.id; });
    await app.page.waitForFunction((id) => window.editor.item?.id === id, second);
    await app.ed((e) => e.setSpeed(0.5));
    const slow = await look([0.3, 1.2, 2.4]);
    slow.forEach((row, t) => row.forEach((c, n) => near(c, plain[t][n], 4, `after the cut, time ${t}, place ${n}`)));
    // Stored and opened again.
    await app.page.waitForTimeout(1500);
    const auto = await app.ed((e) => e.project.items.map((i) => i.auto));
    await app.page.reload();
    await app.page.waitForFunction(() => window.editor?.loaded && window.editor.project.items.length === 2);
    await app.continue();
    assert.deepEqual(await app.ed((e) => e.project.items.map((i) => i.auto)), auto);
    await app.page.waitForTimeout(500);
    const TIMES = [0.3, 1.2, 2.4];
    const preview = await look(TIMES);
    preview.forEach((row, t) => row.forEach((c, n) => near(c, plain[t][n], 4, `opened again, time ${t}, place ${n}`)));
    await app.view('Export');
    const path = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 300000);
    TIMES.forEach((t, i) => places.forEach(([x, y], n) => near(pixelHd(path, t, x, y), preview[i][n], 8, `file at ${t} s, place ${n}`)));
    await app.healthy();
  });

  test('an exported file follows the keyframes of a curve and a wheel', { timeout: 420000 }, async () => {
    const app = await open(['keyed-patches.mp4']);
    await tool(app, 'Curves');
    await key(app, 'All curve').click();
    await app.seek(1.8);
    const area = await app.page.locator('.curve__area').boundingBox();
    await app.page.mouse.dblclick(area.x + area.width * 0.5, area.y + area.height * 0.2);
    await tool(app, 'Wheels');
    await key(app, 'the everything wheel').click();
    await app.seek(0);
    const dot = app.page.getByRole('application', { name: /^Color of the everything/ });
    await dot.focus();
    for (let i = 0; i < 20; i++) await dot.press('ArrowRight');
    assert.deepEqual(await app.ed((e) => Object.entries(e.item.auto).map(([k, s]) => [k, s.length])), [['grade.curves.all', 2], ['wheels.all', 2]]);
    const TIMES = [0.1, 0.9, 1.7];
    const places = [grey(2), grey(5), patch('skin'), patch('blue'), patch('grey')];
    const preview = [];
    for (const t of TIMES) { await app.seek(t); const row = []; for (const [x, y] of places) row.push((await app.color(x, y)).slice(0, 3)); preview.push(row); }
    assert.ok(preview[0][4][0] > preview[0][4][2] + 30 && preview[2][4][1] > preview[0][4][1] + 50, `red at first, light at the end: ${JSON.stringify(preview)}`);
    await app.view('Export');
    const path = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 300000);
    TIMES.forEach((t, i) => places.forEach(([x, y], n) => near(pixelHd(path, t, x, y), preview[i][n], 6, `at ${t} s, place ${n}`)));
    await app.healthy();
  });
});
