// The phone desk: a page for the browser of a phone in the same network, that controls the studio. See docs/phone-desk-plan.md.
// `createDesk` has no Electron in it, so it can be tested with plain Node. The page itself is src/features/desk/.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { listen } = require('./websocket.cjs');

const PORT = 4466; // not the one of the remote control
const CODE_LIVES = 120000; // ms that a QR code works
const ANSWER = 60000; // ms that the question waits on the computer
const GREETING = 15000; // ms for a stranger to say who it is
const WRONG = 5; // tries
const LOCKED = 30000; // ms
const MOST_OPEN = 16;
const MOST_PHONES = 12;
const MOST_AT_ONCE = 20; // actions of one phone that wait for an answer
const FULL = 256 * 1024; // bytes that may wait for a slow phone, before pictures are left out
const TOLD = 60; // ms between two states
const LINES = 40;

/** All that a phone may do. Texts, transitions and studio mode are not here. */
const MAY = new Set(['scene.show', 'sound.mute', 'sound.volume', 'source.show', 'live.start', 'live.end', 'record.start', 'record.stop', 'record.pause', 'record.resume', 'record.mark']);
const SHOWS = ['picture', 'chat'];

/* ---------- Who is near ---------- */

const ODD = /vethernet|virtual|vmware|wsl|docker|hyper-v|loopback|tailscale|zerotier|vpn|\btap|\btun|wireguard/i;
const number = (ip) => { const p = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(String(ip)); return p ? p.slice(1).reduce((n, x) => n * 256 + Number(x), 0) : null; };
const within = (ip, net, bits) => Math.floor(ip / 2 ** (32 - bits)) === Math.floor(number(net) / 2 ** (32 - bits));
const isHome = (ip) => within(ip, '10.0.0.0', 8) || within(ip, '172.16.0.0', 12) || within(ip, '192.168.0.0', 16);

/** The networks of this computer that a phone can be in. Cards of a VPN and of virtual computers only count when there is no other one. */
function networks(all = os.networkInterfaces()) {
  const found = Object.entries(all).flatMap(([name, list]) => (list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal && isHome(number(a.address)))
    .map((a) => ({ address: a.address, mask: a.netmask, odd: ODD.test(name) })));
  const real = found.filter((n) => !n.odd);
  return real.length ? real : found;
}
/** Does this connection come from the network of the card it came in on? What a router lets in from outside does not. */
function isNear(remote, local, nets) {
  const [from, to] = [number(remote), number(local)];
  const net = nets.find((n) => number(n.address) === to);
  if (from === null || !net) return false;
  const size = 2 ** 32 - number(net.mask); // how many addresses the network has
  return Math.floor(from / size) === Math.floor(to / size);
}

/* ---------- What is told and taken ---------- */

const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();
const sha = (data) => crypto.createHash('sha256').update(data).digest();
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const bytes = (hex, n) => (typeof hex === 'string' && hex.length === n * 2 && /^[0-9a-f]+$/.test(hex) ? Buffer.from(hex, 'hex') : null);
const nameOf = (text) => String(text ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40) || 'Phone';

/** The studio as a phone sees it. Only these fields: a new one in the studio is not told by itself. */
function viewOf(s) {
  if (!s) return null;
  const pick = (x, names) => Object.fromEntries(names.map((n) => [n, x[n]]));
  return {
    scenes: s.scenes.map((x) => ({ id: x.id, name: x.name, items: x.items.map((i) => pick(i, ['id', 'name', 'kind', 'on'])) })),
    scene: s.scene,
    sounds: s.inputs.filter((i) => i.sound).map((i) => pick(i, ['id', 'name', 'kind', 'muted', 'volume'])),
    live: pick(s.live, ['phase', 'since', 'fps', 'left']),
    record: pick(s.record, ['on', 'paused', 'since']),
  };
}

