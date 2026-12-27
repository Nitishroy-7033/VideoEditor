import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, probe, rms, saved } from './app.mjs';

const RATE = 48000;
/** Writes a sound file from numbers: one function for each channel. */
function wav(name, seconds, ...channels) {
  const count = Math.round(seconds * RATE);
  const data = Buffer.alloc(44 + count * channels.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20);
  data.writeUInt16LE(channels.length, 22); data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * channels.length * 2, 28); data.writeUInt16LE(channels.length * 2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
  for (let i = 0; i < count; i++) channels.forEach((f, c) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, f(i / RATE, i))) * 32767), 44 + (i * channels.length + c) * 2));
  writeFileSync(join(FILES, name), data);
}
const tone = (hz, level) => (t) => level * Math.sin(2 * Math.PI * hz * t);
const seeded = (seed) => () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * 2 - 1; };
/** Something like words: noise and tones that start and stop at places nobody can guess. */
function speech(seconds) {
  const random = seeded(11);
  const words = [];
  for (let t = 0.2; t < seconds; t += 0.12 + Math.abs(random()) * 0.5) words.push({ t, length: 0.06 + Math.abs(random()) * 0.25, level: 0.1 + Math.abs(random()) * 0.4, hz: 150 + Math.abs(random()) * 900 });
  const noise = Float32Array.from({ length: Math.ceil(seconds * RATE) }, seeded(5));
  return (t) => { const w = words.findLast((x) => x.t <= t); return w && t < w.t + w.length ? w.level * (0.7 * Math.sin(2 * Math.PI * w.hz * t) + 0.3 * noise[Math.floor(t * RATE)]) : 0; };
}
const LATE = 1.234; // seconds the camera was switched on after the microphone

