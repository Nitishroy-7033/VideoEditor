// The plugin manager in the editor: the plugins of the app, their switches, where they are used, and the search.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { launch, openApp } from './app.mjs';

const browser = await launch();
after(() => browser.close());

const { checkPlugin, placesOf } = createRequire(import.meta.url)('../../electron/plugin-check.cjs');
const HOME = new URL('../../electron/plugins/', import.meta.url);
/** The real plugins of the app, as the main process lists them. */
const PLUGINS = readdirSync(HOME).map((name) => {
  const { plugin: p } = checkPlugin(JSON.parse(readFileSync(new URL(`${name}/plugin.json`, HOME), 'utf8')), () => true);
  const { effects, moves, looks, sounds, sources, panels, platforms, parts } = p;
  const can = placesOf(p);
  return { id: p.id, name: p.name, about: p.about, on: !p.off, wanted: !p.off, errors: [], can, places: p.off ? [] : can, stamp: 1, icon: null, program: 'none', why: '', things: { effects, moves, looks, sounds, sources, panels, platforms, parts } };
});

/** Puts a small main process behind the page. It answers as electron/plugins.cjs does, and has no files. */
async function desktop(app, more = {}) {
  await app.page.route('plugin://**', (r) => r.abort());
  await app.page.evaluate(async ({ PLUGINS, more }) => {
    const { readPlugins } = await import('/src/features/plugins/load.ts');
    const fake = window.fake = { asked: [], have: structuredClone(PLUGINS), next: false, busy: false, ...more };
    const change = async (id, places) => {
      if (fake.busy) return { error: 'Not while you record or stream' };
      fake.have = fake.have.map((p) => (p.id === id ? { ...p, places: places(p), on: !!places(p).length, wanted: !!places(p).length } : p));
      await readPlugins();
      return { value: null };
    };
    const bridge = {
      pluginsList: async () => ({ plugins: structuredClone(fake.have).map((p) => ({ ...p, things: { ...p.things, looks: p.on ? [] : p.things.looks, effects: p.on ? [] : p.things.effects } })), safe: fake.safe ?? null, next: fake.next }),
      pluginSwitch: (id, on) => { fake.asked.push(['switch', id, on]); return change(id, (p) => (on ? p.can : [])); },
      pluginPlaces: (id, places) => { fake.asked.push(['places', id, places]); return change(id, () => places); },
    };
    // The other parts of the desktop app, as the buttons of its window, are there and do nothing.
    window.desktop = new Proxy(bridge, { get: (own, name) => own[name] ?? (typeof name === 'string' && name.startsWith('on') ? () => () => {} : undefined), has: (own, name) => name in own });
    await readPlugins();
  }, { PLUGINS, more });
  await app.view('Audio'); // the top bar is drawn again, now with the desktop app
}
const manager = (app) => app.page.getByRole('dialog', { name: 'Plugins', exact: true });
const card = (app, name) => manager(app).getByRole('article', { name, exact: true });
const main = (app, name) => card(app, name).getByRole('switch', { name, exact: true });
const names = (app) => manager(app).getByRole('article').evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')).sort());

test('every plugin of the app is there, and people switch each one on and off', async () => {
  const app = await openApp(browser);
  await desktop(app);
  await app.page.getByRole('button', { name: 'Plugins', exact: true }).click();
  await card(app, 'Look pack').waitFor();
  assert.deepEqual(await names(app), ['Background blur', 'Clock', 'Countdown', 'Green screen', 'Look pack', 'Moving text', 'Output formats', 'Own server', 'Scene deck']);
  await manager(app).getByText('6 of 9 are on').waitFor();
  await app.shot('plugins-manager');

  // One that begins switched off is switched on, and its two places come with it.
  assert.equal(await main(app, 'Green screen').isChecked(), false);
  assert.equal(await card(app, 'Green screen').getByRole('switch').count(), 1);
  await main(app, 'Green screen').click();
  await manager(app).getByText('7 of 9 are on').waitFor();
  const record = card(app, 'Green screen').getByRole('switch', { name: 'Use in recording: Green screen' });
  const edit = card(app, 'Green screen').getByRole('switch', { name: 'Use in video editing: Green screen' });
  assert.deepEqual([await record.isChecked(), await edit.isChecked()], [true, true]);
  await record.click();
  await app.page.waitForFunction(() => window.fake.have.find((p) => p.id === 'oneclick.green-screen').places.join() === 'edit');
  // Without a place it is off.
  await edit.click();
  await manager(app).getByText('6 of 9 are on').waitFor();
  assert.equal(await main(app, 'Green screen').isChecked(), false);

  // One that was always on can be switched off too.
  await main(app, 'Clock').click();
  await manager(app).getByText('5 of 9 are on').waitFor();
  assert.deepEqual(await app.page.evaluate(() => window.fake.asked), [['switch', 'oneclick.green-screen', true], ['places', 'oneclick.green-screen', ['edit']], ['places', 'oneclick.green-screen', []], ['switch', 'oneclick.clock', false]]);
  // Nothing can be installed or removed.
  assert.equal(await manager(app).getByRole('button', { name: /install|remove|update|folder|file/i }).count(), 0);
  await app.healthy();
});

test('the search and the workspace show fewer plugins, and Esc closes the manager', async () => {
  const app = await openApp(browser);
  await desktop(app);
  await app.page.getByRole('button', { name: 'Plugins', exact: true }).click();
  await manager(app).getByRole('radio', { name: 'Where it works: Video editing' }).click();
  assert.deepEqual(await names(app), ['Background blur', 'Green screen', 'Look pack']);
  await manager(app).getByRole('textbox', { name: 'Search plugins' }).fill('colors');
  assert.deepEqual(await names(app), ['Look pack']);
  await manager(app).getByRole('textbox', { name: 'Search plugins' }).fill('nothing like this');
  await manager(app).getByText('No plugin fits "nothing like this".').waitFor();
  await app.page.keyboard.press('Escape');
  await manager(app).waitFor({ state: 'detached' });
  await app.healthy();
});

test('the settings open the manager, and a start without plugins is told', async () => {
  const app = await openApp(browser);
  await desktop(app, { safe: 'crash' });
  await app.page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = app.page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Plugins', exact: true }).or(settings.getByRole('tab', { name: 'Plugins', exact: true })).first().click();
  await settings.getByRole('switch', { name: 'Start without plugins once' }).waitFor();
  assert.equal(await settings.getByText(/store/i).count(), 0);
  await settings.getByRole('button', { name: 'Choose plugins' }).click();
  await manager(app).getByText(/no plugin was loaded this time/).waitFor();
  await app.shot('plugins-safe');
  await app.healthy();
});
