// Pages of the web that lie over the picture of a stream, as alerts or a chat. Each one is drawn away from the screen with a clear background, and its pictures go to the page of the app.
// A page gets nothing from the app: no bridge, no permissions, nothing stored with the app, and it cannot open windows.
const path = require('node:path');
const { BrowserWindow, ipcMain } = require('electron');

const WIDTH = 1280;
const HEIGHT = 720;
const MADE_FOR = 1920; // most overlays are made for a window this wide
const FPS = 30;
const IDLE = 5 * 60 * 1000; // ms that a window waits for its next page

/** `isPlugin`: is this address the page of a plugin that is switched on? It gets `oneclick`, any other page gets nothing. */
function setUpPages(isPlugin = () => false) {
  const pages = new Map(); // id: { window, app, latest, onWay }
  const known = new WeakSet(); // windows of the app whose end is watched
  let next = 1;

  /* ---------- Windows ---------- */

  // After a window is closed, a new one can need 10 seconds and more before it shows its page. So a window without a page waits empty for the next one.
  // Each plugin has windows of its own, and pages of the web share theirs: only the window of a plugin has the bridge.
  const waiting = new Map(); // kind: windows
  const users = new WeakMap(); // window: its page
  const make = (kind) => {
    const window = new BrowserWindow({
      show: false, width: WIDTH, height: HEIGHT, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, partition: 'record-web', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, ...(kind !== 'web' && { preload: path.join(__dirname, 'plugin-page.cjs') }) },
    });
    const web = window.webContents;
    web.session.setPermissionRequestHandler((_w, _p, answer) => answer(false));
    web.setWindowOpenHandler(() => ({ action: 'deny' }));
    web.on('will-navigate', (ev, to) => { if (!/^https?:/i.test(to)) ev.preventDefault(); });
    web.setFrameRate(FPS);
    web.on('paint', (_ev, _dirty, image) => { const page = users.get(window); if (page) { page.latest = image; send(page); } });
    web.on('did-finish-load', () => {
      web.setZoomFactor(WIDTH / MADE_FOR);
      // Many overlays leave their background white when nothing asks for a clear one.
      void web.insertCSS('html, body { background: transparent !important; }').catch(() => {});
    });
    return window;
  };
  const windowFor = (kind) => {
    const list = waiting.get(kind) ?? [];
    for (;;) {
      const one = list.pop();
      if (!one) return make(kind);
      clearTimeout(one.timer);
      if (!one.window.isDestroyed()) return one.window;
    }
  };
  const park = async (window, kind) => {
    users.delete(window);
    if (window.isDestroyed()) return;
    try { await window.loadURL('about:blank'); window.webContents.navigationHistory.clear(); } catch { if (!window.isDestroyed()) window.destroy(); return; }
    const one = { window, timer: null };
    one.timer = setTimeout(() => { waiting.set(kind, waiting.get(kind).filter((x) => x !== one)); if (!window.isDestroyed()) window.destroy(); }, IDLE);
    waiting.set(kind, [...(waiting.get(kind) ?? []), one]);
  };

  /* ---------- Pages ---------- */

  // One picture at a time: the next one goes when the app has taken the last. A page that always moves would fill the app with pictures otherwise.
  const send = (page) => {
    if (page.onWay || !page.latest) return;
    if (page.app.isDestroyed()) return close(page.id);
    const image = page.latest;
    page.latest = null;
    const { width, height } = image.getSize();
    if (!width || !height) return;
    page.onWay = true;
    page.app.send('page-frame', page.id, width, height, image.toBitmap());
  };
  const close = (id) => {
    const page = pages.get(id);
    if (!page) return;
    pages.delete(id);
    void park(page.window, page.kind);
  };
  ipcMain.handle('page-open', async (e, address) => {
    let url;
    try { url = new URL(String(address)); } catch { return null; }
    const plugin = isPlugin(url);
    if (!plugin && !['http:', 'https:'].includes(url.protocol)) return null;
    const app = e.sender;
    if (!known.has(app)) {
      known.add(app);
      const gone = () => { for (const [id, p] of pages) if (p.app === app) close(id); };
      app.once('destroyed', gone);
      app.on('did-navigate', gone);
    }
    const kind = plugin ? url.host : 'web';
    const page = { id: next++, kind, app, window: windowFor(kind), latest: null, onWay: false };
    pages.set(page.id, page);
    users.set(page.window, page);
    try { await page.window.loadURL(url.href); } catch { /* a page that does not load stays clear, as in other programs */ }
    return pages.has(page.id) ? page.id : null;
  });
  ipcMain.on('page-close', (_e, id) => close(id));
  ipcMain.on('page-seen', (_e, id) => { const page = pages.get(id); if (page) { page.onWay = false; send(page); } });
  return {
    close() {
      for (const { window } of pages.values()) if (!window.isDestroyed()) window.destroy();
      pages.clear();
      for (const list of waiting.values()) for (const { window, timer } of list) { clearTimeout(timer); if (!window.isDestroyed()) window.destroy(); }
      waiting.clear();
    },
  };
}
module.exports = { setUpPages };
