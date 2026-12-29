// The camera cut by who speaks: two people at a table, each filmed by an own camera with sound.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { FILES, launch, openApp } from './app.mjs';
import { tone, wav } from './sound.mjs';

const SECONDS = 16;
/** The first person speaks up to 6 s and from 11 s on, the second one between. Each camera hears the other person quietly, and the second one is set louder. */
const speech = (hz, on) => (t) => (on(t) && t % 0.5 < 0.4 ? tone(hz, 0.2)(t) : 0);
const first = speech(220, (t) => t > 0.5 && (t < 6 || t > 11));
const second = speech(330, (t) => t > 6 && t < 11);
let browser;
before(async () => {
  browser = await launch();
  for (const [name, color, hear] of [['speaker-a', 'red', (t) => first(t) + 0.25 * second(t)], ['speaker-b', 'blue', (t) => 1.8 * (second(t) + 0.25 * first(t))]]) {
    if (existsSync(join(FILES, `${name}.mp4`))) continue;
    wav(`${name}.wav`, SECONDS, hear);
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=320x180:r=30:d=${SECONDS}`, '-i', join(FILES, `${name}.wav`), '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(FILES, `${name}.mp4`)]);
    assert.equal(made.status, 0, String(made.stderr));
  }
});
after(() => browser.close());

test('the camera follows the person who speaks', async () => {
  const app = await openApp(browser, { files: ['speaker-a.mp4', 'speaker-b.mp4'] });
  const { page } = app;
  // As the studio leaves them: each on its own layer, from the same moment on.
  await app.ed((e) => e.change((p) => {
    const track = (n) => ({ ...p.tracks.find((t) => t.kind === 'video'), id: `cam${n}`, name: `Camera ${n}`, source: { device: `phone:${n}`, name: `Phone ${n}`, picture: true, sound: true } });
    const clip = (n, name) => ({ ...p.items.find((i) => i.name === name), id: `clip${n}`, at: 0, track: `cam${n}`, link: undefined });
    return { ...p, tracks: [track(1), track(2)], items: [clip(1, 'speaker-a.mp4'), clip(2, 'speaker-b.mp4')] };
  }));
  await page.keyboard.press('Shift+C');
  await page.getByRole('button', { name: 'Cut by who speaks' }).click();
  const box = page.getByRole('dialog', { name: 'Cut by who speaks' });
  await app.shot('speakers-dialog');

  // A camera without a person of its own leaves only one microphone, and that cannot be compared.
  await app.pick('Microphone for Phone 2', 'all');
  assert.ok(await box.getByRole('button', { name: 'Cut', exact: true }).isDisabled());
  await box.getByText('Choose the microphone of two people or more').waitFor();
  await app.pick('Microphone for Phone 2', 'cam2');
  await box.getByRole('button', { name: 'Cut', exact: true }).click();
  await page.getByText(/^Cut into 3 shots/).waitFor({ timeout: 30000 });

  const row = await app.ed((e) => { const cut = e.project.tracks.find((t) => t.cut); return e.project.items.filter((i) => i.track === cut.id).sort((a, b) => a.at - b.at).map((i) => [i.name, i.at, i.volume]); });
  assert.deepEqual(row.map((r) => r[0]), ['speaker-a.mp4', 'speaker-b.mp4', 'speaker-a.mp4']);
  assert.ok(Math.abs(row[1][1] - 6) < 0.4 && Math.abs(row[2][1] - 11) < 0.4, JSON.stringify(row));
  assert.ok(row.every((r) => r[2] === 0), 'the sound still comes from the layers of the cameras');
  await app.seek(8);
  const [r, , b] = await app.color(0.5, 0.5);
  assert.ok(b > 200 && r < 60, 'the second person is seen');
  await app.shot('speakers-cut');

  await page.keyboard.press('Control+z');
  assert.equal(await app.ed((e) => e.project.items.length), 2, 'one step back takes the whole cut away');
  // The same from the menu of a layer.
  await app.ed((e) => e.setSelected('clip1'));
  await page.getByRole('button', { name: 'Options for Camera 1' }).click();
  await page.getByRole('menuitem', { name: 'Cut by who speaks…' }).click();
  await box.waitFor();
  await page.keyboard.press('Delete');
  assert.equal(await app.ed((e) => e.project.items.length), 2, 'keys do not reach the clips behind the window');
  await page.keyboard.press('Escape');
  await box.waitFor({ state: 'detached' });
  await app.healthy();
});
