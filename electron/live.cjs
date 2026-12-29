// Live streams of the desktop app: the platforms with their keys, the check of the internet, and one connection for each platform.
// A key is a secret. The page can give one, but never gets it back, and it is never in a message or a log.
const { app, ipcMain, net, powerSaveBlocker, safeStorage, shell } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Sender, readServer } = require('./rtmp.cjs');

/** Where people find their key. Only these pages can be opened. */
const PAGES = {
  youtube: 'https://studio.youtube.com/', facebook: 'https://www.facebook.com/live/producer', twitch: 'https://dashboard.twitch.tv/settings/stream', instagram: 'https://www.instagram.com/',
};
const KINDS = new Set([...Object.keys(PAGES), 'other']);
const ONCE = 'instagram'; // gives a new key for every stream, so it is not worth keeping
const TRIES = 3; // before it was live once
const LONGEST = 5 * 60 * 1000; // ms that it tries again after the connection was lost
const FULL = 4; // seconds that may wait before pictures are left out
const SPEED = 'https://speed.cloudflare.com/__up';

function createPlatforms(file, vault) {
  let all = null;
  const loose = new Map(); // keys that are only known until the app is closed
  const load = async () => {
    if (all) return all;
    let raw = [];
    try { raw = JSON.parse(await fs.promises.readFile(file, 'utf8')); } catch { /* the first time */ }
    return (all = Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string' && KINDS.has(p.kind) && typeof p.server === 'string') : []);
  };
  const write = async () => {
    await fs.promises.writeFile(`${file}.part`, JSON.stringify(all), { mode: 0o600 });
    await fs.promises.rename(`${file}.part`, file);
  };
  const keyOf = (p) => {
    if (loose.has(p.id)) return loose.get(p.id);
    try { return p.key ? vault.decryptString(Buffer.from(p.key, 'base64')) : ''; } catch { return ''; }
  };
  const shown = (p) => ({ id: p.id, kind: p.kind, name: p.name, server: p.server, on: p.on === true, ready: !!keyOf(p), kept: !!p.key });
  let work = Promise.resolve();
  /** One after the other, so two changes cannot lose each other. */
  const turn = (fn) => (work = work.catch(() => {}).then(fn));
  return {
    list: () => turn(async () => (await load()).map(shown)),
    save: (p) => turn(async () => {
      await load();
      const old = all.find((x) => x.id === p?.id);
      const kind = old?.kind ?? p?.kind;
      if (!KINDS.has(kind)) throw new Error('Unknown platform');
      const server = typeof p.server === 'string' ? p.server.trim() : old?.server;
      if (!server || server.length > 500 || !readServer(server)) return { bad: 'server' };
      const key = typeof p.key === 'string' ? p.key.trim() : '';
      if (key.length > 1000 || /[\s\x00-\x1f]/.test(key)) return { bad: 'key' };
      const next = { ...old, id: old?.id ?? crypto.randomUUID(), kind, server, name: String(p.name ?? old?.name ?? kind).slice(0, 60), on: p.on === undefined ? old?.on ?? true : p.on === true };
      if (key) {
        loose.delete(next.id);
        delete next.key;
        if (kind !== ONCE && vault.isEncryptionAvailable()) next.key = vault.encryptString(key).toString('base64'); else loose.set(next.id, key);
      }
      all = old ? all.map((x) => (x.id === old.id ? next : x)) : [...all, next];
      await write();
      return shown(next);
    }),
    remove: (id) => turn(async () => { await load(); all = all.filter((x) => x.id !== id); loose.delete(id); await write(); }),
    /** Only for the connection, never for the page. */
    secrets: (ids) => turn(async () => (await load()).filter((p) => ids.includes(p.id)).map((p) => ({ id: p.id, server: readServer(p.server), key: keyOf(p) }))),
    /** A key that is good for one stream only. */
    used: (ids) => { for (const p of all ?? []) if (p.kind === ONCE && ids.includes(p.id)) loose.delete(p.id); },
  };
}

/** One stream to several servers. `tell` gets the state of each. */
function createStream(targets, facts, tell, { wait = (n) => Math.min(15000, 1000 * 2 ** n) } = {}) {
  const heads = { video: null, audio: null };
  let over = false;
  let bits = facts.bits;
  const lines = targets.map((t) => ({ ...t, state: 'connecting', why: '', tries: 0, was: false, since: 0, dropped: 0, before: 0 }));
  const show = (l) => tell({ id: l.id, state: l.state, why: l.why });
  const open = (l) => {
    if (over) return;
    const s = l.sender = new Sender(l.server, l.key, facts);
    l.before = 0;
    s.on('live', () => { l.state = 'live'; l.why = ''; l.tries = 0; l.was = true; show(l); });
    s.on('gone', (why) => {
      if (over || l.sender !== s) return;
      if (l.state === 'live') l.since = Date.now();
      l.tries++;
      l.why = why;
      const give = l.was ? Date.now() - l.since > LONGEST : l.tries >= TRIES || why === 'unsafe';
      l.state = give ? 'failed' : l.was ? 'again' : 'connecting';
      show(l);
      if (!give) l.timer = setTimeout(() => open(l), wait(l.tries - 1));
    });
    s.open();
  };
  for (const l of lines) { show(l); open(l); }
  const full = (l) => l.sender.waiting > (FULL * bits) / 8;
  return {
    head(kind, data) { heads[kind] = Buffer.from(data); },
    bits(n) { bits = n; },
    send(kind, whole, time, data) {
      const body = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      for (const l of lines) {
        if (l.state !== 'live') continue;
        if (kind === 'video') { const f = full(l); if (f) l.dropped++; l.sender.picture(body, time, whole, heads, f); } else l.sender.sound(body, time, heads);
      }
    },
    /** What each one had to do since the last time. */
    look: () => lines.map((l) => { const { sent = 0, waiting = 0 } = l.sender ?? {}; const out = Math.max(0, sent - waiting - l.before); l.before = Math.max(0, sent - waiting); return { id: l.id, state: l.state, waiting, out, dropped: l.dropped }; }),
    again(id) { const l = lines.find((x) => x.id === id); if (l?.state !== 'failed' || over) return; l.tries = 0; l.was = false; l.state = 'connecting'; show(l); open(l); },
    async close() { over = true; for (const l of lines) clearTimeout(l.timer); await Promise.all(lines.map((l) => l.sender?.close())); },
  };
}

/** Megabits a second that can be sent. Null: not known. */
async function measure(fetch, { seconds = 5, piece = 1000000, lanes = 3 } = {}) {
  const data = crypto.randomBytes(piece);
  const stop = AbortSignal.timeout(seconds * 1000 + 3000);
  const begun = Date.now();
  let first = 0;
  let last = 0;
  let sent = 0;
  let good = 0;
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (Date.now() - begun < seconds * 1000) {
      const answer = await fetch(SPEED, { method: 'POST', body: data, credentials: 'omit', signal: stop }).catch(() => null);
      if (!answer?.ok) return;
      await answer.arrayBuffer().catch(() => null);
      last = Date.now();
      good++;
      // The first piece of each lane has the time for the connection in it.
      if (good <= lanes) first = last; else sent += piece;
    }
  }));
  if (!good) return null;
  if (!sent) return (good * piece * 8) / 1e6 / Math.max(0.1, (last - begun) / 1000);
  return (sent * 8) / 1e6 / Math.max(0.1, (last - first) / 1000);
}