let browser;
before(async () => {
  browser = await launch();
  wav('audio-tone.wav', 12, tone(440, 0.25), tone(440, 0.25));
  const hiss = Float32Array.from({ length: RATE * 12 }, seeded(3));
  wav('audio-hum.wav', 4, (t) => tone(50, 0.2)(t) + tone(150, 0.1)(t) + tone(1000, 0.1)(t));
  wav('audio-blip.wav', 1, (t) => (t < 0.5 ? 0.5 * Math.sin(2 * Math.PI * 600 * t) : 0));
  wav('audio-loud.wav', 6, (t) => tone(300, t % 2 < 1 ? 0.5 : 0.05)(t));
  wav('audio-sharp.wav', 4, (t, i) => (t % 1 < 0.5 ? tone(300, 0.3)(t) : 0.3 * (hiss[i] - hiss[Math.max(0, i - 1)])));
  const words = speech(20);
  wav('audio-mic.wav', 20, words);
  wav('audio-camera.wav', 12, (t, i) => 0.3 * words(t + LATE) + 0.01 * hiss[i]);
  if (!existsSync(join(FILES, 'audio-camera.mp4'))) {
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=12', '-i', join(FILES, 'audio-camera.wav'), '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(FILES, 'audio-camera.mp4')]);
  }
});
after(() => browser.close());

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
/** The pitch between two times: how often the wave goes up through zero. */
function hertz(data, from, to, rate = 8000) {
  let [count, first, last] = [0, 0, 0];
  for (let i = Math.round(from * rate) + 1; i < to * rate; i++) {
    if (data[i - 1] < 0 && data[i] >= 0) { const at = i - data[i] / (data[i] - data[i - 1]); if (count++) last = at; else first = at; }
  }
  return ((count - 1) * rate) / (last - first);
}
/** How loud one tone is. */
function level(data, hz, from, to, rate) {
  let [re, im] = [0, 0];
  const [a, b] = [Math.round(from * rate), Math.round(to * rate)];
  for (let i = a; i < b; i++) { re += data[i] * Math.cos((2 * Math.PI * hz * i) / rate); im += data[i] * Math.sin((2 * Math.PI * hz * i) / rate); }
  return (2 * Math.hypot(re, im)) / (b - a);
}
/** The middle of both sides. The normal way of ffmpeg makes the same sound on both sides 3 dB louder. */
function samples(path, rate = 8000) {
  const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-af', 'aformat=channel_layouts=stereo,pan=mono|c0=0.5*c0+0.5*c1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
}
const db = (v) => 20 * Math.log10(Math.max(v, 1e-9));
const part = (data, rate, from, to) => rms(data, Math.round(from * rate), Math.round(to * rate));
const ffloud = (path) => Number(/I:\s+(-?[\d.]+) LUFS/.exec(spawnSync('ffmpeg', ['-i', path, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary')[1])[1]);

const section = async (app, name) => {
  await app.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); // the panel of the clip that was just selected
  const closed = app.page.getByRole('button', { name: `Open ${name}`, exact: true });
  if (await closed.count()) await closed.click();
};
const choose = (app, id = 0) => app.ed((e, n) => { const i = typeof n === 'string' ? n : e.project.items[n].id; e.setSelected(i); }, id);
/** Saves the sound of the selected clip with the button of the panel. */
async function save(app, kind = 'wav') {
  await section(app, 'Save sound');
  await app.page.getByRole('combobox', { name: 'Kind of sound file' }).selectOption(kind);
  const file = await saved(app, () => app.page.getByRole('button', { name: 'Save sound', exact: true }).click());
  await app.page.waitForFunction(() => !window.editor.working);
  return file;
}
const edit = (app, patch) => app.ed((e, p) => e.edit(p), patch);

describe('audio', { concurrency: 2 }, () => {

test('the sound of a clip can be saved as MP3, WAV and M4A', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  await app.view('Audio');
  await choose(app);
  await section(app, 'Save sound');
  for (const [kind, codec] of [['mp3', 'mp3'], ['wav', 'pcm_s16le'], ['m4a', 'aac']]) {
    if (kind === 'm4a' && !(await app.page.locator('option[value=m4a]').count())) continue; // this computer cannot write it
    const path = await save(app, kind);
    const got = probe(path);
    assert.equal(got.audio.codec_name, codec);
    assert.equal(got.video, undefined);
    near(got.seconds, 6, 0.1, kind);
    near(hertz(samples(path), 1, 5), 440, 1, kind);
  }
  await app.shot('audio-save');
  // The sound on its own layer: the video stays silent when both are set to a loudness, and the same sound is saved once.
  await app.ed((e) => e.detach());
  await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
  await app.page.getByRole('button', { name: 'Set', exact: true }).click();
  await app.page.waitForFunction(() => !window.editor.working && window.editor.project.items.some((i) => i.type === 'audio' && i.volume !== 1), null, { timeout: 60000 });
  assert.equal(await app.ed((e) => e.project.items.find((i) => i.type === 'video').volume), 0);
  await section(app, 'Save sound');
  await app.page.getByRole('button', { name: 'Save sound', exact: true }).waitFor();
  await app.ed((e) => { e.undo(); e.undo(); });
  // Two clips give two files, nothing selected gives the whole project.
  await app.load(['pauses.wav'], false);
  await app.ed((e) => e.addMedia(e.library.find((m) => m.name === 'pauses.wav').id, 7));
  await app.page.waitForFunction(() => window.editor.project.items.length === 2);
  await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
  const files = [];
  app.page.on('download', (d) => files.push(d.suggestedFilename()));
  await section(app, 'Save sound');
  await app.page.getByRole('button', { name: 'Save 2 sounds' }).click();
  for (let i = 0; files.length < 2 && i < 300; i++) await app.page.waitForTimeout(200);
  await app.page.waitForFunction(() => !window.editor.working, null, { timeout: 60000 });
  assert.deepEqual(files.map((f) => f.replace(/\.\w+$/, '')).sort(), ['pauses', 'scenes']);
  await app.ed((e) => e.setSelected(null));
  near(probe(await save(app, 'wav')).seconds, 13, 0.05, 'whole project');
  await app.shot('audio-whole');
  await app.healthy();
});

test('match by sound puts a recording in step with its video', async () => {
  const app = await openApp(browser, { files: ['audio-camera.mp4'] });
  await app.view('Audio');
  await app.load(['audio-mic.wav', 'audio-tone.wav'], false);
  await app.ed((e) => { e.addMedia(e.library.find((m) => m.name === 'audio-mic.wav').id, 5); });
  await app.page.waitForFunction(() => window.editor.project.items.length === 2);
  // The microphone was on before the camera, so its first part does not fit in front of the video, which is at 3 s.
  await app.ed((e) => { const v = e.project.items.find((i) => i.type === 'video'); e.change((p) => ({ ...p, items: p.items.map((i) => (i.id === v.id ? { ...i, at: 3 } : i)) })); });
  await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
  await app.shot('audio-two');
  await app.page.getByRole('button', { name: 'Match by sound' }).click();
  await app.page.waitForFunction(() => window.editor.project.items.find((i) => i.type === 'audio').at !== 5, null, { timeout: 60000 });
  // The AAC file of the camera may start a little later by itself, which players show, so a millisecond is not asked for.
  near(await app.ed((e) => e.project.items.find((i) => i.type === 'audio').at), 3 - LATE, 0.01, 'place of the recording');
  // Before 0 there is no place: the start is trimmed away.
  await app.ed((e) => { e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, at: i.type === 'video' ? 0 : 5 })) })); });
  await app.page.getByRole('button', { name: 'Match by sound' }).click();
  await app.page.waitForFunction(() => window.editor.project.items.find((i) => i.type === 'audio').at < 1e-6, null, { timeout: 60000 });
  near(await app.ed((e) => e.project.items.find((i) => i.type === 'audio').start), LATE, 0.01, 'start of the recording');
  await app.ed((e) => e.undo());
  assert.equal(await app.ed((e) => e.project.items.find((i) => i.type === 'audio').at), 5, 'one undo step');
  // Another sound: it says so, and moves nothing.
  await app.ed((e) => e.setSelected(e.project.items.find((i) => i.type === 'audio').id));
  await app.ed((e) => e.remove(false));
  await app.ed((e) => e.addMedia(e.library.find((m) => m.name === 'audio-tone.wav').id, 2));
  await app.page.waitForFunction(() => window.editor.project.items.length === 2);
  await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
  await app.page.getByRole('button', { name: 'Match by sound' }).click();
  await app.page.getByText('No match was found').first().waitFor({ timeout: 60000 });
  assert.equal(await app.ed((e) => e.project.items.find((i) => i.type === 'audio').at), 2);
  await app.healthy();
});

