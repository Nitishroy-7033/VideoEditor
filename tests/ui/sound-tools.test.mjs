// The advanced side of the sound panel: points of the equalizer, own values, new effects, and the built-in sounds.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE } from './app.mjs';
import { choose, db, edit, level, near, part, RATE, save, section, tone, wav } from './sound.mjs';

/** One side of a file as numbers. */
function side(path, channel) {
  const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-af', `pan=mono|c0=c${channel}`, '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
}
const at = (data, hz, from = 1, to = 3) => db(level(data, hz, from, to, RATE));
let browser;
before(async () => {
  browser = await launch();
  const three = (t) => tone(100, 0.1)(t) + tone(1000, 0.1)(t) + tone(8000, 0.1)(t);
  wav('tools-three.wav', 4, three, three);
  wav('tools-sides.wav', 4, tone(440, 0.3), tone(880, 0.1));
  // Loud for a second, quiet for a second.
  const steps = (t) => tone(500, t % 2 < 1 ? 0.316 : 0.00316)(t);
  wav('tools-steps.wav', 6, steps, steps);
  const ping = (t) => (t < 0.1 ? tone(1000, 0.5)(t) : 0);
  wav('tools-ping.wav', 3, ping, ping);
  wav('tools-long.wav', 24, tone(300, 0.3), tone(300, 0.3));
  // A word each second in a room: its echo is 60 dB quieter after 0.6 s.
  const word = (t) => 0.2 * [300, 600, 900, 1500].reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * t), 0);
  const room = (t) => { const k = t % 1; return k < 0.3 ? word(t) : 0.35 * word(t) * 10 ** ((-3 * (k - 0.3)) / 0.6); };
  wav('tools-room.wav', 6, room, room);
  wav('tools-word.wav', 8, (t) => (t > 3 && t < 4 ? tone(500, 0.5)(t) : 0));
});
after(() => browser.close());
const open = async (...files) => {
  const app = await openApp(browser, { files });
  await app.view('Audio');
  await choose(app);
  return app;
};

