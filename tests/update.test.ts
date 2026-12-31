import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';
const { createUpdates } = createRequire(import.meta.url)('../electron/update.cjs');

/** Stands in for electron-updater. */
function make() {
  const seen: { state: string; version?: string; percent?: number }[] = [];
  const did = { checks: 0, downloads: 0, installs: 0, busy: false };
  const updater = Object.assign(new EventEmitter(), {
    autoDownload: true, autoInstallOnAppQuit: false,
    checkForUpdates: async () => { did.checks++; }, downloadUpdate: async () => { did.downloads++; }, quitAndInstall: () => { did.installs++; },
  });
  const updates = createUpdates({ updater, tell: (s: (typeof seen)[number]) => seen.push(s), busy: () => did.busy });
  return { updater, updates, seen, did };
}

test('nothing is downloaded before the person agrees, and it installs when the app closes', async () => {
  const { updater, updates, seen, did } = make();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, true);
  await updates.check();
  updater.emit('update-available', { version: '2.0.0' });
  assert.equal(did.downloads, 0);
  await updates.download();
  await updates.download(); // a second click
  assert.equal(did.downloads, 1);
  updater.emit('download-progress', { percent: 41.7 });
  updater.emit('update-downloaded', { version: '2.0.0' });
  assert.deepEqual(seen, [{ state: 'available', version: '2.0.0' }, { state: 'downloading', version: '2.0.0', percent: 0 }, { state: 'downloading', version: '2.0.0', percent: 41 }, { state: 'ready', version: '2.0.0' }]);
});

test('a later look does not put a finished download back to its start', async () => {
  const { updater, updates, did } = make();
  updater.emit('update-available', { version: '2.0.0' });
  await updates.download();
  await updates.check();
  updater.emit('update-downloaded', { version: '2.0.0' });
  await updates.check();
  assert.equal(did.checks, 0);
  assert.equal(updates.now().state, 'ready');
});

test('no internet at the start is quiet, a cut download can be tried again', async () => {
  const { updater, updates, seen, did } = make();
  updater.checkForUpdates = async () => { updater.emit('error', new Error('offline')); throw new Error('offline'); };
  await updates.check();
  assert.deepEqual(seen, []);
  updater.emit('update-available', { version: '2.0.0' });
  updater.downloadUpdate = async () => { did.downloads++; updater.emit('error', new Error('cut')); throw new Error('cut'); };
  await updates.download();
  assert.deepEqual(updates.now(), { state: 'failed', version: '2.0.0' });
  await updates.download();
  assert.equal(did.downloads, 2);
});

test('a restart waits for a stream, a recording or an export', async () => {
  const { updater, updates, did } = make();
  assert.equal(updates.install(), true);
  assert.equal(did.installs, 0, 'nothing is ready yet');
  updater.emit('update-downloaded', { version: '2.0.0' });
  did.busy = true;
  assert.equal(updates.install(), false);
  assert.equal(did.installs, 0);
  did.busy = false;
  assert.equal(updates.install(), true);
  assert.equal(did.installs, 1);
});

test('a look by hand says what it found', async () => {
  const { updater, updates } = make();
  assert.equal(await updates.check(), 'newest');
  const fail = (e: object) => { updater.checkForUpdates = async () => { throw Object.assign(new Error('no'), e); }; };
  fail({ code: 'ERR_INTERNET_DISCONNECTED' });
  assert.equal(await updates.check(), 'offline');
  fail({ code: 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' });
  assert.equal(await updates.check(), 'nothing');
  fail({ code: 'ERR_XML_MISSED_ELEMENT' });
  assert.equal(await updates.check(), 'nothing', 'the list of releases is empty');
  fail({ statusCode: 404 });
  assert.equal(await updates.check(), 'nothing');
  updater.checkForUpdates = async () => { updater.emit('update-available', { version: '2.0.0' }); };
  assert.equal(await updates.check(), 'newer');
  await updates.download();
  assert.equal(await updates.check(), 'newer', 'a download goes on');
});
