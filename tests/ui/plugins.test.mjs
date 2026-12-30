// Plugins in the editor: their effect, look and sound effect in the panels, the preview and the export, and a project without its plugin.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { launch, openApp, pixel, rms, samples, saved } from './app.mjs';

const browser = await launch();
after(() => browser.close());
const file = (path) => readFileSync(new URL(`../../docs/plugins/starter/${path}`, import.meta.url), 'utf8');
const near = (a, b, by, what = '') => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);

/** The starter folder as the desktop app gives it to the page. `sound`: another code for its sound effect. */
const plug = (app, sound = file('sounds/robot.js')) => app.page.evaluate(async ({ manifest, tint, sound }) => {
  const [P, { thingsOf }] = await Promise.all([import('/src/model/plugins.ts'), import('/src/features/plugins/things.ts')]);
  const one = (list, more) => list.map((x) => ({ ...x, id: `${manifest.id}/${x.id}`, ...more(x) }));
  const things = { effects: one(manifest.effects, (x) => ({ file: x.shader })), moves: [], looks: [], sounds: one(manifest.sounds, (x) => ({ file: x.worklet })), sources: [], panels: [], platforms: [], parts: [] };
  const made = thingsOf({ id: manifest.id, name: manifest.name, stamp: Math.floor(performance.now()), things }, new Map([['effects/tint.frag', tint], ['sounds/robot.js', sound]]), (code) => URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  P.plug(manifest.id, made.things);
}, { manifest: JSON.parse(file('plugin.json')), tint: file('effects/tint.frag'), sound });
const small = (app) => app.ed((e) => { e.setSettings({ exportShort: 180, exportFps: 30, exportQuality: 'good', output: { kind: 'mp4', codec: 'avc' } }); e.change((p) => ({ ...p, items: p.items.map((x) => ({ ...x, end: 2 })) })); });
const exported = async (app) => { await app.view('Export'); return saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click()); };
const why = (app, id) => app.page.evaluate(async (id) => (await import('/src/model/plugins.ts')).troubleOf(id), id);

test('a sound effect of a plugin is chosen in the panel, has keyframes, and is in the exported file', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  await plug(app);
  await small(app);
  const plain = samples(await exported(app));
  await app.ed((e) => e.select([e.project.items.find((x) => x.type === 'video').id]));
  await app.view('Audio');
  const mode = app.page.getByRole('radio', { name: /Advanced/ }).first();
  if (await mode.count()) await mode.click();
  const part = app.page.getByRole('button', { name: 'Sound plugins' }).first();
  if ((await part.getAttribute('aria-expanded')) !== 'true') await part.click();
  await app.page.getByRole('button', { name: 'Add a sound effect' }).click();
  await app.page.getByRole('menuitem', { name: 'Robot' }).click();
  await app.page.getByRole('slider', { name: 'Speed', exact: true }).waitFor();
  const plugs = await app.ed((e) => e.item.plugs);
  assert.deepEqual([plugs.length, plugs[0].kind, plugs[0].amount, plugs[0].hz], [1, 'yourname.starter/robot', 80, 60]);
  await app.shot('plugins-sound');
  await app.ed((e) => e.edit({ plugs: e.item.plugs.map((p) => ({ ...p, amount: 100 })) }));
  const robot = samples(await exported(app));
  // A tone times a sine of 60 Hz: 0.7 of its strength, and it is silent 120 times a second.
  near(rms(robot, 4000, 12000) / rms(plain, 4000, 12000), 0.707, 0.06, 'the loudness of the changed tone');
  assert.equal(await why(app, 'yourname.starter/robot'), undefined);

  // Keyframes: nothing at the start, all of it at the end.
  await app.ed((e) => { const i = e.item; e.edit({ auto: { [`plugs.${i.plugs[0].id}.amount`]: [{ at: 0, value: 0, ease: 'linear' }, { at: 2, value: 100, ease: 'linear' }] } }); });
  const auto = await app.ed((e) => Object.keys(e.item.auto ?? {}));
  assert.equal(auto.length, 1);
  const grows = samples(await exported(app));
  assert.ok(rms(grows, 800, 2400) > rms(grows, 13600, 15200) * 1.15, `it grows: ${rms(grows, 800, 2400)} then ${rms(grows, 13600, 15200)}`);
  await app.healthy();
});

test('a sound effect that breaks lets the sound through and is told, in the export too', async () => {
  const app = await openApp(browser, { files: ['scenes.mp4'] });
  await small(app);
  const plain = rms(samples(await exported(app)), 4000, 12000);
  const add = () => app.ed((e) => { e.select([e.project.items.find((x) => x.type === 'video').id]); e.change((p) => ({ ...p, items: p.items.map((i) => (i.type === 'video' ? { ...i, plugs: [{ id: 'a', kind: 'yourname.starter/robot', amount: 100 }] } : i)) })); });
  await plug(app, "registerProcessor('x', class extends AudioWorkletProcessor { process() { throw new Error('oh no'); } });");
  await add();
  near(rms(samples(await exported(app)), 4000, 12000), plain, 0.01, 'the sound without the broken effect');
  assert.match(await why(app, 'yourname.starter/robot'), /oh no/);
  await plug(app, 'this is not code');
  near(rms(samples(await exported(app)), 4000, 12000), plain, 0.01, 'the sound without a file that cannot be read');
  assert.ok(await why(app, 'yourname.starter/robot'));
});

test('a picture effect of a plugin is in the export, and without the plugin the project keeps its settings', async () => {
  const app = await openApp(browser, { files: ['photo.png'] });
  await plug(app);
  await small(app);
  await app.ed((e) => { const [i] = e.project.items; e.select([i.id]); e.change((p) => ({ ...p, items: p.items.map((x) => ({ ...x, effects: [{ id: 'a', kind: 'yourname.starter/tint', amount: 100, warm: 100 }], plugs: [{ id: 'b', kind: 'yourname.starter/robot', amount: 50 }] })) })); });
  const at = [0.5, 0.75];
  const warm = pixel(await exported(app), 1, ...at);
  await app.page.evaluate(async () => (await import('/src/model/plugins.ts')).plug('yourname.starter'));
  const plain = pixel(await exported(app), 1, ...at);
  if (plain[2] > 40) assert.ok(warm[2] < plain[2] - 8, `less blue: ${warm} and ${plain}`); else assert.ok(warm[0] > plain[0] + 8, `more red: ${warm} and ${plain}`);
  const kept = await app.ed((e) => e.project.items[0]);
  assert.deepEqual([kept.effects[0].warm, kept.plugs[0].kind], [100, 'yourname.starter/robot']);
  await app.view('Effects');
  assert.ok(await app.page.getByText(/Plugin missing: yourname\.starter\/tint/).count(), 'the panel says what is missing');
  await app.shot('plugins-missing');
  await app.healthy();
});
