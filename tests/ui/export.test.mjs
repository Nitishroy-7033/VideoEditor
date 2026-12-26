import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import { launch, openApp, PHONE, pixel, probe, rms, samples, saved } from './app.mjs';

const browser = await launch();
after(() => browser.close());

const near = (a, b, by, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);
const ff = (...args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 1e9 });
/** Small and quick, unless the test wants something else. */
const choose = async (app, output = {}, rest = {}) => {
  await app.ed((e, [o, s]) => e.setSettings({ exportShort: 180, exportFps: 30, exportQuality: 'good', output: o, ...s }), [output, rest]);
  await app.page.waitForFunction((o) => JSON.stringify(window.editor.settings.output) === JSON.stringify(o), output);
};
/** The queue is the same object the app uses. */
const jobs = (app) => app.page.evaluate(async () => {
  const { queue } = await import('/src/engine/queue.ts');
  return { going: queue.going, jobs: queue.jobs.map(({ name, state, done, log, error }) => ({ name, state, done, log, error })), finished: queue.finished.map(({ name, log, warnings, seconds, size }) => ({ name, log, warnings, seconds, size })) };
});
const until = async (app, check, arg, timeout = 60000) => {
  await app.page.evaluate(async () => { window.exportQueue = (await import('/src/engine/queue.ts')).queue; });
  await app.page.waitForFunction(([body, a]) => new Function('q', 'a', `return (${body})(q, a)`)(window.exportQueue, a), [String(check), arg], { timeout, polling: 30 });
};
const now = (app) => saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click());
const lastLog = async (app) => (await jobs(app)).finished[0].log;

/** A film of two seconds, so an export is quick. */
async function film(options = {}) {
  const app = await openApp(browser, { files: ['scenes.mp4'], ...options });
  await app.ed((e) => { const i = e.project.items.find((x) => x.type === 'video'); e.change((p) => ({ ...p, items: p.items.map((x) => (x.id === i.id || x.link ? { ...x, end: 2 } : x)) })); });
  return app;
}

test('every kind of file has the codec, the size, the frames, the length and the sound that were chosen', async () => {
  const app = await film();
  await app.view('Export');
  const CASES = [
    [{ kind: 'mp4', codec: 'avc' }, 30, 'mp4', 'h264', 'aac', 48000, 2],
    [{ kind: 'mov', codec: 'avc', sound: 'pcm-s16', rate: 44100, mono: true }, 24, 'mov', 'h264', 'pcm_s16le', 44100, 1],
    [{ kind: 'mkv', codec: 'vp9', sound: 'opus', soundBits: 96 }, 50, 'matroska', 'vp9', 'opus', 48000, 2],
    [{ kind: 'webm', codec: 'av1' }, 30, 'webm', 'av1', 'opus', 48000, 2],
    [{ kind: 'webm', codec: 'vp9', mono: true }, 12, 'webm', 'vp9', 'opus', 48000, 1],
    [{ kind: 'mp4', codec: 'avc', rate: 44100, mono: true, constant: true, bits: 2, encoder: 'processor' }, 30, 'mp4', 'h264', 'aac', 44100, 1],
  ];
  // H.265 needs a graphics card that can write it.
  if (await app.page.evaluate(async () => (await (await import('/src/engine/exporter.ts')).whatWorks('16:9', (await import('/src/model/output.ts')).NORMAL)).codecs.includes('hevc'))) CASES.push([{ kind: 'mov', codec: 'hevc' }, 30, 'mov', 'hevc', 'aac', 48000, 2]);
  for (const [output, fps, format, video, audio, rate, channels] of CASES) {
    await choose(app, output, { exportFps: fps });
    const file = await now(app);
    const got = probe(file);
    const what = `${output.kind} ${output.codec}`;
    assert.ok(file.endsWith(`.${output.kind}`), file);
    assert.ok(got.format.format_name.includes(format), `${what}: ${got.format.format_name}`);
    assert.equal(got.video.codec_name, video, what);
    assert.deepEqual([got.video.width, got.video.height], [320, 180], what);
    const [a, b] = got.video.avg_frame_rate.split('/').map(Number);
    near(a / b, fps, 0.6, what);
    near(got.seconds, 2, 0.1, what);
    assert.deepEqual([got.audio.codec_name, Number(got.audio.sample_rate), got.audio.channels], [audio, rate, channels], what);
    const s = samples(file);
    // The tone of the film. ffmpeg makes both channels together 3 dB louder.
    near(rms(s, 4000, 12000), channels === 2 ? 0.125 : 0.0884, 0.012, `${what}: loudness`);
    const p = pixel(file, 1, 0.1, 0.2);
    assert.ok(Math.max(...p) > 60, `${what}: there is a picture, ${p}`);
    const log = await lastLog(app);
    assert.match(log, /Video codec: .+\n/);
    assert.match(log, /Sound codec: .+ Hz/);
    assert.doesNotMatch(log, /Warning/, what);
  }
  await app.healthy();
});

