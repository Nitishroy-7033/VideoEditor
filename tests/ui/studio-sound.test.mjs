// The basic side of the sound panel: things that listen first and then work by themselves.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE, probe, samples as raw, saved } from './app.mjs';
import { db, level, near, part, RATE, samples, save, section, tone, wav } from './sound.mjs';

const seeded = (seed) => () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * 2 - 1; };
/** Words of tones with pauses between them. */
function words(seconds, seed = 11) {
  const random = seeded(seed);
  const all = [];
  for (let t = 0.3; t < seconds; t += 0.35 + Math.abs(random()) * 0.6) all.push({ t, length: 0.15 + Math.abs(random()) * 0.2, level: 0.05 + Math.abs(random()) * 0.12, hz: 180 + Math.abs(random()) * 300 });
  return (t) => { const w = all.findLast((x) => x.t <= t); return w && t < w.t + w.length ? w.level * [1, 2, 3, 5, 8].reduce((sum, n) => sum + Math.sin(2 * Math.PI * w.hz * n * t) / n, 0) : 0; };
}
const select = (app) => app.ed((e) => e.setSelected(e.project.items[0].id));
const card = (app, name) => app.page.getByRole('button', { name, exact: true });
const rested = (app) => app.page.waitForFunction(() => !window.editor.working, null, { timeout: 60000 });
const lufs = (path) => Number(/I:\s+(-?[\d.]+) LUFS/.exec(spawnSync('ffmpeg', ['-i', path, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary')[1])[1]);

let browser;
before(async () => {
  browser = await launch();
  const [voice, noise] = [words(12), seeded(5)];
  wav('studio-noisy.wav', 12, (t) => 0.4 * voice(t) + 0.004 * noise() + 0.01 * (tone(50, 1)(t) + tone(150, 0.7)(t)));
  wav('studio-tone.wav', 6, tone(440, 0.25), tone(880, 0.25));
  const same = words(12, 3);
  wav('studio-mic.wav', 12, same);
  // Half of it is something else, so nobody can be sure.
  const other = words(12, 77);
  wav('studio-doubt.wav', 12, (t) => (t % 4 < 1.6 ? same(t) : other(t)));
  if (!existsSync(join(FILES, 'studio-camera.mp4'))) {
    wav('studio-camera.wav', 9, (t) => 0.3 * same(t + 1.5));
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=9', '-i', join(FILES, 'studio-camera.wav'), '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(FILES, 'studio-camera.mp4')]);
  }
});
after(() => browser.close());

describe('basic sound', { concurrency: 2 }, () => {

test('the panel starts basic, and switching keeps the values and the choice', async () => {
  const app = await openApp(browser, { files: ['studio-tone.wav'] });
  await app.view('Audio');
  await select(app);
  await card(app, 'Enhance voice').waitFor();
  assert.equal(await app.page.getByRole('button', { name: 'Open Equalizer' }).count(), 0);
  await app.shot('studio-basic');
  await app.ed((e) => e.edit({ volume: 0.5, eq: { low: 6, mid: 0, high: 0 } }));
  await app.page.getByRole('radio', { name: 'Sound controls: Advanced' }).click();
  await app.page.getByRole('button', { name: 'Open Equalizer' }).waitFor();
  assert.deepEqual(await app.ed((e) => [e.item.volume, e.item.eq.low]), [0.5, 6]);
  await app.page.reload();
  await app.page.waitForFunction(() => window.editor?.loaded);
  assert.equal(await app.ed((e) => e.settings.soundMode), 'advanced');
  await app.healthy();
});

test('enhance voice: less noise and hum, the right loudness, before and after, and back', async () => {
  const app = await openApp(browser, { files: ['studio-noisy.wav'] });
  await app.view('Audio');
  await select(app);
  const plain = await save(app);
  await card(app, 'Enhance voice').click();
  await app.page.waitForFunction(() => window.editor.item.enhanced, null, { timeout: 60000 });
  await rested(app);
  await app.shot('studio-enhanced');
  const better = await save(app);
  near(lufs(better), -16, 1, 'loudness');
  const [a, b] = [samples(plain, RATE), samples(better, RATE)];
  // The hum against the whole sound, so the new loudness does not count.
  const hum = (d) => db(level(d, 50, 1, 11, RATE)) - db(part(d, RATE, 1, 11));
  assert.ok(hum(b) < hum(a) - 15, `hum ${hum(a)} to ${hum(b)}`);
  assert.ok(b.reduce((m, v) => Math.max(m, Math.abs(v)), 0) < 0.99, 'nothing is cut off');
  // Before: playback has the sound of the file. An export does not care.
  const heard = async () => {
    await app.ed((e) => { e.engine.seek(1); e.engine.play(); });
    await app.page.waitForFunction(() => window.editor.engine.time > 5, null, { timeout: 30000 });
    return app.ed((e) => { e.engine.pause(); return e.engine.meter.integrated; });
  };
  const after_ = await heard();
  await app.page.getByRole('radio', { name: 'Listen to: Before' }).click();
  const before_ = await heard();
  assert.ok(after_ > before_ + 6, `after ${after_}, before ${before_}`);
  near(lufs(await save(app)), lufs(better), 0.3, 'an export with "Before" chosen');
  // Another strength starts from the file again. Then off, and undo brings it back in one step.
  const { denoise } = await app.ed((e) => e.item);
  await app.page.getByRole('radio', { name: 'Strength: Strong' }).click();
  await app.page.waitForFunction(() => window.editor.item.enhanced.how === 'strong', null, { timeout: 60000 });
  await rested(app);
  assert.ok((await app.ed((e) => e.item.denoise)) > denoise);
  await card(app, 'Enhance voice').click();
  const off = await app.ed((e) => ({ volume: e.item.volume, denoise: e.item.denoise, fx: e.item.fx, on: !!e.item.enhanced }));
  assert.deepEqual(off, { volume: 1, denoise: undefined, fx: undefined, on: false });
  await app.ed((e) => e.undo());
  assert.equal(await app.ed((e) => e.item.enhanced.how), 'strong');
  // It is still there after the app was closed.
  await app.ed((e) => e.save());
  await app.page.reload();
  await app.page.waitForFunction(() => window.editor?.loaded);
  await app.continue();
  assert.equal(await app.ed((e) => e.project.items[0].enhanced.how), 'strong');
  await app.healthy();
});

test('enhance says no to a tone, and remove noise takes hum and noise away', async () => {
  const app = await openApp(browser, { files: ['studio-tone.wav', 'studio-noisy.wav'] });
  await app.view('Audio');
  await select(app);
  await card(app, 'Enhance voice').click();
  await app.page.getByText('does not sound like a voice').first().waitFor({ timeout: 60000 });
  assert.equal(await app.ed((e) => e.item.enhanced), undefined);
  await app.ed((e) => e.setSelected(e.project.items[1].id));
  await card(app, 'Remove noise').click();
  await app.page.waitForFunction(() => window.editor.item.denoise && window.editor.item.fx.hum, null, { timeout: 60000 });
  await rested(app);
  await card(app, 'Remove noise').click();
  assert.deepEqual(await app.ed((e) => [e.item.denoise, e.item.fx.hum]), [null, null].map(() => undefined));
  await app.healthy();
});

test('a spoken voice is known as one, with noise around it too', { skip: !existsSync(join(FILES, 'voice.wav')) && 'no spoken voice on this computer' }, async () => {
  if (!existsSync(join(FILES, 'studio-room.wav'))) spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', join(FILES, 'voice.wav'), '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.02:r=48000', '-filter_complex', '[0:a]aresample=48000,volume=0.3[v];[v][1:a]amix=duration=first:normalize=0', join(FILES, 'studio-room.wav')]);
  const found = [];
  for (const name of ['voice.wav', 'studio-room.wav']) {
    const app = await openApp(browser, { files: [name] });
    await app.view('Audio');
    await select(app);
    await card(app, 'Enhance voice').click();
    await app.page.getByText(/^Voice enhanced/).first().waitFor({ timeout: 60000 });
    found.push(await app.ed((e) => ({ denoise: e.item.denoise ?? 0, fx: e.item.fx, eq: e.item.eq, volume: e.item.volume })));
    near(lufs(await save(app)), -16, 1.5, name);
    await app.healthy();
  }
  console.log(JSON.stringify(found));
  assert.ok(found[1].denoise > found[0].denoise + 10, 'noise is only taken away where there is some');
  assert.ok(found.every((f) => !f.fx.hum), 'no hum is made up');
});

test('use this sound for the video: in step, muted and linked in one step', async () => {
  const app = await openApp(browser, { files: ['studio-camera.mp4'] });
  await app.view('Audio');
  await app.load(['studio-mic.wav'], false);
  await app.ed((e) => { e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, at: 4 })) })); e.addMedia(e.library.find((m) => m.name === 'studio-mic.wav').id, 7); });
  await app.page.waitForFunction(() => window.editor.project.items.length === 2);
  await select(app);
  await card(app, 'Sync recordings').click();
  assert.equal(await app.ed((e) => e.selection.length), 2);
  await app.page.getByRole('button', { name: 'Use this sound for the video' }).click();
  await app.page.waitForFunction(() => window.editor.project.items.find((i) => i.type === 'video').volume === 0, null, { timeout: 60000 });
  const [video, sound] = await app.ed((e) => ['video', 'audio'].map((t) => e.project.items.find((i) => i.type === t)));
  near(sound.at, 2.5, 0.03, 'place');
  assert.ok(video.link && video.link === sound.link);
  await app.page.getByText(/\d+% alike/).first().waitFor();
  await app.ed((e) => e.undo());
  assert.deepEqual(await app.ed((e) => e.project.items.map((i) => [i.volume, i.link ?? null])), [[1, null], [1, null]], 'one undo step');
  await app.healthy();
});

