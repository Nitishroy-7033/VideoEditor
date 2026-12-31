// A small server for WebSockets, only as much as the remote control needs: texts and bytes, no compression.
const crypto = require('node:crypto');
const http = require('node:http');

const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MOST = 1e6; // bytes in one message
const SILENT = 30000; // ms between two pings

class Client {
  constructor(socket, protocol) {
    this.socket = socket;
    this.protocol = protocol;
    this.left = Buffer.alloc(0);
    this.parts = [];
    this.open = true;
    this.heard = true;
    this.onMessage = () => {};
    this.onClose = () => {};
    socket.setNoDelay(true);
    socket.on('data', (d) => this.read(d));
    socket.on('error', () => socket.destroy());
    socket.on('close', () => { clearInterval(this.timer); if (this.open) { this.open = false; } this.onClose(); });
    this.timer = setInterval(() => { if (!this.heard) return socket.destroy(); this.heard = false; this.frame(9, Buffer.alloc(0)); }, SILENT);
  }
  frame(kind, body) {
    if (this.socket.destroyed) return;
    const n = body.length;
    const head = n < 126 ? Buffer.from([0x80 | kind, n]) : n < 65536 ? Buffer.from([0x80 | kind, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | kind, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
    this.socket.write(Buffer.concat([head, body]));
  }
  /** A text, or bytes. */
  send(data) { if (this.open) this.frame(typeof data === 'string' ? 1 : 2, Buffer.from(data)); }
  close(code = 1000, why = '') {
    if (!this.open) return;
    this.open = false;
    const body = Buffer.alloc(2 + Buffer.byteLength(why));
    body.writeUInt16BE(code);
    body.write(why, 2);
    this.frame(8, body);
    setTimeout(() => this.socket.destroy(), 500).unref();
    this.socket.end();
  }
  read(data) {
    this.heard = true;
    this.left = this.left.length ? Buffer.concat([this.left, data]) : data;
    while (this.open) {
      const b = this.left;
      if (b.length < 2) return;
      let [n, at] = [b[1] & 127, 2];
      if (n === 126) { if (b.length < 4) return; n = b.readUInt16BE(2); at = 4; } else if (n === 127) { if (b.length < 10) return; n = Number(b.readBigUInt64BE(2)); at = 10; }
      if (!(b[1] & 128)) return this.close(1002, 'Not masked');
      if (n > MOST) return this.close(1009, 'Too large');
      if (b.length < at + 4 + n) return;
      const mask = b.subarray(at, at + 4);
      const body = Buffer.from(b.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
      this.left = b.subarray(at + 4 + n);
      this.take(b[0] & 15, !!(b[0] & 128), body);
    }
  }
  take(kind, last, body) {
    if (kind === 8) { const code = body.length >= 2 ? body.readUInt16BE(0) : 1000; return this.close(code < 1000 || code === 1005 || code === 1006 ? 1000 : code); }
    if (kind === 9) return this.frame(10, body);
    if (kind === 10) return;
    if (kind === 1 || kind === 2) { this.parts = [body]; this.text = kind === 1; } else if (kind === 0 && this.parts.length) this.parts.push(body); else return this.close(1002, 'Not expected');
    if (this.parts.reduce((n, p) => n + p.length, 0) > MOST) return this.close(1009, 'Too large');
    if (!last) return;
    const all = Buffer.concat(this.parts);
    this.parts = [];
    this.onMessage(this.text ? all.toString('utf8') : all);
  }
}

const only = (_q, answer) => { answer.writeHead(426, { 'content-type': 'text/plain' }); answer.end('This is the remote control of OneClick. It speaks WebSocket.'); };

/**
 * `protocols`: what this server speaks. `onClient` gets each new one. Resolves when it listens, and fails when the port is taken.
 * `welcome(socket)`: false closes a connection before anything is read from it. `allow(request)`: false refuses a WebSocket. `page`: answers normal requests.
 */
async function listen({ port, hosts, protocols = [], onClient, welcome = () => true, allow = () => true, page = only }) {
  const clients = new Set();
  const servers = [];
  for (const host of hosts) {
    const server = http.createServer(page);
    server.on('connection', (socket) => { if (!welcome(socket)) socket.destroy(); });
    server.on('upgrade', (q, socket) => {
      const key = q.headers['sec-websocket-key'];
      if (String(q.headers.upgrade).toLowerCase() !== 'websocket' || !key || q.headers['sec-websocket-version'] !== '13') { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
      if (!allow(q)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      const asked = String(q.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const protocol = asked.find((p) => protocols.includes(p));
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(key + MAGIC).digest('base64')}\r\n${protocol ? `Sec-WebSocket-Protocol: ${protocol}\r\n` : ''}\r\n`);
      const client = new Client(socket, protocol ?? null);
      clients.add(client);
      socket.once('close', () => clients.delete(client));
      onClient(client, q);
    });
    try {
      await new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, () => { server.off('error', fail); done(); }); });
      server.on('error', () => {});
      servers.push(server);
      port = server.address().port; // the same one for the next host, when it was chosen by the computer
    } catch (e) {
      if (host === '::1') continue; // a computer without IPv6
      for (const s of servers) s.close();
      throw e;
    }
  }
  return { port, clients, close() { for (const c of clients) c.close(1001, 'OneClick stops this connection'); for (const s of servers) { s.close(); s.closeIdleConnections(); } } };
}
module.exports = { listen };
