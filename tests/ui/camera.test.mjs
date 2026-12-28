// A project of CreatorCam that was saved as a file.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { writeZip } from '../../src/model/zip.ts';
import { trip } from '../phone.mjs';
import { FILES, launch, openApp } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

test('a file of CreatorCam opens as a project that can be edited', async () => {
  const app = await openApp(browser);
  const file = join(FILES, `${Date.now()}-trip.vproj`);
  writeFileSync(file, Buffer.concat(writeZip(trip((n) => readFileSync(join(FILES, n))).map(([name, data]) => ({ name, data: new Uint8Array(data) })))));
  await app.page.getByRole('button', { name: 'Home: all projects' }).click();
  await app.page.setInputFiles('input[accept*=".vproj"]', file);
  await app.page.waitForFunction(() => !window.editor.home && window.editor.project.name === 'Trip from the phone', null, { timeout: 30000 });
  const items = await app.ed((e) => e.project.items.map((i) => ({ type: i.type, at: i.at, start: i.start, end: i.end })));
  assert.deepEqual(items, [
    { type: 'text', at: 0, start: 0, end: 2 }, { type: 'video', at: 0, start: 1, end: 3 }, { type: 'video', at: 2, start: 3.5, end: 5.5 },
    { type: 'image', at: 4, start: 0, end: 3 }, { type: 'audio', at: 1, start: 0, end: 4 },
  ]);
  // The film strips arrive after the project was opened.
  await app.page.waitForFunction(() => window.editor.library.every((m) => m.frames.length), null, { timeout: 30000 });
  await app.seek(1);
  await app.shot('camera-project');
  const [r, g, b] = await (async () => { await app.seek(2.5); return app.color(0.3, 0.3); })();
  assert.ok(Math.abs(r - 200) < 8 && g < 8 && b < 8, `the look makes it ${r}, ${g}, ${b}`);
  await app.seek(4); // the middle of the black cut
  const dark = await app.color(0.3, 0.3);
  assert.ok(Math.max(...dark.slice(0, 3)) < 30, `the cut is ${dark}`);
  await app.seek(5.5);
  assert.ok(Math.max(...(await app.color(0.3, 0.3)).slice(0, 3)) > 60, 'the photo is seen');
  await app.healthy();
});
