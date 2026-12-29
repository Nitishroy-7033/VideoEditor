// Sounds of other people: the starter pack, the online search and the credits. The internet is played by the test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILES, launch, openApp, PHONE } from './app.mjs';
import { db, level, samples, save, tone, wav } from './sound.mjs';

let browser;
before(async () => { browser = await launch(); wav('online.wav', 3, tone(700, 0.3)); });
after(() => browser.close());

const result = (n, more = {}) => ({ id: `id-${n}`, title: `Rain ${n}.wav`, url: `https://cdn.freesound.org/previews/${n}.mp3`, foreign_landing_url: `https://freesound.org/people/x/sounds/${n}`, creator: 'Ines', license: 'by', license_version: '4.0', source: 'freesound', duration: 3000, ...more });
/** Answers in place of Openverse and Freesound. `asked` has every search. */
async function internet(app, answer) {
  const asked = [];
  await app.page.route('https://api.openverse.org/**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    asked.push(Object.fromEntries(q));
    return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, ...answer(q) });
  });
  await app.page.route('https://cdn.freesound.org/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'audio/wav', body: readFileSync(join(FILES, 'online.wav')) }));
  await app.page.route('https://prod-1.storage.jamendo.com/**', (r) => r.abort());
  return asked;
}
const online = async (app, words) => {
  await app.page.getByRole('radio', { name: 'Sounds: Online' }).click();
  await app.page.getByRole('textbox', { name: 'Search online sounds' }).fill(words);
  await app.page.keyboard.press('Enter');
};
const json = (body) => ({ json: body });

