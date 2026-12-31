// Starts the helper of the record view (electron/capture, built to electron/bin/capture.exe) and gives what it sends to the page. Only on Windows.
// Each task is a program of its own, so a failure of one does not touch the others or the app.
const { app, desktopCapturer, ipcMain, screen } = require('electron');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const HEAD = 16;
const PROGRAM = /^[^\\/:*?"<>|]{1,120}\.exe$/i;
const helper = () => (app.isPackaged ? path.join(process.resourcesPath, 'capture.exe') : path.join(__dirname, 'bin', 'capture.exe'));

/** Cuts what comes in into whole blocks. See Program.cs for how they are built. */
function blocks(give) {
  let rest = Buffer.alloc(0);
  return (data) => {
    rest = rest.length ? Buffer.concat([rest, data]) : data;
    while (rest.length >= HEAD) {
      const end = HEAD + rest.readUInt32LE(4);
      if (rest.length < end) break;
      give(rest[0], rest[1] === 1, Number(rest.readBigInt64LE(8)) / 1e4, rest.subarray(HEAD, end));
      rest = rest.subarray(end);
    }
  };
}

/** What the helper is told to do. Null: this cannot be recorded with it. */
async function taskOf(what) {
  if (what?.kind === 'program') return PROGRAM.test(what.exe) ? ['sound', what.exe] : null;
  if (what?.kind !== 'screen' || typeof what.id !== 'string') return null;
  const rate = [String([24, 30, 50, 60].includes(what.fps) ? what.fps : 60), String(Math.round(Math.min(200e6, Math.max(1e6, Number(what.bits) || 25e6)))), String([2160, 1440, 1080, 720].includes(what.short) ? what.short : 0), what.pointer === false ? '0' : '1', String([1, 2, 4].includes(what.whole) ? what.whole : 2), what.steady === true ? '1' : '0'];
  const win = /^window:(\d+):/.exec(what.id);
  if (win) return ['window', win[1], ...rate];
  const found = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })).find((s) => s.id === what.id);
  const display = found && screen.getAllDisplays().find((d) => String(d.id) === found.display_id);
  if (!display) return null;
  const { x, y, width, height } = display.bounds;
  const middle = screen.dipToScreenPoint({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) });
  return ['screen', String(middle.x), String(middle.y), ...rate];
}

function setUpCapture() {
  const there = process.platform === 'win32' && fs.existsSync(helper());
  const running = new Map();
  let last = 0;
  const tell = (id, line) => { const p = running.get(id); if (p?.stdin.writable) p.stdin.write(`${line}\n`); };
  // The same clock of the computer that the helper reads.
  ipcMain.handle('capture-now', () => Number(process.hrtime.bigint()) / 1e6);
  ipcMain.handle('capture-programs', () => new Promise((resolve) => {
    if (!there) return resolve([]);
    execFile(helper(), ['programs'], { encoding: 'buffer', windowsHide: true, timeout: 8000 }, (_error, out) => {
      let list = [];
      try { blocks((kind, _key, _time, data) => { if (kind === 1) list = JSON.parse(data.toString()); })(out); } catch { /* nothing then */ }
      const own = path.basename(process.execPath).toLowerCase(); // the app itself is no source
      resolve(list.filter((x) => PROGRAM.test(x.exe) && x.exe.toLowerCase() !== own));
    });
  }));
  ipcMain.handle('capture-start', async (e, what) => {
    const task = there ? await taskOf(what).catch(() => null) : null;
    if (!task) return null;
    const id = ++last;
    const page = e.sender;
    const send = (...all) => { if (!page.isDestroyed()) page.send('capture', id, ...all); };
    const p = spawn(helper(), task, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    running.set(id, p);
    const gone = () => tell(id, 'stop'); // the page was loaded again or closed
    page.once('did-navigate', gone);
    page.once('destroyed', gone);
    p.stdin.on('error', () => {});
    p.stdout.on('data', blocks((kind, key, time, data) => send(kind, key, time, data)));
    let over = false;
    const end = () => { if (over) return; over = true; running.delete(id); page.off('did-navigate', gone); page.off('destroyed', gone); send(0, false, 0, null); };
    p.on('error', end);
    p.on('close', end);
    return id;
  });
  ipcMain.on('capture-do', (_e, id, what) => { if (what === 'key' || what === 'stop') tell(id, what); });
  return { close() { for (const id of running.keys()) tell(id, 'stop'); } };
}
/** How many pixels a second the graphics card writes, measured with the helper. Null: it cannot. */
const cardSpeed = () => new Promise((resolve) => {
  if (process.platform !== 'win32' || !fs.existsSync(helper())) return resolve(null);
  execFile(helper(), ['speed'], { encoding: 'buffer', windowsHide: true, timeout: 10000 }, (_error, out) => {
    let pixels = null;
    try { blocks((kind, _key, _time, data) => { if (kind === 1) pixels = JSON.parse(data.toString()).pixels || null; })(out); } catch { /* it cannot */ }
    resolve(pixels);
  });
});
module.exports = { setUpCapture, cardSpeed, blocks };
