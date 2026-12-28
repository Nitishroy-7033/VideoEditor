// The small diamonds in the panels Clip, Animate and Typography, used with the mouse.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE, pixel, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const near = (a, b, by, note = '') => assert.ok(Math.abs(a - b) <= by, `${note} ${a} is not ${b}`);
const alike = (a, b, by, note = '') => [0, 1, 2].forEach((i) => assert.ok(Math.abs(a[i] - b[i]) <= by, `${note}: ${a} is not ${b}`));
const diamond = (app, name) => app.page.getByRole('button', { name: `Keyframe for ${name}`, exact: true });
/** Types a number into the box of a control. */
async function put(app, label, value) {
  const box = app.page.getByLabel(label, { exact: true });
  await box.fill(String(value));
  await box.press('Enter');
}
/** The chosen name in a <Select>. */
const chosen = (app, label) => app.page.getByRole('combobox', { name: label, exact: true }).locator('.select__value').textContent();
const number = async (app, label) => Number(await app.page.getByLabel(label, { exact: true }).inputValue());
const stops = (app, path) => app.ed((e, p) => (e.item.auto?.[p] ?? []).map((s) => s.value), path);
const tab = (app, name) => app.page.getByRole('tab', { name, exact: true }).click();
/** The width of the frame around the clip, in parts of the scene. */
const wide = (app) => app.page.evaluate(() => document.querySelector('.handles').getBoundingClientRect().width / document.querySelector('.scene').getBoundingClientRect().width);
/** Whatever does not fit into its place in the open panel or lies on its neighbor, and number boxes without room for three digits or for what is in them. */
const cut = (app) => app.page.evaluate(() => {
  const panel = document.querySelector('.panel-lock');
  const pen = document.createElement('canvas').getContext('2d');
  // Of each part the words and the controls in it. The room to touch around a diamond is not counted.
  const bad = (el) => {
    const own = el.getBoundingClientRect();
    const inside = [...el.childNodes].map((n) => { if (n.nodeType === 1) return n.getBoundingClientRect(); const r = document.createRange(); r.selectNode(n); return r.getBoundingClientRect(); }).filter((r) => r.width);
    return inside.some((r) => r.left < own.left - 1 || r.right > own.right + 1 || inside.some((o) => o !== r && o.left > r.left && o.left < r.right - 1 && o.top < r.bottom - 1 && r.top < o.bottom - 1));
  };
  const lines = (el) => { let words = el.firstChild; while (words.nodeType === 1) words = words.firstChild; const r = document.createRange(); r.selectNode(words); return r.getClientRects().length; };
  return [
    ...[...panel.querySelectorAll('.srow__label')].filter((el) => lines(el) > 1).map((el) => `two lines: ${el.textContent}`),
    ...[...panel.querySelectorAll('.srow, .srow__label, .frow, .frow__label, .btn, .seg__opt, .nfield__box, .nfield__cap, .swatchbox, .addline, .keyable, .frow__ctl, .grid2, .grid3, .colorline, .optional')].filter(bad).map((el) => `${el.className}: ${el.textContent}`),
    ...[...panel.querySelectorAll('.nfield input')].filter((el) => { pen.font = getComputedStyle(el).font; return el.clientWidth < pen.measureText(el.value.length > 3 ? el.value : '188').width - 1; }).map((el) => `${el.getAttribute('aria-label')}: ${el.clientWidth} px`),
  ];
});
/** A text that is one full block, so its color can be read from the picture. */
const block = (app, text) => app.ed((e, t) => { e.engine.seek(0); e.addText({ content: '█', size: 300, height: 1.2, color: '#FF0000', shadowAlpha: 0, ...t }); }, text);

