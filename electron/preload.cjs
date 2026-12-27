// Safe bridge: the page gets only these functions, not full Node access.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  // The page never names a path: it gets a number for the file that the user chose.
  saveOpen: (name) => ipcRenderer.invoke('save-open', name),
  saveFolder: (names) => ipcRenderer.invoke('save-folder', names),
  saveWrite: (id, data, position) => ipcRenderer.invoke('save-write', id, data, position),
  saveEnd: (id, keep) => ipcRenderer.invoke('save-end', id, keep),
  saveBeside: (id, text) => ipcRenderer.invoke('save-beside', id, text),
  reveal: (id) => ipcRenderer.send('save-reveal', id),
  zoom: (factor) => webFrame.setZoomFactor(factor),
  windowDo: (what) => ipcRenderer.send('window-do', what),
  onLarge: (cb) => {
    const handler = (_e, v) => cb(v);
    ipcRenderer.on('window-large', handler);
    ipcRenderer.send('window-do', 'tell'); // the state now
    return () => ipcRenderer.removeListener('window-large', handler);
  },
});
