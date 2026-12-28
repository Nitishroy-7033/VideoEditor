// A shaky video of CreatorCam becomes steady with the motion of the phone, without looking at its pictures.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { trailBox } from '../phone.mjs';
import { FILES, launch, openApp } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

test('the motion of the phone makes a video steady', async () => {
  // How shaky.mp4 moves is known from scripts/test-ui.mjs. A phone that turned like this would have filmed it.
  const focal = 0.8;
  const turns = Array.from({ length: 120 }, (_, n) => {
    const right = -(n * 0.4 + 10 * Math.sin(n * 1.7) + 5 * Math.sin(n * 0.6)) / 640;
    const down = -(8 * Math.sin(n * 2.2 + 1) + 4 * Math.sin(n * 0.5)) / 640;
    const [x, y, z] = [Math.atan(down / focal) / 2, Math.atan(right / focal) / 2, (0.012 * Math.sin(n * 1.3)) / 2];
    return { at: n / 30, focal, front: false, turn: [Math.sqrt(1 - x * x - y * y - z * z), x, y, z] };
  });
  const name = `${Date.now()}-turned.mp4`;
  writeFileSync(join(FILES, name), Buffer.concat([readFileSync(join(FILES, 'shaky.mp4')), trailBox({ held: 0, flip: false, wide: 1, tall: 360 / 640, turns })]));
  const app = await openApp(browser, { files: [name] });
  await app.ed((e) => e.setSelected(e.project.items[0].id));
  /** How far the magenta square is from the middle of its neighbours in time, in pixels of the video. */
  const shaking = async () => {
    const at = [];
    for (let n = 40; n < 60; n++) {
      await app.seek(n / 30 + 0.005);
      at.push(await app.page.evaluate(() => {
        const c = document.querySelector('.scene canvas');
        const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        let [sx, sy, all] = [0, 0, 0];
        for (let i = 0; i < width * height; i++) { const much = Math.min(data[i * 4], data[i * 4 + 2]) - data[i * 4 + 1] - 120; if (much > 0) { sx += (i % width) * much; sy += Math.floor(i / width) * much; all += much; } }
        return [(sx / all / width) * 640, (sy / all / height) * 360];
      }));
    }
    const off = at.slice(1, -1).map(([x, y], i) => Math.hypot(x - (at[i][0] + at[i + 2][0]) / 2, y - (at[i][1] + at[i + 2][1]) / 2));
    return Math.sqrt(off.reduce((sum, v) => sum + v * v, 0) / off.length);
  };
  const shaky = await shaking();
  const began = Date.now();
  await app.page.getByRole('switch', { name: 'Steady picture on' }).click();
  await app.page.waitForFunction(() => window.editor.project.items[0].steady, null, { timeout: 30000 });
  const took = Date.now() - began;
  assert.equal(await app.ed((e) => e.project.items[0].steady.at.length), 120, 'one value for each picture of the phone');
  const calm = await shaking();
  console.log(`shaking: ${shaky.toFixed(2)} px before, ${calm.toFixed(2)} px after, in ${took} ms`);
  assert.ok(calm < shaky * 0.25, `${calm} px of ${shaky} px are left`);
  await app.healthy();
});