test('move by milliseconds', async () => {
  const app = await openApp(browser, { files: ['audio-tone.wav'] });
  await app.view('Audio');
  await app.ed((e) => { e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, at: 2 })) })); e.setSelected(e.project.items[0].id); });
  const field = app.page.getByLabel('Move by', { exact: true });
  await field.fill('-40');
  await field.press('Enter');
  near(await app.ed((e) => e.project.items[0].at), 1.96, 1e-6, 'place');
  await app.healthy();
});

test('pitch: other tone, same length, no clicks between the pieces of an export', async () => {
  const app = await openApp(browser, { files: ['audio-tone.wav'] });
  await app.view('Audio');
  await choose(app);
  const plain = part(samples(await save(app), 48000), 48000, 1, 11);
  for (const [pitch, hz] of [[5, 440 * 2 ** (5 / 12)], [-12, 220], [12, 880]]) {
    await edit(app, { pitch });
    const path = await save(app);
    const data = samples(path, 48000);
    near(probe(path).seconds, 12, 0.02, 'length');
    near(hertz(data, 1, 11, 48000), hz, hz * 0.004, `pitch ${pitch}`);
    near(db(part(data, 48000, 1, 11)), db(plain), 0.6, 'loudness');
    // Around 10 s, where two pieces meet, nothing else than the tone may be heard.
    const pure = db(level(data, hz, 9.9, 10.1, 48000) / Math.SQRT2 / part(data, 48000, 9.9, 10.1));
    assert.ok(pure > -0.4, `pitch ${pitch}: only ${pure} dB of it is the tone`);
  }
  // Playback uses the same worklet: the loudest frequency of the meter is the new tone.
  await edit(app, { pitch: 12 });
  await app.ed((e) => e.engine.play());
  await app.page.waitForFunction(() => {
    const got = window.editor.engine.meter.frequencies();
    if (!got || window.editor.engine.time < 1) return false;
    const best = got.values.indexOf(Math.max(...got.values));
    return Math.abs((best / got.values.length) * got.top - 880) < 15;
  }, null, { timeout: 20000 });
  await app.ed((e) => e.engine.pause());
  await app.healthy();
});