/** Only the shape of a layout. The page looks at the rest (src/features/desk/grid.ts). Null: it is not one. */
/** The properties of one part (DeskSet in src/platform/desktop.ts). What is not known, or too long, is left out. */
function cleanSet(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const set = {};
  const word = (k, max) => { if (typeof raw[k] === 'string' && raw[k].length <= max) set[k] = raw[k]; };
  const one = (k, list) => { if (list.includes(raw[k])) set[k] = raw[k]; };
  word('name', 40);
  if (typeof raw.tone === 'string' && /^[a-z]{1,12}$/.test(raw.tone)) set.tone = raw.tone;
  if (typeof raw.icon === 'string' && /^[a-zA-Z]{1,16}$/.test(raw.icon)) set.icon = raw.icon;
  for (const k of ['hold', 'names', 'details', 'mutes']) if (typeof raw[k] === 'boolean') set[k] = raw[k];
  if (typeof raw.twitch === 'string' && /^[a-z0-9_]{3,25}$/.test(raw.twitch)) set.twitch = raw.twitch;
  if (typeof raw.youtube === 'string' && /^[\w-]{11}$/.test(raw.youtube)) set.youtube = raw.youtube;
  if (typeof raw.kick === 'string' && /^[a-z0-9_-]{3,25}$/.test(raw.kick)) set.kick = raw.kick;
  one('text', ['small', 'normal', 'large']);
  one('clock', ['run', 'day', 'none']);
  one('fit', ['fit', 'fill']);
  if (Array.isArray(raw.only) && raw.only.length <= 32 && raw.only.every((n) => typeof n === 'string' && n.length <= 200)) set.only = raw.only;
  return Object.keys(set).length ? set : null;
}
function cleanLayouts(raw) {
  const side = (list, wide, high) => (!Array.isArray(list) || list.length > 32 ? null : list.map((t) => {
    if (!t || typeof t !== 'object' || !['id', 'kind'].every((k) => typeof t[k] === 'string' && /^[\w-]{1,24}$/.test(t[k]))) return null;
    if (![t.x, t.y, t.w, t.h].every(Number.isInteger) || t.x < 0 || t.y < 0 || t.w < 1 || t.h < 1 || t.x + t.w > wide || t.y + t.h > high) return null;
    const set = cleanSet(t.set);
    return { id: t.id, kind: t.kind, x: t.x, y: t.y, w: t.w, h: t.h, ...(typeof t.of === 'string' && { of: t.of.slice(0, 200) }), ...(set && { set }) };
  }));
  const [p, l] = [side(raw?.p, 4, 8), side(raw?.l, 8, 4)];
  return p && l && ![...p, ...l].includes(null) ? { p, l } : null;
}

