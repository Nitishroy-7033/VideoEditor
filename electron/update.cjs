// Updates come from the releases of the GitHub project. The page asks the person; the download runs here, and the new version is installed when the app closes.
const AGAIN = 4 * 60 * 60 * 1000;

/** The steps of an update. `updater` is the one of electron-updater, `tell` gets every change. */
function createUpdates({ updater, tell, busy }) {
  let now = { state: 'none' };
  const set = (next) => { now = next; tell(now); };
  updater.autoDownload = false; // the person decides when
  updater.autoInstallOnAppQuit = true;
  updater.on('update-available', (info) => set({ state: 'available', version: info.version }));
  updater.on('download-progress', (p) => { if (now.state === 'downloading') set({ ...now, percent: Math.floor(p.percent) }); });
  updater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version }));
  updater.on('error', () => { if (now.state === 'downloading') set({ state: 'failed', version: now.version }); });
  return {
    now: () => now,
    // A look at the releases would put an update that is on its way, or ready, back to its start.
    /** What was found: "newer", "newest", "nothing" when there is no release, or "offline". */
    async check() {
      if (now.state === 'downloading' || now.state === 'ready') return 'newer';
      try { await updater.checkForUpdates(); } catch (e) { return /^ERR_(UPDATER_|XML_)/.test(e?.code ?? '') || e?.statusCode === 404 ? 'nothing' : 'offline'; } // an empty list of releases is ERR_XML_MISSED_ELEMENT
      return now.state === 'none' ? 'newest' : 'newer'; // the event `update-available` came before this
    },
    async download() {
      if (now.state !== 'available' && now.state !== 'failed') return;
      set({ state: 'downloading', version: now.version, percent: 0 });
      await updater.downloadUpdate().catch(() => {}); // the event `error` tells it
    },
    /** Closes the app and opens the new version. False: something is still running that this would cut off. */
    install() {
      if (now.state !== 'ready') return true;
      if (busy()) return false;
      updater.quitAndInstall();
      return true;
    },
  };
}

function setUpUpdates({ getWin, busy }) {
  const { app, dialog, ipcMain } = require('electron');
  const tell = (state) => { const win = getWin(); if (win && !win.isDestroyed()) win.webContents.send('update', state); };
  let updates = null;
  ipcMain.on('update-do', (_e, what) => {
    if (what === 'tell') tell(updates?.now() ?? { state: 'none' });
    else if (what === 'download') void updates?.download();
    else if (what === 'install' && updates?.install() === false) {
      void dialog.showMessageBox(getWin(), { type: 'info', message: 'Something is still running', detail: 'End the live stream, the recording or the export first. The new version is also installed when you close the app.', buttons: ['OK'], noLink: true });
    }
  });
  ipcMain.handle('app-version', () => app.getVersion());
  ipcMain.handle('update-check', () => updates?.check() ?? 'development');
  app.whenReady().then(() => {
    if (!app.isPackaged) return; // only the installed app has a version to replace
    updates = createUpdates({ updater: require('electron-updater').autoUpdater, tell, busy });
    void updates.check();
    setInterval(() => void updates.check(), AGAIN);
  });
}

module.exports = { createUpdates, setUpUpdates };
