// The plugin store in the editor: what the store has, the install with its two places, the installed plugins, updates, and a store that does not answer.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { launch, openApp } from './app.mjs';

const browser = await launch();
after(() => browser.close());

const count = (more) => ({ effects: 0, moves: 0, looks: 0, sounds: 0, sources: 0, panels: 0, platforms: 0, ...more });
const STORE = [
  { id: 'oneclick.look-pack', name: 'Look pack', by: 'OneClick', about: 'Four looks for the colors of a video.', version: '1.1.0', api: 1, places: ['record', 'edit'], full: false, count: count({ looks: 4 }), size: 51040, sha256: 'a'.repeat(64), downloads: 12, updatedAt: '2026-12-30T10:00:00.000Z' },
  { id: 'oneclick.green-screen', name: 'Green screen', by: 'OneClick', about: 'Takes a green background out of a picture.', version: '1.0.0', api: 1, places: ['record', 'edit'], full: false, count: count({ effects: 1 }), size: 1157, sha256: 'b'.repeat(64), downloads: 4, updatedAt: '2026-12-29T10:00:00.000Z' },
  { id: 'oneclick.scene-deck', name: 'Scene deck', by: 'OneClick', about: 'Large buttons for your scenes.', version: '1.0.0', api: 1, places: ['record'], full: true, count: count({ panels: 1 }), size: 1852, sha256: 'c'.repeat(64), downloads: 2, updatedAt: '2026-12-28T10:00:00.000Z' },
  { id: 'oneclick.clock', name: 'Clock', by: 'OneClick', about: 'The time as a source.', version: '1.0.0', api: 1, places: ['record'], full: false, count: count({ sources: 1 }), size: 900, sha256: 'd'.repeat(64), downloads: 1, updatedAt: '2026-12-27T10:00:00.000Z' },
  { id: 'later.maker', name: 'From the future', by: 'Later', about: 'It needs a newer app.', version: '1.0.0', api: 99, places: ['record', 'edit'], full: false, count: count({ effects: 2 }), size: 2_400_000, sha256: 'e'.repeat(64), downloads: 0, updatedAt: '2026-12-26T10:00:00.000Z' },
];
const things = (more) => ({ effects: [], moves: [], looks: [], sounds: [], sources: [], panels: [], platforms: [], ...more });
const installed = (more) => ({ by: 'OneClick', about: '', on: true, wanted: true, linked: false, locked: false, folder: '', errors: [], stamp: 1, full: false, icon: null, program: 'none', why: '', ...more });
const CLOCK = installed({ id: 'oneclick.clock', name: 'Clock', version: '1.0.0', about: 'The time as a source.', locked: true, can: ['record'], places: ['record'], things: things({ sources: [{ id: 'oneclick.clock/clock', name: 'Clock', file: 'clock.html' }] }) });
const OLD_LOOKS = installed({ id: 'oneclick.look-pack', name: 'Look pack', version: '1.0.0', about: 'Four looks for the colors of a video.', can: ['record', 'edit'], places: ['record', 'edit'], things: things({ sources: [{ id: 'oneclick.look-pack/x', name: 'Sample', file: 'x.html' }] }) });

/**
 * The desktop app as the page sees it: a store and the installed plugins, kept in the page.
 * `window.fake.asked` remembers every question, `window.fake.down` makes the store silent.
 */
