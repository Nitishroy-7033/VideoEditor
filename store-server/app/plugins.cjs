// Plugins of the desktop app: their folder, installing from a file, the address plugin://, and the programs that some of them have.
// A program has full power: it can read files and use the internet. The app only asks before it is installed, and keeps it in a process of its own.
const { app, dialog, ipcMain, protocol, session, utilityProcess } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { checkPlugin, insidePath, placesOf } = require('./plugin-check.cjs');
const { unzip, MOST_BYTES } = require('./plugin-zip.cjs');

const ASK = 5000; // ms between two questions whether a program still works
const HANGS = 15000; // ms without an answer, then it is ended
const SETTLED = 8000; // ms after which a start counts as a good one
const MOST_SETTINGS = 1e6;
const HOST = path.join(__dirname, 'plugin-host.cjs');
const CLIENT = path.join(__dirname, 'plugin-client.js');
/** Plugins that are a part of the app. They are always on, and nobody can remove, replace or switch them off. None of them has a program. */
const ESSENTIALS = path.join(__dirname, 'essentials');
const LOCKED = 'This plugin is a part of OneClick and stays';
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

/** `busy`: a recording or a stream runs. Then nothing is loaded, changed or taken away. `say` shows a message in the app. */
function setUpPlugins({ getWin, studio, busy }) {
  const root = () => path.join(app.getPath('userData'), 'plugins');
  const keptFile = () => path.join(app.getPath('userData'), 'plugins.json');
  const markFile = () => path.join(app.getPath('userData'), 'plugins-starting');
  let kept = null; // { off, linked, settings, safe, places }
  const all = new Map(); // id: { plugin, errors, folder, linked, stamp, locked }
  let stamp = 0;
  let safe = null; // why nothing is loaded, or null
  let loaded = null;
  const programs = new Map();
  const pages = new Map(); // web contents of sources, with the id of their plugin
  const chosen = new Map(); // what is about to be installed

  const win = () => { const w = getWin(); return w && !w.isDestroyed() ? w : null; };
  const send = (...what) => win()?.webContents.send(...what);
  const changed = () => send('plugins');
  const say = (text) => send('plugin-say', text);
  const isOn = (id) => { const one = all.get(id); return !!one?.plugin && (one.locked || (!safe && !kept.off.includes(id))); };

  /* ---------- Where a plugin works: while recording, while editing, or both ---------- */

  /** What it can do. A source or a program is for recording only. */
  const canOf = (id) => { const p = all.get(id)?.plugin; return p ? placesOf(p) : []; };
  /** What people chose of that. Nothing chosen yet: everything that it can. A locked plugin works everywhere. */
  const placesFor = (id) => {
    const can = canOf(id);
    if (all.get(id)?.locked) return can;
    if (kept.off.includes(id)) return [];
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
  const readOne = async (folder, linked, locked = false) => {
    const { plugin, errors } = await readFolder(folder);
    const id = plugin?.id ?? path.basename(folder);
    const known = all.get(id);
    if (known && known.folder !== folder) { errors.push(`Another plugin has the same id, "${id}"`); all.set(`${id} (${folder})`, { plugin: null, errors, folder, linked, stamp: ++stamp }); return null; }
    all.set(id, { plugin, errors, folder, linked, stamp: ++stamp, locked });
    return id;
  };
  const load = () => (loaded ??= (async () => {
    let raw = {};
    try { raw = JSON.parse(await fs.promises.readFile(keptFile(), 'utf8')) ?? {}; } catch { /* the first time */ }
    const texts = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    kept = { off: texts(raw.off), linked: texts(raw.linked), settings: raw.settings && typeof raw.settings === 'object' ? raw.settings : {}, safe: raw.safe === true, places: raw.places && typeof raw.places === 'object' && !Array.isArray(raw.places) ? raw.places : {} };
    if (process.argv.includes('--no-plugins')) safe = 'asked';
    else if (kept.safe) { safe = 'asked'; kept.safe = false; await write(); } // only this once
    else if (fs.existsSync(markFile())) safe = 'crash';
    for (const name of await fs.promises.readdir(ESSENTIALS)) await readOne(path.join(ESSENTIALS, name), false, true);
    await fs.promises.mkdir(root(), { recursive: true });
    for (const d of await fs.promises.readdir(root(), { withFileTypes: true })) {
      if (d.name.startsWith('.')) { await fs.promises.rm(path.join(root(), d.name), { recursive: true, force: true }); continue; } // left over from an install that was cut off
      if (d.isDirectory() && !all.get(d.name)?.locked) await readOne(path.join(root(), d.name), false);
    }
    for (const folder of kept.linked) { await readOne(folder, true); watch(folder); }
    if ([...all].some(([id, one]) => !one.locked && isOn(id))) { // the essentials alone are no reason for a safe start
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
      id, name: p?.name ?? id, version: p?.version ?? '', by: p?.by ?? '', about: p?.about ?? '', on: isOn(id), wanted: !!one.locked || !kept.off.includes(id), locked: !!one.locked, linked: one.linked, folder: one.linked ? one.folder : '', errors: one.errors, stamp: one.stamp, can: canOf(id), places: placesFor(id),
      full: !!p?.main, icon: p?.icon ?? null, program: !p?.main ? 'none' : run?.state ?? 'off', why: run?.why ?? '',
      things: p && { effects: p.effects, moves: p.moves, looks: p.looks, sounds: p.sounds, sources: p.sources, panels: p.panels, platforms: p.platforms },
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

  /* ---------- Install, switch, remove ---------- */

  const BUSY = 'Not while you record or stream';
  /** After a change of its files: everything of it begins again. */
  const again = async (folder, linked) => {
    for (const [id, one] of all) if (one.folder === folder) { stop(id); all.delete(id); }
    const id = await readOne(folder, linked);
    if (id) start(id);
    changed();
    return id;
  };
  const watching = new Map();
  const watch = (folder) => {
    if (watching.has(folder)) return;
    let timer = null;
    const run = () => { if (busy()) { timer = setTimeout(run, 2000); return; } void turn(() => (kept.linked.includes(folder) ? again(folder, true) : null)); };
    try {
      const w = fs.watch(folder, { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(run, 300); });
      w.on('error', () => {});
      watching.set(folder, () => { clearTimeout(timer); w.close(); });
    } catch { /* the folder is gone, which the list says */ }
  };

  const summary = (plugin, more) => {
    if (all.get(plugin.id)?.locked) return { errors: [`${plugin.name} is already a part of OneClick`] };
    const token = crypto.randomUUID();
    chosen.clear();
    chosen.set(token, { plugin, ...more });
    const old = all.get(plugin.id);
    return { token, id: plugin.id, name: plugin.name, version: plugin.version, by: plugin.by, about: plugin.about, full: !!plugin.main, old: old?.plugin?.version ?? '', can: placesOf(plugin), places: old?.plugin && !kept.off.includes(plugin.id) ? placesFor(plugin.id).filter((p) => placesOf(plugin).includes(p)) : [], count: Object.fromEntries(['effects', 'moves', 'looks', 'sounds', 'sources', 'panels', 'platforms'].map((k) => [k, plugin[k].length])) };
  };
  /** Reads the bytes of a .ocplugin, from the disk or from the store. `wanted`: the id and the version that it must have. */
  const offerOf = (bytes, wanted) => {
    try {
      const files = unzip(bytes);
      const text = files.get('plugin.json');
      if (!text) throw new Error('There is no plugin.json in it');
      let raw;
      try { raw = JSON.parse(text.toString('utf8').replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`plugin.json cannot be read: ${e.message}`); }
      const { plugin, errors } = checkPlugin(raw, (f) => files.has(f));
      if (!plugin) return { errors };
      if (wanted && (plugin.id !== wanted.id || plugin.version !== wanted.version)) return { errors: ['The store sent another plugin than the one that it listed. It was not installed'] };
      return summary(plugin, { files });
    } catch (e) { return { errors: [e.message] }; }
  };
  /** Lets people choose a file or a folder, and reads it. Nothing is installed yet. */
  ipcMain.handle('plugin-choose', async (_e, kind) => {
    await load();
    if (busy()) return { errors: [BUSY] };
    const folder = kind === 'folder';
    const picked = await dialog.showOpenDialog(win(), folder
      ? { title: 'Load a plugin from a folder', properties: ['openDirectory'] }
      : { title: 'Install a plugin', properties: ['openFile'], filters: [{ name: 'Plugin of OneClick', extensions: ['ocplugin', 'zip'] }] });
    const [from] = picked.filePaths ?? [];
    if (picked.canceled || !from) return null;
    if (folder) {
      const { plugin, errors } = await readFolder(from);
      return plugin ? summary(plugin, { folder: from }) : { errors };
    }
    try {
      if ((await fs.promises.stat(from)).size > MOST_BYTES) throw new Error('The plugin is too large');
      return offerOf(await fs.promises.readFile(from));
    } catch (e) { return { errors: [e.message] }; }
  });
  /** People said yes to what `plugin-choose` showed. */
  ipcMain.handle('plugin-install', (_e, token, places) => turn(async () => {
    const what = chosen.get(token);
    chosen.clear();
    if (!what) return { error: 'Choose the file again' };
    if (busy()) return { error: BUSY };
    const { id } = what.plugin;
    const old = all.get(id);
    if (what.folder) {
      if (old && old.folder !== what.folder) return { error: `Remove the installed "${id}" first` };
      if (!kept.linked.includes(what.folder)) kept.linked.push(what.folder);
      kept.off = kept.off.filter((x) => x !== id);
      keepPlaces(id, placesOf(what.plugin), places);
      await write();
      watch(what.folder);
      await again(what.folder, true);
      return { value: id };
    }
    if (old?.linked) return { error: `"${id}" is loaded from a folder. Remove it first` };
    const to = path.join(root(), id);
    const made = path.join(root(), `.new-${crypto.randomUUID()}`);
    try {
      for (const [file, body] of what.files) {
        const place = path.join(made, file);
        await fs.promises.mkdir(path.dirname(place), { recursive: true });
        await fs.promises.writeFile(place, body);
      }
      stop(id);
      const before = path.join(root(), `.old-${crypto.randomUUID()}`);
      const there = fs.existsSync(to);
      if (there) await rename(to, before);
      try { await rename(made, to); } catch (e) { if (there) await rename(before, to); throw e; } // the old one stays when the new one cannot be put there
      if (there) await fs.promises.rm(before, { recursive: true, force: true }).catch(() => {});
    } catch {
      await fs.promises.rm(made, { recursive: true, force: true }).catch(() => {});
      start(id);
      return { error: 'It could not be written to the disk' };
    }
    kept.off = kept.off.filter((x) => x !== id);
    keepPlaces(id, placesOf(what.plugin), places);
    await write();
    await again(to, false);
    return { value: id };
  }));
  ipcMain.handle('plugin-switch', (_e, id, on) => turn(async () => {
    await load();
    if (!all.has(id)) return { error: 'It is not there' };
    if (all.get(id).locked) return { error: LOCKED };
    if (busy()) return { error: BUSY };
    kept.off = [...kept.off.filter((x) => x !== id), ...(on ? [] : [id])];
    await write();
    if (on) start(id); else stop(id);
    changed();
    return { value: on };
  }));
  /** Where an installed plugin works. With no place it is switched off, and keeps its last choice for the next time. */
  ipcMain.handle('plugin-places', (_e, id, places) => turn(async () => {
    await load();
    const one = all.get(id);
    if (!one?.plugin) return { error: 'It is not there' };
    if (one.locked) return { error: LOCKED };
    if (busy()) return { error: BUSY };
    const can = placesOf(one.plugin);
    const picked = can.filter((p) => Array.isArray(places) && places.includes(p));
    kept.off = [...kept.off.filter((x) => x !== id), ...(picked.length ? [] : [id])];
    if (picked.length) keepPlaces(id, can, picked);
    await write();
    if (picked.includes('record')) start(id); else stop(id);
    changed();
    return { value: picked };
  }));
  ipcMain.handle('plugin-remove', (_e, id) => turn(async () => {
    const one = all.get(id);
    if (!one) return { error: 'It is not there' };
    if (one.locked) return { error: LOCKED };
    if (busy()) return { error: BUSY };
    stop(id);
    all.delete(id);
    kept.off = kept.off.filter((x) => x !== id);
    delete kept.places[id];
    if (one.linked) { kept.linked = kept.linked.filter((f) => f !== one.folder); watching.get(one.folder)?.(); watching.delete(one.folder); } // the folder belongs to the user and stays
    else await fs.promises.rm(one.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
    await write();
    changed();
    return { value: null };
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
    /** For the store: reads a downloaded .ocplugin. Nothing is installed until people say yes. */
    offer: async (bytes, wanted) => { await load(); return busy() ? { errors: [BUSY] } : offerOf(bytes, wanted); },
    isPage: (url) => url.protocol === 'plugin:' && isOn(url.host) && all.get(url.host).plugin.sources.some((s) => `/${s.file}` === decodeURIComponent(url.pathname)),
    close() { for (const id of [...programs.keys()]) stop(id); for (const end of watching.values()) end(); try { fs.rmSync(markFile(), { force: true }); } catch { /* it is only a mark */ } },
  };
}
module.exports = { setUpPlugins, readFolder };
