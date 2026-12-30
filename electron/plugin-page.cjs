// Gives `oneclick` to a source of a plugin, which is drawn in a window of its own. See plugin-client.js: a panel gets the same.
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'plugin:') {
  const now = { state: null, settings: {} };
  const watchers = { state: new Set(), message: new Set(), settings: new Set() };
  const ask = async (is, body) => { const a = await ipcRenderer.invoke('plugin-ask', null, is, body); if (a?.error) throw new Error(a.error); return a?.value; };
  ipcRenderer.on('plugin-tell', (_e, kind, value) => { if (kind !== 'message') now[kind] = value; watchers[kind]?.forEach((cb) => cb(value)); });
  contextBridge.exposeInMainWorld('oneclick', {
    api: 1,
    do: (what, ...args) => ask('do', { what, args }),
    save: (patch) => ask('save', { patch }),
    say: (text) => { void ask('say', { text }).catch(() => {}); },
    send: (message) => { void ask('send', { message }).catch(() => {}); },
    on: (kind, cb) => { watchers[kind].add(cb); if (kind !== 'message') queueMicrotask(() => cb(now[kind])); return () => watchers[kind].delete(cb); },
  });
  ipcRenderer.send('plugin-hello');
}