describe('sound tools', { concurrency: 2 }, () => {

test('points of the equalizer: drawn, dragged, with keyframes, and heard as drawn', async () => {
  const app = await open('tools-three.wav');
  await section(app, 'Points');
  const curve = app.page.getByRole('group', { name: 'Equalizer curve' });
  await curve.scrollIntoViewIfNeeded();
  const spot = async (hz, up) => { await curve.scrollIntoViewIfNeeded(); const area = await curve.locator('.curve__area').boundingBox(); return [area.x + (Math.log(hz / 20) / Math.log(1000)) * area.width, area.y + (0.5 - up / 36) * area.height]; };
  await app.page.mouse.dblclick(...await spot(1000, 6));
  await curve.getByRole('button', { name: /^Point 1/ }).waitFor();
  const [a, b] = [await spot(1000, 6), await spot(1000, -12)];
  await app.page.mouse.move(...a); await app.page.mouse.down(); await app.page.mouse.move(b[0], (a[1] + b[1]) / 2); await app.page.mouse.move(...b); await app.page.mouse.up();
  await app.shot('tools-dragged');
  const bell = await app.ed((e) => e.item.eq.bands[0]);
  near(bell.db, -12, 1, 'dragged'); near(bell.hz, 1000, 60, 'its tone');
  await app.ed((e) => e.edit({ eq: { low: 0, mid: 0, high: 0, bands: [{ kind: 'bell', hz: 1000, db: -12, q: 2 }, { kind: 'high', hz: 4000, db: 6, q: 1 }, { kind: 'lowcut', hz: 400, db: 0, q: 0.7 }] } }));
  await app.shot('tools-points');
  const file = side(await save(app), 0);
  // The same formulas draw the curve, so the file has to follow them.
  const drawn = await app.page.evaluate(async () => { const m = await import('/src/model/eq.ts'); return [100, 1000, 8000].map((hz) => m.eqAt(window.editor.item.eq, hz)); });
  [100, 1000, 8000].forEach((hz, n) => near(at(file, hz) + 20, drawn[n], 0.4, `${hz} Hz`));
  // Another kind, off, and all of it back.
  await curve.getByRole('button', { name: /^Point 2/ }).focus();
  await app.pick('Kind of the point', 'notch');
  assert.equal(await app.ed((e) => e.item.eq.bands[1].kind), 'notch');
  await app.page.getByRole('switch', { name: 'Use this point' }).click();
  assert.equal(await app.ed((e) => e.item.eq.bands[1].off), true);
  // Keyframes: from -12 to +12 dB. A new point goes into all of them.
  await app.ed((e) => { e.engine.seek(0); e.edit({ eq: { low: 0, mid: 0, high: 0, bands: [{ kind: 'bell', hz: 1000, db: -12, q: 2 }] } }); });
  await app.page.getByRole('button', { name: 'Keyframe for the equalizer points' }).click();
  await app.ed((e) => e.engine.seek(3.9));
  await app.ed((e) => e.edit({ eq: { ...e.item.eq, bands: [{ kind: 'bell', hz: 1000, db: 12, q: 2 }] } }));
  await app.page.mouse.dblclick(...await spot(200, 3));
  assert.deepEqual(await app.ed((e) => e.item.auto['eq.bands'].map((s) => s.value.length)), [2, 2]);
  await app.shot('tools-moving');
  const moving = side(await save(app), 0);
  near(at(moving, 1000, 0.05, 0.25), -32, 1, 'start'); near(at(moving, 1000, 3.8, 3.98), -8, 1, 'end');
  await app.page.getByRole('button', { name: 'Podcast', exact: true }).click();
  await app.page.getByRole('button', { name: 'Flat', exact: true }).click();
  assert.equal(await app.ed((e) => e.item.eq.bands?.length ?? 0), 0);
  await app.healthy();
});

test('compressor, limiter and gate with own values', async () => {
  const app = await open('tools-steps.wav');
  await section(app, 'Even volume');
  await app.page.getByRole('radio', { name: 'Compressor for: Own' }).click();
  assert.deepEqual(await app.ed((e) => [e.item.fx.pressKind, e.item.fx.press]), ['own', 100]);
  await app.shot('tools-own');
  await edit(app, { fx: { pressKind: 'own', press: 100, pressAt: -30, pressRatio: 4, pressKnee: 0, pressIn: 5, pressOut: 100, pressGain: 3 } });
  let d = side(await save(app), 0);
  near(at(d, 500, 0.4, 0.9), -22, 0.6, 'loud: -30 + 20 / 4 + 3'); near(at(d, 500, 1.6, 1.95), -47, 0.6, 'quiet: only the gain');
  await edit(app, { fx: { gate: 50, gateAt: -30, gateIn: 1, gateHold: 100, gateOut: 50 } });
  d = side(await save(app), 0);
  near(at(d, 500, 0.2, 0.9), -10, 0.2, 'open'); near(at(d, 500, 1.6, 1.95), -90, 3, 'shut by 40 dB'); near(at(d, 500, 1.02, 1.08), -50, 1, 'held');
  await edit(app, { fx: { gate: 100, gateKind: 'expand', gateAt: -30, gateIn: 1, gateHold: 0, gateOut: 50 } });
  d = side(await save(app), 0);
  near(at(d, 500, 1.6, 1.95), -70, 1.5, 'expander: 20 dB under, 20 dB quieter');
  await edit(app, { fx: { limit: 100, limitTop: -6 } });
  d = side(await save(app), 0);
  near(db(d.reduce((m, v) => Math.max(m, Math.abs(v)), 0)), -6, 0.3, 'nothing over the ceiling');
  await app.healthy();
});

test('room echo is taken away, the words stay', async () => {
  const app = await open('tools-room.wav');
  const measure = async () => { const d = side(await save(app), 0); return { word: db(part(d, RATE, 3.1, 3.3)), early: db(part(d, RATE, 3.45, 3.55)), late: db(part(d, RATE, 3.6, 3.8)), d }; };
  const plain = await measure();
  await app.page.getByRole('slider', { name: 'Room echo', exact: true }).fill('100');
  await app.page.getByRole('slider', { name: 'Echo lasts s', exact: true }).waitFor();
  await app.shot('tools-room');
  const less = await measure();
  near(less.word, plain.word, 1.5, 'the word');
  assert.ok(less.early < plain.early - 6 && less.late < plain.late - 12, `echo ${plain.early} to ${less.early}, ${plain.late} to ${less.late}`);
  await edit(app, { fx: { room: 50 } });
  const half = await measure();
  assert.ok(half.late < plain.late - 2 && half.late > less.late + 2, `half ${half.late}`);
  // Together with noise it is still one stage, so not later than with noise alone.
  await edit(app, { denoise: 1, fx: { room: 100 } });
  near((await measure()).word, less.word, 1, 'with noise');
  await app.page.getByRole('button', { name: 'Reset Clean', exact: true }).click();
  assert.equal(await app.ed((e) => e.item.fx?.room), undefined);
  assert.deepEqual((await measure()).late, plain.late);
  await app.healthy();
});

test('left and right: mono, swap, one side, phase and width', async () => {
  const app = await open('tools-sides.wav');
  const get = async (fx) => { await edit(app, { fx }); const path = await save(app); const [l, r] = [side(path, 0), side(path, 1)]; return { l440: at(l, 440), l880: at(l, 880), r440: at(r, 440), r880: at(r, 880), l, r }; };
  const [big, small] = [db(0.3), db(0.1)];
  let s = await get({ channels: 'swap' });
  near(s.r440, big, 0.2, 'swap'); near(s.l880, small, 0.2, 'swap'); assert.ok(s.l440 < -60);
  s = await get({ channels: 'left' });
  near(s.l440, big, 0.2, 'left'); near(s.r440, big, 0.2, 'left on the right'); assert.ok(s.r880 < -60);
  s = await get({ channels: 'mono' });
  near(s.l440, big - 6, 0.2, 'mono'); near(s.r440, big - 6, 0.2, 'mono');
  s = await get({ width: -100 });
  near(s.r440, big - 6, 0.2, 'no width');
  s = await get({ width: 100 });
  near(s.l440, big + 3.5, 0.2, 'wide'); near(s.r440, big - 6, 0.2, 'wide: the other side upside down');
  s = await get({ channels: 'left', flip: 'right' });
  assert.ok(db(part(s.l.map((v, i) => v + s.r[i]), RATE, 1, 3)) < -60, 'turned over, both sides cancel');
  await section(app, 'Left and right');
  await app.pick('Channels of the clip', 'mono');
  assert.equal(await app.ed((e) => e.item.fx.channels), 'mono');
  await app.shot('tools-sides');
  await app.healthy();
});

test('echo from side to side, flanger, phaser and exciter', async () => {
  const app = await open('tools-ping.wav');
  await edit(app, { fx: { echo: 100, gap: 0.4, back: 50, sides: true } });
  const path = await save(app);
  const [l, r] = [side(path, 0), side(path, 1)];
  const loud = (d, n) => db(part(d, RATE, n * 0.4 + 0.02, n * 0.4 + 0.08));
  assert.ok(loud(l, 1) > loud(r, 1) + 30 && loud(r, 2) > loud(l, 2) + 30, 'left, then right');
  near(loud(r, 2) - loud(l, 1), -6, 0.5, 'half as loud');
  const long = await open('tools-long.wav');
  await section(long, 'Sound effects');
  for (const name of ['Flanger', 'Phaser', 'Exciter']) await long.page.getByRole('slider', { name, exact: true }).waitFor();
  const clean = side(await save(long), 0);
  for (const fx of [{ flanger: 100 }, { phaser: 100 }]) {
    await edit(long, { fx });
    const d = side(await save(long), 0);
    // It moves, and where two pieces of the export meet there is no step.
    const parts = Array.from({ length: 46 }, (_, i) => part(d, RATE, i / 2, i / 2 + 0.4));
    assert.ok(Math.max(...parts) > Math.min(...parts) * 1.15, `${JSON.stringify(fx)} moves`);
    const bend = (from, to) => { let m = 0; for (let i = Math.round(from * RATE); i < to * RATE; i++) m = Math.max(m, Math.abs(d[i + 1] - 2 * d[i] + d[i - 1])); return m; };
    for (const seam of [10, 20]) assert.ok(bend(seam - 0.01, seam + 0.01) < bend(1, 9) * 1.5 + 1e-3, `${JSON.stringify(fx)} at ${seam}`);
  }
  assert.ok(part(clean, RATE, 1, 9) > 0.2);
  const three = await open('tools-three.wav');
  await edit(three, { fx: { excite: 100 } });
  const x = side(await save(three), 0);
  assert.ok(at(x, 16000) > -60, `new high tones ${at(x, 16000)}`); near(at(x, 100), -20, 0.5, 'low tones stay');
  await app.healthy(); await long.healthy(); await three.healthy();
});

test('give way: own values, the line on the clip, and keyframes made of it', async () => {
  const app = await open('tools-long.wav');
  await app.load(['tools-word.wav'], false);
  await app.ed((e) => e.addMedia(e.library.find((m) => m.name === 'tools-word.wav').id, 0));
  await app.page.waitForFunction(() => window.editor.project.items.length === 2 && window.editor.media.every((m) => m.peaks.length));
  await app.ed((e) => e.setSelected(e.project.items.find((i) => i.name.startsWith('tools-long')).id));
  await section(app, 'Even volume');
  assert.equal(await app.page.locator('.volline__way').count(), 0);
  await edit(app, { duck: 80, duckBy: { above: -20, in: 0.5, hold: 0.5, out: 1 } });
  await app.page.locator('.volline__way').first().waitFor({ state: 'attached' });
  await app.page.getByRole('slider', { name: 'Stay s', exact: true }).waitFor();
  await app.shot('tools-way');
  await app.page.getByRole('button', { name: 'Make keyframes of it' }).click();
  const keys = await app.ed((e) => ({ duck: e.item.duck, volume: e.item.auto.volume.map((s) => [s.at, s.value]) }));
  assert.equal(keys.duck, undefined);
  assert.ok(keys.volume.some(([t, v]) => Math.abs(t - 3) < 0.15 && v < 0.25), JSON.stringify(keys.volume));
  const quiet = side(await save(app), 0);
  near(at(quiet, 300, 3.1, 3.9) - at(quiet, 300, 0.5, 2), db(0.2), 0.5, 'as much quieter in the file');
  await app.ed((e) => e.undo());
  assert.equal(await app.ed((e) => e.item.duck), 80);
  await app.healthy();
});

test('playback uses the same new effects, and they can be changed while it plays', async () => {
  const app = await open('tools-long.wav');
  await edit(app, { eq: { low: 0, mid: 0, high: 0, bands: [{ kind: 'bell', hz: 300, db: 3, q: 1 }] }, fx: { gate: 50, press: 100, pressKind: 'own', limit: 50, limitTop: -6, hiss: 50, flanger: 40, phaser: 40, excite: 40, width: 50, channels: 'mono', flip: 'left', echo: 30, sides: true } });
  await app.ed((e) => e.engine.play());
  await app.page.waitForFunction(() => window.editor.engine.time > 1);
  await edit(app, { fx: { gate: 100, gateAt: -10, gateHold: 0 } });
  await app.page.waitForFunction(() => window.editor.engine.time > 2);
  await app.ed((e) => e.engine.pause());
  await app.healthy();
});

test('phone: the points and the new groups fit', async () => {
  const app = await openApp(browser, { size: PHONE, files: ['tools-three.wav'] });
  await choose(app);
  await app.page.locator('.mb__tool', { hasText: 'Audio' }).click();
  for (const name of ['Points', 'Gate', 'Left and right']) await section(app, name);
  await app.page.getByRole('button', { name: 'Voice', exact: true }).last().click();
  const curve = app.page.getByRole('group', { name: 'Equalizer curve' });
  await curve.scrollIntoViewIfNeeded();
  await app.shot('tools-phone');
  assert.ok(await app.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const box = await curve.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= PHONE.width);
  await app.healthy();
});

test('built-in sounds: found, heard, marked, added. Layer volume and both sides on the timeline', async () => {
  const app = await open('tools-sides.wav');
  await app.page.getByRole('textbox', { name: 'Search built-in sounds' }).fill('riser');
  assert.equal(await app.page.locator('.sounds__row').count(), 2);
  await app.page.getByRole('button', { name: 'Listen to Riser' }).click();
  await app.page.getByRole('button', { name: 'Stop Riser' }).click();
  await app.page.getByRole('button', { name: 'Give Riser a star' }).click();
  await app.page.getByRole('textbox', { name: 'Search built-in sounds' }).fill('');
  await app.pick('Which built-in sounds', 'star');
  assert.equal(await app.page.locator('.sounds__row').count(), 1);
  await app.page.getByRole('button', { name: 'Add Riser', exact: true }).click();
  await app.page.waitForFunction(() => window.editor.project.items.some((i) => i.name.startsWith('Riser')));
  await app.pick('Which built-in sounds', 'last');
  await app.page.getByRole('button', { name: 'Add Riser', exact: true }).waitFor();
  await app.pick('Which built-in sounds', 'all');
  // Every one of them has sound, does not clip and ends softly.
  const bad = await app.page.evaluate(async () => {
    const { SOUNDS, makeSound } = await import('/src/data/catalog.ts');
    const out = [];
    for (let i = 0; i < SOUNDS.length; i++) {
      const d = new Int16Array((await makeSound(i).arrayBuffer()).slice(44));
      let [top, full] = [0, 0];
      for (const v of d) { top = Math.max(top, Math.abs(v)); if (Math.abs(v) >= 32766) full++; }
      if (top < 600 || full > 5 || Math.abs(d[d.length - 1]) > 2500) out.push([SOUNDS[i].name, top, full, d[d.length - 1]]);
    }
    return out;
  });
  assert.deepEqual(bad, []);
  const name = await app.ed((e) => e.project.tracks.find((t) => t.id === e.project.items[0].track).name);
  await app.page.getByLabel(`Layer volume: ${name}`).fill('0.5');
  assert.equal(await app.ed((e) => e.project.tracks.find((t) => t.id === e.project.items[0].track).volume), 0.5);
  assert.equal(await app.ed((e) => e.media.find((m) => m.name === 'tools-sides.wav').sides.length), 2);
  await app.shot('tools-library');
  await app.healthy();
});
});
