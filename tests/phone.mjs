// Plays the phone: the same steps as ComputerLink.kt of CreatorCam, to test the receiver without one.
import crypto from 'node:crypto';
import net from 'node:net';
import { createRequire } from 'node:module';
const { seal, unseal, keyFor, MAGIC } = createRequire(import.meta.url)('../electron/link.cjs');

export async function connect(url, badKey) {
  const q = new URL(url).searchParams;
  const key = badKey ?? Buffer.from(q.get('k'), 'base64url');
  const socket = net.connect(Number(q.get('p')), '127.0.0.1');
  let have = Buffer.alloc(0);
  let wake = () => {};
  let over = false;
  socket.on('data', (d) => { have = Buffer.concat([have, d]); wake(); });
  socket.on('error', () => {});
  socket.on('close', () => { over = true; wake(); });
  const read = async (n) => {
    while (have.length < n) { if (over) throw new Error('closed'); await new Promise((r) => { wake = r; }); }
    const out = have.subarray(0, n); have = have.subarray(n); return out;
  };
  const mine = crypto.randomBytes(16);
  socket.write(Buffer.concat([MAGIC, mine]));
  const theirs = await read(16);
  const [out, into] = [keyFor(key, 'phone', mine, theirs), keyFor(key, 'computer', mine, theirs)];
  let [sent, got] = [0, 0];
  const listen = async () => { const n = (await read(4)).readUInt32BE(0); return JSON.parse(unseal(into, got++, await read(n)).toString()); };
  return {
    socket, listen,
    ask: async (q2) => { socket.write(seal(out, sent++, Buffer.concat([Buffer.from([0]), Buffer.from(JSON.stringify(q2))]))); return listen(); },
    piece: (n, at, bytes) => { const h = Buffer.alloc(13); h[0] = 1; h.writeUInt32BE(n, 1); h.writeBigUInt64BE(BigInt(at), 5); return new Promise((r) => socket.write(seal(out, sent++, Buffer.concat([h, bytes])), r)); },
  };
}

/** Sends files as the app does. `parts`: [name, bytes]. */
export async function send(url, id, title, parts, step = 1 << 20) {
  const phone = await connect(url);
  await phone.ask({ do: 'hello', name: 'Test phone' });
  const all = [Buffer.from(JSON.stringify(parts.map(([name]) => name))), ...parts.map(([, b]) => Buffer.from(b))];
  const { have } = await phone.ask({ do: 'begin', id, title, files: all.map((b) => ({ size: b.length })) });
  for (const [n, b] of all.entries()) for (let at = have[n]; at < b.length; at += step) await phone.piece(n, at, b.subarray(at, at + step));
  const done = await phone.ask({ do: 'end' });
  phone.socket.end();
  return { have, done };
}

/** A Studio project as CreatorCam packs it: a cut video, a photo behind a black cut, a look, a text and a sound. `read` gives a test file. */
export function trip(read) {
  const none = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };
  const clip = { kind: 'video', source: 6, speed: 1, volume: 1, fill: true, look: 'Original', lookAmount: 1, adjust: none, transition: null };
  const project = {
    id: 'trip', name: 'Trip from the phone', ratio: '16:9', layers: [],
    clips: [
      { ...clip, id: '1', uri: 'v', start: 1, end: 3 },
      { ...clip, id: '2', uri: 'v', start: 3.5, end: 5.5, look: 'Only red' },
      { ...clip, id: '3', uri: 'p', kind: 'photo', start: 0, end: 3, transition: { kind: 'black', seconds: 1 } },
    ],
    texts: [{ id: 't', text: 'Hello', at: 0, length: 2, x: 0.5, y: 0.8, scale: 1, turn: 0, font: 'sans-serif', color: '#ffffff', back: '#000000', align: 'center' }],
    audio: [{ id: 's', uri: 'v', kind: 'video', title: 'Tone', source: 6, at: 1, start: 0, end: 4, volume: 0.5, fadeIn: 0, fadeOut: 1 }],
  };
  const head = {
    format: 1, app: 'creatorcam', project, adjusts: {},
    files: [{ uri: 'v', name: 'scenes.mp4', kind: 'video', seconds: 6, width: 640, height: 360 }, { uri: 'p', name: 'photo.jpg', kind: 'photo', seconds: 0, width: 800, height: 600 }],
    looks: { Original: { name: 'Original', matrix: null }, 'Only red': { name: 'Only red', matrix: [0, 0, 0, 0, 200, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0] } },
  };
  return [['creatorcam.json', Buffer.from(JSON.stringify(head))], ['media/0', read('scenes.mp4')], ['media/1', read('photo.png')]];
}

/** The box with the motion of the phone, with the same bytes as TurnTrail.kt writes. `t` is a Trail of src/model/turns.ts. */
export function trailBox(t) {
  const v = new DataView(new ArrayBuffer(24 + 24 + t.turns.length * 24));
  v.setUint32(0, v.byteLength); v.setUint32(4, 0x75756964);
  [...'OneClickTurns001'].forEach((c, i) => v.setUint8(8 + i, c.charCodeAt(0)));
  [1, t.held, t.flip ? 1 : 0].forEach((n, i) => v.setUint32(24 + i * 4, n));
  v.setFloat32(36, t.wide); v.setFloat32(40, t.tall); v.setUint32(44, t.turns.length);
  t.turns.forEach((x, i) => [x.fresh ? -x.at : x.at, x.front ? -x.focal : x.focal, ...x.turn].forEach((n, k) => v.setFloat32(48 + i * 24 + k * 4, n)));
  return Buffer.from(v.buffer);
}