async function desktop(app, have = [CLOCK]) {
  await app.page.evaluate(async ({ STORE, have }) => {
    const { readPlugins } = await import('/src/features/plugins/load.ts');
    const fake = window.fake = { asked: [], down: false, have: structuredClone(have), store: STORE };
    const said = (what, ...more) => { fake.asked.push([what, ...more]); };
    const again = async (answer) => { await readPlugins(); return answer; };
    const kindsOf = (s) => ({ effects: [], moves: [], looks: [], sounds: [], sources: [], panels: [], platforms: [], ...Object.fromEntries(Object.entries(s.count).filter(([list, n]) => n && ['sources', 'panels'].includes(list)).map(([list]) => [list, [{ id: `${s.id}/one`, name: 'One', file: 'one.html' }]])) });
    const bridge = {
      pluginsList: async () => ({ plugins: structuredClone(fake.have), safe: null, next: false }),
      storeState: async () => ({ address: 'https://store.example.com', normal: 'http://127.0.0.1:4610', own: true }),
      storeSet: async (text) => { said('storeSet', text); return /^https:/.test(text) || !text ? { value: { address: text || 'http://127.0.0.1:4610', normal: 'http://127.0.0.1:4610', own: !!text } } : { error: 'The address of a store begins with https://' }; },
      storeList: async (query) => {
        said('storeList', query);
        if (fake.down) return { error: 'The plugin store does not answer. Check the internet connection' };
        const words = (query.search ?? '').trim().toLowerCase();
        const items = fake.store.filter((s) => (!query.place || s.places.includes(query.place)) && (!query.ids || query.ids.includes(s.id)) && (!words || `${s.name} ${s.about}`.toLowerCase().includes(words)));
        return { value: { items, total: items.length, page: 1, limit: query.limit ?? 24 } };
      },
      storeOffer: async (id, version) => {
        said('storeOffer', id, version);
        const s = fake.store.find((x) => x.id === id);
        const old = fake.have.find((p) => p.id === id);
        return { token: `token-${id}`, id, name: s.name, version, by: s.by, about: s.about, full: s.full, old: old?.version ?? '', can: s.places, places: old?.places ?? [], count: s.count };
      },
      pluginChoose: async (kind) => { said('pluginChoose', kind); return { errors: ['It has no plugin.json'] }; },
      pluginInstall: async (token, places) => {
        said('pluginInstall', token, places);
        const s = fake.store.find((x) => `token-${x.id}` === token);
        fake.have = [...fake.have.filter((p) => p.id !== s.id), { id: s.id, name: s.name, version: s.version, by: s.by, about: s.about, on: true, wanted: true, linked: false, locked: false, folder: '', errors: [], stamp: Date.now(), full: s.full, icon: null, program: 'none', why: '', can: s.places, places, things: kindsOf(s) }];
        return again({ value: null });
      },
      pluginPlaces: async (id, places) => { said('pluginPlaces', id, places); fake.have = fake.have.map((p) => (p.id === id ? { ...p, places, on: !!places.length, wanted: !!places.length } : p)); return again({ value: null }); },
      pluginRemove: async (id) => { said('pluginRemove', id); fake.have = fake.have.filter((p) => p.id !== id); return again({ value: null }); },
    };
    // The other parts of the desktop app, as the buttons of its window, are there and do nothing.
    window.desktop = new Proxy(bridge, { get: (own, name) => own[name] ?? (typeof name === 'string' && name.startsWith('on') ? () => () => {} : undefined), has: (own, name) => name in own });
    await readPlugins();
  }, { STORE, have });
  // The top bar is drawn again, now with the desktop app.
  await app.view('Audio');
}
const asked = (app, what) => app.page.evaluate((what) => window.fake.asked.filter(([w]) => w === what).map(([, ...more]) => more), what);
const store = (app) => app.page.getByRole('dialog', { name: 'Plugin store' });
const card = (app, name) => store(app).getByRole('tabpanel', { name: 'Available' }).getByRole('article', { name, exact: true });
const row = (app, name) => store(app).getByRole('tabpanel', { name: 'Installed' }).getByRole('article', { name, exact: true });