/* ---------- The page ---------- */

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const ROOT_FILES = { '/': 'desk.html', '/logo.svg': 'logo.svg', '/apple-touch-icon.png': 'apple-touch-icon.png' };
function pageServer(folder, isOwn) {
  return async (q, answer) => {
    const say = (code, text) => { answer.writeHead(code, { 'content-type': 'text/plain', connection: 'close' }); answer.end(text); };
    if (!isOwn(q)) return say(403, 'Not allowed');
    if (q.method !== 'GET' && q.method !== 'HEAD') return say(405, 'Not allowed');
    const at = String(q.url).split('?')[0];
    const file = Object.hasOwn(ROOT_FILES, at) ? ROOT_FILES[at] : /^\/assets\/[\w-][\w.-]*$/.test(at) ? at.slice(1) : null;
    const type = file && TYPES[path.extname(file)];
    if (!type) return say(404, 'Not found');
    try {
      const body = await fs.promises.readFile(path.join(folder, file));
      answer.writeHead(200, {
        'content-type': type, 'content-length': body.length, 'cache-control': file.startsWith('assets/') ? 'max-age=86400' : 'no-store',
        'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
        'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' blob:; media-src 'self' data: blob:; connect-src 'self' ws://${q.headers.host}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      });
      answer.end(q.method === 'HEAD' ? undefined : body);
    } catch { say(404, 'The page of the desk is not built yet. Run: npm run build'); }
  };
}

/* ---------- The desk ---------- */

/**
 * `kept`: the phones that are allowed and the layouts, changed in place. `save` keeps them. `tell`: something changed that the computer shows.
 * `wants(parts)`: what the phones show now, as the picture. `nets` and `times` are for the tests.
 */
async function createDesk({ studio, folder, kept, port = PORT, save = () => {}, tell = () => {}, wants = () => {}, nets = networks, times = {} }) {
  const time = { code: CODE_LIVES, answer: ANSWER, greeting: GREETING, locked: LOCKED, ...times };
  let offer = null; // { secret, until }
  let question = null; // { n, name, number, answer }
  let questions = 0;
  let chat = [];
  let server;
  const open = new Set(); // every connection
  const inside = new Map(); // connection: { id, shows, busy }
  const tries = new Map(); // address: { wrong, until }

  const locked = (from) => (tries.get(from)?.until ?? 0) > Date.now();
  const wrong = (from) => {
    if (tries.size > 200) tries.clear();
    const t = tries.get(from) ?? { wrong: 0, until: 0 };
    t.wrong++;
    if (t.wrong >= WRONG) { t.wrong = 0; t.until = Date.now() + time.locked; }
    tries.set(from, t);
  };
  // The name of the host has to be an address of this computer. A name of a website that points here is not, so another page in the browser cannot use the desk.
  const isOwn = (q) => q.headers.host === `${String(q.socket.localAddress).replace('::ffff:', '')}:${server?.port}`;

  const send = (client, value) => client.send(JSON.stringify(value));
  const all = (value, part) => { const text = JSON.stringify(value); for (const [c, own] of inside) if (!part || own.shows.includes(part)) c.send(text); };
  let wanted = '';
  const lookAtWants = () => {
    const parts = SHOWS.filter((s) => [...inside.values()].some((o) => o.shows.includes(s)));
    if (parts.join() !== wanted) { wanted = parts.join(); wants(parts); }
  };
  let waits = null;
  let told = '';
  /** `now`: the phone counts the time of a stream from here, because its own clock can be wrong. */
  const tellState = () => {
    waits ??= setTimeout(() => {
      waits = null;
      const state = viewOf(studio.state);
      const text = JSON.stringify(state);
      if (text === told) return;
      told = text;
      all({ is: 'state', now: Date.now(), state });
      tell();
    }, TOLD);
  };
  const unwatch = studio.watch(tellState);

  function letIn(client, id) {
    inside.set(client, { id, shows: [], busy: 0 });
    send(client, { is: 'in', now: Date.now(), layouts: kept.layouts, state: viewOf(studio.state) });
    tell();
  }
  function refuse(client, why) { send(client, { is: 'no', why }); client.close(4003, why); }

  function pair(client, m, challenge, from) {
    const now = offer;
    const nonce = bytes(m.nonce, 16);
    const proof = bytes(m.proof, 32);
    const both = `${challenge}|${m.nonce}`;
    if (!now || now.until < Date.now()) return refuse(client, 'old');
    if (!nonce || !proof || !same(proof, hmac(now.secret, `pair|${both}|${m.name}`))) { wrong(from); return refuse(client, 'wrong'); }
    offer = null; // it works once, also when the answer is no
    if (kept.phones.length >= MOST_PHONES) return refuse(client, 'full');
    const name = nameOf(m.name);
    const done = (yes) => {
      if (question?.answer !== done) return;
      clearTimeout(late);
      question = null;
      tell();
      if (!client.open) return;
      if (!yes) return refuse(client, 'denied');
      const id = crypto.randomBytes(8).toString('hex');
      kept.phones.push({ id, name, made: Date.now(), hash: sha(hmac(now.secret, `key|${both}`)).toString('hex') });
      save();
      send(client, { is: 'paired', id });
      letIn(client, id);
    };
    const late = setTimeout(() => done(false), time.answer);
    question = { n: ++questions, name, number: String(hmac(now.secret, `number|${both}`).readUInt32BE(0) % 10000).padStart(4, '0'), answer: done, client };
    send(client, { is: 'asking' });
    tell();
  }
  function enter(client, m, challenge, from) {
    const phone = kept.phones.find((p) => p.id === m.id);
    const proof = bytes(m.proof, 32);
    if (!phone || !proof) { wrong(from); return refuse(client, 'unknown'); }
    const hash = Buffer.from(phone.hash, 'hex');
    const cover = hmac(hash, `enter|${challenge}|${phone.id}`);
    if (!same(sha(proof.map((x, i) => x ^ cover[i])), hash)) { wrong(from); return refuse(client, 'unknown'); }
    tries.delete(from);
    letIn(client, phone.id);
  }
  async function hear(client, own, m) {
    if (m.do === 'act') {
      const n = Number.isInteger(m.n) ? m.n : 0;
      const args = Array.isArray(m.args) ? m.args.slice(0, 2) : [];
      const plain = args.every((a) => typeof a === 'boolean' || Number.isFinite(a) || (typeof a === 'string' && a.length <= 200));
      if (!MAY.has(m.what) || !plain) return send(client, { is: 'done', n, error: 'A phone cannot do this' });
      if (own.busy >= MOST_AT_ONCE) return send(client, { is: 'done', n, error: 'Too many at once' });
      own.busy++;
      const { error } = await studio.do(m.what, ...args);
      own.busy--;
      if (inside.has(client)) send(client, { is: 'done', n, ...(error && { error: String(error).slice(0, 300) }) });
    } else if (m.do === 'show') {
      const before = own.shows;
      own.shows = SHOWS.filter((s) => Array.isArray(m.parts) && m.parts.includes(s));
      if (own.shows.includes('chat') && !before.includes('chat')) send(client, { is: 'chat', lines: chat });
      lookAtWants();
    } else if (m.do === 'layouts') setLayouts(m.layouts, client);
    else if (m.do === 'still') send(client, { is: 'still' }); // so the phone knows that the connection still works
  }
  function setLayouts(raw, from) {
    const next = cleanLayouts(raw);
    if (!next) return false;
    kept.layouts = next;
    save();
    for (const c of inside.keys()) if (c !== from) send(c, { is: 'layouts', layouts: next });
    tell();
    return true;
  }

  const onClient = (client, q) => {
    const from = String(q.socket.remoteAddress);
    if (open.size >= MOST_OPEN) return client.close(4000, 'full');
    open.add(client);
    const challenge = crypto.randomBytes(16).toString('hex');
    let asked = false;
    const late = setTimeout(() => { if (!asked) client.close(4001, 'late'); }, time.greeting);
    client.onClose = () => {
      clearTimeout(late);
      open.delete(client);
      if (question?.client === client) question.answer(false);
      inside.delete(client);
      lookAtWants();
      tell();
    };
    client.onMessage = (text) => {
      let m = null;
      try { m = JSON.parse(text); } catch { /* not for us */ }
      if (!m || typeof m !== 'object' || typeof text !== 'string') return client.close(4002, 'bad');
      const own = inside.get(client);
      if (own) return void hear(client, own, m);
      if (asked) return;
      asked = true; // one try for each connection
      if (locked(from)) return refuse(client, 'wait');
      if (m.do === 'pair' && typeof m.name === 'string') pair(client, m, challenge, from);
      else if (m.do === 'enter') enter(client, m, challenge, from);
      else client.close(4002, 'bad');
    };
    send(client, { is: 'hello', challenge });
  };

  server = await listen({
    port, hosts: ['0.0.0.0'], onClient, page: pageServer(folder, isOwn),
    welcome: (s) => isNear(s.remoteAddress, s.localAddress, nets()),
    allow: (q) => q.url === '/desk' && isOwn(q) && q.headers.origin === `http://${q.headers.host}`,
  });
  return {
    port: server.port,
    get hosts() { return nets().map((n) => n.address); },
    get question() { return question && { n: question.n, name: question.name, number: question.number }; },
    /** The ids of the phones that are connected now. */
    get here() { return [...new Set([...inside.values()].map((o) => o.id))]; },
    /** A new code. The one before does not work any more. */
    code() {
      offer = { secret: crypto.randomBytes(32), until: Date.now() + time.code };
      return { secret: offer.secret.toString('hex'), until: offer.until };
    },
    noCode() { offer = null; },
    answer(n, yes) { if (question?.n === n) question.answer(yes === true); },
    remove(id) {
      kept.phones = kept.phones.filter((p) => p.id !== id);
      save();
      for (const [c, own] of [...inside]) if (own.id === id) { inside.delete(c); refuse(c, 'unknown'); }
      lookAtWants();
      tell();
    },
    setLayouts: (raw) => setLayouts(raw, null),
    /** A small JPEG of what viewers see. A phone that is slow gets the next one. */
    picture(data) { for (const [c, own] of inside) if (own.shows.includes('picture') && c.socket.writableLength < FULL) c.send(data); },
    chat(lines) { chat = lines.slice(-LINES); all({ is: 'chat', lines: chat }, 'chat'); },
    close() {
      question?.answer(false);
      clearTimeout(waits);
      unwatch();
      server.close();
      inside.clear();
      lookAtWants();
    },
  };
}

/* ---------- In the app ---------- */

function setUpDesk({ getWin, studio, folder }) {
  const { app, ipcMain } = require('electron');
  const { createChat } = require('./deskChat.cjs');
  const file = () => path.join(app.getPath('userData'), 'desk.json');
  let kept = null;
  let desk = null;
  let why = '';
  let parts = [];
  let work = Promise.resolve();
  const turn = (fn) => { const now = work.catch(() => {}).then(fn); work = now; return now; };
  let writing = Promise.resolve();
  const save = () => { const text = JSON.stringify(kept); writing = writing.catch(() => {}).then(() => fs.promises.writeFile(file(), text, { mode: 0o600 })).catch(() => {}); };
  const shown = () => ({
    on: kept.on, running: !!desk, why, port: desk?.port ?? PORT, hosts: desk?.hosts ?? [], layouts: kept.layouts, question: desk?.question ?? null, wants: parts,
    phones: kept.phones.map(({ id, name, made }) => ({ id, name, made, here: !!desk?.here.includes(id) })), view: viewOf(studio.state),
  });
  const chat = createChat((lines) => desk?.chat(lines));
  // The links of a Chat part win over the chats of the Chat panel of the app.
  let panel = {};
  let reading = '';
  const readChats = () => {
    const tiles = kept ? [...kept.layouts?.p ?? [], ...kept.layouts?.l ?? []].filter((t) => t.kind === 'chat') : [];
    const own = (k) => tiles.map((t) => t.set?.[k]).find(Boolean);
    const next = { twitch: own('twitch') || panel.twitch, youtube: own('youtube') || panel.youtube, kick: own('kick') || panel.kick };
    const key = JSON.stringify(next);
    if (key !== reading) { reading = key; chat.read(next); }
  };
  const tell = () => { readChats(); const w = getWin(); if (kept && w && !w.isDestroyed()) w.webContents.send('desk', shown()); };
  const start = async () => {
    desk?.close();
    desk = null;
    why = '';
    if (kept.on) {
      for (let n = 0; n < 5 && !desk; n++) {
        try {
          desk = await createDesk({ studio, folder, kept, port: PORT + n, save, tell, wants: (now) => { parts = now; chat.on(now.includes('chat')); tell(); } });
        } catch (e) { if (e.code !== 'EADDRINUSE') { why = 'It could not be started'; break; } why = `The ports ${PORT} to ${PORT + 4} are in use by another program`; }
      }
      if (desk) why = desk.hosts.length ? '' : 'This computer is in no network. Connect it to your Wi-Fi first';
    }
    tell();
  };
  const load = () => turn(async () => {
    if (kept) return;
    let raw = {};
    try { raw = JSON.parse(await fs.promises.readFile(file(), 'utf8')) ?? {}; } catch { /* the first time */ }
    const phones = (Array.isArray(raw.phones) ? raw.phones : []).filter((p) => p && typeof p.id === 'string' && bytes(p.hash, 32)).map((p) => ({ id: p.id, name: nameOf(p.name), made: Number(p.made) || 0, hash: p.hash }));
    kept = { on: raw.on === true, phones, layouts: cleanLayouts(raw.layouts) };
    await start();
  });
  ipcMain.handle('desk-state', async () => { await load(); return shown(); });
  ipcMain.handle('desk-switch', async (_e, on) => { await load(); return turn(async () => { kept.on = on === true; save(); await start(); return shown(); }); });
  ipcMain.handle('desk-code', () => {
    const host = desk?.hosts[0];
    if (!host) return null;
    const { secret, until } = desk.code();
    // Behind the # it is not sent to any server, also not to this one.
    return { url: `http://${host}:${desk.port}/#${secret}`, until };
  });
  // Opens the desk in the browser of this computer, with a code. OneClick still asks before it can do anything.
  ipcMain.handle('desk-open', async () => {
    const host = desk?.hosts[0];
    if (!host) return false;
    await require('electron').shell.openExternal(`http://${host}:${desk.port}/#${desk.code().secret}`);
    return true;
  });
  ipcMain.on('desk-no-code', () => desk?.noCode());
  ipcMain.on('desk-answer', (_e, n, yes) => desk?.answer(n, yes));
  ipcMain.on('desk-remove', (_e, id) => { if (desk) desk.remove(id); else if (kept) { kept.phones = kept.phones.filter((p) => p.id !== id); save(); tell(); } });
  ipcMain.on('desk-layouts', (_e, layouts) => {
    if (desk) return void desk.setLayouts(layouts);
    const next = kept && cleanLayouts(layouts);
    if (next) { kept.layouts = next; save(); tell(); }
  });
  ipcMain.on('desk-picture', (_e, data) => { if (data?.byteLength > 0 && data.byteLength < 500000) desk?.picture(Buffer.from(data)); });
  ipcMain.on('desk-chats', (_e, chats) => { const c = chats && typeof chats === 'object' ? chats : {}; panel = { twitch: typeof c.twitch === 'string' ? c.twitch : undefined, youtube: typeof c.youtube === 'string' ? c.youtube : undefined, kick: typeof c.kick === 'string' ? c.kick : undefined }; reading = ''; readChats(); });
  // A new Wi-Fi or another computer gives another address. The settings show the new one by themselves.
  let seen = '';
  const look = setInterval(() => {
    if (!desk) return;
    const now = desk.hosts.join();
    if (now === seen) return;
    seen = now;
    why = now ? '' : 'This computer is in no network. Connect it to your Wi-Fi first';
    tell();
  }, 5000);
  void app.whenReady().then(load);
  return { close() { clearInterval(look); desk?.close(); chat.close(); } };
}
module.exports = { setUpDesk, createDesk, networks, isNear, viewOf, cleanLayouts, PORT };
