// Desktop shell. Loads the shared React UI and writes exported files to the disk.
const { app, BrowserWindow, ipcMain, dialog, Menu, net, protocol, shell } = require('electron');
const { pathToFileURL } = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createLink, addresses, linkText } = require('./link.cjs');

const DIST = path.join(__dirname, '..', 'dist');

// A page from file:// has no real origin, so storage, the microphone and the canvas are limited there.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 360, // can shrink to phone width, to check the responsive layout
    minHeight: 560,
    backgroundColor: '#131414',
    icon: path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    frame: false, // no title and menu bar: the side menu of the page has the window buttons
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // The picture is drawn by this window, also while a panel in its own window covers it.
      backgroundThrottling: false,
    },
  });
  // Only panels of the app may open a window. Anything else is refused.
  win.webContents.setWindowOpenHandler(({ url }) => {
    const own = new URL(url);
    const here = new URL(win.webContents.getURL());
    if (own.protocol !== here.protocol || own.host !== here.host || !own.pathname.endsWith('/popout.html')) return { action: 'deny' };
    return { action: 'allow', overrideBrowserWindowOptions: { frame: true, title: 'OneClick', autoHideMenuBar: true, backgroundColor: '#131414', minWidth: 260, minHeight: 200 } };
  });
  win.on('maximize', tell);
  win.on('unmaximize', tell);
  // Exports go on while other things are done, so they are easily forgotten.
  win.on('close', (e) => {
    if (![...saves.values()].some((s) => s.handle)) return;
    const answer = dialog.showMessageBoxSync(win, { type: 'question', message: 'The exports are not finished', detail: 'They stop when you close the app.', buttons: ['Go on', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true });
    if (answer === 0) e.preventDefault();
  });
  win.on('closed', () => BrowserWindow.getAllWindows().forEach((w) => w.close()));
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadURL('app://editor/index.html');
}

const tell = () => win.webContents.send('window-large', win.isMaximized());
ipcMain.on('window-do', (_e, what) => {
  if (what === 'tell') tell();
  else if (what === 'minimize') win.minimize();
  else if (what === 'large') win.isMaximized() ? win.unmaximize() : win.maximize();
  else if (what === 'close') win.close();
});

// Files that the page writes. It only knows their number, and only after the user chose the place.
const saves = new Map();
let nextSave = 1;