test('own size, own bits and key frames', async () => {
  const app = await film();
  await app.view('Export');
  await choose(app);
  await app.page.getByLabel('Size', { exact: true }).selectOption('own');
  await app.page.getByLabel('Width', { exact: true }).fill('426');
  await app.page.getByLabel('Width', { exact: true }).press('Enter');
  await app.page.waitForFunction(() => window.editor.settings.exportShort === 240);
  await app.ed((e) => e.setSettings({ output: { bits: 1, constant: true, keySeconds: 0.5 } }));
  await app.page.waitForFunction(() => window.editor.settings.output.bits === 1);
  const file = await now(app);
  const got = probe(file);
  assert.equal(got.video.height, 240);
  near(got.video.width, 426, 2);
  near(Number(got.video.bit_rate), 1e6, 4e5, 'bits');
  const keys = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split(/\s+/).map(parseFloat);
  assert.deepEqual(keys.map((k) => Math.round(k * 10) / 10), [0, 0.5, 1, 1.5]);
  await app.healthy();
});

test('a range is set with I and O, dragged on the ruler, and its file starts at 0', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  await app.view('Export');
  await choose(app);
  await app.seek(2.5);
  await app.page.keyboard.press('i');
  await app.seek(4);
  await app.page.keyboard.press('o');
  await app.page.waitForFunction(() => window.editor.project.range?.to === 4);
  assert.deepEqual(await app.ed((e) => [e.project.range, e.exportWhat]), [{ from: 2.5, to: 4 }, 'range']);
  await app.shot('export-range');
  const file = await now(app);
  const got = probe(file);
  near(got.seconds, 1.5, 0.1);
  near(Number(got.format.start_time), 0, 0.05);
  // The cut of the film is at 3 s, so at 0.5 s of the file.
  const first = pixel(file, 0.3, 0.1, 0.2);
  const second = pixel(file, 0.8, 0.1, 0.2);
  const film = [pixel(`${process.env.UI_FILES}/scenes.mp4`, 2.8, 0.1, 0.2), pixel(`${process.env.UI_FILES}/scenes.mp4`, 3.3, 0.1, 0.2)];
  for (const c of [0, 1, 2]) { near(first[c], film[0][c], 30, 'before the cut'); near(second[c], film[1][c], 30, 'after the cut'); }

  // Drag the end one second to the left. That is one step of the undo.
  const end = await app.page.locator('.tl__rangeend.is-to').boundingBox();
  const zoom = await app.ed((e) => e.zoom);
  await app.ed((e) => e.setSettings({ snap: false }));
  await app.page.mouse.move(end.x + 4, end.y + 8);
  await app.page.mouse.down();
  await app.page.mouse.move(end.x + end.width - zoom / 2, end.y + 8, { steps: 4 });
  await app.page.mouse.move(end.x + end.width - zoom, end.y + 8, { steps: 4 });
  await app.page.mouse.up();
  near(await app.ed((e) => e.project.range.to), 3, 0.05);
  await app.ed((e) => e.undo());
  await app.page.waitForFunction(() => window.editor.project.range.to === 4, null, { timeout: 5000 });
  await app.page.getByRole('button', { name: 'Clear', exact: true }).click();
  assert.deepEqual(await app.ed((e) => [e.project.range ?? null, e.exportWhat]), [null, 'all']);
  assert.equal(await app.page.locator('.tl__range').count(), 0);
  // With "Everything" the ruler does not show a part, also when the project has one.
  await app.page.keyboard.press('i');
  await app.page.locator('.tl__range').waitFor();
  await app.page.getByRole('radio', { name: 'What to export: Everything' }).click();
  await app.page.locator('.tl__range').waitFor({ state: 'detached' });
  assert.ok(await app.ed((e) => e.project.range));
  await app.healthy();
});

