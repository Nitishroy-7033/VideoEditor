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
  linkOpen: (fresh) => ipcRenderer.invoke('link-open', fresh === true),
  linkClose: () => ipcRenderer.invoke('link-close'),
  linkSizes: (id) => ipcRenderer.invoke('link-sizes', id),
  linkRead: (id, file, at, length) => ipcRenderer.invoke('link-read', id, file, at, length),
  linkForget: (id) => ipcRenderer.invoke('link-forget', id),
  onLinkAsk: (answer) => {
    const handler = async (_e, n, what) => ipcRenderer.send('link-answer', n, await Promise.resolve(answer(what)).catch(() => null));
    ipcRenderer.on('link-ask', handler);
    return () => ipcRenderer.removeListener('link-ask', handler);
  },
  onLink: (cb) => {
    const handler = (_e, v) => cb(v);
    ipcRenderer.on('link', handler);
    return () => ipcRenderer.removeListener('link', handler);
  },
  updateDo: (what) => ipcRenderer.send('update-do', what),
  onUpdate: (cb) => {
    const handler = (_e, v) => cb(v);
    ipcRenderer.on('update', handler);
    ipcRenderer.send('update-do', 'tell');
    return () => ipcRenderer.removeListener('update', handler);
  },
  onLarge: (cb) => {
    const handler = (_e, v) => cb(v);
    ipcRenderer.on('window-large', handler);
    ipcRenderer.send('window-do', 'tell'); // the state now
    return () => ipcRenderer.removeListener('window-large', handler);
  },
});
