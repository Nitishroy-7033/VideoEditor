// Plugins of the desktop app: which ones are on, the address plugin://, and the programs that some of them have.
// All plugins are a part of the app, in electron/plugins/. Nothing is loaded from another place. A program runs in a process of its own.
const { app, ipcMain, protocol, session, utilityProcess } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { checkPlugin, insidePath, placesOf } = require('./plugin-check.cjs');

const ASK = 5000; // ms between two questions whether a program still works
const HANGS = 15000; // ms without an answer, then it is ended
const SETTLED = 8000; // ms after which a start counts as a good one
const MOST_SETTINGS = 1e6;
const HOST = path.join(__dirname, 'plugin-host.cjs');
const CLIENT = path.join(__dirname, 'plugin-client.js');
/** One folder for each plugin. A test may give another place, but never in the installed app. */
const PLUGINS = (!app.isPackaged && process.env.ONECLICK_PLUGINS) || path.join(__dirname, 'plugins');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.woff2': 'font/woff2' };

/** Reads the plugin in a folder. */
async function readFolder(folder) {
  let raw;
  try { raw = JSON.parse((await fs.promises.readFile(path.join(folder, 'plugin.json'), 'utf8')).replace(/^\uFEFF/, '')); } catch (e) {
    return { plugin: null, errors: [e.code === 'ENOENT' ? 'There is no plugin.json in it' : `plugin.json cannot be read: ${e.message}`] };
  }
  return checkPlugin(raw, (file) => { try { return fs.statSync(path.join(folder, file)).isFile(); } catch { return false; } });
}

