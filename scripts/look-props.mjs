// Quick look at the Properties panel of the record view, with screenshots. Run: node scripts/look-props.mjs
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-props-'));
const app = await _electron.launch({ executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined },
  args: ['-r', './scripts/builtin-screen.cjs', '.', `--user-data-dir=${join(own, 'data')}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [];
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 1400, height: 900 }).catch(() => {});
  const shot = (n) => page.screenshot({ path: join(ROOT, 'test-results', `props-${n}.png`) });
  await page.getByRole('button', { name: 'Record or go live' }).click();
  const side = page.getByRole('region', { name: 'Sources' });
  await side.getByRole('button', { name: 'Add a source' }).click();
  const kind = (name) => page.getByRole('radio', { name: `Kind of source: ${name}` }).click();
  await kind('Camera');
  await page.getByRole('menuitem', { name: /fake_device/i }).first().click();
  await kind('Media');
  await page.getByRole('menuitem', { name: 'Text', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('.recbox video').first().waitFor();
  const props = page.getByRole('region', { name: 'Properties' });
  await side.getByRole('button', { name: /fake_device/ }).click();
  await props.getByRole('group', { name: /^Settings of fake/ }).waitFor();
  await props.getByRole('button', { name: 'Fit', exact: true }).click();
  await props.getByLabel('Put it in a corner or the middle').click();
  await page.getByRole('option', { name: 'Bottom right' }).click().catch(async () => page.getByRole('menuitem', { name: 'Bottom right' }).click());
  await props.getByRole('button', { name: 'Mirror left and right' }).click();
  await page.waitForTimeout(800);
  await shot('camera');
  // A new name is in the list too. An empty name gives the first one back, and Esc changes nothing.
  const name = props.getByLabel('Name of the source');
  const first = await name.inputValue();
  await name.fill('Face camera');
  await name.press('Enter');
  await side.getByRole('button', { name: 'Face camera', exact: true }).waitFor();
  await name.fill('Other');
  await name.press('Escape');
  if ((await name.inputValue()) !== 'Face camera') throw new Error('Esc did not put the name back');
  await shot('name');
  await name.fill('');
  await name.press('Enter');
  await side.getByRole('button', { name: first, exact: true }).waitFor();
  // Corners, border and shadow.
  const type = async (label, value) => { const box = props.getByLabel(`${label} value`); await box.fill(String(value)); await box.press('Enter'); };
  await props.getByRole('button', { name: 'Make it a circle' }).click();
  await props.getByRole('switch', { name: 'Border on' }).click().catch(() => props.getByLabel('Border on').click());
  await props.getByLabel('Shadow on').click();
  await type('Size', 60);
  await page.waitForTimeout(600);
  await shot('circle');
  await props.getByText('Crop in the picture').scrollIntoViewIfNeeded();
  await shot('crop');
  await props.getByRole('textbox', { name: /name/i }).last().scrollIntoViewIfNeeded();
  await shot('foot');
  await type('Roundness', 40);
  // White, because it cannot be seen on the black background.
  const white = props.getByLabel('Color of the shadow', { exact: false }).locator('visible=true').last();
  await white.fill('#FFFFFF').catch(() => {});
  await white.press('Enter');
  await type('Strength', 100);
  await type('Left / right', 60);
  await page.waitForTimeout(600);
  await shot('soft');
  await side.getByRole('button', { name: /Your text|Text/ }).first().click();
  await props.getByText('Box behind it').click();
  await props.getByText('Outline', { exact: true }).click();
  await page.waitForTimeout(800);
  await shot('text');
  // Lower third, green screen and voice strength.
  await side.getByRole('button', { name: 'Add a source' }).click();
  await kind('Media');
  await page.getByRole('menuitem', { name: 'Lower third' }).click();
  await page.keyboard.press('Escape');
  await props.getByText('Save as brand').waitFor();
  await side.getByRole('button', { name: /fake_device/ }).click();
  await props.getByRole('button', { name: 'Open Effects' }).click();
  await props.getByRole('button', { name: 'Green screen' }).click();
  await page.waitForTimeout(1000);
  await shot('more');
  console.log(errors.length ? errors : 'Properties look done.');
} finally { await app.close(); }