test('each chosen clip becomes its own file', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  await app.seek(1);
  await app.ed((e) => e.split());
  await app.seek(2.5);
  await app.ed((e) => e.split());
  await app.page.waitForFunction(() => window.editor.project.items.filter((i) => i.type === 'video').length === 3);
  await app.view('Export');
  await choose(app);
  await app.ed((e) => { e.select(e.project.items.filter((i) => i.type === 'video' && i.at < 2).map((i) => i.id)); e.setExportWhat('clips'); });
  await app.page.getByText('2 files, one for each clip').waitFor();
  const names = [];
  const lengths = [];
  const waits = [];
  app.page.on('download', (d) => waits.push(d));
  await app.page.getByRole('button', { name: 'Export now' }).click();
  await until(app, (q) => q.finished.length === 2 && !q.jobs.length);
  for (const d of waits) { names.push(d.suggestedFilename()); lengths.push(probe(await d.path()).seconds); }
  assert.equal(new Set(names).size, 2, names.join());
  near(lengths[0], 1, 0.1);
  near(lengths[1], 1.5, 0.1);
  await app.healthy();
});

test('the queue: order, pause, cancel, try again, and editing goes on', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  await app.view('Export');
  await choose(app, {}, { exportShort: 720, exportFps: 60 });
  const add = async (name) => {
    await app.ed((e, n) => e.change((p) => ({ ...p, name: n })), name);
    await app.page.waitForFunction((n) => window.editor.project.name === n, name);
    const before = (await jobs(app)).jobs.length;
    await app.page.getByRole('button', { name: 'Add to queue' }).click();
    await until(app, (q, n) => q.jobs.length === n + 1, before);
  };
  await add('one');
  await add('two');
  await add('three');
  let q = await jobs(app);
  assert.equal(q.going, false, 'adding does not start');
  assert.deepEqual(q.jobs.map((j) => [j.name, j.state]), [['one.mp4', 'waiting'], ['two.mp4', 'waiting'], ['three.mp4', 'waiting']]);
  await app.page.getByRole('button', { name: 'Move up' }).nth(2).click();
  assert.deepEqual((await jobs(app)).jobs.map((j) => j.name), ['one.mp4', 'three.mp4', 'two.mp4']);
  await app.shot('export-queue-waiting');

  await app.page.getByRole('button', { name: 'Start', exact: true }).click();
  await until(app, (x) => x.current?.name === 'one.mp4' && x.current.done > 0.05);
  await app.page.getByRole('button', { name: 'Pause', exact: true }).last().click();
  await until(app, (x) => x.current?.state === 'paused');
  await app.page.waitForTimeout(300); // the picture that was being made is finished
  const held = (await jobs(app)).jobs[0].done;
  await app.page.waitForTimeout(500);
  assert.equal((await jobs(app)).jobs[0].done, held, 'nothing goes on in a pause');
  await app.shot('export-queue-paused');
  // The project can be changed. The export keeps the old one.
  await app.ed((e) => e.change((p) => ({ ...p, name: 'changed', items: [] })));
  await app.page.getByRole('button', { name: 'Continue', exact: true }).click();
  await until(app, (x) => x.current?.done > 0.15);
  await app.view('Edit');
  await app.page.locator('.exportchip').waitFor();
  await app.shot('export-chip');
  await app.page.locator('.exportchip').click();
  await app.page.waitForFunction(() => window.editor.view === 'export');
  await app.page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await until(app, (x) => x.jobs.find((j) => j.name === 'one.mp4')?.state === 'stopped');
  await until(app, (x) => x.finished.length === 1);
  assert.equal((await jobs(app)).finished[0].name, 'three.mp4', 'the one that was moved up comes next');
  await until(app, (x) => x.finished.length === 2 && !x.current);
  q = await jobs(app);
  assert.deepEqual(q.finished.map((f) => f.name), ['two.mp4', 'three.mp4']);
  near(q.finished[0].seconds, 6, 0.1, 'made of the project as it was');

  const file = await saved(app, () => app.page.getByRole('button', { name: 'Try again' }).click());
  near(probe(file).seconds, 6, 0.1);
  await until(app, (x) => x.finished.length === 3 && !x.jobs.length);
  await app.page.getByRole('button', { name: 'Log' }).first().click();
  await app.page.getByText(/frames a second, /).first().waitFor();
  await app.shot('export-queue-done');
  await app.healthy();
});

