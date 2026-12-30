// Tests the finished installer on this computer: installs OneClick into a test folder, starts the installer again, and removes the app.
// Run after `npm run dist:win`: npm run test:setup, or with a file: npm run test:setup -- path/to/OneClick-Setup.exe
// With a second file, an installer of a newer version, it also updates in between, as the app itself does it.
// It stops at once when OneClick is installed here already, so it never touches a real installation. Projects and settings are not touched.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const setup = resolve(process.argv[2] ?? join(ROOT, 'release', `OneClick-Setup-${version}.exe`));
const newer = process.argv[3] && resolve(process.argv[3]);
if (newer && !existsSync(newer)) { console.error(`${newer} is missing`); process.exit(1); }
if (!existsSync(setup)) { console.error(`${setup} is missing. Run npm run dist:win first`); process.exit(1); }

const powershell = (text) => spawnSync('powershell', ['-NoProfile', '-Command', text], { encoding: 'utf8' }).stdout.trim();
const installed = () => powershell("Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'OneClick *' } | ForEach-Object { $_.DisplayVersion }");
if (installed()) { console.error('OneClick is installed on this computer. This test would replace and remove it, so it does not start'); process.exit(1); }

const place = spawnSync(electronPath, [join(ROOT, 'scripts/builtin-place.cjs')], { encoding: 'utf8' }).stdout.match(/place (\S+)/)?.[1] ?? '';
// With a space in it, because the installer takes the folder without quotes.
const home = join(realpathSync.native(tmpdir()), 'OneClick setup test');
rmSync(home, { recursive: true, force: true });
mkdirSync(home, { recursive: true });
const folder = join(home, 'OneClick');
const links = powershell("[Environment]::GetFolderPath('Desktop'); [Environment]::GetFolderPath('Programs')").split(/\r?\n/).map((d) => join(d.trim(), 'OneClick.lnk'));
const shots = join(ROOT, 'test-results');
mkdirSync(shots, { recursive: true });
const left = () => readdirSync(tmpdir()).filter((f) => f.startsWith('OneClickSetup-'));
const before = left();
let port = 9410;

