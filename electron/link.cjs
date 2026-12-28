// Receives projects from CreatorCam over Wi-Fi. No Electron in here, so it can be tested with plain Node. See docs/phone-link-plan.md.
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const MAGIC = Buffer.from('OCL1');
const SALT = 16;
const TAG = 16;
const LARGEST = 32 * 1024 * 1024; // of one frame
const MOST_FILES = 1000;
const QUIET = 60000; // a phone that says nothing for this long is gone
const GREETING = 10000; // a stranger that never proves it has the key is gone sooner
const MOST_PHONES = 8;

/** Virtual network cards of other programs come last: the phone cannot reach them. */
function addresses(all = os.networkInterfaces()) {
  const odd = /vethernet|virtual|vmware|wsl|docker|hyper-v|loopback|tailscale|zerotier|vpn|tap|tun/i;
  return Object.entries(all)
    .flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => ({ address: a.address, odd: odd.test(name) })))
    .sort((a, b) => Number(a.odd) - Number(b.odd))
    .map((a) => a.address)
    .slice(0, 6);
}

const keyFor = (key, who, a, b) => crypto.createHmac('sha256', key).update(who).update(a).update(b).digest();
const nonce = (n) => { const b = Buffer.alloc(12); b.writeBigUInt64BE(BigInt(n), 4); return b; };

function seal(key, n, data) {
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce(n));
  const body = Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

function unseal(key, n, body) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, nonce(n));
  d.setAuthTag(body.subarray(body.length - TAG));
  return Buffer.concat([d.update(body.subarray(0, body.length - TAG)), d.final()]);
}

/** Gives exactly as many bytes of a socket as asked for. Null when it ended before. */
function reader(socket) {
  let parts = [];
  let have = 0;
  let wake = null;
  let over = false;
  const woken = () => { const w = wake; wake = null; w?.(); };
  socket.on('data', (d) => { parts.push(d); have += d.length; if (have > 4 * 1024 * 1024) socket.pause(); woken(); });
  for (const e of ['end', 'close', 'error']) socket.on(e, () => { over = true; woken(); });
  return async (n) => {
    while (have < n) {
      if (over) return null;
      socket.resume();
      await new Promise((r) => { wake = r; });
    }
    const all = parts.length === 1 ? parts[0] : Buffer.concat(parts);
    parts = all.length > n ? [all.subarray(n)] : [];
    have -= n;
    return all.subarray(0, n);
  };
}

/**
 * `folder`: where files wait until the page has taken them. `tell`: gets what happens. `ask`: gets a question for the page and gives its answer.
 */
