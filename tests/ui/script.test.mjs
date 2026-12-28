// A rough cut from a script, with a real voice and the real speech model. The first run loads the model from the internet.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { FILES, launch, openApp } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const voice = join(FILES, 'voice.wav');
test('a script and a video with two takes become a rough cut', { skip: !existsSync(voice) && 'no voice on this computer' }, async () => {
  const film = join(FILES, 'takes.mp4');
  // The same two sentences twice, with a second between them.
  if (!existsSync(film)) {
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30', '-i', voice, '-filter_complex', '[1:a]apad=pad_dur=1,asplit[a][b];[a][b]concat=n=2:v=0:a=1[s]', '-map', '0:v', '-map', '[s]', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film]);
    assert.equal(made.status, 0, String(made.stderr));
  }
  const app = await openApp(browser, { files: ['takes.mp4'] });
  const long = await app.ed((e) => e.total);
  await app.page.getByRole('tab', { name: 'Captions', exact: true }).first().click();
  await app.page.getByRole('radio', { name: 'Quality: Fast' }).click();
  await app.page.getByRole('button', { name: 'Open Rough cut from a script' }).click();
  await app.page.getByLabel('Script', { exact: true }).fill('This is a small test of the video editor.\nThe quick brown fox jumps over the lazy dog.\nA line that nobody said at all.');
  await app.shot('script');
  await app.page.getByRole('button', { name: 'Make rough cut' }).click();
  await app.page.waitForFunction(() => window.editor.project.name.endsWith('rough cut'), null, { timeout: 240000 });
  const items = await app.ed((e) => e.project.items.map((i) => ({ type: i.type, at: i.at, start: i.start, end: i.end, text: i.text?.content })));
  const clips = items.filter((i) => i.type === 'video');
  assert.equal(clips.length, 2);
  assert.ok(clips.every((c) => c.start > long / 2 - 1), 'both are from the second take');
  assert.ok(clips[0].start > clips[1].start, 'the order is that of the script');
  assert.match(items.filter((i) => i.type === 'text').map((i) => i.text).join(' ').replace(/\s+/g, ' '), /^This is a small test of the video editor\. The quick brown fox/);
  assert.match(await app.page.locator('.toast').innerText(), /2 of 3 lines/);
  await app.shot('script-cut');
  await app.healthy();
});