test('a doubtful match asks before anything moves', async () => {
  const app = await openApp(browser, { files: ['studio-mic.wav'] });
  await app.view('Audio');
  await app.load(['studio-doubt.wav'], false);
  await app.ed((e) => e.addMedia(e.library.find((m) => m.name === 'studio-doubt.wav').id, 5));
  await app.page.waitForFunction(() => window.editor.project.items.length === 2);
  const at = () => app.ed((e) => e.project.items.find((i) => i.name.startsWith('studio-doubt')).at);
  await app.ed((e) => e.select(e.project.items.map((i) => i.id)));
  const ask = app.page.getByRole('dialog', { name: 'Is this the right place?' });
  await app.page.getByRole('button', { name: 'Sync', exact: true }).click();
  await ask.waitFor({ timeout: 60000 });
  await app.shot('studio-doubt');
  await ask.getByRole('button', { name: 'Leave it' }).click();
  assert.equal(await at(), 5);
  await app.page.getByRole('button', { name: 'Sync', exact: true }).click();
  await ask.getByRole('button', { name: 'Move it' }).click({ timeout: 60000 });
  near(await at(), 0, 0.05, 'moved after the yes');
  await app.ed((e) => e.undo());
  assert.equal(await at(), 5);
  await app.healthy();
});