function createLink({ folder, key, name = os.hostname(), tell = () => {}, ask = async () => null }) {
  let server = null;
  const sockets = new Set();
  /** Transfers that a phone is writing now. Two at once would mix their files. */
  const busy = new Set();
  const safe = (id) => { if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw new Error('Bad transfer'); return path.join(folder, id); };
  const headOf = async (id) => JSON.parse(await fs.promises.readFile(path.join(safe(id), 'head.json'), 'utf8'));
  const sizeOf = async (file) => (await fs.promises.stat(file).catch(() => null))?.size ?? 0;

  async function serve(socket) {
    const read = reader(socket);
    const hello = await read(MAGIC.length + SALT);
    if (!hello || !hello.subarray(0, MAGIC.length).equals(MAGIC)) return;
    const theirs = hello.subarray(MAGIC.length);
    const mine = crypto.randomBytes(SALT);
    socket.write(mine);
    const inKey = keyFor(key, 'phone', theirs, mine);
    const outKey = keyFor(key, 'computer', theirs, mine);
    let inCount = 0;
    let outCount = 0;
    const say = (value) => socket.write(seal(outKey, outCount++, Buffer.from(JSON.stringify(value))));

    let now = null; // the transfer of this phone
    const leave = async () => {
      if (!now) return;
      const { id, handles } = now;
      now = null;
      for (const h of handles.values()) await h.close().catch(() => {});
      busy.delete(id);
    };

    const begin = async ({ id, title, files }) => {
      await leave();
      const place = safe(id);
      if (!Array.isArray(files) || !files.length || files.length > MOST_FILES || files.some((f) => !Number.isSafeInteger(f?.size) || f.size < 0)) throw new Error('Bad list of files');
      if (busy.has(id)) throw new Error('This project is already being sent');
      busy.add(id);
      now = { id, files, handles: new Map(), title: String(title ?? '').slice(0, 100) || 'Project', done: 0, told: 0 };
      await fs.promises.mkdir(place, { recursive: true });
      const old = await headOf(id).catch(() => null);
      // The same id with other files is not the same transfer.
      const same = old && JSON.stringify(old.files) === JSON.stringify(files.map((f) => f.size));
      if (!same) for (const f of await fs.promises.readdir(place)) await fs.promises.rm(path.join(place, f), { force: true });
      const have = await Promise.all(files.map((_, n) => sizeOf(path.join(place, String(n)))));
      const total = files.reduce((s, f) => s + f.size, 0);
      now.total = total;
      now.done = have.reduce((s, n) => s + n, 0);
      const disk = await fs.promises.statfs(place).catch(() => null);
      if (disk && disk.bavail * disk.bsize < total - now.done + 200e6) throw new Error('The computer has not enough free space');
      await fs.promises.writeFile(path.join(place, 'head.json'), JSON.stringify({ title: now.title, files: files.map((f) => f.size), ready: false }));
      tell({ kind: 'begin', id, title: now.title, total, done: now.done });
      say({ ok: true, have });
    };

    const piece = async (data) => {
      if (!now || data.length < 12) throw new Error('No transfer');
      const n = data.readUInt32BE(0);
      const at = Number(data.readBigUInt64BE(4));
      const bytes = data.subarray(12);
      const file = now.files[n];
      if (!file || at + bytes.length > file.size) throw new Error('Bad place in a file');
      let handle = now.handles.get(n);
      if (!handle) {
        for (const h of now.handles.values()) await h.close();
        now.handles.clear();
        handle = await fs.promises.open(path.join(safe(now.id), String(n)), 'a');
        handle.at = (await handle.stat()).size;
        now.handles.set(n, handle);
      }
      // Files grow from the front, so their size always says how much is there.
      if (at !== handle.at) throw new Error('A piece is missing');
      for (let w = 0; w < bytes.length;) w += (await handle.write(bytes, w)).bytesWritten;
      handle.at += bytes.length;
      now.done += bytes.length;
      if (Date.now() - now.told > 200) { now.told = Date.now(); tell({ kind: 'progress', id: now.id, title: now.title, total: now.total, done: now.done }); }
    };

    const end = async () => {
      if (!now) throw new Error('No transfer');
      const { id, title, files } = now;
      for (const [n, f] of files.entries()) {
        const file = path.join(safe(id), String(n));
        if (!f.size) await (await fs.promises.open(file, 'a')).close();
        if ((await sizeOf(file)) !== f.size) throw new Error('Some files are not complete. Send it again');
      }
      await leave();
      await fs.promises.writeFile(path.join(safe(id), 'head.json'), JSON.stringify({ title, files: files.map((f) => f.size), ready: true }));
      tell({ kind: 'ready', id, title });
      say({ ok: true });
    };

    try {
      for (;;) {
        const head = await read(4);
        if (!head) break;
        const length = head.readUInt32BE(0);
        if (length < TAG + 1 || length > LARGEST) break;
        const body = await read(length);
        if (!body) break;
        let data;
        try { data = unseal(inKey, inCount++, body); } catch { break; } // another key: say nothing
        if (inCount === 1) { socket.known = true; socket.setTimeout(QUIET); }
        try {
          if (data[0] === 1) { await piece(data.subarray(1)); continue; }
          const q = JSON.parse(data.subarray(1).toString('utf8'));
          if (q.do === 'hello') { tell({ kind: 'phone', name: String(q.name ?? 'Phone').slice(0, 60) }); say({ ok: true, name, version: 1 }); }
          else if (q.do === 'begin') await begin(q);
          else if (q.do === 'end') await end();
          else if (q.do === 'ask') say({ ok: true, answer: await ask(String(q.what)) });
          else say({ ok: false, error: 'OneClick has to be updated for this' });
        } catch (e) {
          say({ ok: false, error: e.code === 'ENOSPC' ? 'The computer is out of space' : e.message });
          break;
        }
      }
    } finally {
      const cut = now;
      await leave();
      if (cut) tell({ kind: 'cut', id: cut.id, title: cut.title });
    }
  }

  return {
    async open(port = 0) {
      if (server) return server.address().port;
      await fs.promises.mkdir(folder, { recursive: true });
      const made = net.createServer((socket) => {
        if (sockets.size >= MOST_PHONES) return socket.destroy();
        sockets.add(socket);
        const greeting = setTimeout(() => { if (!socket.known) socket.destroy(); }, GREETING);
        socket.setTimeout(GREETING, () => socket.destroy());
        socket.on('error', () => {});
        socket.on('close', () => { clearTimeout(greeting); sockets.delete(socket); });
        serve(socket).catch(() => {}).finally(() => socket.end());
      });
      const listen = (p) => new Promise((resolve, reject) => { made.once('error', reject); made.listen(p, () => { made.off('error', reject); resolve(); }); });
      await listen(port).catch((e) => { if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e; return listen(0); });
      server = made;
      return server.address().port;
    },
    async close() {
      const s = server;
      server = null;
      for (const socket of sockets) socket.destroy();
      if (s) await new Promise((r) => s.close(r));
    },
    /** Transfers that are complete and not taken yet, for example because the app was closed. */
    async waiting() {
      const ids = await fs.promises.readdir(folder).catch(() => []);
      const all = await Promise.all(ids.map(async (id) => { const h = await headOf(id).catch(() => null); return h?.ready ? { id, title: h.title } : null; }));
      return all.filter(Boolean);
    },
    sizes: async (id) => (await headOf(id)).files,
    async read(id, n, at, length) {
      if (!Number.isInteger(n) || n < 0 || !(at >= 0) || !(length > 0) || length > LARGEST) throw new Error('Bad place in a file');
      const handle = await fs.promises.open(path.join(safe(id), String(n)), 'r');
      try {
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, at);
        return buffer.subarray(0, bytesRead);
      } finally { await handle.close(); }
    },
    async forget(id) { if (!busy.has(id)) await fs.promises.rm(safe(id), { recursive: true, force: true }); },
  };
}

const linkText = ({ key, port, hosts, name }) => `creatorcamera://oneclick?h=${hosts.join(',')}&p=${port}&k=${key.toString('base64url')}&n=${encodeURIComponent(name)}`;

module.exports = { createLink, addresses, linkText, seal, unseal, keyFor, MAGIC };
