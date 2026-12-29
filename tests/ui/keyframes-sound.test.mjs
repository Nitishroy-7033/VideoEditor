import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE, probe } from './app.mjs';
import { choose, db, edit, hertz, level, near, part, RATE, samples, save, section, tone, wav } from './sound.mjs';

let browser;
before(async () => {
  browser = await launch();
  wav('keys-tone.wav', 12, tone(440, 0.25), tone(440, 0.25));
  wav('keys-two.wav', 12, (t) => tone(300, 0.2)(t) + tone(8000, 0.05)(t));
  wav('keys-voice.wav', 12, tone(1000, 0.25));
});
after(() => browser.close());

/** The diamond of a value, clicked with the mouse at this time. */
async function diamond(app, label, time) {
  if (time !== undefined) await app.seek(time);
  await app.page.getByRole('button', { name: `Keyframe for ${label}`, exact: true }).click();
}
async function slide(app, label, value, time) {
  if (time !== undefined) await app.seek(time);
  await app.page.getByRole('slider', { name: label, exact: true }).fill(String(value));
}
const stops = (app, path) => app.ed((e, p) => e.project.items.find((i) => i.id === e.selected)?.auto?.[p]?.map((s) => [Math.round(s.at * 100) / 100, s.value]), path);
/** The largest break in a wave: how much three samples next to each other are not in line. */
function bend(data, from, to) {
  let most = 0;
  for (let i = Math.round(from * RATE) + 1; i < to * RATE; i++) most = Math.max(most, Math.abs(data[i + 1] - 2 * data[i] + data[i - 1]));
  return most;
}