test('crossfade keeps the loudness, and a sound repeats until the end', async () => {
  const app = await openApp(browser, { files: ['audio-tone.wav'] });
  await app.view('Audio');
  await choose(app);
  // Two parts of the same file that touch at 4 s.
  const ids = await app.ed((e) => {
    e.change((p) => { const [a] = p.items; return { ...p, items: [{ ...a, start: 0, end: 4 }, { ...a, id: 'second', at: 4, start: 6.0004, end: 10 }] }; });
    return [e.project.items[0].id, 'second'];
  });
  await app.ed((e, all) => e.select(all), ids);
  await app.page.getByRole('button', { name: 'Crossfade' }).click();
  const [a, b] = await app.ed((e) => e.project.items.map((i) => ({ track: i.track, at: i.at, end: i.at + i.end - i.start, fadeIn: i.fadeIn, fadeOut: i.fadeOut })));
  near(a.end - b.at, 1, 1e-6, 'overlap');
  near(a.fadeOut, 1, 1e-6, 'fade out'); near(b.fadeIn, 1, 1e-6, 'fade in');
  assert.notEqual(a.track, b.track);
  await app.shot('audio-crossfade');
  await app.ed((e) => e.undo());
  assert.equal(await app.ed((e) => e.project.items[1].at), 4, 'one undo step');
  // Repeat a short sound under a longer one.
  await app.load(['audio-blip.wav'], false);
  await app.ed((e) => e.addMedia(e.library.find((m) => m.name === 'audio-blip.wav').id, 0));
  await app.page.waitForFunction(() => window.editor.project.items.length === 3);
  await app.ed((e) => e.setSelected(e.project.items.find((i) => i.name.startsWith('audio-blip')).id));
  await section(app, 'Repeat');
  await app.shot('audio-repeat');
  await app.page.getByRole('button', { name: 'Repeat until the end' }).click();
  const blips = await app.ed((e) => e.project.items.filter((i) => i.name.startsWith('audio-blip')).map((i) => i.at));
  assert.equal(blips.length, 8);
  await app.healthy();
});

test('pauses are found, shown and cut out', async () => {
  const app = await openApp(browser, { files: ['pauses.wav'] });
  await app.view('Audio');
  await choose(app);
  await section(app, 'Cut out silence');
  await app.page.getByText('3 pauses: the clip gets 2.7 s shorter.').waitFor({ timeout: 20000 });
  await app.page.getByRole('button', { name: 'Cut out pauses' }).scrollIntoViewIfNeeded();
  await app.shot('audio-silence');
  await app.page.getByRole('button', { name: 'Cut out pauses' }).click();
  await app.page.waitForFunction(() => window.editor.project.items.length === 3);
  await app.shot('audio-silence-done');
  await app.ed((e) => e.setSelected(null));
  const path = await save(app);
  const data = samples(path);
  near(probe(path).seconds, 3.3, 0.06, 'length');
  // No tenth of a second is silent for long any more.
  let quiet = 0;
  for (let t = 0; t < 3.2; t += 0.02) if (part(data, 8000, t, t + 0.02) < 0.01) quiet += 0.02;
  assert.ok(quiet < 0.35, `${quiet} s are still silent`);
  await app.ed((e) => e.undo());
  assert.equal(await app.ed((e) => e.project.items.length), 1, 'one undo step');
  await app.healthy();
});

