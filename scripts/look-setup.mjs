// Quick look at the installer page, with a picture of every slide and state in test-results. Run: node scripts/look-setup.mjs, or only some: node scripts/look-setup.mjs cut remove
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'test-results');
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, server: { port: 0, hmr: false, watch: { ignored: ['**'] } }, logLevel: 'error' });
await server.listen();
const url = `http://localhost:${server.httpServer.address().port}/setup.html`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (query) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.on('pageerror', (e) => errors.push(`${query}: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${query}: ${m.text()}`); });
  await page.goto(`${url}?${query}`);
  await page.locator('.setup__words').waitFor({ timeout: 60000 });
  return page;
};
const shot = (page, name) => page.screenshot({ path: join(OUT, `setup-${name}.png`) });
try {
  const slides = ['cut', 'color', 'cutout', 'captions', 'sound', 'animate', 'record', 'live', 'export', 'private'];
  const go = (page, name) => page.getByRole('button', { name, exact: true }).click();
  const jobs = {
    options: async () => { const page = await open(''); await go(page, 'Options'); await page.waitForTimeout(700); await shot(page, 'options'); return page; },
    work: async () => { const page = await open('seconds=6'); await go(page, 'Install'); await page.waitForTimeout(3500); await shot(page, 'work'); await page.getByText('OneClick is ready').waitFor(); await page.waitForTimeout(2300); await shot(page, 'done'); return page; },
    failed: async () => { const page = await open('fail=1&seconds=3'); await go(page, 'Install'); await page.getByRole('button', { name: 'Try again' }).waitFor(); await page.waitForTimeout(700); await shot(page, 'failed'); return page; },
    update: async () => { const page = await open('mode=update&running=1&auto=1'); await page.waitForTimeout(4800); await shot(page, 'update'); return page; },
    remove: async () => { const page = await open('mode=remove&seconds=4'); await page.waitForTimeout(700); await shot(page, 'remove'); await go(page, 'Remove'); await page.waitForTimeout(2400); await shot(page, 'removing'); await page.getByText('OneClick is removed').waitFor(); await page.waitForTimeout(700); await shot(page, 'removed'); return page; },
    full: async () => { const page = await open('full=1'); await page.waitForTimeout(700); await shot(page, 'full'); return page; },
    ...Object.fromEntries(slides.map((id, i) => [id, async () => { const page = await open(''); await page.locator('.slides__clip').nth(i).click(); for (const at of [1, 2]) { await page.waitForTimeout(2800); await shot(page, `${id}-${at}`); } return page; }])),
  };
  // Three at a time: more of them make each other slow, and the pictures come too late.
  const only = process.argv.slice(2);
  const todo = Object.keys(jobs).filter((k) => !only.length || only.includes(k));
  await Promise.all([0, 1, 2].map(async () => { while (todo.length) await (await jobs[todo.shift()]()).close(); }));
} finally { await browser.close(); await server.close(); }
console.log(errors.length ? errors.join('\n') : 'no errors in the page');
process.exit(errors.length ? 1 : 0); // the server of Vite can hold it open
