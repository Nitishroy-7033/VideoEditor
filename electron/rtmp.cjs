// Sends one live stream to one server over RTMP or RTMPS. Picture and sound come in encoded, as H.264 and AAC.
// It knows nothing of the app. An error never has the address or the key in its text.
const net = require('node:net');
const tls = require('node:tls');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const CHUNK = 4096; // bytes of one piece on the way out
const LARGEST = 1024 * 1024; // of a message of the server. They are all small
const PATIENCE = 15000; // ms for connecting until the server says that it takes the stream
const HAND = 1536;
const TYPE = { size: 1, ack: 3, control: 4, window: 5, band: 6, audio: 8, video: 9, data: 18, command: 20 };

/* ---------- AMF0, the way in which commands are written ---------- */

const text = (s) => { const b = Buffer.from(s); const head = Buffer.alloc(2); head.writeUInt16BE(b.length); return Buffer.concat([head, b]); };
function amf(value) {
  if (value === null || value === undefined) return Buffer.from([5]);
  if (typeof value === 'number') { const b = Buffer.alloc(9); b.writeDoubleBE(value, 1); return b; }
  if (typeof value === 'boolean') return Buffer.from([1, value ? 1 : 0]);
  if (typeof value === 'string') return Buffer.concat([Buffer.from([2]), text(value)]);
  return Buffer.concat([Buffer.from([3]), ...Object.entries(value).flatMap(([k, v]) => [text(k), amf(v)]), Buffer.from([0, 0, 9])]);
}
/** Reads all values. Throws when something is cut off. */
function readAmf(data) {
  let at = 0;
  const string = () => { const n = data.readUInt16BE(at); if (at + 2 + n > data.length) throw new RangeError('Cut off'); const s = data.toString('utf8', at + 2, at + 2 + n); at += 2 + n; return s; };
  const pairs = () => { const all = {}; for (;;) { const k = string(); if (data.readUInt8(at) === 9) { at++; return all; } all[k] = one(1); } };
  const one = (deep = 0) => {
    if (deep > 16) throw new RangeError('Too deep');
    const kind = data.readUInt8(at++);
    if (kind === 0) { at += 8; return data.readDoubleBE(at - 8); }
    if (kind === 1) return data.readUInt8(at++) !== 0;
    if (kind === 2) return string();
    if (kind === 3) return pairs();
    if (kind === 8) { at += 4; return pairs(); }
    if (kind === 10) { const n = data.readUInt32BE(at); at += 4; const all = []; for (let i = 0; i < n; i++) all.push(one(deep + 1)); return all; }
    if (kind === 5 || kind === 6) return null;
    throw new RangeError('Unknown value');
  };
  const all = [];
  while (at < data.length) all.push(one());
  return all;
}

/* ---------- Messages, cut into pieces ---------- */

function pieces(channel, type, stream, time, body) {
  const long = time >= 0xffffff; // after 4.6 hours the time needs more room, and that in every piece
  const more = Buffer.alloc(long ? 4 : 0);
  if (long) more.writeUInt32BE(time >>> 0);
  const head = Buffer.alloc(12);
  head[0] = channel;
  head.writeUIntBE(long ? 0xffffff : time, 1, 3);
  head.writeUIntBE(body.length, 4, 3);
  head[7] = type;
  head.writeUInt32LE(stream, 8);
  const out = [head, more, body.subarray(0, CHUNK)];
  for (let at = CHUNK; at < body.length; at += CHUNK) out.push(Buffer.from([0xc0 | channel]), more, body.subarray(at, at + CHUNK));
  return Buffer.concat(out);
}
/** Puts the pieces that come in together again. `give` gets whole messages. */
function reader(give) {
  let rest = Buffer.alloc(0);
  let size = 128;
  const channels = new Map();
  return (data) => {
    rest = rest.length ? Buffer.concat([rest, data]) : data;
    for (;;) {
      if (rest.length < 1) return;
      const form = rest[0] >> 6;
      let id = rest[0] & 63;
      let at = 1;
      if (id < 2) { const n = id + 1; if (rest.length < 1 + n) return; id = 64 + rest[1] + (n === 2 ? rest[2] * 256 : 0); at += n; }
      const need = [11, 7, 3, 0][form];
      if (rest.length < at + need) return;
      const old = channels.get(id);
      if (form && !old) throw new Error('Bad answer');
      const c = { ...(old ?? { parts: [], got: 0, long: false }) };
      if (form < 3) c.long = rest.readUIntBE(at, 3) === 0xffffff;
      if (form < 2) { c.length = rest.readUIntBE(at + 3, 3); c.type = rest[at + 6]; }
      at += need;
      if (c.long) { if (rest.length < at + 4) return; at += 4; }
      if (c.length > LARGEST) throw new Error('Bad answer');
      const n = Math.min(size, c.length - c.got);
      if (rest.length < at + n) return;
      c.parts = [...c.parts, rest.subarray(at, at + n)];
      c.got += n;
      rest = rest.subarray(at + n);
      if (c.got < c.length) { channels.set(id, c); continue; }
      const body = Buffer.concat(c.parts);
      channels.set(id, { ...c, parts: [], got: 0 });
      if (c.type === TYPE.size && body.length >= 4) size = Math.max(1, body.readUInt32BE(0) & 0x7fffffff);
      give(c.type, body);
    }
  };
}