describe('sounds of others', { concurrency: 2 }, () => {

test('starter pack: found, played, added once, with a star. Every file has sound', async () => {
  const app = await openApp(browser);
  await app.view('Audio');
  // Every group has its name in the list, and the recordings are at the top.
  assert.deepEqual(await app.page.locator('.sounds__group').allTextContents(), ['Songs', 'Nature', 'People', 'Things', 'Hits', 'Moves', 'Signals', 'Rooms', 'Music']);
  await app.shot('sounds-groups');
  await app.pick('Which built-in sounds', 'Nature');
  assert.ok(await app.page.locator('.sounds__row').count() >= 5);
  await app.page.getByRole('button', { name: 'Listen to River' }).click();
  await app.page.getByRole('button', { name: 'Stop River' }).click();
  await app.page.getByRole('button', { name: 'Give River a star' }).click();
  for (const n of [1, 2]) {
    await app.page.getByRole('button', { name: 'Add River', exact: true }).click();
    await app.page.waitForFunction((k) => window.editor.project.items.length === k, n);
  }
  const river = await app.ed((e) => e.library.map((m) => [m.name, m.sound, m.credits[0].licence]));
  assert.deepEqual(river, [['River.mp3', 'pack:river', 'CC0']]);
  await app.page.getByText('No sound in this video needs a credit.').waitFor();
  await app.shot('sounds-pack');
  // The own files are one click away, not below the whole list.
  await app.page.getByRole('radio', { name: 'Sounds: Yours' }).click();
  await app.page.getByRole('button', { name: 'Add River.mp3 to the timeline' }).waitFor();
  await app.shot('sounds-yours');
  // Every file of the pack can be read, is not silent, and is as long as the list says.
  const bad = await app.page.evaluate(async () => {
    const pack = (await import('/src/data/soundPack.json')).default;
    const out = [];
    for (const s of pack) {
      const data = await (await fetch(`./sounds/${s.id}.mp3`)).arrayBuffer();
      const sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data);
      const top = sound.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      if (top < 0.3 || top > 1.05 || Math.abs(sound.duration - s.seconds) > 0.3) out.push([s.name, top, sound.duration, s.seconds]);
    }
    return out;
  });
  assert.deepEqual(bad, []);
  await app.healthy();
});

test('online: searched on Enter only, added, heard in the export, credited, and kept after a restart', async () => {
  const app = await openApp(browser);
  await app.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const asked = await internet(app, (q) => json({ page_count: 2, results: q.get('page') === '2' ? [result(3), result(1)] : [result(1), result(2, { license: 'cc0', license_version: '1.0' }), result(9, { license: 'by-nc' })] }));
  await app.view('Audio');
  await online(app, 'rain');
  await app.page.getByRole('button', { name: 'Add Rain 1', exact: true }).waitFor();
  assert.equal(await app.page.locator('.sounds__row').count(), 2, 'a sound that is not for every use is left out');
  assert.equal(asked.length, 1);
  await app.shot('sounds-online');
  await app.page.getByRole('button', { name: 'Show more' }).click();
  await app.page.getByRole('button', { name: 'Add Rain 3', exact: true }).waitFor();
  assert.equal(await app.page.locator('.sounds__row').count(), 3, 'the same sound is not shown twice');
  // The same words again are not asked again.
  await app.page.getByRole('textbox', { name: 'Search online sounds' }).press('Enter');
  await app.page.waitForFunction(() => document.querySelectorAll('.sounds__row').length === 2);
  assert.equal(asked.length, 2);
  await app.page.getByRole('switch', { name: 'Only sounds without credit' }).click();
  await app.page.waitForFunction(() => document.querySelectorAll('.sounds__row').length === 2);
  assert.equal(asked.at(-1).license, 'cc0');
  await app.page.getByRole('button', { name: 'Add Rain 1', exact: true }).click();
  await app.page.waitForFunction(() => window.editor.project.items.length === 1);
  await app.page.getByText('1 sound in this video must be credited').waitFor();
  await app.page.getByRole('button', { name: 'Copy credits' }).click();
  await app.page.getByText('Credits copied').waitFor();
  assert.match(await app.page.evaluate(() => navigator.clipboard.readText()), /"Rain 1\.wav" by Ines \(Freesound\), CC BY 4\.0/);
  await app.shot('sounds-credits');
  const heard = samples(await save(app));
  assert.ok(db(level(heard, 700, 0.5, 2, 8000)) > -20, 'the sound is in the export');
  await app.page.waitForFunction(() => window.editor.saved);
  await app.page.reload();
  await app.page.waitForFunction(() => window.editor?.loaded);
  await app.continue();
  assert.equal(await app.ed((e) => e.library[0].credits[0].by), 'Ines');
  await app.healthy();
});

test('online: a limit, no internet, a site that refuses, and nothing found are told in plain words', async () => {
  const app = await openApp(browser);
  let mode = 'limit';
  await internet(app, () => (mode === 'limit' ? { status: 429, json: {} } : mode === 'none' ? json({ page_count: 0, results: [] }) : json({ page_count: 1, results: [result(5, { source: 'jamendo', url: 'https://prod-1.storage.jamendo.com/?trackid=5', foreign_landing_url: 'https://www.jamendo.com/track/5' })] })));
  await app.view('Audio');
  await online(app, 'one');
  await app.page.getByRole('alert').filter({ hasText: 'only a few new searches a day' }).waitFor();
  mode = 'none';
  await online(app, 'two');
  await app.page.getByText('Nothing found.').first().waitFor();
  mode = 'refuse';
  await online(app, 'three');
  await app.page.getByRole('button', { name: 'Add Rain 5', exact: true }).click();
  await app.page.getByText('Use the installed app').waitFor();
  assert.equal(await app.ed((e) => e.project.items.length), 0);
  await app.page.route('https://api.openverse.org/**', (r) => r.abort());
  await online(app, 'four');
  await app.page.getByRole('alert').filter({ hasText: 'cannot be reached' }).waitFor();
});

test('phone: the online search fits', async () => {
  const app = await openApp(browser, { size: PHONE });
  await internet(app, () => json({ page_count: 1, results: [result(1, { title: 'A very long name of a sound that does not fit in one line of a phone.wav' })] }));
  await app.view('Audio');
  await app.shot('sounds-phone-before');
  const sheet = app.page.getByRole('button', { name: 'Sounds', exact: true });
  if (await sheet.count()) await sheet.first().click();
  await online(app, 'rain');
  await app.page.locator('.sounds__row').first().waitFor();
  await app.shot('sounds-phone');
  await app.healthy();
});
});