function setUpLive() {
  let platforms = null;
  const own = () => (platforms ??= createPlatforms(path.join(app.getPath('userData'), 'live-platforms.json'), safeStorage));
  let stream = null;
  let awake = null;
  let timer = null;
  const close = async () => {
    clearInterval(timer);
    if (awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
    const s = stream;
    stream = null;
    await s?.close();
  };
  ipcMain.handle('live-list', () => own().list());
  ipcMain.handle('live-save', (_e, p) => own().save(p));
  ipcMain.handle('live-remove', (_e, id) => own().remove(id));
  ipcMain.handle('live-check', () => measure((url, how) => net.fetch(url, how)).catch(() => null));
  ipcMain.on('live-page', (_e, kind) => { if (Object.hasOwn(PAGES, kind)) void shell.openExternal(PAGES[kind]); });
  ipcMain.handle('live-start', async (e, ids, facts) => {
    if (stream) return false;
    const n = (v, least, most) => Math.min(most, Math.max(least, Math.round(Number(v) || 0)));
    const targets = (await own().secrets(Array.isArray(ids) ? ids : [])).filter((t) => t.server && t.key);
    if (!targets.length || stream) return false;
    const page = e.sender;
    const tell = (what) => { if (!page.isDestroyed()) page.send('live', what); };
    stream = createStream(targets, { width: n(facts?.width, 16, 7680), height: n(facts?.height, 16, 7680), fps: n(facts?.fps, 1, 120), bits: n(facts?.bits, 1e5, 1e8), sound: n(facts?.sound, 1e4, 1e6) }, tell);
    awake = powerSaveBlocker.start('prevent-display-sleep');
    const mine = stream;
    timer = setInterval(() => { if (stream === mine) tell({ look: mine.look() }); }, 1000);
    const gone = () => { if (stream === mine) void close(); }; // the page was loaded again or closed
    page.once('did-navigate', gone);
    page.once('destroyed', gone);
    return true;
  });
  ipcMain.on('live-head', (_e, kind, data) => { if ((kind === 'video' || kind === 'audio') && data instanceof Uint8Array) stream?.head(kind, data); });
  ipcMain.on('live-send', (_e, kind, whole, time, data) => { if (data instanceof Uint8Array && Number.isFinite(time)) stream?.send(kind === 'video' ? 'video' : 'audio', whole === true, time, data); });
  ipcMain.on('live-bits', (_e, bits) => { if (bits > 0) stream?.bits(bits); });
  ipcMain.on('live-again', (_e, id) => stream?.again(id));
  ipcMain.handle('live-stop', async (_e, ids) => { await close(); own().used(Array.isArray(ids) ? ids : []); });
  return { running: () => !!stream, close };
}
module.exports = { setUpLive, createPlatforms, createStream, measure };