/** The parts of an address. Null: it is none of this kind. */
function readServer(address) {
  let url;
  try { url = new URL(String(address).trim()); } catch { return null; }
  if (!['rtmp:', 'rtmps:'].includes(url.protocol) || !url.hostname || url.username) return null;
  const app = (url.pathname + url.search).replace(/^\/+|\/+$/g, '');
  if (!app) return null;
  const safe = url.protocol === 'rtmps:';
  return { safe, host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port) || (safe ? 443 : 1935), app, url: `${url.protocol}//${url.host}/${app}` };
}

class Refused extends Error {}

/** One connection. Events: `live` when the server takes the stream, `gone` with the reason, once. */
class Sender extends EventEmitter {
  constructor(server, key, facts) {
    super();
    this.server = server;
    this.key = key;
    this.facts = facts;
    this.live = false;
    this.over = false;
    this.sent = 0;
    this.zero = null;
    this.waits = true; // for the next whole picture
    this.early = []; // sound that came before the first picture, because sound is encoded faster
    this.stream = 1;
  }

  open() {
    const { safe, host, port } = this.server;
    const ready = () => this.greet();
    this.socket = safe ? tls.connect({ host, port, ...(net.isIP(host) ? {} : { servername: host }) }, ready) : net.connect({ host, port }, ready);
    this.socket.setNoDelay(true);
    this.late = setTimeout(() => this.end('slow'), PATIENCE);
    this.socket.on('error', (e) => this.end(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ECONNREFUSED', 'EHOSTUNREACH'].includes(e.code) ? 'server' : /CERT|TLS|SSL/.test(String(e.code)) ? 'unsafe' : 'lost'));
    this.socket.on('close', () => this.end(this.live ? 'lost' : 'refused'));
    let hello = Buffer.alloc(0);
    let shaken = false;
    let got = 0;
    let told = 0;
    const read = reader((type, body) => this.hear(type, body));
    this.window = 2500000;
    this.socket.on('data', (data) => {
      try {
        got += data.length;
        if (!shaken) {
          hello = Buffer.concat([hello, data]);
          if (hello.length < 1 + HAND * 2) return;
          if (hello[0] !== 3) throw new Error('Bad answer');
          shaken = true;
          this.write(hello.subarray(1, 1 + HAND)); // the server gets its own greeting back
          this.connect();
          data = hello.subarray(1 + HAND * 2);
          hello = null;
        }
        if (data.length) read(data);
        if (got - told > this.window / 2) { told = got; const b = Buffer.alloc(4); b.writeUInt32BE(got >>> 0); this.message(2, TYPE.ack, 0, 0, b); }
      } catch (e) { this.end(e instanceof Refused ? 'refused' : 'odd'); }
    });
  }

  write(data) { if (!this.over && this.socket.writable) { this.socket.write(data); this.sent += data.length; } }
  message(channel, type, stream, time, body) { this.write(pieces(channel, type, stream, time, body)); }
  command(stream, ...values) { this.message(3, TYPE.command, stream, 0, Buffer.concat(values.map(amf))); }

  greet() { const hello = crypto.randomBytes(1 + HAND); hello[0] = 3; hello.fill(0, 1, 9); this.write(hello); }
  connect() {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(CHUNK);
    this.message(2, TYPE.size, 0, 0, size);
    this.command(0, 'connect', 1, { app: this.server.app, type: 'nonprivate', flashVer: 'FMLE/3.0 (compatible; OneClick)', tcUrl: this.server.url });
  }

  hear(type, body) {
    if (type === TYPE.window && body.length >= 4) this.window = Math.max(1000, body.readUInt32BE(0));
    if (type === TYPE.control && body.length >= 6 && body.readUInt16BE(0) === 6) { // are you there?
      const answer = Buffer.from(body.subarray(0, 6));
      answer.writeUInt16BE(7, 0);
      this.message(2, TYPE.control, 0, 0, answer);
    }
    if (type !== TYPE.command) return;
    const [name, id, ...rest] = readAmf(body);
    const info = rest[1];
    if (name === '_error' && (id === 1 || id === 4)) throw new Refused();
    if (name === '_result' && id === 1) {
      this.command(0, 'releaseStream', 2, null, this.key);
      this.command(0, 'FCPublish', 3, null, this.key);
      this.command(0, 'createStream', 4, null);
    } else if (name === '_result' && id === 4) {
      this.stream = typeof info === 'number' ? info : 1;
      this.command(this.stream, 'publish', 5, null, this.key, 'live');
    } else if (name === 'onStatus' && info) {
      if (info.code === 'NetStream.Publish.Start') this.begin();
      else if (info.level === 'error') throw new Refused();
    } else if (name === 'close') throw new Refused();
  }

  begin() {
    if (this.live) return;
    clearTimeout(this.late);
    const { width, height, fps, bits, sound } = this.facts;
    this.live = true;
    this.message(4, TYPE.data, this.stream, 0, Buffer.concat([amf('@setDataFrame'), amf('onMetaData'), amf({ width, height, framerate: fps, videocodecid: 7, videodatarate: bits / 1000, audiocodecid: 10, audiodatarate: sound / 1000, audiosamplerate: 48000, audiosamplesize: 16, stereo: true, encoder: 'OneClick' })]));
    this.emit('live');
  }

  /** Bytes that still wait here, because the internet is slower than the stream. */
  get waiting() { return this.socket?.writableLength ?? 0; }

  /** `time` in milliseconds. `heads`: how the decoder has to be set up. `full`: too much waits already. */
  picture(data, time, whole, heads, full) {
    if (!this.live || this.over) return;
    if (full) this.waits = true;
    if (this.waits && (!whole || full || !heads.video)) return;
    if (this.zero === null) {
      this.zero = time;
      if (heads.audio) this.sound(null, time, heads);
    }
    this.waits = false;
    const t = Math.max(0, Math.round(time - this.zero));
    if (heads.video !== this.shown) { this.shown = heads.video; this.message(6, TYPE.video, this.stream, t, Buffer.concat([Buffer.from([0x17, 0, 0, 0, 0]), heads.video])); }
    this.message(6, TYPE.video, this.stream, t, Buffer.concat([Buffer.from([whole ? 0x17 : 0x27, 1, 0, 0, 0]), data]));
    for (const e of this.early.splice(0)) this.sound(e.data, e.time, heads);
  }
  sound(data, time, heads) {
    if (!this.live || this.over || !heads.audio) return;
    if (this.zero === null) {
      this.early = this.early.filter((e) => e.time > time - 3000);
      this.early.push({ data, time });
      return;
    }
    if (time < this.zero) return;
    const t = Math.round(time - this.zero);
    if (heads.audio !== this.heard) { this.heard = heads.audio; this.message(4, TYPE.audio, this.stream, t, Buffer.concat([Buffer.from([0xaf, 0]), heads.audio])); }
    if (data) this.message(4, TYPE.audio, this.stream, t, Buffer.concat([Buffer.from([0xaf, 1]), data]));
  }

  /** Says goodbye, and gives the last pieces a moment. */
  close() {
    if (this.over) return Promise.resolve();
    clearTimeout(this.late);
    if (this.live) { this.command(0, 'FCUnpublish', 6, null, this.key); this.command(0, 'deleteStream', 7, null, this.stream); }
    this.over = true;
    return new Promise((done) => {
      const late = setTimeout(() => { this.socket.destroy(); done(); }, 2000);
      this.socket.end(() => { clearTimeout(late); this.socket.destroy(); done(); });
    });
  }
  end(why) {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.late);
    this.socket.destroy();
    this.emit('gone', why);
  }
}

module.exports = { Sender, readServer, amf, readAmf, pieces, reader };