test('loudness: the meter agrees with ffmpeg, and "Set" reaches the target', async () => {
  const app = await openApp(browser, { files: ['audio-mic.wav'] });
  await app.view('Audio');
  await choose(app);
  for (const target of ['-23', '-16']) {
    await app.page.getByRole('combobox', { name: 'Loudness in LUFS' }).selectOption(target);
    const before = await app.ed((e) => e.item.volume);
    await app.page.getByRole('button', { name: 'Set', exact: true }).click();
    await app.page.waitForFunction((v) => !window.editor.working && window.editor.item.volume !== v, before, { timeout: 60000 }); // the job may be over at once
    near(ffloud(await save(app)), Number(target), 0.5, `LUFS ${target}`);
  }
  await app.shot('audio-clip');
  // The whole mix: the volume of everything changes, the clip does not.
  const volume = await app.ed((e) => e.project.items[0].volume);
  await app.ed((e) => e.setSelected(null));
  await app.page.getByRole('combobox', { name: 'Loudness in LUFS' }).selectOption('-23');
  await app.page.getByRole('button', { name: 'Set', exact: true }).click();
  await app.page.waitForFunction(() => window.editor.project.volume !== undefined, null, { timeout: 60000 });
  assert.equal(await app.ed((e) => e.project.items[0].volume), volume);
  const path = await save(app);
  near(ffloud(path), -23, 0.5, 'mix');
  // The live meter hears the same while playing.
  await app.ed((e) => { e.engine.seek(0); e.engine.play(); });
  // On a busy computer the sound can start later than the picture.
  await app.page.waitForFunction(() => window.editor.engine.time > 6 && window.editor.engine.meter.integrated > -70, null, { timeout: 40000 });
  const live = await app.ed((e) => { e.engine.pause(); return { whole: e.engine.meter.integrated, peak: e.engine.meter.peak, clipped: e.engine.meter.clipped }; });
  near(live.whole, -23, 2.5, 'live');
  assert.ok(live.peak > 0.01 && !live.clipped);
  await app.healthy();
});

test('hum, wind and sharp S are taken away, the rest stays', async () => {
  const app = await openApp(browser, { files: ['audio-hum.wav'] });
  await app.view('Audio');
  await choose(app);
  const measure = async () => { const d = samples(await save(app), 48000); return { hum: db(level(d, 50, 1, 3, 48000)), third: db(level(d, 150, 1, 3, 48000)), voice: db(level(d, 1000, 1, 3, 48000)) }; };
  const plain = await measure();
  await edit(app, { fx: { hum: 100 } });
  const clean = await measure();
  assert.ok(clean.hum < plain.hum - 25 && clean.third < plain.third - 25, JSON.stringify([plain, clean]));
  near(clean.voice, plain.voice, 0.3, 'voice');
  await edit(app, { fx: { hum: 100, humHz: 60 } });
  near((await measure()).hum, plain.hum, 3, 'the filter for 60 Hz leaves 50 Hz');
  await edit(app, { fx: { wind: 100 } });
  const calm = await measure();
  assert.ok(calm.hum < plain.hum - 35, JSON.stringify(calm));
  near(calm.voice, plain.voice, 0.3, 'voice');
  await app.shot('audio-clean');

  const other = await openApp(browser, { files: ['audio-sharp.wav'] });
  await other.view('Audio');
  await choose(other);
  const halves = async () => { const d = samples(await save(other), 48000); return [db(part(d, 48000, 1.1, 1.45)), db(part(d, 48000, 1.6, 1.95))]; };
  const [low, sharp] = await halves();
  await edit(other, { fx: { hiss: 80 } });
  const [lowNow, sharpNow] = await halves();
  near(lowNow, low, 0.3, 'low tones stay');
  assert.ok(sharpNow < sharp - 5, `sharp ${sharp} to ${sharpNow}`);
  await app.healthy();
});

