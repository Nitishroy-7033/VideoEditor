// Main process: owns windows, file dialogs and the FFmpeg child process.
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    backgroundColor: '#1e1e1e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile('index.html');
}

ipcMain.handle('open-video', async () => {
  const res = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] }],
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('ffmpeg-version', () =>
  new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-version']);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve(null));
    p.on('close', () => resolve(out.split('\n')[0] || null));
  })
);

// Trim [start, end] seconds and re-encode so cuts are frame accurate.
ipcMain.handle('export-trim', async (_e, { input, start, end }) => {
  const res = await dialog.showSaveDialog(win, {
    defaultPath: input.replace(/(\.\w+)$/, '_trimmed.mp4'),
    filters: [{ name: 'MP4', extensions: ['mp4'] }],
  });
  if (res.canceled) return { ok: false, message: 'Cancelled' };

  const duration = end - start;
  const args = [
    '-y', '-ss', String(start), '-i', input, '-t', String(duration),
    '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac',
    '-progress', 'pipe:1', '-nostats', res.filePath,
  ];

  return new Promise((resolve) => {
    const p = spawn('ffmpeg', args);
    p.stdout.on('data', (d) => {
      const m = /out_time_ms=(\d+)/.exec(d.toString());
      if (m) win.webContents.send('export-progress', Math.min(1, m[1] / 1e6 / duration));
    });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => resolve({ ok: false, message: e.message }));
    p.on('close', (code) =>
      resolve(code === 0
        ? { ok: true, message: 'Saved: ' + res.filePath }
        : { ok: false, message: err.split('\n').slice(-3).join(' ') })
    );
  });
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
