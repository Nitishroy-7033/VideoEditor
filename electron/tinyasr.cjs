// The speech models of TinyASR, kept in the app data folder. The page names a file of the known list, never a path.
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const NAME = /^[a-z][a-z-]{1,40}\.(tzf|onnx)$/; // e.g. en-ru-uk.tzf, silero_vad is renamed silero-vad.onnx
const folder = () => path.join(app.getPath('userData'), 'speech-models');
const fileOf = (name) => (typeof name === 'string' && NAME.test(name) ? path.join(folder(), name) : null);

function setUpTinyAsr() {
  ipcMain.handle('asr-model-get', async (_e, name) => {
    const file = fileOf(name);
    if (!file) return null;
    try { return new Uint8Array(await fs.promises.readFile(file)); } catch { return null; }
  });
  ipcMain.handle('asr-model-put', async (_e, name, bytes) => {
    const file = fileOf(name);
    if (!file || !(bytes instanceof Uint8Array)) return false;
    await fs.promises.mkdir(folder(), { recursive: true });
    const part = `${file}.part`; // a model cut off halfway is never used
    await fs.promises.writeFile(part, bytes);
    await fs.promises.rename(part, file);
    return true;
  });
}

module.exports = { setUpTinyAsr };