test('compressor, limiter and distortion', async () => {
  const app = await openApp(browser, { files: ['audio-loud.wav'] });
  await app.view('Audio');
  await choose(app);
  const measure = async () => { const d = samples(await save(app), 48000); return { loud: db(part(d, 48000, 2.4, 2.9)), quiet: db(part(d, 48000, 3.5, 3.9)), peak: d.reduce((m, v) => Math.max(m, Math.abs(v)), 0), over: db(level(d, 900, 2.4, 2.9, 48000)) }; };
  const plain = await measure();
  near(plain.loud - plain.quiet, 20, 0.5, 'difference');
  const range = {};
  for (const pressKind of ['music', 'voice', 'strong']) {
    await edit(app, { fx: { press: 100, pressKind } });
    const m = await measure();
    range[pressKind] = m.loud - m.quiet;
  }
  assert.ok(range.music < 17 && range.voice < range.music && range.strong < range.voice, JSON.stringify(range));
  await edit(app, { fx: { limit: 100 } });
  const full = await measure();
  assert.ok(full.quiet > plain.quiet + 12, 'the quiet part is louder');
  assert.ok(full.peak <= 10 ** (-1 / 20) + 0.01 && full.peak > 0.8, `peak ${full.peak}`);
  await edit(app, { fx: { dirt: 80 } });
  const dirty = await measure();
  assert.ok(dirty.over > plain.over + 30, 'new tones above the first one');
  near(dirty.loud, plain.loud, 4, 'about as loud as before');
  await section(app, 'Even volume');
  await section(app, 'Sound effects');
  await app.shot('audio-effects');
  // Playback with everything on. An effect that breaks the chain would make it silent.
  await edit(app, { denoise: 20, pitch: 3, eq: { low: 3, mid: 0, high: 0 }, fx: { hum: 50, wind: 50, hiss: 50, press: 50, limit: 50, dirt: 20, chorus: 50, echo: 50, reverb: 50 } });
  await app.page.locator('.sect').last().scrollIntoViewIfNeeded();
  await app.shot('audio-effects-on');
  await app.ed((e) => e.engine.play());
  await app.page.waitForFunction(() => window.editor.engine.time > 1 && window.editor.engine.peak() > 0.1 && window.editor.engine.meter.short > -40, null, { timeout: 20000 });
  await app.ed((e) => e.engine.pause());
  await app.healthy();
});