test('a plugin of the store is installed for video editing only, and its places are changed later', async () => {
  const app = await openApp(browser);
  await desktop(app);
  await app.page.getByRole('button', { name: 'Plugins', exact: true }).click();
  await store(app).waitFor();

  // It begins with the workspace that is open: only plugins that work in video editing.
  assert.equal(await store(app).getByRole('radio', { name: 'Where it works: Video editing' }).isChecked(), true);
  await card(app, 'Look pack').waitFor();
  assert.deepEqual(await store(app).getByRole('article').evaluateAll((all) => all.map((a) => a.getAttribute('aria-label'))), ['Look pack', 'Green screen', 'From the future']);
  assert.equal((await asked(app, 'storeList')).at(-1)[0].place, 'edit');
  await store(app).getByRole('tab', { name: 'Available · 3', exact: true, selected: true }).waitFor();
  assert.match(await card(app, 'Look pack').innerText(), /1\.1\.0 · by OneClick · 51 KB/);
  assert.match(await card(app, 'Look pack').innerText(), /4 looks/);
  assert.equal(await card(app, 'Look pack').getByLabel('Works in: recording and video editing').count(), 1);
  assert.match(await card(app, 'From the future').innerText(), /Needs a newer OneClick/);
  assert.equal(await card(app, 'From the future').getByRole('button').count(), 0);
  await app.shot('store-available');

  // All workspaces: the plugins for recording too. A part of the app has a lock and no button.
  await store(app).getByRole('radio', { name: 'Where it works: All' }).click();
  await card(app, 'Scene deck').waitFor();
  assert.match(await card(app, 'Scene deck').innerText(), /Full access: its program can read your files and use the internet/);
  assert.equal(await card(app, 'Scene deck').getByLabel('Works in: recording', { exact: true }).count(), 1);
  assert.match(await card(app, 'Clock').innerText(), /Essential/);
  assert.equal(await card(app, 'Clock').getByRole('button').count(), 0);

  // The search asks the store.
  await store(app).getByRole('textbox', { name: 'Search plugins' }).fill('green');
  await card(app, 'Look pack').waitFor({ state: 'detached' });
  assert.deepEqual(await store(app).getByRole('article').evaluateAll((all) => all.map((a) => a.getAttribute('aria-label'))), ['Green screen']);
  assert.equal((await asked(app, 'storeList')).at(-1)[0].search, 'green');

  // The question before the install: both places are on, and people take one away.
  await card(app, 'Green screen').getByRole('button', { name: 'Install', exact: true }).click();
  const ask = app.page.getByRole('dialog', { name: 'Install Green screen?' });
  await ask.waitFor();
  const rec = ask.getByRole('switch', { name: 'Use in recording' });
  const edit = ask.getByRole('switch', { name: 'Use in video editing' });
  assert.deepEqual([await rec.isChecked(), await edit.isChecked()], [true, true]);
  await rec.click();
  await app.shot('store-ask');
  // Without a place there is nothing to install.
  await edit.click();
  assert.equal(await ask.getByRole('button', { name: 'Install', exact: true }).isDisabled(), true);
  await edit.click();
  await ask.getByRole('button', { name: 'Install', exact: true }).click();
  await ask.waitFor({ state: 'detached' });
  assert.deepEqual(await asked(app, 'storeOffer'), [['oneclick.green-screen', '1.0.0']]);
  assert.deepEqual(await asked(app, 'pluginInstall'), [['token-oneclick.green-screen', ['edit']]]);
  await card(app, 'Green screen').getByRole('button', { name: 'Installed' }).waitFor();

  // "Installed" goes to the installed plugins, where each place has its switch.
  await card(app, 'Green screen').getByRole('button', { name: 'Installed' }).click();
  await store(app).getByRole('textbox', { name: 'Search plugins' }).fill('');
  await row(app, 'Green screen').waitFor();
  const inRec = row(app, 'Green screen').getByRole('switch', { name: 'Use in recording: Green screen' });
  const inEdit = row(app, 'Green screen').getByRole('switch', { name: 'Use in video editing: Green screen' });
  assert.deepEqual([await inRec.isChecked(), await inEdit.isChecked()], [false, true]);
  await inRec.click();
  await app.page.waitForFunction(() => window.fake.asked.some(([w]) => w === 'pluginPlaces'));
  assert.deepEqual(await asked(app, 'pluginPlaces'), [['oneclick.green-screen', ['record', 'edit']]]);
  await app.page.waitForFunction(() => document.querySelector('[role=switch][aria-label="Use in recording: Green screen"]')?.getAttribute('aria-checked') === 'true');
  // A part of the app is listed with a lock, without a switch and without a remove.
  assert.match(await row(app, 'Clock').innerText(), /Essential/);
  assert.equal(await row(app, 'Clock').getByRole('switch').count() + await row(app, 'Clock').getByRole('button', { name: /^Remove/ }).count(), 0);
  await app.shot('store-installed');

  // Remove asks first.
  await row(app, 'Green screen').getByRole('button', { name: 'Remove Green screen' }).click();
  await row(app, 'Green screen').getByRole('button', { name: 'Remove', exact: true }).click();
  await row(app, 'Green screen').waitFor({ state: 'detached' });
  assert.deepEqual(await asked(app, 'pluginRemove'), [['oneclick.green-screen']]);

  await store(app).getByRole('button', { name: 'Close', exact: true }).click();
  await store(app).waitFor({ state: 'detached' });
  await app.healthy();
});

