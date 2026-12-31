// The AI models that the app downloads once (voice, noise, background), kept in the app data folder.
// The page names a model and a file of it, never a path.
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const ID = /^[a-z][a-z0-9-]{1,30}$/;
const FILE = /^[a-z0-9][a-z0-9_.-]{0,100}$/i;
const root = () => path.join(app.getPath('userData'), 'ai-models');
const folderOf = (id) => (typeof id === 'string' && ID.test(id) ? path.join(root(), id) : null);
const fileOf = (id, name) => { const dir = folderOf(id); return dir && typeof name === 'string' && FILE.test(name) && !name.includes('..') ? path.join(dir, name) : null; };

async function sizeOf(dir) {
  let all = 0;
  for (const f of await fs.promises.readdir(dir).catch(() => [])) {
    if (f.endsWith('.part')) continue;
    all += (await fs.promises.stat(path.join(dir, f)).catch(() => ({ size: 0 }))).size;
  }
  return all;
}

function setUpAiModels() {
  ipcMain.handle('ai-model-get', async (_e, id, name) => {
    const file = fileOf(id, name);
    if (!file) return null;
    try { return new Uint8Array(await fs.promises.readFile(file)); } catch { return null; }
  });
  ipcMain.handle('ai-model-put', async (_e, id, name, bytes) => {
    const file = fileOf(id, name);
    if (!file || !(bytes instanceof Uint8Array)) return false;
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const part = `${file}.part`; // a file cut off halfway is never used
    await fs.promises.writeFile(part, bytes);
    await fs.promises.rename(part, file);
    return true;
  });
  ipcMain.handle('ai-model-size', async (_e, id) => { const dir = folderOf(id); return dir ? sizeOf(dir) : 0; });
  ipcMain.handle('ai-model-delete', async (_e, id) => {
    const dir = folderOf(id);
    if (!dir) return false;
    await fs.promises.rm(dir, { recursive: true, force: true });
    return true;
  });
}

module.exports = { setUpAiModels };