test('echo, reverb and chorus: tails go on after the clip and across the pieces of an export', async () => {
  const app = await openApp(browser, { files: ['audio-blip.wav', 'audio-tone.wav'] });
  await app.view('Audio');
  const id = await app.ed((e) => e.project.items.find((i) => i.name.startsWith('audio-blip')).id);
  // The blip ends at 9.95 s, so its echoes lie in the second piece of ten seconds.
  await app.ed((e, own) => { e.change((p) => ({ ...p, items: p.items.map((i) => (i.id === own ? { ...i, at: 9.45, end: 0.5 } : { ...i, at: 14, end: 1 })) })); e.setSelected(own); }, id);
  await edit(app, { fx: { echo: 100, gap: 0.4 } });
  await app.ed((e) => e.setSelected(null));
  const echo = samples(await save(app), 48000);
  const heard = (d, a, b) => db(part(d, 48000, a, b));
  const own = heard(echo, 9.5, 9.8);
  near(heard(echo, 10.0, 10.3) - own, db(0.8), 0.5, 'first echo');
  near(heard(echo, 10.4, 10.7) - own, db(0.8 * 0.4), 0.7, 'second echo');
  assert.ok(heard(echo, 13.5, 13.9) < -65, 'it ends');
  await app.ed((e, i) => { e.setSelected(i); }, id);
  await edit(app, { fx: { reverb: 100 } });
  await app.ed((e) => e.setSelected(null));
  const room = samples(await save(app), 48000);
  const tail = [9.96, 10.2, 10.6, 11.2].map((t) => heard(room, t, t + 0.05));
  assert.ok(tail[0] > -50 && tail.every((v, i) => !i || v < tail[i - 1] - 1), `falls evenly: ${tail}`);
  assert.ok(heard(room, 12.5, 13.5) < -80, 'it ends');
  // While playing it is heard after the end of the clip as well.
  await app.ed((e) => { e.engine.seek(9); e.engine.play(); });
  await app.page.waitForFunction(() => window.editor.engine.time > 10.1 && window.editor.engine.time < 10.8 && window.editor.engine.peak() > 0.01, null, { timeout: 20000, polling: 20 });
  await app.ed((e) => e.engine.pause());
  // A saved clip has its tail too.
  await app.ed((e, i) => { e.setSelected(i); }, id);
  const alone = await save(app);
  near(probe(alone).seconds, 0.5 + 1.8, 0.05, 'clip with its reverb');
  // Chorus: the volume goes up and down, and it is the same at the seam as if the wave had never stopped.
  const long = await app.ed((e) => { const i = e.project.items.find((x) => x.name.startsWith('audio-tone')); e.change((p) => ({ ...p, items: p.items.map((x) => (x.id === i.id ? { ...x, at: 0, end: 12, fx: { chorus: 100 } } : { ...x, at: 20 })) })); e.setSelected(i.id); return i.id; });
  assert.ok(long);
  const wide = samples(await save(app), 48000);
  const jumps = []; // the second difference is large where the wave breaks
  for (let i = Math.round(9.9 * 48000); i < 10.1 * 48000; i++) jumps.push(Math.abs(wide[i + 1] - 2 * wide[i] + wide[i - 1]));
  assert.ok(Math.max(...jumps) < 0.004, `a click of ${Math.max(...jumps)}`);
  await app.healthy();
});

