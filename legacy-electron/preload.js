// Safe bridge: the page gets only these functions, not full Node access.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openVideo: () => ipcRenderer.invoke('open-video'),
  ffmpegVersion: () => ipcRenderer.invoke('ffmpeg-version'),
  exportTrim: (opts) => ipcRenderer.invoke('export-trim', opts),
  onProgress: (cb) => ipcRenderer.on('export-progress', (_e, v) => cb(v)),
});