describe('keyframes of sound', { concurrency: 2 }, () => {

test('treble: the diamond, two values, what is heard in the file and while it plays', async () => {
  const app = await openApp(browser, { files: ['keys-two.wav'] });
  await app.view('Audio');
  await choose(app);
  const plain = samples(await save(app), RATE);
  // Without keyframes, to compare with.
  const fixed = {};
  for (const high of [6, 12]) { await edit(app, { eq: { low: 0, mid: 0, high } }); fixed[high] = db(level(samples(await save(app), RATE), 8000, 5, 7, RATE)); }
  await app.ed((e) => e.edit({ eq: undefined }));
  await section(app, 'Equalizer');
  await diamond(app, 'Treble', 2);
  await slide(app, 'Treble', 12, 11);
  assert.deepEqual(await stops(app, 'eq.high'), [[2, 0], [11, 12]]);
  await app.seek(6.5);
  assert.equal(await app.page.getByRole('slider', { name: 'Treble', exact: true }).inputValue(), '6', 'the slider shows the value in between');
  await app.shot('keyframes-sound-treble');
  const data = samples(await save(app), RATE);
  const high = (from, to) => db(level(data, 8000, from, to, RATE));
  near(high(0.5, 1.5), db(level(plain, 8000, 0.5, 1.5, RATE)), 0.05, 'start');
  near(high(6.4, 6.6), fixed[6], 0.15, 'middle');
  near(high(11.2, 11.8), fixed[12], 0.05, 'end');
  near(db(level(data, 300, 6, 7, RATE)), db(level(plain, 300, 6, 7, RATE)), 0.2, 'the low tone stays');
  // Two pieces of an export meet at 10 s. A break in the wave would be larger than its own bends there.
  assert.ok(bend(data, 9.98, 10.02) < bend(data, 10.03, 10.2) * 1.02, 'no click between two pieces');
  // The same values while it plays, and nothing is built again on the way.
  const live = () => app.ed((e) => { const { stages } = e.engine.nodes.values().next().value.chain; const eq = stages.get('eq'); window.eq ??= eq; return { time: e.engine.time, gain: eq.out.gain.value, same: window.eq === eq }; });
  await app.ed((e) => { e.engine.seek(0.5); e.engine.play(); });
  for (const time of [1, 5, 8]) {
    await app.ed((e, t) => { if (e.engine.time < t - 1) e.engine.seek(t - 0.5); }, time);
    await app.page.waitForFunction((t) => window.editor.engine.time > t, time, { polling: 20, timeout: 20000 });
    const now = await live();
    const k = Math.max(0, (now.time - 2) / 9);
    near(now.gain, 12 * k * k * (3 - 2 * k), 0.7, `playing at ${now.time}`);
    assert.ok(now.same, 'still the same filters');
  }
  await app.ed((e) => e.engine.pause());
  // One undo step for the slider, one for the diamond, and the reset takes all of them away.
  await app.ed((e) => e.undo());
  assert.deepEqual(await stops(app, 'eq.high'), [[2, 0]]);
  await app.ed((e) => e.redo());
  await app.page.locator('.sect', { hasText: 'Equalizer' }).getByRole('button', { name: 'Reset' }).click();
  assert.equal(await stops(app, 'eq.high'), undefined);
  const again = samples(await save(app), RATE);
  assert.ok(again.every((v, i) => v === plain[i]), 'without keyframes it sounds exactly as before');
  await app.healthy();
});

test('pitch: a tone goes up along the clip, also across two pieces and at another speed', async () => {
  const app = await openApp(browser, { files: ['keys-tone.wav'] });
  await app.view('Audio');
  await choose(app);
  await section(app, 'Sound effects');
  await diamond(app, 'Pitch', 1);
  await slide(app, 'Pitch', 12, 11);
  assert.deepEqual(await stops(app, 'pitch'), [[1, 0], [11, 12]]);
  const data = samples(await save(app), RATE);
  assert.equal(data.length, 12 * RATE);
  near(hertz(data, 0.2, 0.9, RATE), 440, 1, 'start');
  near(hertz(data, 5.95, 6.05, RATE), 440 * 2 ** 0.5, 8, 'middle');
  near(hertz(data, 11.2, 11.9, RATE), 880, 2, 'end');
  assert.ok(bend(data, 9.95, 10.05) < 0.25 * (2 * Math.PI * 900 / RATE) ** 2 * 1.4, `a click of ${bend(data, 9.95, 10.05)}`);
  for (const t of [0.5, 3, 6, 9, 10, 11.5]) near(db(part(data, RATE, t - 0.1, t + 0.1)), db(0.25 / Math.SQRT2), 0.8, `as loud as before at ${t}`);
  // Twice as fast: the keyframes stay at the same place of the sound.
  await app.ed((e) => e.setSpeed(2));
  const path = await save(app);
  near(probe(path).seconds, 6, 0.02, 'length');
  const fast = samples(path, RATE);
  near(hertz(fast, 0.1, 0.45, RATE), 440, 2, 'start, fast');
  near(hertz(fast, 5.6, 5.9, RATE), 880, 4, 'end, fast');
  await app.healthy();
});

test('give way: the music gets quieter from the second keyframe on, and the voice only counts while it is heard', async () => {
  const app = await openApp(browser, { files: ['keys-tone.wav'] });
  await app.view('Audio');
  await app.ed((e) => e.setSelected(null));
  await app.load(['keys-voice.wav'], false);
  await app.ed((e) => e.addMedia(e.library.find((m) => m.name === 'keys-voice.wav').id, 0));
  await app.page.waitForFunction(() => window.editor.project.items.length === 2);
  await choose(app);
  await section(app, 'Even volume');
  await diamond(app, 'Give way', 2);
  await slide(app, 'Give way', 100, 4);
  assert.deepEqual(await stops(app, 'duck'), [[2, 0], [4, 100]]);
  await app.shot('keyframes-sound-give-way');
  const mix = async () => { await app.ed((e) => e.setSelected(null)); const d = samples(await save(app), RATE); return (from, to) => db(level(d, 440, from, to, RATE)); };
  const one = await mix();
  near(one(0.5, 1.5), db(0.25), 0.2, 'start');
  near(one(2.95, 3.05), db(0.125), 0.5, 'middle');
  assert.ok(one(5, 11) < -60, `end ${one(5, 11)}`);
  // Now the voice is heard from 8 s on only, by its own keyframes.
  await choose(app, 1);
  await app.ed((e) => { const i = e.project.items[1]; e.change((p) => ({ ...p, items: p.items.map((x) => (x.id === i.id ? { ...x, auto: { volume: [{ at: 0, value: 0, ease: 'hold' }, { at: 8, value: 1, ease: 'hold' }] } } : x)) })); });
  const two = await mix();
  near(two(5, 7), db(0.25), 0.2, 'nobody talks');
  assert.ok(two(8.6, 11) < -60, `somebody talks ${two(8.6, 11)}`);
  await app.healthy();
});

test('every effect: 0 is like no effect, no clicks, and all resets take the keyframes away', async () => {
  const app = await openApp(browser, { files: ['keys-tone.wav'] });
  await app.view('Audio');
  await choose(app);
  const plain = samples(await save(app), RATE);
  for (const name of ['Even volume', 'Equalizer', 'Gate', 'Left and right', 'Sound effects']) await section(app, name);
  const LABELS = { denoise: 'Noise', 'fx.hum': 'Hum', 'fx.wind': 'Wind', 'fx.hiss': 'Sharp S', 'fx.press': 'Compressor', 'fx.limit': 'Limiter', duck: 'Give way', 'eq.low': 'Bass', 'eq.mid': 'Middle', 'eq.high': 'Treble', pitch: 'Pitch', 'fx.reverb': 'Reverb', 'fx.echo': 'Echo', 'fx.chorus': 'Chorus', 'fx.dirt': 'Distortion', 'fx.gate': 'Quieter', 'fx.width': 'Width', 'fx.flanger': 'Flanger', 'fx.phaser': 'Phaser', 'fx.excite': 'Exciter', 'fx.room': 'Room echo' };
  await app.seek(0);
  for (const [path, label] of Object.entries(LABELS)) { await diamond(app, label); assert.deepEqual(await stops(app, path), [[0, 0]], label); }
  // Each of them is 0 until 6 s and then comes in until 11 s.
  await app.seek(6);
  for (const label of Object.values(LABELS)) await diamond(app, label);
  // The rows that belong to an effect are there, although it is at 0.
  await diamond(app, 'Echo gap s');
  assert.deepEqual(await stops(app, 'fx.gap'), [[6, 0.3]]);
  await app.page.getByRole('radio', { name: 'Power line: 60 Hz' }).waitFor();
  const all = await app.ed((e) => e.project.items[0].auto);
  await app.seek(11);
  for (const [path, label] of Object.entries(LABELS)) await slide(app, label, path === 'fx.dirt' ? 40 : path === 'pitch' ? 4 : 10);
  await slide(app, 'Echo gap s', 0.5);
  await app.page.getByRole('slider', { name: 'Echo gap s' }).scrollIntoViewIfNeeded();
  await app.shot('keyframes-sound-effects');
  const each = await app.ed((e) => e.project.items[0].auto);
  assert.ok(Object.values(each).every((s) => s.length >= 2));
  const own = bend(plain, 1, 2);
  for (const path of Object.keys(LABELS)) {
    await app.ed((e, [p, keys]) => e.change((q) => ({ ...q, items: q.items.map((i) => ({ ...i, eq: undefined, fx: undefined, pitch: undefined, denoise: undefined, duck: undefined, auto: { [p]: keys } })) })), [path, each[path]]);
    const data = samples(await save(app), RATE);
    near(db(level(data, 440, 1, 5.5, RATE)), db(0.25), 0.05, `${path}: the tone at 0`);
    // Nothing else than the tone, so no hiss and no wrong tones.
    let rest = 0;
    const [a, b] = [0, 0.25].map((q) => { let sum = 0; for (let i = RATE; i < 5 * RATE; i++) sum += data[i] * Math.sin(2 * Math.PI * (440 * (i / RATE) + q)); return (2 * sum) / (4 * RATE); });
    for (let i = RATE; i < 5 * RATE; i++) rest += (data[i] - a * Math.sin((2 * Math.PI * 440 * i) / RATE) - b * Math.cos((2 * Math.PI * 440 * i) / RATE)) ** 2;
    assert.ok(db(Math.sqrt(rest / (4 * RATE))) < -65, `${path}: ${db(Math.sqrt(rest / (4 * RATE)))} dB of something else at 0`);
    // It comes in without a click, also where two pieces meet. The distortion bends the wave by itself.
    const seam = bend(data, 9.98, 10.02);
    const around = Math.max(bend(data, 9.9, 9.97), bend(data, 10.03, 10.1));
    assert.ok(seam < around * 1.1 + own * 0.1, `${path}: ${seam} at the border of two pieces, ${around} next to it`);
    assert.ok(path === 'fx.dirt' || bend(data, 5.5, 10.9) < own * 4.5, `${path}: a click of ${bend(data, 5.5, 10.9)}, the tone has ${own}`);
  }
  await app.ed((e, auto) => e.change((q) => ({ ...q, items: q.items.map((i) => ({ ...i, auto })) })), all);
  for (const name of ['Clean', 'Even volume', 'Equalizer', 'Gate', 'Left and right', 'Sound effects']) await app.page.getByRole('button', { name: `Reset ${name}`, exact: true }).click();
  assert.equal(await app.ed((e) => e.project.items[0].auto), undefined);
  assert.equal(await app.page.getByRole('slider', { name: 'Echo gap s' }).count(), 0);
  const again = samples(await save(app), RATE);
  assert.ok(again.every((v, i) => v === plain[i]), 'exactly as before');
  await app.healthy();
});

test('a value that jumps at a keyframe makes no click', async () => {
  const app = await openApp(browser, { files: ['keys-tone.wav'] });
  await app.view('Audio');
  await choose(app);
  // The most a break may be, next to 0.0009 of the tone itself. The compressor of the browser changes its volume in small steps, and an echo that comes nearer has another pitch.
  for (const [path, from, to, most, more = {}] of [['pitch', 0, 12, 0.0036], ['pitch', 7, -7, 0.0036], ['fx.limit', 0, 100, 0.01], ['fx.press', 0, 100, 0.03], ['fx.gap', 0.2, 0.8, 0.02, { echo: 80 }], ['fx.gap', 0.8, 0.2, 0.02, { echo: 80 }]]) {
    await app.ed((e, [p, a, b, fx]) => e.change((q) => ({ ...q, items: q.items.map((i) => ({ ...i, fx, auto: { [p]: [{ at: 0, value: a, ease: 'hold' }, { at: 5, value: b, ease: 'hold' }] } })) })), [path, from, to, more]);
    const data = samples(await save(app), RATE);
    assert.ok(bend(data, 3, 8) < most, `${path} from ${from} to ${to}: ${bend(data, 3, 8)}`);
  }
  await app.healthy();
});

test('a whole project, the loudness and one clip of two follow the keyframes', async () => {
  const app = await openApp(browser, { files: ['keys-tone.wav'] });
  await app.view('Audio');
  await choose(app);
  // Echo from 4 s on. The saved clip is as long as its longest tail.
  await app.ed((e) => { const { id } = e.project.items[0]; e.change((p) => ({ ...p, items: p.items.map((i) => (i.id === id ? { ...i, end: 6, fx: {}, auto: { 'fx.echo': [{ at: 4, value: 0, ease: 'linear' }, { at: 5, value: 100, ease: 'linear' }], 'fx.gap': [{ at: 0, value: 0.2, ease: 'linear' }, { at: 5, value: 0.4, ease: 'linear' }] } } : i)) })); });
  const path = await save(app);
  near(probe(path).seconds, 6 + 0.4 * 9, 0.05, 'with the tail');
  const data = samples(path, RATE);
  near(db(part(data, RATE, 6.05, 6.35)), db((0.25 / Math.SQRT2) * 0.8 * 1.4), 6, 'the echo is heard after the clip');
  near(db(part(data, RATE, 1, 3)), db(0.25 / Math.SQRT2), 0.1, 'and not before its keyframe');
  // The loudness is measured with the keyframes in it.
  await app.ed((e) => { e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, fx: undefined, auto: { 'eq.mid': [{ at: 0, value: -12, ease: 'linear' }, { at: 6, value: 12, ease: 'linear' }] } })) })); });
  await app.pick('Loudness in LUFS', '-23');
  await app.page.getByRole('button', { name: 'Set', exact: true }).click();
  await app.page.waitForFunction(() => !window.editor.working && window.editor.item.volume !== 1, null, { timeout: 60000 });
  assert.deepEqual(await stops(app, 'eq.mid'), [[0, -12], [6, 12]]);
  // Two clips become one: the keyframes are heard in the new file, and it has none itself.
  await app.ed((e) => { const [i] = e.project.items; e.change((p) => ({ ...p, items: [{ ...i, volume: 1, auto: { pitch: [{ at: 0, value: 0, ease: 'hold' }, { at: 3, value: 12, ease: 'hold' }] } }, { ...i, id: 'more', at: 6, end: 2, volume: 1, auto: undefined }] })); });
  await app.page.waitForFunction(() => window.editor.project.items.length === 2);
  await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
  await app.page.getByText('Sync clips').first().waitFor();
  await app.ed((e) => e.merge());
  await app.page.waitForFunction(() => window.editor.project.items.length === 1, null, { timeout: 90000 });
  assert.equal(await app.ed((e) => e.project.items[0].auto), undefined);
  await choose(app);
  const one = samples(await save(app), RATE);
  near(hertz(one, 0.5, 2.5, RATE), 440, 2, 'before the keyframe');
  near(hertz(one, 3.5, 5.5, RATE), 880, 4, 'after it');
  near(hertz(one, 6.3, 7.8, RATE), 440, 2, 'the second clip');
  await app.healthy();
});

test('phone: the diamonds are there and can be touched', async () => {
  const app = await openApp(browser, { size: PHONE, files: ['keys-tone.wav'] });
  await choose(app);
  await app.page.locator('.mb__tool', { hasText: 'Audio' }).click();
  await app.seek(2);
  const button = app.page.getByRole('button', { name: 'Keyframe for Noise', exact: true });
  await button.tap();
  await slide(app, 'Noise', 80, 6);
  assert.deepEqual(await stops(app, 'denoise'), [[2, 0], [6, 80]]);
  await app.shot('keyframes-sound-phone');
  await section(app, 'Sound effects');
  await app.page.getByRole('button', { name: 'Keyframe for Echo', exact: true }).tap();
  await app.page.getByRole('slider', { name: 'Echo gap s' }).scrollIntoViewIfNeeded();
  await app.shot('keyframes-sound-phone-effects');
  await app.healthy();
});
});
