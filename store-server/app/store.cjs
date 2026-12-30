// The plugin store in the desktop app: where it is, its list, and the download of a plugin.
// A downloaded file goes to the same install code as a file from the disk (plugins.cjs), so the same checks and the same question come.
const { app, ipcMain, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { NORMAL, readAddress, storeClient } = require('./store-client.cjs');

/** `plugins`: what setUpPlugins gave. */
function setUpStore({ plugins }) {
  const file = () => path.join(app.getPath('userData'), 'store.json');
  /** For tests and for people who run a store of their own: the address without a change of the settings. */
  const normal = () => readAddress(process.env.ONECLICK_STORE).value ?? NORMAL;
  let kept = null; // { address } when people chose another store
  const load = async () => {
    if (kept) return;
    try { kept = JSON.parse(await fs.promises.readFile(file(), 'utf8')) ?? {}; } catch { kept = {}; }
    if (readAddress(kept.address).error) kept = {};
  };
  const address = () => kept.address ?? normal();
  const shown = () => ({ address: address(), normal: normal(), own: !!kept.address });
  // The fetch of Electron uses the proxy of the computer, as the browser of people does.
  const client = storeClient((url, init) => net.fetch(url, init));

  ipcMain.handle('store-state', async () => { await load(); return shown(); });
  /** Another store, or the normal one again with an empty text. */
  ipcMain.handle('store-set', async (_e, text) => {
    await load();
    if (typeof text !== 'string' || !text.trim()) kept = {};
    else {
      const read = readAddress(text);
      if (read.error) return { error: read.error };
      kept = read.value === normal() ? {} : { address: read.value };
    }
    await fs.promises.writeFile(file(), JSON.stringify(kept), { mode: 0o600 });
    return { value: shown() };
  });
  ipcMain.handle('store-list', async (_e, query) => { await load(); return client.list(address(), query && typeof query === 'object' ? query : {}); });
  /** Downloads one version and reads it. Nothing is installed yet: the answer is what `plugin-choose` gives for a file. */
  ipcMain.handle('store-offer', async (_e, id, version) => {
    await load();
    const got = await client.file(address(), id, version);
    if (got.error) return { errors: [got.error] };
    return plugins.offer(got.value, { id, version });
  });
}
module.exports = { setUpStore };
