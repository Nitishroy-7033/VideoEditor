// How a phone proves that it is allowed, without sending its key. The other side is in electron/desk.cjs.
// The page of the phone comes over http, where the browser has no `crypto.subtle`. So SHA-256 is written out here. The tests compare it with the one of Node.

const roots = (power: number, count: number) => {
  const found: number[] = [];
  for (let n = 2; found.length < count; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) { const r = n ** power; found.push(((r - Math.floor(r)) * 2 ** 32) | 0); }
  }
  return found;
};
const K = roots(1 / 3, 64);
const START = roots(1 / 2, 8);
const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n));

export function sha256(data: Uint8Array): Uint8Array {
  const size = Math.ceil((data.length + 9) / 64) * 64;
  const all = new Uint8Array(size);
  all.set(data);
  all[data.length] = 0x80;
  const view = new DataView(all.buffer);
  view.setUint32(size - 8, Math.floor((data.length * 8) / 2 ** 32));
  view.setUint32(size - 4, (data.length * 8) >>> 0);
  const h = [...START];
  const w = new Int32Array(64);
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = view.getInt32(at + i * 4); continue; }
      const [a, b] = [w[i - 15], w[i - 2]];
      w[i] = w[i - 16] + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + w[i - 7] + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const one = (k + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [k, g, f, e, d, c, b, a] = [g, f, e, (d + one) | 0, c, b, a, (one + two) | 0];
    }
    [a, b, c, d, e, f, g, k].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
  }
  const out = new DataView(new ArrayBuffer(32));
  h.forEach((v, i) => out.setInt32(i * 4, v));
  return new Uint8Array(out.buffer);
}

const joined = (a: Uint8Array, b: Uint8Array) => { const all = new Uint8Array(a.length + b.length); all.set(a); all.set(b, a.length); return all; };
export function hmac(key: Uint8Array, text: string): Uint8Array {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? sha256(key) : key);
  return sha256(joined(block.map((x) => x ^ 0x5c), sha256(joined(block.map((x) => x ^ 0x36), new TextEncoder().encode(text)))));
}

export const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export const fromHex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));

/** The first time. `secret` comes from the QR code. The key is made on both sides, so it never travels. */
export function pairing(secret: Uint8Array, challenge: string, nonce: string, name: string) {
  const both = `${challenge}|${nonce}`;
  const n = hmac(secret, `number|${both}`);
  return {
    proof: toHex(hmac(secret, `pair|${both}|${name}`)), key: toHex(hmac(secret, `key|${both}`)),
    /** Both screens show it, so the owner sees that it is this phone. */
    number: String(new DataView(n.buffer).getUint32(0) % 10000).padStart(4, '0'),
  };
}
/** Every other time: the key, covered with something that only this challenge gives. The computer takes the cover off with the hash it has kept. */
export function entering(key: string, challenge: string, id: string): string {
  const own = fromHex(key);
  const cover = hmac(sha256(own), `enter|${challenge}|${id}`);
  return toHex(own.map((x, i) => x ^ cover[i]));
}