/** Starts a program that shows the window, and connects to the page in it. */
async function open(file, args = []) {
  port++;
  const from = Date.now();
  const run = spawn(file, args, { windowsVerbatimArguments: true, env: { ...process.env, ONECLICK_SETUP_AT: place, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` } });
  const gone = new Promise((ok) => run.on('exit', ok));
  const end = () => Promise.race([gone, new Promise((_, no) => setTimeout(no, 60000, new Error('the window did not close')))]);
  for (;;) {
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
    const page = browser?.contexts()[0]?.pages().find((p) => p.url().includes('setup.oneclick'));
    if (page) { page.setDefaultTimeout(240000); await page.locator('.setup__words').waitFor(); return { page, end, came: Date.now() - from }; }
    await browser?.close();
    assert.ok(Date.now() - from < 60000, 'the window did not come');
    await new Promise((ok) => setTimeout(ok, 300));
  }
}
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
/** The page goes away while it is clicked, and that is right. */
const shut = (page) => page.locator('.winbtns__close').click().catch((e) => { if (!/closed|crashed/i.test(e.message)) throw e; });
/** A program in the folder of the app with its name, so the app counts as open. It shows no window and touches no settings. */
function pretend() {
  const file = join(folder, 'test', 'OneClick.exe');
  mkdirSync(join(folder, 'test'), { recursive: true });
  copyFileSync(join(process.env.SystemRoot, 'System32', 'ping.exe'), file);
  return spawn(file, ['-n', '900', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
}
/** Follows the work to its end. The numbers it saw go to a file. */
async function finish(page, name, half) {
  const from = Date.now(), seen = [];
  while (!(await page.getByText('OneClick is ready').isVisible())) {
    assert.ok(!(await page.getByRole('alert').isVisible()), await page.locator('.setup__words').innerText());
    const now = await page.evaluate(() => [Number(document.querySelector('.setup__progress')?.getAttribute('aria-valuenow') ?? -1), document.querySelector('.setup__steps .is-now')?.textContent ?? '', document.querySelector('.setup__work .hint')?.textContent ?? '']);
    if (now[0] >= 0) seen.push([Date.now() - from, ...now]);
    if (half && seen.length === 12) await page.screenshot({ path: join(shots, half) });
    await new Promise((r) => setTimeout(r, 400));
  }
  writeFileSync(join(shots, name), JSON.stringify(seen));
  assert.ok(seen.every((s, i) => !i || s[1] >= seen[i - 1][1]), 'the progress never goes back');
  return `in ${((Date.now() - from) / 1000).toFixed(1)} s, steps: ${[...new Set(seen.map((s) => s[2]))].map((step) => { const own = seen.filter((s) => s[2] === step); return `${step} ${own[0][1]}-${own.at(-1)[1]}% (${((own.at(-1)[0] - own[0][0]) / 1000).toFixed(1)} s)`; }).join(', ')}`;
}
const ok = (text) => console.log(`ok   ${text}`);
/** An uninstaller goes on in a copy of itself, so its exit tells nothing about the window. */
const until = async (what, say) => { for (let i = 0; !what(); i++) { assert.ok(i < 60, say); await new Promise((r) => setTimeout(r, 500)); } };

try {
  {
    const { page, end, came } = await open(setup, ['/NCRC', `/D=${home}`]);
    ok(`the window is there after ${(came / 1000).toFixed(1)} s`);
    await page.screenshot({ path: join(shots, 'setup-real-start.png') });
    await click(page, 'Options');
    assert.equal(await page.locator('.setup__folder .ellipsis').getAttribute('title'), folder);
    await page.getByRole('switch', { name: 'Open OneClick when done' }).click();
    await click(page, 'Install');
    ok(`installed ${await finish(page, 'setup-progress.json', 'setup-real-work.png')}`);
    await page.waitForTimeout(2600);
    await page.screenshot({ path: join(shots, 'setup-real-done.png') });
    await shut(page);
    assert.equal(await end(), 0);
    assert.ok(existsSync(join(folder, 'OneClick.exe')));
    assert.ok(installed());
    for (const l of links) assert.ok(existsSync(l), l);
    ok('the app, its entry in Windows and both icons are there');
  }
  {
    const { page, end } = await open(setup, ['/NCRC']);
    await page.getByRole('heading', { name: 'Install it again' }).waitFor();
    await shut(page);
    assert.equal(await end(), 1);
    assert.ok(existsSync(join(folder, 'OneClick.exe')));
    ok('a second start sees the app, and closing it changes nothing');
  }
  if (newer) {
    const old = installed();
    const app = pretend();
    const { page, end } = await open(newer, ['/NCRC', '--updated']);
    await page.getByRole('heading', { name: 'A new version is here' }).waitFor();
    await page.getByRole('button', { name: 'Close it and update' }).waitFor();
    await page.screenshot({ path: join(shots, 'setup-real-update.png') });
    app.kill();
    ok(`updated by itself after the app was closed, ${await finish(page, 'setup-progress-update.json')}`);
    await shut(page); // before the app opens by itself
    assert.equal(await end(), 0);
    assert.ok(existsSync(join(folder, 'OneClick.exe')));
    assert.notEqual(installed(), old);
    for (const l of links) assert.ok(existsSync(l), l);
    ok(`the version went from ${old} to ${installed()}, in the same folder`);
  }
  {
    const app = pretend();
    const { page } = await open(join(folder, 'Uninstall OneClick.exe'), ['/currentuser']);
    await page.getByRole('heading', { name: 'Remove OneClick?' }).waitFor();
    await page.screenshot({ path: join(shots, 'setup-real-remove.png') });
    await click(page, 'Close it and remove');
    await page.getByText('OneClick is removed').waitFor();
    await shut(page);
    await until(() => !existsSync(folder), 'the folder is still there');
    assert.equal(installed(), '');
    for (const l of links) assert.ok(!existsSync(l), l);
    assert.notEqual(app.exitCode ?? app.signalCode, null, 'the open app was not closed');
    ok('the open app was closed, and the app, its entry and its icons are gone');
  }
  await until(() => left().every((f) => before.includes(f)), `left behind: ${left()}`);
  ok('no temporary files are left');
} finally {
  // Only what this test installed itself.
  const remove = join(folder, 'Uninstall OneClick.exe');
  if (existsSync(remove)) spawnSync(remove, ['/currentuser', '/S', `_?=${folder}`], { windowsVerbatimArguments: true });
  // A problem here must not hide the one from above.
  try { rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { console.error(`${home} could not be deleted: ${e.message}`); }
}