test('an update of the store is offered in both lists, and it keeps where the plugin is used', async () => {
  const app = await openApp(browser);
  await desktop(app, [CLOCK, { ...OLD_LOOKS, places: ['edit'] }]);
  await app.page.getByRole('button', { name: 'Plugins', exact: true }).click();
  await card(app, 'Look pack').getByRole('button', { name: 'Update to 1.1.0' }).waitFor();
  await store(app).getByRole('tab', { name: 'Installed · 1, 1 to update', exact: true }).click();
  await row(app, 'Look pack').getByRole('button', { name: 'Update to 1.1.0' }).click();
  const ask = app.page.getByRole('dialog', { name: 'Install Look pack?' });
  await ask.waitFor();
  assert.deepEqual([await ask.getByRole('switch', { name: 'Use in recording' }).isChecked(), await ask.getByRole('switch', { name: 'Use in video editing' }).isChecked()], [false, true]);
  await ask.getByRole('button', { name: 'Update', exact: true }).click();
  await ask.waitFor({ state: 'detached' });
  assert.deepEqual(await asked(app, 'pluginInstall'), [['token-oneclick.look-pack', ['edit']]]);
  await row(app, 'Look pack').getByRole('button', { name: /^Update to/ }).waitFor({ state: 'detached' });
  assert.match(await row(app, 'Look pack').innerText(), /1\.1\.0/);
  await store(app).getByRole('tab', { name: 'Installed · 1', exact: true }).waitFor();
  await app.healthy();
});

test('a store that does not answer says so, and the installed plugins and a file of the computer still work', async () => {
  const app = await openApp(browser);
  await desktop(app, [CLOCK, OLD_LOOKS]);
  await app.page.evaluate(() => { window.fake.down = true; });
  await app.page.getByRole('button', { name: 'Plugins', exact: true }).click();
  const alert = store(app).getByRole('alert');
  await alert.waitFor();
  assert.match(await alert.innerText(), /The plugin store does not answer/);
  assert.equal(await store(app).getByRole('article').count(), 0);
  await app.shot('store-down');

  // The installed plugins do not need the store.
  await store(app).getByRole('tab', { name: /^Installed/ }).click();
  await row(app, 'Look pack').waitFor();
  assert.equal(await row(app, 'Look pack').getByRole('button', { name: /^Update to/ }).count(), 0);

  // A plugin from the computer goes the same way, and what is wrong with it is told.
  await store(app).getByRole('button', { name: 'Add a plugin from your computer' }).click();
  await app.page.getByRole('menuitem', { name: 'From a file' }).click();
  const wrong = app.page.getByRole('dialog', { name: 'This plugin cannot be used' });
  await wrong.waitFor();
  assert.match(await wrong.innerText(), /It has no plugin\.json/);
  await wrong.getByRole('button', { name: 'Close', exact: true }).last().click();
  assert.deepEqual(await asked(app, 'pluginChoose'), [['file']]);

  // The store is back.
  await store(app).getByRole('tab', { name: /^Available/ }).click();
  await app.page.evaluate(() => { window.fake.down = false; });
  await store(app).getByRole('button', { name: 'Try again' }).click();
  await card(app, 'Look pack').waitFor();
  assert.equal(await store(app).getByRole('alert').count(), 0);
  assert.match(await store(app).locator('.store__foot').innerText(), /The store at store\.example\.com/);

  // Esc closes it.
  await app.page.keyboard.press('Escape');
  await store(app).waitFor({ state: 'detached' });
  await app.healthy();
});

test('the settings open the store and keep its address', async () => {
  const app = await openApp(browser);
  await desktop(app);
  await app.page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = app.page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Plugins', exact: true }).or(settings.getByRole('tab', { name: 'Plugins', exact: true })).first().click();
  const address = settings.getByRole('textbox', { name: 'Address of the plugin store' });
  assert.equal(await address.inputValue(), 'https://store.example.com');
  await address.fill('http://store.example.com');
  await address.press('Enter');
  await app.page.getByText('The address of a store begins with https://').waitFor();
  await address.fill('https://plugins.example.org');
  await address.press('Enter');
  await app.page.getByText('The plugin store has a new address').waitFor();
  assert.deepEqual(await asked(app, 'storeSet'), [['http://store.example.com'], ['https://plugins.example.org']]);
  await app.shot('store-settings');
  await settings.getByRole('button', { name: 'Open the plugin store' }).click();
  // The clock only works while you record, and the store begins with the plugins for video editing.
  await store(app).getByRole('tab', { name: 'Installed · 0', exact: true, selected: true }).waitFor();
  await store(app).getByText('No installed plugin works in video editing.').waitFor();
  await store(app).getByRole('radio', { name: 'Where it works: All' }).click();
  await store(app).getByRole('tab', { name: 'Installed · 1', exact: true, selected: true }).waitFor();
  await app.healthy();
});