test('a job that does not work says why, and the next one is made', async () => {
  const app = await film();
  await app.view('Export');
  await choose(app);
  await app.page.evaluate(async () => {
    const { queue } = await import('/src/engine/queue.ts');
    const e = window.editor;
    const { partsOf, outputOf } = await import('/src/model/output.ts');
    const parts = partsOf(e.project, 'all', []);
    await queue.add([{ ...parts[0], name: 'bad' }], e.media, outputOf(e.settings), false);
    await queue.add([{ ...parts[0], name: 'good' }], e.media, outputOf(e.settings), false);
    queue.jobs[0].file = { ...queue.jobs[0].file, write: async () => { throw new Error('The disk is full or was removed'); } };
    queue.start();
  });
  await until(app, (q) => q.finished.length === 1 && !q.current);
  const q = await jobs(app);
  assert.deepEqual(q.jobs.map((j) => [j.name, j.state, j.error]), [['bad.mp4', 'failed', 'The disk is full or was removed']]);
  assert.equal(q.finished[0].name, 'good.mp4');
  await app.shot('export-queue-failed');
  // A place that cannot be used is told too.
  await app.page.evaluate(async () => { window.desktop = { saveOpen: async () => { throw new Error('EPERM'); }, onLarge: () => () => {}, windowDo() {}, zoom() {} }; });
  await app.page.getByRole('button', { name: 'Try again' }).click();
  await app.page.getByText('Not made: Nothing can be saved in this folder').waitFor();
  await app.page.getByRole('button', { name: 'Remove', exact: true }).click();
  assert.equal((await jobs(app)).jobs.length, 0);
});

test('a missing file is told before and in the log', async () => {
  const app = await film();
  await app.view('Export');
  await choose(app);
  await app.page.evaluate(async () => {
    const { queue } = await import('/src/engine/queue.ts');
    const { partsOf, outputOf } = await import('/src/model/output.ts');
    const e = window.editor;
    await queue.add(partsOf(e.project, 'all', []), [], outputOf(e.settings), true);
  });
  await until(app, (q) => q.finished.length === 1);
  const [done] = (await jobs(app)).finished;
  assert.match(done.log, /Warning: Missing, so not in the video: scenes/);
  assert.ok(done.warnings > 0);
  await app.page.getByText('Not everything went as chosen').waitFor();
});

test('a loudness goal is reached', async () => {
  const app = await film();
  await app.view('Export');
  const loud = (file) => Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(ff('-i', file, '-af', 'ebur128', '-f', 'null', '-').stderr.split('Summary:')[1])[1]);
  for (const [lufs, mono] of [[-14, false], [-23, false], [-16, true]]) {
    await choose(app, { lufs, mono });
    const file = await now(app);
    near(loud(file), lufs, 0.6, 'loudness');
    near(probe(file).seconds, 2, 0.1);
  }
  await app.healthy();
});

test('a preset with another ratio offers one button and changes nothing by itself', async () => {
  const app = await film();
  await app.view('Export');
  const ratio = await app.ed((e) => e.project.ratio);
  await app.page.getByRole('radio', { name: 'TikTok' }).click();
  await app.page.getByText(`TikTok is 9:16, your project is ${ratio}.`).waitFor();
  assert.equal(await app.ed((e) => e.project.ratio), ratio);
  await app.shot('export-ratio');
  await app.page.getByRole('button', { name: 'Change to 9:16' }).click();
  await app.page.waitForFunction(() => window.editor.project.ratio === '9:16');
  assert.equal(await app.page.getByText('your project is').count(), 0);
  assert.equal(await app.page.getByRole('radio', { name: 'TikTok' }).getAttribute('aria-checked'), 'true');
  assert.deepEqual(await app.ed((e) => [e.settings.exportShort, e.settings.exportFps, e.settings.output.kind]), [1080, 30, 'mp4']);
  await app.page.getByLabel('Frames a second', { exact: true }).selectOption('24');
  await app.page.waitForFunction(() => document.querySelector('.ratio.is-active')?.textContent === 'Custom');
  await app.ed((e) => e.undo());
  await app.page.waitForFunction((r) => window.editor.project.ratio === r, ratio);
  await app.healthy();
});