test('volume line and fade grips on the timeline', async () => {
  const app = await openApp(browser, { files: ['audio-tone.wav'] });
  await choose(app);
  assert.equal(await app.page.locator('.volline').count(), 0, 'only on the Audio screen');
  await app.view('Audio');
  await app.ed((e) => { e.setSelected(null); e.setZoom(50); });
  const clip = app.page.locator('.clip').first();
  const box = await clip.boundingBox();
  const { mouse } = app.page;
  const at = (x, v) => [box.x + box.width * x, box.y + box.height * (0.1 + (1 - v / 2) * 0.8)];
  const item = () => app.ed((e) => { const i = e.project.items[0]; return { volume: i.volume, stops: i.auto?.volume?.map((s) => [s.at, s.value]) ?? [], fadeIn: i.fadeIn, fadeOut: i.fadeOut, at: i.at }; });
  const drag = async (from, to) => { await mouse.move(...from); await mouse.down(); await mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2); await mouse.move(...to); await mouse.up(); };
  await app.page.keyboard.down('Control');
  await mouse.click(...at(0.5, 1));
  await mouse.click(...at(0.5, 1));
  await app.page.keyboard.up('Control');
  assert.equal(await app.ed((e) => e.selection.length), 0, 'with Ctrl the line does not get in the way of selecting');
  await drag(at(0.5, 1), at(0.5, 1.5));
  near((await item()).volume, 1.5, 0.05, 'volume by the line');
  assert.equal((await item()).at, 0, 'the clip did not move');
  await app.ed((e) => e.undo());
  await app.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); // the line is back in the middle
  await mouse.dblclick(...at(0.25, 1));
  await app.page.keyboard.down('Alt');
  await mouse.click(...at(0.75, 1));
  await app.page.keyboard.up('Alt');
  let now = await item();
  assert.equal(now.stops.length, 2);
  near(now.stops[0][0], 3, 0.1, 'first keyframe'); near(now.stops[1][0], 9, 0.1, 'second keyframe');
  await app.page.waitForTimeout(500);
  await drag(at(0.75, 1), at(0.6, 0.2));
  now = await item();
  near(now.stops[1][0], 7.2, 0.15, 'moved sideways'); near(now.stops[1][1], 0.2, 0.06, 'moved down');
  // The grips of the fades.
  const grips = await app.page.locator('.volline__grip').evaluateAll((all) => all.map((g) => { const r = g.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
  await drag(grips[0], [grips[0][0] + box.width / 12, grips[0][1]]);
  await drag(grips[1], [grips[1][0] - box.width / 6, grips[1][1]]);
  now = await item();
  near(now.fadeIn, 1, 0.1, 'fade in'); near(now.fadeOut, 2, 0.1, 'fade out');
  await app.shot('audio-line');
  // It is what is heard.
  const data = samples(await save(app));
  assert.ok(part(data, 8000, 7.1, 7.4) < part(data, 8000, 2.5, 3) * 0.3, 'quiet at the second keyframe');
  await app.page.locator('.volline__point').nth(1).click({ button: 'right' });
  await app.page.locator('.volline__point').first().dblclick();
  assert.deepEqual((await item()).stops, []);
  await app.healthy();
});

test('phone: the sound panel fits', async () => {
  const app = await openApp(browser, { size: PHONE, files: ['audio-tone.wav'] });
  await choose(app);
  await app.page.locator('.mb__tool', { hasText: 'Sound' }).click();
  await app.shot('audio-phone');
  await section(app, 'Even volume');
  await app.page.getByRole('slider', { name: 'Limiter' }).scrollIntoViewIfNeeded();
  await app.shot('audio-phone-voice');
  near(probe(await save(app, 'mp3')).seconds, 12, 0.1, 'saved on the phone layout');
  await app.healthy();
});

test('meters move while playing, and the light stays on until it is clicked', async () => {
  const app = await openApp(browser, { files: ['audio-tone.wav'] });
  await app.view('Audio');
  await app.shot('audio-mixer');
  await app.ed((e) => { e.change((p) => ({ ...p, volume: 2, items: p.items.map((i) => ({ ...i, volume: 2, eq: { low: 0, mid: 12, high: 0 } })) })); });
  await app.ed((e) => e.engine.play());
  await app.page.locator('.loud__light[aria-pressed=true]').waitFor({ timeout: 20000 });
  await app.page.waitForFunction(() => Number(document.querySelector('[data-loud=whole]').textContent.replace('−', '-')) > -8, null, { timeout: 20000 });
  await app.page.locator('.dockarea').getByText('Meters', { exact: true }).first().click();
  await app.page.waitForTimeout(600);
  const drawn = await app.page.locator('.soundmeters canvas').evaluateAll((all) => all.map((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) n++; return n; }));
  assert.ok(drawn.every((n) => n > 50), `drawn: ${drawn}`);
  await app.shot('audio-meters');
  await app.page.waitForFunction(() => document.querySelector('.soundmeters__same i').style.left === '100%');
  await app.ed((e) => e.engine.pause());
  await app.page.locator('.dockarea').getByText('Mixer', { exact: true }).first().click();
  await app.shot('audio-mixer-loud');
  await app.page.locator('.loud__light[aria-pressed=true]').click();
  await app.page.locator('.loud__light[aria-pressed=false]').waitFor();
  await app.healthy();
});
});
