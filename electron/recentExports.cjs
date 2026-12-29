// The last finished videos, for the home page. The page only gets names and times, never a path.
const { app, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const MOST = 5;
const VIDEO = /\.(mp4|mov|webm|mkv|gif)$/i;
const file = () => path.join(app.getPath('userData'), 'recent-exports.json');
const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')).filter((e) => typeof e.path === 'string'); } catch { return []; } };

function addExport(saved) {
  if (!VIDEO.test(saved)) return;
  try { fs.writeFileSync(file(), JSON.stringify([{ path: saved, at: Date.now() }, ...read().filter((e) => e.path !== saved)].slice(0, MOST))); } catch { /* only a list */ }
}

function setUpRecentExports() {
  ipcMain.handle('recent-list', () => read().filter((e) => fs.existsSync(e.path)).map((e) => ({ name: path.basename(e.path), at: e.at })));
  ipcMain.on('recent-show', (_e, at) => { const found = read().find((e) => e.at === at); if (found) shell.showItemInFolder(found.path); });
}

module.exports = { addExport, setUpRecentExports };
