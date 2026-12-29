import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const home = async () => {
  const app = await openApp(browser);
  await app.page.getByRole('button', { name: 'Home: all projects' }).click();
  await app.page.locator('.home').waitFor();
  return app;
};

describe('quickstart', { concurrency: true }, () => {

test('a video dropped on the home page starts a project with it', async () => {
  const app = await home();
  const { page } = app;
  await app.shot('home-quickstart');
  const dropped = await page.evaluateHandle(() => new DataTransfer());
  await page.setInputFiles('input[aria-label="Video for a Short"]', []);
  await page.evaluate(async (data) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'give';
    input.onchange = () => data.items.add(input.files[0]);
    document.body.append(input);
  }, dropped);
  await page.setInputFiles('#give', join(FILES, 'scenes.mp4'));
  await page.dispatchEvent('.home__body', 'drop', { dataTransfer: dropped });
  await page.waitForFunction(() => !window.editor.home && window.editor.project.name === 'scenes', null, { timeout: 30000 });
  assert.equal(await app.ed((e) => e.project.ratio), '16:9');
  await app.healthy();
});

test('Make a Short gives an upright project with the face keys on the video', async () => {
  const app = await home();
  const { page } = app;
  await page.setInputFiles('input[aria-label="Video for a Short"]', join(FILES, 'scenes.mp4'));
  // The steps load models from the internet the first time.
  await page.waitForFunction(() => !window.editor.home, null, { timeout: 240000 });
  const made = await app.ed((e) => ({ name: e.project.name, ratio: e.project.ratio, clips: e.project.items.filter((i) => i.type === 'video') }));
  assert.equal(made.name, 'scenes');
  assert.equal(made.ratio, '9:16');
  assert.ok(made.clips.length >= 1 && made.clips.every((c) => c.fit === 'fill' && c.auto?.x?.length >= 2), 'every piece follows');
  await app.shot('short-made');
});

test('the projects can be narrowed to one shape', async () => {
  const app = await home();
  const { page } = app;
  await app.pick('Shape of the projects', '9:16');
  await page.getByText('No project has this shape').waitFor();
  await page.getByRole('button', { name: 'Show all projects' }).click();
  await page.locator('.ptile').waitFor();
  await app.healthy();
});

});