/** A name that Windows takes. A long one gets shorter, but keeps its ending. */
const cleanName = (name) => {
  const { name: base, ext } = path.parse(String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_'));
  return base.slice(0, 140).trim() + ext;
};
const VIDEOS = new Set(['.mp4', '.mov', '.mkv', '.webm']);
const SOUNDS = new Set(['.mp3', '.wav', '.m4a']);
const folderFor = (name) => app.getPath(VIDEOS.has(path.extname(name)) ? 'videos' : SOUNDS.has(path.extname(name)) ? 'music' : 'pictures');
/** Is another export, that may still wait, writing to this place? */
const isTaken = (file) => [...saves.values()].some((s) => s.handle && s.path.toLowerCase() === file.toLowerCase());

/** The same place, or with a number when it is not free. A file with such a number is never replaced. */
function freePath(file, busy) {
  const { dir, name, ext } = path.parse(file);
  let free = file;
  for (let n = 2; busy(free) || (free !== file && fs.existsSync(free)); n++) free = path.join(dir, `${name} (${n})${ext}`);
  return free;
}

async function openSave(file) {
  const id = nextSave++;
  // Written under another name first, so a cancelled export does not destroy an older file.
  const part = `${file}.part`;
  saves.set(id, { path: file, part, handle: await fs.promises.open(part, 'w') });
  return id;
}

ipcMain.handle('save-open', async (_e, name) => {
  const clean = cleanName(name);
  const ext = path.extname(clean).slice(1);
  const res = await dialog.showSaveDialog(win, {
    defaultPath: path.join(folderFor(clean), clean),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  return res.canceled || !res.filePath ? null : openSave(freePath(res.filePath, isTaken));
});

/** Several files at once: the user chooses the folder. A file that is there already is not replaced. */
ipcMain.handle('save-folder', async (_e, names) => {
  const list = names.map(cleanName);
  const res = await dialog.showOpenDialog(win, { title: 'Folder for the files', defaultPath: folderFor(list[0]), properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  const ids = [];
  try {
    for (const name of list) ids.push(await openSave(freePath(path.join(res.filePaths[0], name), (f) => fs.existsSync(f) || isTaken(f))));
  } catch (e) {
    for (const id of ids) await endSave(id, false);
    throw e;
  }
  return ids;
});

ipcMain.handle('save-write', async (_e, id, data, position) => {
  const { handle } = saves.get(id);
  for (let done = 0; done < data.length;) done += (await handle.write(data, done, data.length - done, position + done)).bytesWritten;
});

ipcMain.handle('save-end', (_e, id, keep) => endSave(id, keep));
async function endSave(id, keep) {
  const save = saves.get(id);
  if (!save || save.ready) return '';
  await save.handle?.close();
  save.handle = null;
  if (keep) { await fs.promises.rename(save.part, save.path); save.ready = true; }
  else { saves.delete(id); await fs.promises.rm(save.part, { force: true }); }
  return save.path;
}

// The chapters as a text file next to a finished video. The place comes from the video the user chose, never from the page.
ipcMain.handle('save-beside', async (_e, id, text) => {
  const save = saves.get(id);
  if (!save?.ready || typeof text !== 'string' || text.length > 100000) return '';
  const { dir, name } = path.parse(save.path);
  const file = freePath(path.join(dir, `${name} chapters.txt`), () => false);
  await fs.promises.writeFile(file, text.replace(/\r?\n/g, '\r\n'), 'utf8');
  return file;
});

ipcMain.on('save-reveal', (_e, id) => { if (saves.has(id)) shell.showItemInFolder(saves.get(id).path); });

// An export that is cut off by closing the app leaves no half file behind.
app.on('will-quit', () => {
  for (const { handle, part } of saves.values()) {
    if (!handle) continue;
    try { fs.closeSync(handle.fd); fs.rmSync(part, { force: true }); } catch { /* nothing more to do while closing */ }
  }
});

// Projects that CreatorCam sends over Wi-Fi. The key is kept, so the phone needs the QR code only once.
let link = null;
let linkWork = Promise.resolve();
/** The phone asks for something that only the page knows, as its LUTs. */
const asked = new Map();
let asks = 0;
function askPage(what) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve(null);
    const n = ++asks;
    const done = (value) => { clearTimeout(late); asked.delete(n); resolve(value); };
    const late = setTimeout(() => done(null), 10000);
    asked.set(n, done);
    win.webContents.send('link-ask', n, what);
  });
}
ipcMain.on('link-answer', (_e, n, value) => asked.get(n)?.(value));
const linkFile = () => path.join(app.getPath('userData'), 'phone-link.json');
async function openLink(fresh) {
  let kept = {};
  try { kept = JSON.parse(await fs.promises.readFile(linkFile(), 'utf8')); } catch { /* the first time */ }
  let key = Buffer.from(String(kept.key ?? ''), 'base64url');
  if (fresh || key.length !== 32) key = crypto.randomBytes(32);
  if (fresh) { await link?.close(); link = null; }
  link ??= createLink({ folder: path.join(app.getPath('userData'), 'from-phone'), key, ask: askPage, tell: (e) => { if (win && !win.isDestroyed()) win.webContents.send('link', e); } });
  const port = await link.open(kept.port || 47820);
  await fs.promises.writeFile(linkFile(), JSON.stringify({ key: key.toString('base64url'), port }), { mode: 0o600 });
  const name = require('os').hostname();
  return { url: linkText({ key, port, hosts: addresses(), name }), name, waiting: await link.waiting() };
}
/** One after the other, so two quick clicks cannot make two of them. */
ipcMain.handle('link-open', (_e, fresh) => (linkWork = linkWork.catch(() => {}).then(() => openLink(fresh))));
ipcMain.handle('link-close', () => (linkWork = linkWork.catch(() => {}).then(async () => { await link?.close(); link = null; })));
ipcMain.handle('link-sizes', (_e, id) => link.sizes(id));
ipcMain.handle('link-read', (_e, id, n, at, length) => link.read(id, n, at, length));
ipcMain.handle('link-forget', (_e, id) => link?.forget(id));

// A phone that is a live camera gets the real address of this computer. The hidden name that is usual on websites is not found in every Wi-Fi.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

// Two copies of the app would lock each other out of the storage, and the second could not save.
if (!app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

// Updates come from the releases of the GitHub project. Only the installed app looks for them.
let updater = null;
let updateState = { state: 'none' };
const sendUpdate = (state) => { updateState = state; if (win && !win.isDestroyed()) win.webContents.send('update', state); };
function startUpdates() {
  if (!app.isPackaged) return;
  updater = require('electron-updater').autoUpdater;
  updater.autoDownload = false; // the user decides when
  updater.autoInstallOnAppQuit = true;
  updater.on('update-available', (info) => sendUpdate({ state: 'available', version: info.version }));
  updater.on('download-progress', (p) => sendUpdate({ state: 'downloading', version: updateState.version, percent: Math.floor(p.percent) }));
  updater.on('update-downloaded', (info) => sendUpdate({ state: 'ready', version: info.version }));
  updater.on('error', () => { if (updateState.state === 'downloading') sendUpdate({ state: 'failed', version: updateState.version }); });
  const check = () => updater.checkForUpdates().catch(() => {}); // no internet: try again later
  check();
  setInterval(check, 4 * 60 * 60 * 1000);
}
ipcMain.on('update-do', (_e, what) => {
  if (what === 'tell') sendUpdate(updateState);
  else if (!updater) return;
  else if (what === 'download') { sendUpdate({ state: 'downloading', version: updateState.version, percent: 0 }); updater.downloadUpdate().catch(() => {}); }
  else if (what === 'install') updater.quitAndInstall();
});

app.whenReady().then(() => {
  if (!process.env.VITE_DEV_SERVER_URL) Menu.setApplicationMenu(null);
  protocol.handle('app', (request) => {
    const file = path.normalize(path.join(DIST, decodeURIComponent(new URL(request.url).pathname)));
    if (!file.startsWith(DIST + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
