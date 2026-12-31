import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DESKTOP, launch, openApp, PHONE } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

/** The app with a bridge that only knows about updates. */
async function withUpdates(size) {
  const app = await openApp({ newContext: async (o) => {
    const context = await browser.newContext(o);
    await context.addInitScript(() => {
      const told = new Set();
      window.did = [];
      window.update = (state) => told.forEach((cb) => cb(state));
      const own = { onUpdate: (cb) => { told.add(cb); return () => told.delete(cb); }, updateDo: (what) => window.did.push(what), windowDo() {}, zoom() {} };
      window.desktop = new Proxy(own, { get: (o2, name) => o2[name] ?? (typeof name === 'string' && name.startsWith('on') ? () => () => {} : undefined), has: (o2, name) => name in o2 });
    });
    return context;
  } }, { size });
  return { ...app, card: app.page.getByRole('region', { name: 'Update' }), tell: (state) => app.page.evaluate((s) => window.update(s), state) };
}

describe('update', { concurrency: true }, () => {

test('the card asks on the home page, and downloads only after a click', async () => {
  const { page, card, tell, shot } = await withUpdates(DESKTOP);
  await page.getByRole('button', { name: 'Home: all projects' }).click();
  assert.equal(await card.count(), 0);
  await tell({ state: 'available', version: '1.1.0' });
  await card.getByRole('heading', { name: 'Version 1.1.0 is here' }).waitFor();
  await shot('update-available');
  assert.deepEqual(await page.evaluate(() => window.did), []);
  await card.getByRole('button', { name: 'Update', exact: true }).click();
  await tell({ state: 'downloading', version: '1.1.0', percent: 40 });
  assert.equal(await card.getByRole('progressbar').evaluate((p) => p.value), 40);
  await shot('update-downloading');
  await tell({ state: 'ready', version: '1.1.0' });
  await shot('update-ready');
  await card.getByRole('button', { name: 'Restart now' }).click();
  assert.deepEqual(await page.evaluate(() => window.did), ['download', 'install']);
});

test('Later closes the card, the button in the bar stays, and the next step asks again', async () => {
  const { page, card, tell, shot } = await withUpdates(DESKTOP);
  await tell({ state: 'available', version: '1.1.0' });
  await shot('update-editor');
  await card.getByRole('button', { name: 'Later' }).click();
  await card.waitFor({ state: 'detached' });
  await tell({ state: 'available', version: '1.1.0' });
  assert.equal(await card.count(), 0, 'the look after some hours does not ask again');
  await page.getByRole('button', { name: 'Update to 1.1.0' }).click();
  await tell({ state: 'failed', version: '1.1.0' });
  await card.getByRole('button', { name: 'Try again' }).click();
  assert.deepEqual(await page.evaluate(() => window.did), ['download', 'download']);
});

test('the card fits on a narrow window', async () => {
  const { page, card, tell, shot } = await withUpdates(PHONE);
  await tell({ state: 'available', version: '1.1.0' });
  await card.waitFor();
  const box = await card.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= PHONE.width, JSON.stringify(box));
  await shot('update-phone');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

});