describe('keyframes in the panels', { concurrency: 2 }, () => {
  test('size, one side of the crop and flip change on their own, and undo takes each step back', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.seek(0.5);
    for (const name of ['Zoom', 'Left', 'Flip', 'Opacity']) await diamond(app, name).click();
    assert.equal(await diamond(app, 'Zoom').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await app.ed((e) => Object.keys(e.item.auto).sort()), ['crop.l', 'flipX', 'opacity', 'scale']);
    await app.seek(2.5);
    assert.equal(await diamond(app, 'Zoom').getAttribute('aria-pressed'), 'false');
    await put(app, 'Zoom value', 50);
    await put(app, 'Left value', 40);
    await app.page.getByRole('button', { name: 'Flip', exact: true }).click();
    assert.deepEqual([await stops(app, 'scale'), await stops(app, 'crop.l'), await stops(app, 'flipX')], [[1, 0.5], [0, 0.4], [false, true]]);
    // At the end: 60 % of the picture is left, half as large and turned over. Its cyan bar is at the left now.
    near(await wide(app), 0.3, 0.01, 'the frame at the end');
    alike(await app.color(0.37, 0.7), [0, 255, 255], 40, 'cyan');
    // Half of the way: 80 % of the width, 75 % of the size, not turned over yet.
    await app.seek(1.5);
    near(await wide(app), 0.6, 0.01, 'the frame in between');
    assert.deepEqual([await number(app, 'Zoom value'), await number(app, 'Left value')], [75, 20]);
    alike(await app.color(0.78, 0.7), [0, 255, 255], 40, 'cyan is still at the right');
    alike(await app.color(0.15, 0.7), [0, 0, 0], 5, 'nothing at the left');
    await app.shot('keys-clip');
    // One step back at a time: flip, crop, size.
    await app.ed((e) => e.undo());
    assert.deepEqual([(await stops(app, 'flipX')).length, (await stops(app, 'crop.l')).length], [1, 2]);
    await app.ed((e) => { e.undo(); e.undo(); });
    assert.deepEqual([(await stops(app, 'crop.l')).length, (await stops(app, 'scale')).length], [1, 1]);
    await app.ed((e) => { e.redo(); e.redo(); e.redo(); });
    // Crop starts again: no keyframe of it is left, and the others stay.
    await app.page.locator('.sect', { has: app.page.getByRole('heading', { name: 'Crop', exact: true }) }).getByRole('button', { name: 'Reset' }).click();
    assert.deepEqual(await app.ed((e) => [e.item.crop.l, Object.keys(e.item.auto).sort()]), [0, ['flipX', 'opacity', 'scale']]);
    // A trim and a cut keep the values at their place of the picture.
    await app.ed((e) => { e.engine.seek(1.5); e.split(); });
    const [first, second] = await app.ed((e) => e.project.items.map((i) => i.auto.scale.map((s) => i.at + s.at)));
    assert.deepEqual([first, second], [[0.5, 2.5], [0.5, 2.5]]);
    near(await wide(app), 0.75, 0.01, 'after the cut');
    // The last keyframe goes away with its diamond, and the value stays as it is seen.
    await app.ed((e) => { e.undo(); e.setSelected(e.project.items[0].id); });
    for (const time of [0.5, 2.5]) { await app.seek(time); await diamond(app, 'Zoom').click(); }
    assert.deepEqual(await app.ed((e) => [e.item.auto.scale ?? null, e.item.scale]), [null, 0.5]);
    await app.healthy();
  });

  test('the diamond of the speed sets points of the speed curve', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await tab(app, 'File');
    await app.seek(1.5);
    await diamond(app, 'Speed ×').click();
    await app.seek(3);
    await diamond(app, 'Speed ×').click();
    assert.equal(await chosen(app, 'Speed curve'), 'Own points');
    await put(app, 'At 50% × value', 4);
    // Evenly from 1 at 1.5 s to 4 at 3 s of the file: ln(4) / 3 * 1.5 s. Then 3 s of the file at 4 times the speed.
    const ramp = Math.log(4) / 2;
    near(await app.ed((e) => e.total), 1.5 + ramp + 0.75, 0.01, 'the new length');
    await app.seek(1.5 + ramp - 0.1);
    alike(await app.color(0.08, 0.7), [255, 0, 0], 40, 'the first scene before the cut of the file');
    await app.seek(1.5 + ramp);
    assert.equal(await diamond(app, 'Speed ×').getAttribute('aria-pressed'), 'true', 'on the second point');
    await app.page.getByText('Each row is a point').scrollIntoViewIfNeeded();
    await app.shot('keys-speed');
    await diamond(app, 'Speed ×').click();
    assert.equal(await app.ed((e) => e.item.ramp.length), 1);
    await app.ed((e) => e.undo());
    assert.equal(await app.ed((e) => e.item.ramp.length), 2);
    await app.pick('Speed curve', 'down');
    assert.equal(await chosen(app, 'Speed curve'), 'Slower and slower');
    await app.healthy();
  });

  test('the speed slider changes the point at the playhead, and the playhead stays on its picture', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await tab(app, 'File');
    await app.seek(1);
    await diamond(app, 'Speed ×').click();
    await app.seek(3);
    const slider = app.page.getByRole('slider', { name: 'Speed ×', exact: true });
    await slider.focus();
    for (let i = 0; i < 6; i++) await app.page.keyboard.press('ArrowRight');
    const ramp = await app.ed((e) => e.item.ramp);
    assert.equal(ramp.length, 2, JSON.stringify(ramp));
    assert.equal(ramp[0].speed, 1);
    near(ramp[1].speed, 1.3, 0.001, 'six steps');
    near(ramp[1].at, 3, 0.02, 'the same place of the file');
    assert.equal(await diamond(app, 'Speed ×').getAttribute('aria-pressed'), 'true', 'still on the point');
    assert.ok(await app.ed((e) => e.engine.time) < 3, 'the picture comes earlier now');
    await app.ed((e) => e.undo());
    await app.page.waitForFunction(() => window.editor.item.ramp.length === 1, null, { timeout: 5000 });
    near(await app.ed((e) => e.engine.time), 3, 0.001, 'undo puts the playhead back too');
    assert.equal(await app.page.locator('.clip__key').count(), 1, 'the point has a mark on the clip');
    // A style of another control must not make the diamonds large. The Video tab has many of them.
    await tab(app, 'Video');
    const sizes = await app.page.locator('.keybtn').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().width));
    assert.ok(sizes.length > 5 && sizes.every((w) => w > 0 && w <= 24), sizes.join());
    await app.healthy();
  });

  test('the sound of a video that lies on its own layer gets the same speed points', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.ed((e) => e.detach());
    await app.ed((e) => e.setSelected(e.project.items.find((i) => i.type === 'video').id));
    await tab(app, 'File');
    await app.seek(1);
    await diamond(app, 'Speed ×').click();
    await app.seek(2);
    await diamond(app, 'Speed ×').click();
    await app.ed((e) => e.setRamp(e.item.ramp.map((r, n) => ({ at: r.at / e.item.end, speed: n ? 3 : 1 }))));
    const [one, two] = await app.ed((e) => e.project.items.map((i) => JSON.stringify([i.at, i.speed, i.ramp])));
    assert.ok(JSON.parse(one)[2].length === 2 && one === two, `${one} and ${two}`);
    await app.ed((e) => { e.undo(); e.undo(); });
    await app.page.waitForFunction(() => window.editor.project.items.every((i) => i.ramp.length === 1), null, { timeout: 5000 });
    await app.healthy();
  });

  test('keyframes work while it plays, with an own curve that goes too far, and after the project was closed and opened again', async () => {
    const app = await openApp(browser);
    await block(app);
    await app.seek(0);
    await tab(app, 'Typography');
    for (const name of ['Text color', 'Weight']) await diamond(app, name).click();
    await app.seek(3.9);
    await app.page.getByLabel('Text color hex').fill('#0000FF');
    await app.pick('Weight', '300');
    await app.seek(0);
    // What is on the canvas and which time that is, several times while it plays.
    const seen = await app.ed(async (e) => {
      const canvas = document.querySelector('.scene canvas');
      const out = [];
      e.engine.play();
      while (out.length < 200 && e.engine.time < 3) {
        await new Promise((done) => requestAnimationFrame(done));
        out.push([e.engine.time, ...canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data]);
      }
      e.engine.pause();
      return out;
    });
    const last = seen.at(-1);
    const k = last[0] / 3.9;
    near(last[1], 255 * (1 - k * k * (3 - 2 * k)), 30, `red after ${last[0]} s of playing`);
    assert.ok(new Set(seen.map((s) => s[1])).size > 5, 'it changes little by little');
    // Below no opacity there is nothing, not a full picture.
    await app.ed((e) => e.edit({ auto: { ...e.item.auto, opacity: [{ at: 0, value: 0, ease: 'curve', curve: [0.3, -0.3, 0.7, 1.3] }, { at: 4, value: 1, ease: 'linear' }] } }));
    await app.seek(0.4);
    alike(await app.color(0.5, 0.5), [0, 0, 0], 3, 'not there yet');
    await tab(app, 'Clip');
    assert.equal(await number(app, 'Opacity value'), 0);
    const auto = await app.ed((e) => e.item.auto);
    await app.ed((e) => e.save());
    await app.page.reload();
    await app.page.waitForFunction(() => window.editor?.loaded && window.editor.project.items.length);
    await app.continue();
    assert.deepEqual(await app.ed((e) => e.project.items[0].auto), auto);
    await app.healthy();
  });

  test('text color, align and a box change while the text plays, also in the exported file', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    await app.ed((e) => { e.setSettings({ exportShort: 360, exportFps: 30 }); e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, end: 2 })) })); });
    await block(app);
    await app.ed((e) => e.change((p) => ({ ...p, items: p.items.map((i) => (i.text ? { ...i, end: 2 } : i)) })));
    await tab(app, 'Typography');
    await app.seek(0);
    for (const name of ['Text color', 'Align', 'Text opacity', 'Box color', 'Size', 'Font']) await diamond(app, name).click();
    await app.seek(1.9);
    await app.page.getByLabel('Text color hex').fill('#0000FF');
    await app.page.getByRole('radio', { name: 'Align: right' }).click();
    await app.page.getByRole('button', { name: 'Add box color' }).click();
    await put(app, 'Size', 200);
    await app.pick('Font', 'Georgia');
    assert.deepEqual([await stops(app, 'text.color'), await stops(app, 'text.align'), await stops(app, 'text.back'), await stops(app, 'text.colorAlpha')], [['#FF0000', '#0000FF'], ['center', 'right'], [null, '#000000'], [100]]);
    await app.seek(0.95);
    assert.equal(await app.page.getByLabel('Text color hex').inputValue(), '#800080');
    assert.equal(await app.page.getByRole('radio', { name: 'Align: center' }).getAttribute('aria-checked'), 'true');
    assert.deepEqual([await number(app, 'Size'), await chosen(app, 'Font')], [250, 'Segoe UI']);
    alike(await app.color(0.5, 0.5), [128, 0, 128], 6, 'half red, half blue');
    // The number is short in between, and the stored one is not touched by looking at it.
    await app.seek(0.4);
    assert.equal(await number(app, 'Size') % 1, 0);
    await app.shot('keys-typography');
    // The clip below loses its left side in the same time.
    await app.ed((e) => { e.setSelected(e.project.items.find((i) => i.type === 'video').id); });
    await app.seek(0);
    await diamond(app, 'Left').click();
    await app.seek(1.9);
    await put(app, 'Left value', 50);
    await app.seek(0.95);
    const shown = [await app.color(0.5, 0.5), await app.color(0.07, 0.7)];
    alike(shown[1], [0, 0, 0], 5, 'a quarter is cut off, half of it on each side');
    await app.view('Export');
    const file = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 120000);
    alike(pixel(file, 0.95, 0.5, 0.5), shown[0], 30, 'the text in the file');
    alike(pixel(file, 0.95, 0.07, 0.7), shown[1], 16, 'the crop in the file');
    alike(pixel(file, 0.04, 0.5, 0.5), [255, 0, 0], 40, 'red at the start');
    alike(pixel(file, 0.04, 0.03, 0.7), [255, 0, 0], 60, 'nothing is cut off at the start');
    alike(pixel(file, 1.93, 0.5, 0.5), [0, 0, 255], 40, 'blue at the end');
    // "Reset" of the letters takes all of their keyframes, and keeps the text.
    await app.view('Edit');
    await app.ed((e) => e.setSelected(e.project.items.find((i) => i.text).id));
    await tab(app, 'Typography');
    await app.page.locator('.panel-head').getByRole('button', { name: 'Reset' }).click();
    assert.deepEqual(await app.ed((e) => [e.item.auto ?? null, e.item.text.content, e.item.text.size]), [null, '█', 72]);
    await app.healthy();
  });

  test('blend, motion blur and the repeat follow their keyframes in the picture', async () => {
    const app = await openApp(browser);
    await app.ed((e) => { e.change((p) => ({ ...p, background: { kind: 'color', color: '#00FF00' } })); });
    await block(app);
    // A choice jumps: red over green, then both together.
    await tab(app, 'Clip');
    await app.seek(0.5);
    await diamond(app, 'Mode').click();
    await app.seek(2);
    await app.pick('Blend', 'screen');
    alike(await app.color(0.5, 0.5), [255, 255, 0], 4, 'screen');
    await app.seek(1.9);
    alike(await app.color(0.5, 0.5), [255, 0, 0], 4, 'still normal');
    // The place moves fast. At first it is not smeared, later it is, and the blend is kept in it.
    await tab(app, 'Animate');
    await app.seek(0);
    await diamond(app, 'Strength').first().click();
    await app.seek(3);
    await put(app, 'Strength value', 100);
    await app.ed((e) => e.edit({ auto: { ...e.item.auto, x: [{ at: 0, value: 0.2, ease: 'linear' }, { at: 4, value: 0.8, ease: 'linear' }] } }));
    const soft = () => app.page.evaluate(() => {
      const c = document.querySelector('.scene canvas');
      const row = c.getContext('2d').getImageData(0, c.height >> 1, c.width, 1).data;
      let n = 0;
      for (let i = 0; i < row.length; i += 4) if (row[i] > 20 && row[i] < 235) n++;
      return n;
    });
    await app.seek(0.02);
    const sharp = await soft();
    await app.seek(2.9);
    const blurred = await soft();
    assert.ok(sharp <= 4 && blurred > sharp + 8, `${sharp} then ${blurred} soft pixels`);
    const middle = await app.ed((e) => 0.2 + (0.6 * e.engine.time) / 4);
    alike(await app.color(middle, 0.5), [255, 255, 0], 10, 'smeared and still on "screen"');
    // A round gets slower. The movement goes on where it is, it does not jump.
    await app.page.getByRole('switch', { name: 'Repeat on' }).click();
    await app.pick('Repeating movement', 'spin');
    await app.seek(0);
    await put(app, 'Round s value', 1);
    await diamond(app, 'Round s').click();
    await app.seek(4);
    await put(app, 'Round s value', 10);
    assert.deepEqual(await stops(app, 'loop.seconds'), [1, 10]);
    await app.seek(2);
    near(await number(app, 'Round s value'), 5.5, 0.11);
    await app.shot('keys-animate');
    await app.pick('Repeating movement', 'sway');
    assert.deepEqual(await app.ed((e) => [e.item.auto['loop.seconds'] ?? null, Object.keys(e.item.auto).sort()]), [null, ['blend', 'smear', 'x']]);
    await app.healthy();
  });

  test('a steady picture, the speed of a repeat and a blurred background are drawn as they are at that time', async () => {
    const app = await openApp(browser, { files: ['green.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    const line = (from, to, seconds) => [{ at: 0, value: from, ease: 'linear' }, { at: seconds, value: to, ease: 'linear' }];
    const isRed = async (x) => { const [r, g] = await app.color(x, 0.5); return r > 150 && g < 90; };
    // The red square goes from 0.344 to 0.656. With all of the correction it is 0.3 further to the right.
    await app.ed((e, strength) => e.edit({ steady: { strength: 0, from: 0, to: 3, zoom: 1, split: 1, at: [0], x: [0.3], y: [0], turn: [0] }, auto: { 'steady.strength': strength } }), line(0, 100, 2));
    await app.seek(0);
    assert.deepEqual([await isRed(0.4), await isRed(0.75)], [true, false], 'not moved yet');
    await app.seek(1);
    assert.deepEqual([await isRed(0.4), await isRed(0.52), await isRed(0.75), await isRed(0.84)], [false, true, true, false], 'half of the correction');
    // From 1 to 4 seconds for a round in 2.4 s. Three quarters of a round are over when ln(seconds) is 0.75 * 3 / 2.4: far left.
    await app.ed((e, seconds) => e.edit({ steady: undefined, loop: { kind: 'sway', amount: 100, seconds: 1 }, auto: { 'loop.seconds': seconds } }), line(1, 4, 2.4));
    await app.seek(((Math.exp(0.9375) - 1) / 3) * 2.4);
    assert.deepEqual([await isRed(0.24), await isRed(0.56)], [true, false], 'the rounds were added up');
    // The background gets darker with its clip.
    await app.ed((e, light) => { e.change((p) => ({ ...p, background: { ...p.background, kind: 'blur' } })); e.edit({ loop: undefined, scale: 0.5, auto: { 'adjust.exposure': light } }); }, line(0, -100, 2));
    await app.seek(0);
    const before = (await app.color(0.05, 0.5))[1];
    await app.seek(2);
    const later = (await app.color(0.05, 0.5))[1];
    assert.ok(before > 60 && later < before * 0.6, `${before} to ${later}`);
    await app.healthy();
  });

  test('in the picture: one value with keyframes gets one, and with "Add keyframe" all of them do', async () => {
    const app = await openApp(browser, { files: ['green.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.ed((e) => e.edit({ scale: 0.4 }));
    await app.seek(0.2);
    await diamond(app, 'Zoom').click();
    const pull = async (from, dx, dy) => {
      await app.page.mouse.move(...from);
      await app.page.mouse.down();
      await app.page.mouse.move(from[0] + dx, from[1] + dy, { steps: 6 });
      await app.page.mouse.up();
    };
    const middle = async (at) => { const b = await app.page.locator(at).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const count = () => app.ed((e) => ['x', 'y', 'scale', 'turn', 'opacity'].map((p) => e.item.auto?.[p]?.length ?? 0).join());
    await app.seek(1.5);
    await pull(await middle('.handles'), 120, 40);
    assert.equal(await count(), '0,0,1,0,0', 'the place has none, so it is changed for the whole clip');
    const moved = await app.ed((e) => [e.item.x, e.item.y]);
    assert.ok(moved[0] > 0.55 && moved[1] > 0.52, `${moved}`);
    await pull(await middle('.handles__dot--br'), 60, 34);
    assert.equal(await count(), '0,0,2,0,0', 'the size has two now');
    const [small, large] = await stops(app, 'scale');
    assert.ok(small === 0.4 && large > 0.45, `${small} to ${large}`);
    await pull(await middle('.handles__turn'), 60, 20);
    assert.equal(await count(), '0,0,2,0,0', 'turned for the whole clip');
    assert.ok(Math.abs(await app.ed((e) => e.item.turn)) > 5);
    // All of them.
    await tab(app, 'Animate');
    await app.seek(0.8);
    await app.page.getByRole('button', { name: 'Add keyframe', exact: true }).click();
    assert.equal(await count(), '1,1,3,1,1');
    await app.seek(2.5);
    await pull(await middle('.handles'), -100, 0);
    assert.equal(await count(), '2,2,4,2,2', 'the whole pose stays together');
    near(await app.ed((e) => e.item.auto.x[0].value), moved[0], 1e-9, 'the first place stays');
    await app.healthy();
  });

  test('all three panels stay tidy, with every control that has a diamond', async () => {
    const app = await openApp(browser, { files: ['scenes.mp4'] });
    // Everything that can be in the way: a long number, a color that is there, the rows that open later.
    const full = { content: 'One\nTwo', size: 300, back: '#204060', border: '#FF8000', borderWidth: 12, bar: '#FFFFFF', rest: { size: 60, color: '#FF00FF' }, spoken: { kind: 'color', color: '#00FFFF' } };
    await app.ed((e) => { const i = e.project.items[0]; e.setSelected(i.id); e.edit({ x: 0.53467, turn: -170, loop: { kind: 'sway', amount: 50, seconds: 2 }, smear: 40, steady: { strength: 80, from: 0, to: 6, zoom: 1.05, split: 1, at: [0], x: [0], y: [0], turn: [0] } }); });
    await app.seek(1);
    for (const name of ['Video', 'Animate']) {
      await tab(app, name);
      assert.deepEqual(await cut(app), [], name);
      await app.shot(`keys-panel-${name.toLowerCase()}`);
    }
    await tab(app, 'Video');
    await diamond(app, 'Upside down').scrollIntoViewIfNeeded();
    await app.shot('keys-panel-clip-middle');
    await app.page.getByText('The picture is a little larger').scrollIntoViewIfNeeded();
    await app.shot('keys-panel-clip-end');
    await app.ed((e, t) => { e.addText(t); }, full);
    await app.ed((e) => e.edit({ x: 0.53467, turn: -170 }));
    await tab(app, 'Typography');
    await app.page.getByRole('button', { name: 'Open Lines and words' }).click();
    assert.deepEqual(await cut(app), [], 'Typography');
    await app.shot('keys-panel-typography');
    await app.page.getByLabel('Color of the said word', { exact: true }).scrollIntoViewIfNeeded();
    await app.shot('keys-panel-typography-end');
    await app.page.setViewportSize({ width: 1100, height: 700 });
    await app.page.waitForTimeout(400);
    assert.deepEqual(await cut(app), [], 'Typography in a small window');
    await app.healthy();
  });

  test('phone: the panels fit, and a diamond can be touched', async () => {
    const app = await openApp(browser, { size: PHONE, files: ['scenes.mp4'] });
    const open = async (name) => {
      await app.page.locator('.mb__tool', { hasText: name }).click();
      await app.page.locator('.sheet').waitFor();
      await app.page.waitForTimeout(300);
      assert.deepEqual(await cut(app), [], name);
      assert.ok(await app.page.locator('.sheet__body').evaluate((b) => b.scrollWidth <= b.clientWidth), `${name} is too wide`);
    };
    const close = () => app.page.locator('.sheet').getByRole('button', { name: 'Close', exact: true }).click();
    await app.ed((e) => { e.setSelected(e.project.items[0].id); e.edit({ x: 0.53467, turn: -170, loop: { kind: 'sway', amount: 50, seconds: 2 } }); });
    await app.seek(1);
    await open('Video');
    await diamond(app, 'Zoom').tap();
    await app.seek(3);
    await put(app, 'Zoom value', 50);
    assert.deepEqual(await stops(app, 'scale'), [1, 0.5]);
    await app.shot('keys-phone-clip');
    await diamond(app, 'Upside down').scrollIntoViewIfNeeded();
    await app.shot('keys-phone-clip-middle');
    await diamond(app, 'Bottom').scrollIntoViewIfNeeded();
    await app.shot('keys-phone-clip-crop');
    await close();
    await open('Animate');
    await diamond(app, 'Round s').scrollIntoViewIfNeeded();
    await app.shot('keys-phone-animate');
    await close();
    await app.ed((e) => { e.engine.seek(1); e.addText({ content: 'One\nTwo', size: 300, back: '#204060', border: '#FF8000', borderWidth: 12, bar: '#FFFFFF', rest: { size: 60, color: '#FF00FF' } }); });
    await open('Typography');
    await diamond(app, 'Text color').tap();
    assert.deepEqual(await stops(app, 'text.color'), ['#FFFFFF']);
    await app.shot('keys-phone-typography');
    await diamond(app, 'Shadow color').scrollIntoViewIfNeeded();
    await app.shot('keys-phone-typography-end');
    await app.healthy();
  });
});
