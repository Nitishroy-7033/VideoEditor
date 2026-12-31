// Tests an update as people get it: installs an old version into a test folder, lets the app find a newer one, clicks Update, closes the app and starts it again.
// Run: npm run test:update -- old.exe new.exe. The latest.yml of the new one has to lie beside it. The app looks on this computer instead of GitHub.
// It stops at once when OneClick is installed here already. The app uses its own empty storage, so projects and settings are not touched.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
if (process.argv.length < 4) { console.error('Run: npm run test:update -- old.exe new.exe'); process.exit(1); }
const [old, newer] = process.argv.slice(2).map((f) => resolve(f));
const files = dirname(newer);
const next = readFileSync(join(files, 'latest.yml'), 'utf8').match(/^version: (.+)$/m)[1].trim();

const powershell = (text) => spawnSync('powershell', ['-NoProfile', '-Command', text], { encoding: 'utf8' }).stdout.trim();
const installed = () => powershell("Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'OneClick *' } | ForEach-Object { $_.DisplayVersion }");
if (installed()) { console.error('OneClick is installed on this computer. This test would replace and remove it, so it does not start'); process.exit(1); }

const home = join(realpathSync.native(tmpdir()), 'OneClick update test');
rmSync(home, { recursive: true, force: true });
mkdirSync(home, { recursive: true });
const folder = join(home, 'OneClick');
const exe = join(folder, 'OneClick.exe');
const ok = (text) => console.log(`ok   ${text}`);
const until = async (what, say, seconds = 120) => { for (let i = 0; !what(); i++) { assert.ok(i < seconds, say); await new Promise((r) => setTimeout(r, 1000)); } };

const asked = [];
const server = createServer((req, res) => {
  const file = join(files, basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  asked.push(basename(file));
  if (!existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-length': statSync(file).size });
  createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));

const start = async () => {
  const app = await _electron.launch({ executablePath: exe, args: [`--user-data-dir=${join(home, 'data')}`], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }, timeout: 120000 }); // the first start of a new version is slow while Windows checks its files
  // Test windows open on the built-in screen, as in builtin-screen.cjs.
  await app.evaluate(({ BrowserWindow, screen }) => {
    const own = screen.getAllDisplays().find((d) => d.internal);
    if (own) for (const w of BrowserWindow.getAllWindows()) w.setPosition(own.workArea.x + 20, own.workArea.y + 20);
  });
  return { app, page: await app.firstWindow(), version: await app.evaluate(({ app: a }) => a.getVersion()) };
};

try {
  spawnSync(old, ['/S', `/D=${folder}`], { windowsVerbatimArguments: true });
  await until(() => existsSync(exe) && installed(), 'the old version was not installed');
  const before = installed();
  assert.notEqual(before, next);
  writeFileSync(join(folder, 'resources', 'app-update.yml'), `provider: generic\nurl: http://127.0.0.1:${server.address().port}/\nupdaterCacheDirName: oneclick-update-test\n`);
  {
    const { app, page, version } = await start();
    assert.equal(version, before);
    const card = page.getByRole('region', { name: 'Update' });
    await card.getByRole('heading', { name: `Version ${next} is here` }).waitFor({ timeout: 30000 });
    assert.ok(!asked.some((f) => f.endsWith('.exe')), 'it downloaded without asking');
    ok(`version ${version} found ${next} at the start, and asked`);
    await card.getByRole('button', { name: 'Update', exact: true }).click();
    await card.getByRole('heading', { name: `Version ${next} is ready` }).waitFor({ timeout: 120000 });
    await page.screenshot({ path: join(ROOT, 'test-results', 'update-real-ready.png') });
    assert.equal(installed(), before);
    ok('it was downloaded in the background');
    await app.close();
  }
  await until(() => installed() === next && existsSync(exe) && !powershell('Get-Process OneClick-Setup*,OneClick -ErrorAction SilentlyContinue'), 'closing the app did not install the new version');
  ok('closing the app installed it, without a window');
  const { app, version } = await start();
  assert.equal(version, next);
  await app.close();
  ok(`the next start opened version ${version}`);
} finally {
  server.close();
  // Only what this test installed itself.
  const remove = join(folder, 'Uninstall OneClick.exe');
  if (existsSync(remove)) spawnSync(remove, ['/currentuser', '/S', `_?=${folder}`], { windowsVerbatimArguments: true });
  for (const d of [home, join(process.env.LOCALAPPDATA, 'oneclick-update-test')]) try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { console.error(`${d} could not be deleted: ${e.message}`); }
}
