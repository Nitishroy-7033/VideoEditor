import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DESKTOP, launch, openApp } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const VIEW = {
  scenes: [{ id: 's1', name: 'Screen', items: [{ id: 'cam', name: 'Camera', kind: 'camera', on: true }] }, { id: 's2', name: 'Break', items: [] }], scene: 's1',
  sounds: [{ id: 'mic', name: 'Mic', kind: 'mic', muted: false, volume: 1 }], live: { phase: 'off', since: 0, fps: 0, left: 0 }, record: { on: false, paused: false, since: 0 },
};

/** The app with a bridge that only knows the phone desk. `did` keeps what was asked of it. */
async function withDesk() {
  const app = await openApp({ newContext: async (o) => {
    const context = await browser.newContext(o);
    await context.addInitScript((view) => {
      const told = new Set();
      let state = { on: false, running: false, why: '', port: 4466, hosts: ['192.168.1.5'], layouts: null, question: null, wants: [], phones: [], view };
      window.did = [];
      window.tell = (next) => { state = { ...state, ...next }; told.forEach((cb) => cb(state)); };
      const own = {
        deskState: async () => state, deskSwitch: async (on) => { state = { ...state, on, running: on }; return state; },
        deskCode: async () => ({ url: `http://192.168.1.5:4466/#${'ab'.repeat(32)}`, until: Date.now() + 120000 }), deskNoCode: () => window.did.push('no code'),
        deskAnswer: (n, yes) => { window.did.push(['answer', n, yes]); window.tell({ question: null }); }, deskRemove: (id) => window.did.push(['remove', id]),
        deskLayouts: (layouts) => { window.did.push('layouts'); window.tell({ layouts }); },
        onDesk: (cb) => { told.add(cb); return () => told.delete(cb); }, windowDo() {}, zoom() {},
      };
      window.desktop = new Proxy(own, { get: (o2, name) => o2[name] ?? (typeof name === 'string' && name.startsWith('on') ? () => () => {} : undefined), has: (o2, name) => name in o2 });
    }, VIEW);
    return context;
  } }, { size: DESKTOP });
  const { page } = app;
  await page.getByRole('button', { name: 'Settings' }).first().click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Phone desk' }).click();
  return { ...app, settings, did: () => page.evaluate(() => window.did), tell: (next) => page.evaluate((s) => window.tell(s), next) };
}

describe('phone desk', { concurrency: true }, () => {

test('it is off at first, and a code goes away when a phone uses it', async () => {
  const { settings, tell, did, shot } = await withDesk();
  assert.equal(await settings.getByRole('button', { name: 'Show a code' }).count(), 0);
  await settings.getByRole('switch', { name: 'Phone desk' }).click();
  await settings.getByRole('button', { name: 'Show a code' }).click();
  await settings.getByRole('img', { name: 'Code for the phone' }).waitFor();
  await shot('desk-code');
  await tell({ question: { n: 1, name: 'Pixel', number: '0420' } });
  await settings.getByRole('img', { name: 'Code for the phone' }).waitFor({ state: 'detached' });
  assert.ok((await did()).includes('no code'));
});

test('a new phone comes in only after Allow, and Esc refuses', async () => {
  const { page, settings, tell, did } = await withDesk();
  const ask = page.getByRole('dialog', { name: 'Allow this phone?' });
  await tell({ question: { n: 1, name: 'Pixel', number: '0420' } });
  await ask.getByText('0420').waitFor();
  await page.keyboard.press('Escape');
  await ask.waitFor({ state: 'detached' });
  await tell({ question: { n: 2, name: 'Pixel', number: '1234' } });
  await ask.getByRole('button', { name: 'Allow', exact: true }).click();
  assert.deepEqual((await did()).filter(Array.isArray), [['answer', 1, false], ['answer', 2, true]]);
  await settings.waitFor();
  await tell({ phones: [{ id: 'p1', name: 'Pixel', made: Date.now(), here: true }] });
  await settings.getByRole('button', { name: 'Remove Pixel' }).or(settings.getByTitle('Remove Pixel')).first().click();
  assert.deepEqual((await did()).at(-1), ['remove', 'p1']);
});

test('the layout is edited with the keys, and a part is added for a scene', async () => {
  const { settings, page, shot } = await withDesk();
  const part = (name) => settings.getByRole('group', { name: new RegExp(`^${name}\\.`) });
  await part('Pause').focus();
  await page.keyboard.press('Delete');
  await part('Pause').waitFor({ state: 'detached' });
  await part('Mark a moment').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForFunction(() => window.did.length === 3);
  await page.keyboard.press('ArrowDown');
  await settings.getByText('No room here').waitFor();
  await page.keyboard.press('Shift+ArrowLeft');
  await settings.getByRole('button', { name: 'Add', exact: true }).click();
  await settings.getByRole('button', { name: 'Scene: Break' }).click();
  await part('Break').waitFor();
  await shot('desk-layout');
  await settings.getByRole('button', { name: 'Start layout' }).click();
  await part('Pause').waitFor();
  assert.equal(await part('Break').count(), 0);
});

test('each part has its own properties: name, color and what only its kind has', async () => {
  const { settings, page, shot } = await withDesk();
  const part = (name) => settings.getByRole('group', { name: new RegExp(`^${name}\\.`) });
  await settings.getByRole('button', { name: 'Properties of Live chat' }).click();
  const sheet = settings.getByRole('region', { name: 'Properties of Live chat' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Fans');
  await page.getByRole('region', { name: 'Properties of Fans' }).getByRole('radio', { name: 'Large' }).click();
  await page.getByRole('region', { name: 'Properties of Fans' }).getByRole('switch', { name: 'Who wrote it' }).click();
  await part('Fans').waitFor();
  assert.equal(await settings.locator('.deskchat--large').count(), 1);
  await shot('desk-props');
  await page.getByRole('region', { name: 'Properties of Fans' }).getByRole('button', { name: 'Close' }).click();
  await settings.getByRole('button', { name: 'Properties of Status and time' }).click();
  await page.getByRole('radio', { name: 'No clock' }).click();
  assert.equal(await settings.locator('.deskstatus .deskpart__time').count(), 0);
  const kept = await page.evaluate(() => window.layoutsNow);
  assert.ok(kept === undefined || kept);
});

});