/** A program that looks for viruses holds new files for a moment, and Windows does not move a file or a folder during that time. */
async function rename(from, to) {
  for (let i = 0; ; i++) {
    try { return await fs.promises.rename(from, to); } catch (e) {
      if (i >= 40 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      await new Promise((done) => setTimeout(done, 100));
    }
  }
}

/** `busy`: a recording or a stream runs. Then nothing is switched. */
function setUpPlugins({ getWin, studio, busy }) {
  const keptFile = () => path.join(app.getPath('userData'), 'plugins.json');
  const markFile = () => path.join(app.getPath('userData'), 'plugins-starting');
  let kept = null; // { on, settings, safe, places }. `on` has only what people switched: id: true or false
  const all = new Map(); // id: { plugin, errors, folder, stamp }
  let stamp = 0;
  let safe = null; // why nothing is loaded, or null
  let loaded = null;
  const programs = new Map();
  const pages = new Map(); // web contents of sources, with the id of their plugin

  const win = () => { const w = getWin(); return w && !w.isDestroyed() ? w : null; };
  const send = (...what) => win()?.webContents.send(...what);
  const changed = () => send('plugins');
  const say = (text) => send('plugin-say', text);
  /** What people want: their own choice, or how the plugin begins. */
  const isWanted = (id) => kept.on[id] ?? !all.get(id)?.plugin?.off;
  const isOn = (id) => !!all.get(id)?.plugin && !safe && isWanted(id);

  /* ---------- Where a plugin works: while recording, while editing, or both ---------- */

  /** What it can do. A source or a program is for recording only. */
  const canOf = (id) => { const p = all.get(id)?.plugin; return p ? placesOf(p) : []; };
  /** What people chose of that. Nothing chosen yet: everything that it can. */
  const placesFor = (id) => {
    const can = canOf(id);
    if (!isWanted(id)) return [];
    const picked = can.filter((p) => Array.isArray(kept.places[id]) && kept.places[id].includes(p));
    return picked.length ? picked : can;
  };
  /** Keeps a choice. Everything that it can do is the normal case and needs no entry. */
  const keepPlaces = (id, can, places) => {
    const picked = can.filter((p) => Array.isArray(places) && places.includes(p));
    if (picked.length && picked.length < can.length) kept.places[id] = picked; else delete kept.places[id];
  };

  /* ---------- What is there ---------- */

  let work = Promise.resolve();
  /** One after the other, so two changes cannot lose each other. */
  const turn = (fn) => { const now = work.catch(() => {}).then(fn); work = now; return now; };
  const write = async () => {
    await fs.promises.writeFile(`${keptFile()}.part`, JSON.stringify(kept), { mode: 0o600 });
    await rename(`${keptFile()}.part`, keptFile());
  };
  const readOne = async (folder) => {
    const { plugin, errors } = await readFolder(folder);
    const id = plugin?.id ?? path.basename(folder);
    if (all.has(id)) { errors.push(`Another plugin has the same id, "${id}"`); all.set(`${id} (${path.basename(folder)})`, { plugin: null, errors, folder, stamp: ++stamp }); return; }
    all.set(id, { plugin, errors, folder, stamp: ++stamp });
  };
  const load = () => (loaded ??= (async () => {
    let raw = {};
    try { raw = JSON.parse(await fs.promises.readFile(keptFile(), 'utf8')) ?? {}; } catch { /* the first time */ }
    const entries = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    kept = { on: Object.fromEntries(Object.entries(entries(raw.on)).filter(([, on]) => typeof on === 'boolean')), settings: entries(raw.settings), safe: raw.safe === true, places: entries(raw.places) };
    if (process.argv.includes('--no-plugins')) safe = 'asked';
    else if (kept.safe) { safe = 'asked'; kept.safe = false; await write(); } // only this once
    else if (fs.existsSync(markFile())) safe = 'crash';
    for (const name of await fs.promises.readdir(PLUGINS)) await readOne(path.join(PLUGINS, name));
    if ([...all.keys()].some(isOn)) {
      await fs.promises.writeFile(markFile(), '');
      setTimeout(unmark, SETTLED);
    } else unmark();
    for (const id of all.keys()) start(id);
  })());
  /** The app is still there after the start, so the plugins did not break it. */
  const unmark = () => fs.rm(markFile(), { force: true }, () => {});

  const shown = (id, one) => {
    const p = one.plugin;
    const run = programs.get(id);
    return {
      id, name: p?.name ?? id, about: p?.about ?? '', on: isOn(id), wanted: isWanted(id), errors: one.errors, stamp: one.stamp, can: canOf(id), places: placesFor(id),
      icon: p?.icon ?? null, program: !p?.main ? 'none' : run?.state ?? 'off', why: run?.why ?? '',
      things: p && { effects: p.effects, moves: p.moves, looks: p.looks, sounds: p.sounds, sources: p.sources, panels: p.panels, platforms: p.platforms, parts: p.parts },
    };
  };

  /* ---------- Programs ---------- */

  const start = (id) => {
    const one = all.get(id);
    if (!one?.plugin?.main || !isOn(id) || !placesFor(id).includes('record') || programs.get(id)?.child) return; // a program is a part of recording
    const data = path.join(app.getPath('userData'), 'plugin-data', id);
    fs.mkdirSync(data, { recursive: true });
    const child = utilityProcess.fork(HOST, [path.join(one.folder, one.plugin.main), id, one.folder, data], { serviceName: `OneClick plugin: ${one.plugin.name}`, stdio: 'ignore' });
    const run = { child, state: 'starting', why: '', heard: Date.now(), stopping: false };
    programs.set(id, run);
    const mine = () => programs.get(id) === run;
    run.timer = setInterval(() => {
      if (Date.now() - run.heard > HANGS) { run.why = 'It did not answer any more and was ended'; child.kill(); return; }
      child.postMessage({ is: 'ping' });
    }, ASK);
    child.on('message', async (m) => {
      if (!mine() || !m || typeof m !== 'object') return;
      run.heard = Date.now();
      if (m.is === 'ready') { run.state = 'on'; changed(); }
      else if (m.is === 'error') { run.why = String(m.text).slice(0, 2000); if (run.state === 'starting') run.state = 'failed'; changed(); }
      else if (['do', 'save', 'say', 'send'].includes(m.is)) { const answer = await answerTo(id, m.is, m, 'program'); if (m.n && mine() && run.child) child.postMessage({ is: 'answer', n: m.n, answer }); }
    });
    child.once('exit', () => {
      clearInterval(run.timer);
      run.child = null;
      if (!mine()) return;
      if (run.stopping) programs.delete(id);
      else { run.state = 'ended'; run.why ||= 'The program ended by itself'; say(`The program of ${one.plugin.name} ended. Everything else goes on`); }
      changed();
    });
    child.postMessage({ is: 'start', state: studio.state, settings: settingsOf(id) });
  };
  const stop = (id) => {
    const run = programs.get(id);
    programs.delete(id);
    if (!run?.child) return;
    run.stopping = true;
    clearInterval(run.timer);
    run.child.kill();
  };
  studio.watch((state) => {
    for (const { child } of programs.values()) child?.postMessage({ is: 'state', state });
    for (const page of pages.keys()) page.send('plugin-tell', 'state', state);
  });

  /* ---------- What a plugin asks ---------- */

  const settingsOf = (id) => kept.settings[id] ?? {};
  /** `from`: program, or the web contents of the page that asks. */
  const answerTo = async (id, is, m, from) => {
    if (!isOn(id)) return { error: 'This plugin is switched off' };
    if (is === 'do') return studio.do(m.what, ...(Array.isArray(m.args) ? m.args : []));
    if (is === 'say') { say(`${all.get(id).plugin.name}: ${String(m.text).slice(0, 200)}`); return { value: null }; }
    if (is === 'send') { // to the other parts of the same plugin
      if (from !== 'program') programs.get(id)?.child?.postMessage({ is: 'message', message: m.message });
      if (from === 'program') { send('plugin-tell', id, 'message', m.message); for (const [page, own] of pages) if (own === id) page.send('plugin-tell', 'message', m.message); }
      return { value: null };
    }
    if (is === 'save') {
      const next = { ...settingsOf(id), ...(m.patch && typeof m.patch === 'object' ? m.patch : {}) };
      if (JSON.stringify(next).length > MOST_SETTINGS) return { error: 'These settings are too large. Use the folder of the plugin for files' };
      kept.settings[id] = JSON.parse(JSON.stringify(next));
      await turn(write);
      programs.get(id)?.child?.postMessage({ is: 'settings', settings: settingsOf(id) });
      send('plugin-tell', id, 'settings', settingsOf(id));
      for (const [page, own] of pages) if (own === id) page.send('plugin-tell', 'settings', settingsOf(id));
      return { value: settingsOf(id) };
    }
    return { error: 'Unknown' };
  };
  /** The app itself says for which panel it asks. Every other page is known by its own address. */
  const askedBy = (e, id) => {
    if (win() && e.sender === win().webContents) return e.senderFrame === win().webContents.mainFrame && typeof id === 'string' ? id : null;
    try { const url = new URL(e.senderFrame.url); return url.protocol === 'plugin:' ? url.host : null; } catch { return null; }
  };
  ipcMain.handle('plugin-ask', async (e, given, is, m) => {
    await load();
    const id = askedBy(e, given);
    if (!id) return { error: 'Not a plugin' };
    if (is === 'settings') return { value: settingsOf(id) };
    return answerTo(id, is, m ?? {}, e.sender);
  });
  ipcMain.on('plugin-hello', async (e) => {
    await load();
    const id = askedBy(e);
    if (!id || !isOn(id)) return;
    if (!pages.has(e.sender)) e.sender.once('destroyed', () => pages.delete(e.sender)); // a window shows one page after the other
    pages.set(e.sender, id);
    e.sender.send('plugin-tell', 'settings', settingsOf(id));
    e.sender.send('plugin-tell', 'state', studio.state);
  });

  /* ---------- Switching ---------- */

  const BUSY = 'Not while you record or stream';
  ipcMain.handle('plugin-switch', (_e, id, on) => turn(async () => {
    await load();
    if (!all.get(id)?.plugin) return { error: 'It is not there' };
    if (busy()) return { error: BUSY };
    kept.on[id] = on === true;
    await write();
    if (on) start(id); else stop(id);
    changed();
    return { value: on };
  }));
  /** Where a plugin works. With no place it is switched off, and keeps its last choice for the next time. */
  ipcMain.handle('plugin-places', (_e, id, places) => turn(async () => {
    await load();
    const one = all.get(id);
    if (!one?.plugin) return { error: 'It is not there' };
    if (busy()) return { error: BUSY };
    const can = placesOf(one.plugin);
    const picked = can.filter((p) => Array.isArray(places) && places.includes(p));
    kept.on[id] = !!picked.length;
    if (picked.length) keepPlaces(id, can, picked);
    await write();
    if (picked.includes('record')) start(id); else stop(id);
    changed();
    return { value: picked };
  }));
  /** A program that ended is started again. */
  ipcMain.handle('plugin-again', async (_e, id) => { await load(); if (busy()) return { error: BUSY }; stop(id); start(id); changed(); return { value: null }; });
  ipcMain.handle('plugins-list', async () => { await load(); return { plugins: [...all].map(([id, one]) => shown(id, one)), safe, next: kept.safe }; });
  /** Safe start: next time without plugins. */
  ipcMain.handle('plugins-safe', (_e, on) => turn(async () => { await load(); kept.safe = on === true; await write(); changed(); return kept.safe; }));

  /* ---------- plugin://id/path ---------- */

  const serve = async (request) => {
    const not = new Response('Not found', { status: 404, headers: { 'access-control-allow-origin': '*' } });
    await load();
    const url = new URL(request.url);
    const one = all.get(url.host);
    if (!one?.plugin || !isOn(url.host)) return not;
    let file;
    try { file = decodeURIComponent(url.pathname).slice(1); } catch { return not; }
    if (file === 'oneclick.js') file = CLIENT;
    else {
      const safePath = insidePath(file);
      if (!safePath) return not;
      try { // a link in the folder must not lead out of it
        const real = await fs.promises.realpath(path.join(one.folder, safePath));
        const home = await fs.promises.realpath(one.folder);
        if (!real.startsWith(home + path.sep)) return not;
        file = real;
      } catch { return not; }
    }
    // The whole file at once. An answer of net.fetch that is passed on as a stream can stop in the middle, and then the page never opens.
    const body = await fs.promises.readFile(file).catch(() => null);
    if (!body) return not;
    const type = TYPES[path.extname(file).toLowerCase()];
    return new Response(body, { headers: { ...(type && { 'content-type': type }), 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
  };
  void app.whenReady().then(() => {
    protocol.handle('plugin', serve);
    session.fromPartition('record-web').protocol.handle('plugin', serve);
  });

  return {
    /** Is this the page of a source that is there and switched on? */
    isPage: (url) => url.protocol === 'plugin:' && isOn(url.host) && all.get(url.host).plugin.sources.some((s) => `/${s.file}` === decodeURIComponent(url.pathname)),
    close() { for (const id of [...programs.keys()]) stop(id); try { fs.rmSync(markFile(), { force: true }); } catch { /* it is only a mark */ } },
  };
}
module.exports = { setUpPlugins, readFolder };
