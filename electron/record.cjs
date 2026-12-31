// What the record view needs from the computer: pictures of the screens to choose from, keys that work in every program, and the small window with the controls.
const { BrowserWindow, desktopCapturer, globalShortcut, ipcMain } = require('electron');
const { ASKS } = require('./linux.cjs');

const KEYS = {
  record: 'CommandOrControl+Shift+F9', pause: 'CommandOrControl+Shift+F10', mark: 'CommandOrControl+Shift+F8', next: 'CommandOrControl+Shift+F7',
  // One key for each of the first nine scenes.
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`scene${n}`, `CommandOrControl+Shift+${n}`])),
};
const CONTROLS = 'record-controls';

/** How the small window looks. `null` for every other window. */
const controlsWindow = (frameName) => (frameName === CONTROLS ? {
  width: 236, height: 48, minWidth: 0, minHeight: 0, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, show: false, title: 'OneClick recording', backgroundColor: '#131414',
} : null);

/** `window`: gives the main window of the app. */
function setUpRecord(window) {
  let open = false;
  let hidden = true; // left out of recordings and screenshots, until the person shows it in the settings
  let small = null;
  const free = () => { for (const key of Object.values(KEYS)) globalShortcut.unregister(key); };
  ipcMain.handle('screen-pictures', async () => (ASKS ? [] : await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 256, height: 144 } }))
    .filter((s) => !s.thumbnail.isEmpty()).map(({ id, thumbnail }) => ({ id, picture: `data:image/jpeg;base64,${thumbnail.toJPEG(70).toString('base64')}` })));
  // A page of the web in a window of its own, which is then recorded like any other. It gets nothing from the app: no bridge, no permissions, nothing stored.
  const pages = new Map();
  let lastPage = 0;
  ipcMain.handle('record-web', async (_e, address) => {
    let url;
    try { url = new URL(/^[a-z]+:\/\//i.test(address) ? address : `https://${address}`); } catch { return null; }
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const page = new BrowserWindow({ width: 1280, height: 720, useContentSize: true, autoHideMenuBar: true, title: url.hostname, webPreferences: { partition: 'record-web', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    const id = ASKS ? `window:page${++lastPage}` : page.getMediaSourceId(); // where the computer asks itself, a window has no id that can be recorded
    pages.set(id, page);
    page.on('closed', () => pages.delete(id));
    page.webContents.session.setPermissionRequestHandler((_w, _p, answer) => answer(false));
    page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    page.webContents.on('will-navigate', (e, to) => { if (!/^https?:/i.test(to)) e.preventDefault(); });
    try { await page.loadURL(url.href); } catch { page.destroy(); return null; }
    window()?.focus(); // the page stays open behind the app
    return { id, name: page.getTitle() || url.hostname };
  });
  const closePages = () => { for (const page of [...pages.values()]) page.destroy(); };
  ipcMain.on('record-view', (_e, state) => {
    const win = window();
    if (!win || win.isDestroyed()) return;
    open = state?.open === true;
    // Seen by the person, but not in a recording. An older Windows shows it black there.
    hidden = state?.hide !== false;
    win.setContentProtection(open && hidden);
    if (small && !small.isDestroyed()) small.setContentProtection(hidden);
    free();
    if (!open) closePages();
    if (open) for (const [what, key] of Object.entries(KEYS)) globalShortcut.register(key, () => { if (!win.isDestroyed()) win.webContents.send('record-key', what); });
  });
  return {
    pages: () => [...pages].map(([id, page]) => ({ id, name: page.getTitle() })),
    /** What is drawn in the window of a web page, to record it without asking for a screen. */
    pageOf: (id) => pages.get(id)?.webContents.mainFrame ?? null,
    /** Shows the small window only while another program is in front. */
    watch(win) {
      const { screen } = require('electron');
      const show = () => {
        if (!small || small.isDestroyed() || win.isDestroyed() || win.isFocused()) return;
        small.showInactive();
      };
      win.webContents.on('did-create-window', (child, { frameName }) => {
        if (frameName !== CONTROLS) return;
        small = child;
        child.setContentProtection(hidden);
        child.setAlwaysOnTop(true, 'screen-saver');
        const { x, y, width } = screen.getDisplayMatching(win.getBounds()).workArea;
        child.setPosition(Math.round(x + width - 236 - 16), y + 16);
        child.on('closed', () => { if (small === child) small = null; });
        child.once('ready-to-show', show);
      });
      win.on('blur', () => setTimeout(show, 100)); // the small window itself may be what was clicked
      win.on('focus', () => { if (small && !small.isDestroyed()) small.hide(); });
      win.webContents.on('did-navigate', () => { open = false; free(); });
    },
    close() { free(); closePages(); },
  };
}
module.exports = { setUpRecord, controlsWindow };
