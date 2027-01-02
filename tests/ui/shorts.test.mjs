// Make Shorts on the home page of the desktop app. The AI itself is played by this test: it is a 3 GB program of its own. Listening is real.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { FILES, launch, openApp } from './app.mjs';

const browser = await launch();
after(() => browser.close());
const voice = join(FILES, 'voice.wav');
const skip = existsSync(voice) ? false : 'No voice on this computer';

test('Make Shorts asks for the download, shows what it found, and makes each chosen Short a project', { skip, timeout: 240000 }, async () => {
  // The same two sentences three times, with silence between them.
  const talk = join(FILES, `${Date.now()}-talk.mp4`);
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25', '-stream_loop', '2', '-i', voice, '-filter_complex', '[1:a]apad=whole_dur=40[a]', '-map', '0:v', '-map', '[a]', '-t', '30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', talk]);
  assert.equal(made.status, 0, String(made.stderr));
  // The bridge is there before the app starts, like in the desktop app.
  const own = { newContext: async (o) => {
    const context = await browser.newContext(o);
    await context.addInitScript(() => {
      const asked = (window.asked = []);
      let there = false;
      const brain = {
        windowDo() {}, zoom() {}, asrModelGet: async () => null, asrModelPut: async () => true, recentList: async () => [],
        brainState: async () => ({ can: true, ready: there, left: there ? 0 : 3.4e9, size: 0 }),
        brainGet: async () => { there = true; },
        brainStart: async () => { asked.push('start'); },
        brainStop: () => { asked.push('stop'); },
        brainAsk: async ({ messages, schema }) => {
          const keys = Object.keys(schema.properties);
          const content = messages[0].content;
          asked.push(keys.join());
          if (keys.includes('stories')) { window.read = content; return JSON.stringify({ stories: [{ first: 1, last: 1, what: 'The fox', score: 90 }, { first: 5, last: 5, what: 'The test', score: 70 }] }); }
          if (keys.includes('shorts')) return JSON.stringify({ shorts: [{ title: 'The fox jumps', why: 'It is quick', score: 90, moment: 1 }] });
          if (keys.includes('common')) return JSON.stringify({ common: 'nothing', number: 0 });
          if (!keys.includes('seen')) return JSON.stringify(Object.fromEntries(keys.map((k, i) => [k, i ? 'no' : 'yes'])));
          window.pictures = content.filter((c) => c.type === 'image_url' && c.image_url.url.startsWith('data:image/jpeg')).length;
          return JSON.stringify({ seen: 'A test card', picture: 60 });
        },
      };
      window.desktop = new Proxy(brain, { get: (o2, name) => o2[name] ?? (typeof name === 'string' && name.startsWith('on') ? () => () => {} : undefined), has: (o2, name) => name in o2 });
    });
    return context;
  } };
  const app = await openApp(own);
  const { page } = app;
  await page.evaluate(() => window.editor.setHome(true));
  const before = await page.evaluate(() => window.editor.projects.length);

  await page.getByRole('button', { name: 'Make Shorts' }).click();
  const box = page.getByRole('dialog', { name: 'Make Shorts' });
  await page.setInputFiles('input[aria-label="Long video"]', talk);
  await box.getByText('(0:30)').waitFor();
  await box.getByLabel('How many Shorts', { exact: true }).last().fill('2');
  await page.keyboard.press('Enter');
  await box.getByRole('radio', { name: 'Length: 15-30 s' }).click();
  await app.pick('Spoken in', 'en');
  await box.getByRole('button', { name: 'Find the best parts' }).click();
  await box.getByText('3.4 GB download').waitFor();
  await app.shot('shorts-download');
  await box.getByRole('button', { name: 'Download 3.4 GB' }).click();
  await box.getByText('2 Shorts found').waitFor({ timeout: 180000 });

  // The AI read numbered lines of what was really said, and looked at pictures.
  assert.match(await page.evaluate(() => window.read), /\n1: .*fox/i);
  assert.equal(await page.evaluate(() => window.pictures), 3);
  assert.equal(await page.evaluate(() => window.asked.at(-1)), 'stop');
  await box.getByRole('button', { name: 'Play "The fox jumps"' }).click();
  await page.waitForFunction(() => document.querySelector('.shorts__play')?.currentTime > 0.3);
  await app.shot('shorts-found');
  await box.getByRole('button', { name: 'Stop "The fox jumps"' }).click();

  // What the AI left out comes from the next best moment. It is switched off here.
  await box.getByRole('switch', { name: 'Make "The test"' }).click();
  await box.getByRole('button', { name: 'Make 1 Short' }).click();
  await box.waitFor({ state: 'detached', timeout: 120000 });
  await page.waitForFunction((n) => window.editor.projects.length === n + 1, before);
  const short = await page.evaluate(() => window.editor.projects.find((p) => p.name === 'The fox jumps'));
  assert.equal(short.project.ratio, '9:16');
  const clips = short.project.items.filter((i) => i.type === 'video');
  assert.ok(clips.length >= 1 && clips.every((c) => c.fit === 'fit' && c.media === short.media[0].id));
  assert.equal(short.project.background.kind, 'blur'); // no face in a test card, so the whole picture is shown
  assert.match(short.project.items.filter((i) => i.caption).map((c) => c.text.content).join(' '), /fox/i);

  // It opens like every other project, with its video.
  await page.evaluate((id) => window.editor.openProject(id), short.id);
  await page.waitForFunction(() => window.editor.project.name === 'The fox jumps' && window.editor.media.length === 1);
  await page.evaluate(() => window.editor.setHome(false));
  await app.shot('shorts-project');
  app.healthy?.();
});

test('without the desktop app the tile stays Make a Short', async () => {
  const app = await openApp(browser);
  await app.page.evaluate(() => window.editor.setHome(true));
  await app.page.getByRole('button', { name: 'Make a Short' }).waitFor();
  assert.equal(await app.page.getByRole('button', { name: 'Make Shorts' }).count(), 0);
});
