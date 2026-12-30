// Desktop shell. Loads the shared React UI and writes exported files to the disk.
const { app, BrowserWindow, desktopCapturer, ipcMain, dialog, Menu, net, protocol, session, shell } = require('electron');
const { pathToFileURL } = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createLink, addresses, linkText } = require('./link.cjs');
const { createRecordings } = require('./recordings.cjs');
const { createFolders, keepIn } = require('./folders.cjs');
const { setUpRecord, controlsWindow } = require('./record.cjs');
const { setUpCapture } = require('./capture.cjs');
const { setUpLive } = require('./live.cjs');
const { setUpPages } = require('./pages.cjs');
const { setUpChat } = require('./chat.cjs');
const { setUpStudio } = require('./studio.cjs');
const { setUpPlugins } = require('./plugins.cjs');
const { setUpRemote } = require('./remote.cjs');

const DIST = path.join(__dirname, '..', 'dist');

// A page from file:// has no real origin, so storage, the microphone and the canvas are limited there.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  { scheme: 'plugin', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

let win;
const record = setUpRecord(() => win);
const capture = setUpCapture();
require('./system.cjs').setUpSystem();
const { addExport, setUpRecentExports } = require('./recentExports.cjs');
setUpRecentExports();
const live = setUpLive();
setUpChat();
const studio = setUpStudio(() => win);
const plugins = setUpPlugins({ getWin: () => win, studio, busy: () => live.running() || !!recordings?.running() });
const pages = setUpPages(plugins.isPage);
const remote = setUpRemote({ getWin: () => win, studio });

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
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const own = new URL(url);
    const here = new URL(win.webContents.getURL());
    // The page of a sound opens in the browser of the computer.
    if (fromSoundSite(url)) { void shell.openExternal(url); return { action: 'deny' }; }
    if (url === GET_PHONE_APP) { void shell.openExternal(url); return { action: 'deny' }; }
    if (own.protocol !== here.protocol || own.host !== here.host || !own.pathname.endsWith('/popout.html')) return { action: 'deny' };
    return { action: 'allow', overrideBrowserWindowOptions: controlsWindow(frameName) ?? { frame: true, title: 'OneClick', autoHideMenuBar: true, backgroundColor: '#131414', minWidth: 260, minHeight: 200 } };
  });
  record.watch(win);
  win.on('maximize', tell);
  win.on('unmaximize', tell);
  // Exports go on while other things are done, so they are easily forgotten.
  win.on('close', (e) => {
    if (live.running()) {
      const go = dialog.showMessageBoxSync(win, { type: 'question', message: 'You are live', detail: 'The stream ends for everybody when you close the app.', buttons: ['Stay live', 'End and close'], defaultId: 0, cancelId: 0, noLink: true });
      if (go === 0) return e.preventDefault();
    }
    if (recordings?.running()) {
      const go = dialog.showMessageBoxSync(win, { type: 'question', message: 'A recording is running', detail: 'It ends when you close the app. What is recorded until now is kept, and lands in the project when you open it again.', buttons: ['Go on recording', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true });
      if (go === 0) return e.preventDefault();
    }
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
  saves.set(id, { path: file, part, handle: await fs.promises.open(part, 'w+') }); // also read, to check it at the end
  return id;
}

ipcMain.handle('save-open', async (_e, name) => {
  const clean = cleanName(name);
  const chosen = folders().get('exports');
  if (chosen) return openSave(freePath(path.join(chosen, clean), isTaken)); // the folder was chosen once: no dialog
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
  const chosen = folders().get('exports');
  const res = chosen ? { filePaths: [chosen] } : await dialog.showOpenDialog(win, { title: 'Folder for the files', defaultPath: folderFor(list[0]), properties: ['openDirectory', 'createDirectory'] });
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
  if (keep) { await fs.promises.rename(save.part, save.path); save.ready = true; addExport(save.path); }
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

// Subtitles beside a finished video. Only these endings, so no other kind of file can be made.
ipcMain.handle('save-also', async (_e, id, ending, text) => {
  const save = saves.get(id);
  if (!save?.ready || typeof text !== 'string' || text.length > 20e6 || !/^(\.[a-z]{2,3})?( \d{1,2})?\.(srt|vtt|ass)$/.test(ending)) return '';
  const { dir, name } = path.parse(save.path);
  const file = freePath(path.join(dir, `${name}${ending}`), () => false);
  await fs.promises.writeFile(file, text, 'utf8');
  return file;
});

/** For the check of a finished video. Only a file that is still being written can be read. */
ipcMain.handle('save-read', async (_e, id, position, length) => {
  const save = saves.get(id);
  if (!save?.handle || !(position >= 0) || !(length > 0) || length > 64e6) throw new Error('Nothing to read');
  const data = new Uint8Array(length);
  const { bytesRead } = await save.handle.read(data, 0, length, position);
  return data.subarray(0, bytesRead);
});
ipcMain.handle('save-free', async (_e, id) => {
  const save = saves.get(id);
  if (!save) return Infinity;
  const disk = await fs.promises.statfs(path.dirname(save.path)).catch(() => null);
  return disk ? disk.bavail * disk.bsize : Infinity;
});

ipcMain.on('save-reveal', (_e, id) => { if (saves.has(id)) shell.showItemInFolder(saves.get(id).path); });

/** The page of CreatorCam. The same as GET_APP in src/editor/PhoneDialog.tsx. */
const GET_PHONE_APP = 'https://github.com/Nitishroy-7033/CreatorCam/releases/latest';

/** The sites of the online search for sounds. The same list is in src/model/sounds.ts. */
function fromSoundSite(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && /(^|\.)(freesound\.org|jamendo\.com|wikimedia\.org)$/.test(u.hostname); } catch { return false; }
}
// Jamendo does not let a page read its files, so they are loaded here. Nothing but these sites can be asked for.
const MOST_SOUND = 80e6;
ipcMain.handle('sound-get', async (_e, url) => {
  if (!fromSoundSite(url)) throw new Error('Not a site for sounds');
  const answer = await net.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(120000) });
  if (!answer.ok || (answer.url && !fromSoundSite(answer.url))) throw new Error('Not loaded');
  const parts = [];
  let size = 0;
  for await (const part of answer.body) {
    size += part.length;
    if (size > MOST_SOUND) throw new Error('Too large');
    parts.push(part);
  }
  return { type: answer.headers.get('content-type') ?? '', data: new Uint8Array(Buffer.concat(parts)) };
});

// An export that is cut off by closing the app leaves no half file behind.
app.on('will-quit', () => {
  record.close();
  capture.close();
  void live.close();
  pages.close();
  plugins.close();
  remote.close();
  for (const { handle, part } of saves.values()) {
    if (!handle) continue;
    try { fs.closeSync(handle.fd); fs.rmSync(part, { force: true }); } catch { /* nothing more to do while closing */ }
  }
});

// Folders that the user chose once, for recordings and exports.
let chosenFolders = null;
const folders = () => (chosenFolders ??= createFolders(path.join(app.getPath('userData'), 'folders.json')));
ipcMain.handle('folders-list', () => folders().list());
ipcMain.handle('folders-choose', (_e, kind) => folders().choose(kind, (o) => dialog.showOpenDialog(win, o)));
ipcMain.handle('folders-forget', (_e, kind) => folders().forget(kind));
ipcMain.handle('folders-open', async (_e, kind) => { const dir = folders().get(kind); if (dir) await shell.openPath(dir); return !!dir; });

// Recordings of cameras and microphones. They stay here until the page has taken them.
let recordings = null;
const recs = () => (recordings ??= createRecordings(path.join(app.getPath('userData'), 'recordings')));
ipcMain.handle('rec-open', (_e, info) => recs().open(info));
ipcMain.handle('rec-add', (_e, id, data) => recs().add(id, data));
ipcMain.handle('rec-end', (_e, id) => recs().end(id));
ipcMain.handle('rec-read', (_e, id, at, length) => recs().read(id, at, length));
// `keepAs`: a name for the file in the folder for recordings, when one was chosen. Without one it is only removed.
ipcMain.handle('rec-forget', (_e, id, keepAs) => {
  const dir = typeof keepAs === 'string' ? folders().get('recordings') : null;
  return recs().forget(id, dir ? (from) => keepIn(dir, from, keepAs) : undefined);
});
ipcMain.handle('rec-left', () => recs().left());
ipcMain.handle('rec-free', () => recs().free());

// The screen as a source. The page chooses from this list, and only that choice is given to it.
let picked = null;
ipcMain.handle('screen-list', async () => (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).map(({ id, name }) => ({ id, name })));
ipcMain.handle('screen-pick', (_e, id, sound) => { picked = { id, sound: sound === true }; });
function allowScreens() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, answer) => {
    const want = picked;
    picked = null;
    const found = want && (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } }).catch(() => [])).find((s) => s.id === want.id);
    if (!found) return answer(null);
    answer({ video: found, ...(want.sound && { audio: 'loopback' }) });
  });
}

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
  allowScreens();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