test('FLAC, 44.1 kHz, mono, and the sound as it is in the file', async () => {
  const app = await openApp(browser, { files: ['studio-tone.wav'] });
  await app.view('Audio');
  await select(app);
  const flac = await save(app, 'flac');
  assert.equal(probe(flac).audio.codec_name, 'flac');
  near(probe(flac).seconds, 6, 0.05, 'length');
  await app.page.getByRole('radio', { name: 'Samples for each second: 44.1 kHz' }).click();
  await app.page.getByRole('radio', { name: 'Channels: Mono' }).click();
  for (const kind of ['flac', 'wav', 'mp3']) {
    const path = await save(app, kind);
    const { audio, seconds } = probe(path);
    assert.deepEqual([Number(audio.sample_rate), audio.channels], [44100, 1], kind);
    near(seconds, 6, 0.1, kind);
    const d = raw(path, RATE); // ffmpeg makes a mono file 3 dB quieter when it is turned into stereo first
    near(db(level(d, 440, 1, 5, RATE)), db(0.125), 0.5, `${kind}: left`);
    near(db(level(d, 880, 1, 5, RATE)), db(0.125), 0.5, `${kind}: right`);
  }
  await app.shot('studio-save');
  // As it is: the same codec, also of a video, and only the used part.
  const film = await openApp(browser, { files: ['studio-camera.mp4'] });
  await film.view('Audio');
  await film.ed((e) => { e.change((p) => ({ ...p, items: p.items.map((i) => ({ ...i, start: 2, end: 7 })) })); e.setSelected(e.project.items[0].id); });
  await section(film, 'Save sound');
  await film.pick('Kind of sound file', 'copy');
  const path = await saved(film, () => film.page.getByRole('button', { name: 'Save sound', exact: true }).click());
  assert.equal(probe(path).audio.codec_name, 'aac');
  near(probe(path).seconds, 5, 0.1, 'the used part');
  assert.ok(part(samples(path), 8000, 0, 5) > 0.003, 'it can be decoded');
  // A clip that was changed does not sound like its file any more.
  await film.ed((e) => e.edit({ denoise: 30 }));
  assert.ok(!(await film.choices('Kind of sound file')).includes('copy'));
  await app.healthy();
  await film.healthy();
});

test('phone: the basic panel fits', async () => {
  const app = await openApp(browser, { size: PHONE, files: ['studio-tone.wav'] });
  await select(app);
  await app.page.locator('.mb__tool', { hasText: 'Audio' }).click();
  await card(app, 'Enhance voice').waitFor();
  await app.shot('studio-phone');
  await app.healthy();
});
});
