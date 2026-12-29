import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, PHONE } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const SRT = `1
00:00:00,500 --> 00:00:02,000
um hello and welcome everybody

2
00:00:02,200 --> 00:00:04,000
this is the second line

3
00:00:04,500 --> 00:00:05,800
and it ends here
`;
const SPANISH = `WEBVTT

00:00:00.500 --> 00:00:02.000
hola y bienvenidos

00:00:02.200 --> 00:00:04.000
esta es la segunda
`;
const subs = (app) => app.ed((e) => e.project.items.filter((i) => i.caption).sort((a, b) => a.at - b.at).map((i) => ({ text: i.text.content, at: i.at, long: (i.end - i.start) / i.speed, track: i.track, twin: i.twin, spoken: i.text.spoken?.kind, x: i.x, y: i.y, speaker: i.speaker })));
const page = (app, name) => app.page.getByRole('tab', { name, exact: true }).click();
/** The screen with a video and three subtitles from a file. */
async function start(size) {
  const app = await openApp(browser, { size, files: ['scenes.mp4'] });
  await app.load(['scenes.mp4']);
  await app.view('Subtitles');
  if (!size) await page(app, 'Files'); else await app.page.locator('.mb__tools').getByRole('button', { name: 'Files' }).click();
  await app.page.setInputFiles('input[aria-label="Subtitle file"]', { name: 'a.srt', mimeType: 'text/plain', buffer: Buffer.from(SRT) });
  await app.page.waitForFunction(() => window.editor.project.items.filter((i) => i.caption).length === 3);
  return app;
}

