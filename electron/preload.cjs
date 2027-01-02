// Safe bridge: the page gets only these functions, not full Node access.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  // The page never names a path: it gets a number for the file that the user chose.
  saveOpen: (name) => ipcRenderer.invoke('save-open', name),
  saveFolder: (names) => ipcRenderer.invoke('save-folder', names),
  saveWrite: (id, data, position) => ipcRenderer.invoke('save-write', id, data, position),
  saveEnd: (id, keep) => ipcRenderer.invoke('save-end', id, keep),
  saveBeside: (id, text) => ipcRenderer.invoke('save-beside', id, text),
  saveAlso: (id, ending, text) => ipcRenderer.invoke('save-also', id, ending, text),
  saveRead: (id, position, length) => ipcRenderer.invoke('save-read', id, position, length),
  saveFree: (id) => ipcRenderer.invoke('save-free', id),
  reveal: (id) => ipcRenderer.send('save-reveal', id),
  recentList: () => ipcRenderer.invoke('recent-list'),
  recentShow: (at) => ipcRenderer.send('recent-show', at),
  asrModelGet: (name) => ipcRenderer.invoke('asr-model-get', name),
  asrModelPut: (name, bytes) => ipcRenderer.invoke('asr-model-put', name, bytes),
  aiModelGet: (id, name) => ipcRenderer.invoke('ai-model-get', id, name),
  aiModelPut: (id, name, bytes) => ipcRenderer.invoke('ai-model-put', id, name, bytes),
  aiModelSize: (id) => ipcRenderer.invoke('ai-model-size', id),
  aiModelDelete: (id) => ipcRenderer.invoke('ai-model-delete', id),
  brainState: () => ipcRenderer.invoke('brain-state'),
  brainGet: () => ipcRenderer.invoke('brain-get'),
  brainStart: () => ipcRenderer.invoke('brain-start'),
  brainAsk: (what) => ipcRenderer.invoke('brain-ask', what),
  brainStop: () => ipcRenderer.send('brain-stop'),
  brainDelete: () => ipcRenderer.invoke('brain-delete'),
  onBrain: (cb) => {
    const on = (_e, state) => cb(state);
    ipcRenderer.on('brain', on);
    return () => ipcRenderer.off('brain', on);
  },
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
  recOpen: (info) => ipcRenderer.invoke('rec-open', info),
  recAdd: (id, data) => ipcRenderer.invoke('rec-add', id, data),
  recEnd: (id) => ipcRenderer.invoke('rec-end', id),
  recRead: (id, at, length) => ipcRenderer.invoke('rec-read', id, at, length),
  recForget: (id, keepAs) => ipcRenderer.invoke('rec-forget', id, keepAs),
  foldersList: () => ipcRenderer.invoke('folders-list'),
  foldersChoose: (kind) => ipcRenderer.invoke('folders-choose', kind),
  foldersForget: (kind) => ipcRenderer.invoke('folders-forget', kind),
  foldersOpen: (kind) => ipcRenderer.invoke('folders-open', kind),
  recLeft: () => ipcRenderer.invoke('rec-left'),
  recFree: () => ipcRenderer.invoke('rec-free'),
  soundGet: (url) => ipcRenderer.invoke('sound-get', url),
  screenList: () => ipcRenderer.invoke('screen-list'),
  canHide: process.platform !== 'linux', // Linux has no way to leave a window out of a recording
  screenPick: (id, sound) => ipcRenderer.invoke('screen-pick', id, sound === true),
  screenPictures: () => ipcRenderer.invoke('screen-pictures'),
  recordWeb: (address) => ipcRenderer.invoke('record-web', String(address)),
  recordView: (state) => ipcRenderer.send('record-view', state),
  pageOpen: (address) => ipcRenderer.invoke('page-open', String(address)),
  pageClose: (id) => ipcRenderer.send('page-close', id),
  onPageFrame: (cb) => {
    const handler = (_e, id, width, height, data) => { try { cb(id, width, height, data); } finally { ipcRenderer.send('page-seen', id); } };
    ipcRenderer.on('page-frame', handler);
    return () => ipcRenderer.removeListener('page-frame', handler);
  },
  onRecordKey: (cb) => {
    const handler = (_e, what) => cb(what);
    ipcRenderer.on('record-key', handler);
    return () => ipcRenderer.removeListener('record-key', handler);
  },
  systemFacts: () => ipcRenderer.invoke('system-facts'),
  capturePrograms: () => ipcRenderer.invoke('capture-programs'),
  captureStart: (what) => ipcRenderer.invoke('capture-start', what),
  captureDo: (id, what) => ipcRenderer.send('capture-do', id, what),
  captureNow: () => ipcRenderer.invoke('capture-now'),
  onCapture: (cb) => {
    const handler = (_e, ...all) => cb(...all);
    ipcRenderer.on('capture', handler);
    return () => ipcRenderer.removeListener('capture', handler);
  },
  onStudioAsk: (answer) => {
    const handler = async (_e, n, what, args) => ipcRenderer.send('studio-answer', n, await Promise.resolve(answer(what, args)).catch((e) => ({ error: String(e?.message ?? e) })));
    ipcRenderer.on('studio-ask', handler);
    return () => ipcRenderer.removeListener('studio-ask', handler);
  },
  studioState: (state) => ipcRenderer.send('studio-state', state),
  pluginsList: () => ipcRenderer.invoke('plugins-list'),
  pluginPlaces: (id, places) => ipcRenderer.invoke('plugin-places', id, places),
  pluginSwitch: (id, on) => ipcRenderer.invoke('plugin-switch', id, on === true),
  pluginAgain: (id) => ipcRenderer.invoke('plugin-again', id),
  pluginsSafe: (on) => ipcRenderer.invoke('plugins-safe', on === true),
  pluginAsk: (id, is, body) => ipcRenderer.invoke('plugin-ask', String(id), is, body),
  onPlugins: (cb) => {
    const handlers = { plugins: () => cb({ is: 'list' }), 'plugin-say': (_e, text) => cb({ is: 'say', text }), 'plugin-tell': (_e, id, kind, value) => cb({ is: 'tell', id, kind, value }) };
    for (const [name, handler] of Object.entries(handlers)) ipcRenderer.on(name, handler);
    return () => { for (const [name, handler] of Object.entries(handlers)) ipcRenderer.removeListener(name, handler); };
  },
  remoteState: () => ipcRenderer.invoke('remote-state'),
  remoteSet: (next) => ipcRenderer.invoke('remote-set', next),
  onRemote: (cb) => {
    const handler = (_e, v) => cb(v);
    ipcRenderer.on('remote', handler);
    return () => ipcRenderer.removeListener('remote', handler);
  },
  deskState: () => ipcRenderer.invoke('desk-state'),
  deskSwitch: (on) => ipcRenderer.invoke('desk-switch', on === true),
  deskCode: () => ipcRenderer.invoke('desk-code'),
  deskNoCode: () => ipcRenderer.send('desk-no-code'),
  deskOpen: () => ipcRenderer.invoke('desk-open'),
  deskAnswer: (n, yes) => ipcRenderer.send('desk-answer', n, yes === true),
  deskRemove: (id) => ipcRenderer.send('desk-remove', id),
  deskLayouts: (layouts) => ipcRenderer.send('desk-layouts', layouts),
  deskPicture: (jpeg) => ipcRenderer.send('desk-picture', jpeg),
  deskChats: (chats) => ipcRenderer.send('desk-chats', chats),
  onDesk: (cb) => {
    const handler = (_e, v) => cb(v);
    ipcRenderer.on('desk', handler);
    return () => ipcRenderer.removeListener('desk', handler);
  },
  liveList: () => ipcRenderer.invoke('live-list'),
  liveSave: (platform) => ipcRenderer.invoke('live-save', platform),
  liveRemove: (id) => ipcRenderer.invoke('live-remove', id),
  liveCheck: () => ipcRenderer.invoke('live-check'),
  livePage: (kind) => ipcRenderer.send('live-page', kind),
  liveStart: (ids, facts) => ipcRenderer.invoke('live-start', ids, facts),
  liveHead: (kind, data, out) => ipcRenderer.send('live-head', kind, data, out),
  liveSend: (kind, whole, time, data, out) => ipcRenderer.send('live-send', kind, whole, time, data, out),
  liveBits: (bits, out) => ipcRenderer.send('live-bits', bits, out),
  liveAgain: (id) => ipcRenderer.send('live-again', id),
  liveStop: (ids) => ipcRenderer.invoke('live-stop', ids),
  onLive: (cb) => {
    const handler = (_e, what) => cb(what);
    ipcRenderer.on('live', handler);
    return () => ipcRenderer.removeListener('live', handler);
  },
  appVersion: () => ipcRenderer.invoke('app-version'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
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