test('without a background the empty part of the picture is see-through', async () => {
  const app = await film();
  await app.ed((e) => { const v = e.project.items.find((i) => i.type === 'video'); e.change((p) => ({ ...p, items: p.items.map((i) => (i.id === v.id ? { ...i, scale: 0.5 } : i)) })); });
  await app.view('Export');
  await choose(app, { kind: 'webm', codec: 'vp9', clear: true }, { exportShort: 360 });
  await app.page.getByText('What no clip covers is see-through').waitFor();
  await app.shot('export-clear');
  const file = await now(app);
  const got = probe(file);
  assert.equal(String(got.video.tags.alpha_mode ?? got.video.tags.ALPHA_MODE), '1');
  const alpha = (x, y) => spawnSync('ffmpeg', ['-v', 'error', '-c:v', 'libvpx-vp9', '-ss', '1', '-i', file, '-frames:v', '1', '-vf', `format=rgba,crop=4:4:iw*${x}:ih*${y},scale=1:1`, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-']).stdout[3];
  assert.ok(alpha(0.05, 0.05) < 8, `corner ${alpha(0.05, 0.05)}`);
  assert.ok(alpha(0.5, 0.5) > 247, `middle ${alpha(0.5, 0.5)}`);
  await app.healthy();
});

test('the window of Ctrl+E uses the same queue and shows the end', async () => {
  const app = await film();
  await choose(app);
  await app.page.keyboard.press('Control+e');
  const box = app.page.getByRole('dialog', { name: 'Export video' });
  await box.waitFor();
  await app.shot('export-dialog');
  const file = await saved(app, () => box.getByRole('button', { name: 'Export now' }).click());
  assert.equal(probe(file).video.height, 180);
  await box.getByText('Your video is ready.').waitFor();
  await app.shot('export-dialog-done');
  await box.getByRole('button', { name: 'Done' }).click();
  assert.equal((await jobs(app)).finished.length, 1);
  await app.healthy();
});

test('phone: the sheet fits, and the export goes on without it', async () => {
  const app = await openApp(browser, { size: PHONE, files: ['scenes.mp4'] });
  await choose(app, {}, { exportShort: 720, exportFps: 60 });
  await app.page.getByRole('radio', { name: 'Export' }).click();
  const box = app.page.getByRole('dialog', { name: 'Export' });
  await box.waitFor();
  await app.shot('export-phone');
  await box.getByRole('button', { name: 'Export now' }).click();
  const list = app.page.getByRole('dialog', { name: 'Queue' });
  await list.getByRole('button', { name: 'Close' }).click();
  await app.page.getByRole('radio', { name: 'Edit' }).click();
  await app.page.locator('.exportchip').waitFor();
  await app.shot('export-phone-chip');
  await app.page.locator('.exportchip').click();
  await list.waitFor();
  await until(app, (q) => q.finished.length === 1);
  await list.getByText('made in').waitFor();
  await app.shot('export-phone-queue');
  await app.healthy();
});

test('a small window and a long name: nothing is cut off', async () => {
  const app = await openApp(browser, { size: { width: 1024, height: 700 }, files: ['scenes.mp4'] });
  await app.ed((e) => e.change((p) => ({ ...p, name: 'A film with a very long name that does not fit in one line of the queue' })));
  await app.view('Export');
  await choose(app);
  const fits = () => app.page.evaluate(() => [...document.querySelectorAll('.exportpanel, .dialog, .dialog .jobs')].map((e) => e.scrollWidth - e.clientWidth));
  for (let n = 1; n < 6; n++) { await app.page.getByRole('button', { name: 'Add to queue' }).click(); await until(app, (q, k) => q.jobs.length === k, n); }
  await app.shot('export-small');
  assert.deepEqual(await fits(), [0, 0]);
  await app.page.keyboard.press('Control+e');
  await app.page.getByRole('dialog', { name: 'Export video' }).waitFor();
  await app.shot('export-small-dialog');
  assert.deepEqual(await fits(), [0, 0, 0, 0]);
  await app.healthy();
});

test('all choices, to look at', async () => {
  const app = await film();
  await app.view('Export');
  await app.shot('export-panel');
  await app.page.getByRole('button', { name: 'Open Advanced' }).click();
  await app.page.getByLabel('Bits for the picture', { exact: true }).selectOption('own');
  await app.page.getByLabel('Size', { exact: true }).selectOption('own');
  await app.page.getByLabel('Loudness', { exact: true }).selectOption('-14');
  await app.shot('export-advanced-top');
  await app.page.locator('.exportpanel').last().evaluate((el) => el.scrollTo(0, 1e5));
  await app.shot('export-advanced');
  await app.healthy();
});