describe('subtitles', { concurrency: true }, () => {
  test('the transcript: type, find and replace, split, join, delete, tidy up, undo', async () => {
    const app = await start();
    const { page: p } = app;
    const rows = p.locator('.subrow');
    assert.equal(await rows.count(), 3);
    await app.shot('subtitles');

    await rows.nth(1).locator('textarea').fill('this is the other line');
    assert.equal((await subs(app))[1].text, 'this is the other line');

    // A click on a word goes to the moment it is said.
    await rows.nth(1).locator('textarea').click();
    const at = await app.ed((e) => e.engine.time);
    assert.ok(at >= 2.2 && at < 4, `the playhead is at ${at}`);

    await p.getByRole('textbox', { name: 'Find in the subtitles' }).fill('other');
    assert.equal(await rows.count(), 1);
    await p.getByRole('textbox', { name: 'Replace with' }).fill('second');
    await p.getByRole('button', { name: 'Replace all' }).click();
    assert.equal((await subs(app))[1].text, 'this is the second line');
    await p.getByRole('textbox', { name: 'Find in the subtitles' }).fill('');

    await rows.nth(1).getByRole('button', { name: 'Subtitle 2', exact: true }).click();
    await app.ed((e) => e.engine.seek(3.1));
    await p.getByRole('button', { name: 'Split at the playhead' }).click();
    assert.equal((await subs(app)).length, 4);
    await rows.nth(1).getByRole('button', { name: 'Subtitle 2', exact: true }).click();
    await p.getByRole('button', { name: 'Join with the next one' }).click();
    assert.equal((await subs(app)).length, 3);
    assert.equal((await subs(app))[1].text.replace(/\s+/g, ' '), 'this is the second line');

    await p.getByRole('button', { name: 'Tidy up' }).click();
    await p.getByRole('menuitem', { name: 'Remove filler words' }).click();
    assert.equal((await subs(app))[0].text, 'hello and welcome everybody');
    await app.ed((e) => e.undo());
    assert.equal((await subs(app))[0].text, 'um hello and welcome everybody');

    await rows.nth(2).getByRole('button', { name: 'Subtitle 3', exact: true }).click();
    await p.getByRole('button', { name: 'Delete the chosen subtitles' }).click();
    assert.equal((await subs(app)).length, 2);
    await app.healthy();
  });

  test('times: of a subtitle and of one word', async () => {
    const app = await start();
    const { page: p } = app;
    const row = p.locator('.subrow').nth(1);
    await row.getByRole('textbox', { name: 'Start', exact: true }).fill('0:02.50');
    await p.keyboard.press('Enter');
    assert.ok(Math.abs((await subs(app))[1].at - 2.5) < 0.02);
    await row.getByRole('button', { name: 'Subtitle 2', exact: true }).click();
    await row.getByRole('button', { name: 'Word 3: the' }).click();
    await row.getByRole('textbox', { name: 'Said at' }).fill('3.3');
    await p.keyboard.press('Enter');
    const into = await app.ed((e) => { const i = e.project.items.filter((x) => x.caption).sort((a, b) => a.at - b.at)[1]; return i.at + i.words[2]; });
    assert.ok(Math.abs(into - 3.3) < 0.02, `the word is said at ${into}`);
    await row.getByRole('switch', { name: 'Keyword' }).click();
    await app.shot('subtitles-word');
    assert.ok(await app.ed((e) => 2 in e.project.items.filter((x) => x.caption).sort((a, b) => a.at - b.at)[1].strong));
    await app.healthy();
  });

  test('style and movement change all of them, or only the chosen ones, and own styles stay', async () => {
    const app = await start();
    const { page: p } = app;
    await page(app, 'Style');
    await p.getByRole('button', { name: 'Podcast' }).click();
    assert.deepEqual((await subs(app)).map((s) => s.spoken), ['color', 'color', 'color']);
    await app.shot('subtitles-style');
    await p.getByRole('radio', { name: 'Controls: Advanced' }).click();
    await p.locator('.subrow').nth(0).getByRole('button', { name: 'Subtitle 1', exact: true }).click();
    await p.getByRole('radio', { name: 'Change: Chosen (1)' }).click();
    await p.getByRole('radio', { name: 'Height: Top' }).click();
    const y = (await subs(app)).map((s) => s.y);
    assert.ok(y[0] < 0.3 && y[1] > 0.6, `only the first one moved: ${y}`);

    await p.getByRole('button', { name: 'Open My styles' }).click();
    await p.getByRole('textbox', { name: 'Name of the style' }).fill('Mine');
    await p.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal(await p.getByRole('button', { name: 'Mine', exact: true }).count(), 1);

    await page(app, 'Animate');
    await p.getByRole('button', { name: /^Karaoke/ }).click();
    assert.deepEqual((await subs(app)).map((s) => s.spoken), ['karaoke', 'karaoke', 'karaoke']);
    await app.ed((e) => e.engine.seek(1.2));
    await app.shot('subtitles-move');
    await app.healthy();
  });

  test('a second language beside the first: open, show both, save each', async () => {
    const app = await start();
    const { page: p } = app;
    await app.pick('Open as', 'es');
    await p.setInputFiles('input[aria-label="Subtitle file"]', { name: 'b.vtt', mimeType: 'text/vtt', buffer: Buffer.from(SPANISH) });
    await p.waitForFunction(() => window.editor.project.items.filter((i) => i.twin).length === 2);
    assert.equal(await p.locator('.subrow__texts.is-two').count(), 3);
    await app.pick('Shown in the video', 'both');
    await app.ed((e) => e.engine.seek(1.2));
    await app.shot('subtitles-two');
    // The original did not change.
    assert.deepEqual((await subs(app)).filter((s) => !s.twin).map((s) => s.text), ['um hello and welcome everybody', 'this is the second line', 'and it ends here']);

    const save = async (kind) => {
      await p.getByRole('radio', { name: `Kind of file: ${kind}` }).click();
      const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: `Save ${kind}`, exact: true }).click()]);
      return [file.suggestedFilename(), readFileSync(await file.path(), 'utf8')];
    };
    const [srt, text] = await save('SRT');
    assert.match(srt, /\.srt$/);
    assert.match(text, /00:00:02,200 --> 00:00:04,000\r?\nthis is the second line/);
    const [, ass] = await save('ASS');
    assert.match(ass, /\[V4\+ Styles\]/);
    await app.healthy();
  });

  test('on a phone', async () => {
    const app = await start(PHONE);
    await app.ed((e) => e.setSelected(null));
    await app.page.locator('.sheet').getByRole('button', { name: /close/i }).first().click();
    await app.page.locator('.mb__tools').getByRole('button', { name: 'Transcript' }).click();
    assert.equal(await app.page.locator('.sheet .subrow').count(), 3);
    await app.shot('subtitles-phone');
    const wide = await app.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `the page is ${wide} too wide`);
    await app.healthy();
  });
});
