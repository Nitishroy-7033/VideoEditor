// MessagePack for the remote control: some tools of OBS send this in place of JSON. Only what JSON has too, and bytes.
function pack(value) {
  const out = [];
  const head = (n, small, sizes) => { // `small`: [first byte, most], `sizes`: the bytes for 8, 16 and 32 bits
    if (small && n <= small[1]) out.push(Buffer.from([small[0] | n]));
    else if (sizes[0] && n < 256) out.push(Buffer.from([sizes[0], n]));
    else if (n < 65536) out.push(Buffer.from([sizes[1], n >> 8, n & 255]));
    else { const b = Buffer.alloc(5); b[0] = sizes[2]; b.writeUInt32BE(n, 1); out.push(b); }
  };
  const put = (v) => {
    if (v === null || v === undefined) out.push(Buffer.from([0xc0]));
    else if (typeof v === 'boolean') out.push(Buffer.from([v ? 0xc3 : 0xc2]));
    else if (typeof v === 'number') {
      if (Number.isInteger(v) && v >= 0 && v < 128) out.push(Buffer.from([v]));
      else if (Number.isInteger(v) && v < 0 && v >= -32) out.push(Buffer.from([v & 255]));
      else if (Number.isInteger(v) && v >= 0 && v <= 0xffffffff) { const b = Buffer.alloc(5); b[0] = 0xce; b.writeUInt32BE(v, 1); out.push(b); }
      else if (Number.isInteger(v) && v < 0 && v >= -0x80000000) { const b = Buffer.alloc(5); b[0] = 0xd2; b.writeInt32BE(v, 1); out.push(b); }
      else { const b = Buffer.alloc(9); b[0] = 0xcb; b.writeDoubleBE(v, 1); out.push(b); }
    } else if (typeof v === 'string') { const b = Buffer.from(v, 'utf8'); head(b.length, [0xa0, 31], [0xd9, 0xda, 0xdb]); out.push(b); }
    else if (Buffer.isBuffer(v)) { head(v.length, null, [0xc4, 0xc5, 0xc6]); out.push(v); }
    else if (Array.isArray(v)) { head(v.length, [0x90, 15], [0, 0xdc, 0xdd]); v.forEach(put); }
    else { const all = Object.entries(v).filter(([, x]) => x !== undefined); head(all.length, [0x80, 15], [0, 0xde, 0xdf]); for (const [k, x] of all) { put(k); put(x); } }
  };
  put(value);
  return Buffer.concat(out);
}

/** Throws when it is not a good message. */
function unpack(data) {
  let at = 0;
  const need = (n) => { if (at + n > data.length) throw new Error('Too short'); const from = at; at += n; return from; };
  const number = (n) => (n === 1 ? data.readUInt8(need(1)) : n === 2 ? data.readUInt16BE(need(2)) : data.readUInt32BE(need(4)));
  const text = (n) => { const from = need(n); return data.toString('utf8', from, from + n); };
  const list = (n, depth) => { if (n > data.length) throw new Error('Too long'); return Array.from({ length: n }, () => take(depth + 1)); };
  const map = (n, depth) => { if (n > data.length) throw new Error('Too long'); const out = {}; for (let i = 0; i < n; i++) { const k = String(take(depth + 1)); Object.defineProperty(out, k, { value: take(depth + 1), enumerable: true, writable: true, configurable: true }); } return out; };
  const take = (depth) => {
    if (depth > 40) throw new Error('Too deep');
    const b = number(1);
    if (b < 0x80) return b;
    if (b < 0x90) return map(b & 15, depth);
    if (b < 0xa0) return list(b & 15, depth);
    if (b < 0xc0) return text(b & 31);
    if (b >= 0xe0) return b - 256;
    switch (b) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xc4: case 0xc5: case 0xc6: { const n = number(1 << (b - 0xc4)); const from = need(n); return Buffer.from(data.subarray(from, from + n)); }
      case 0xca: return data.readFloatBE(need(4));
      case 0xcb: return data.readDoubleBE(need(8));
      case 0xcc: case 0xcd: case 0xce: return number(1 << (b - 0xcc));
      case 0xcf: return Number(data.readBigUInt64BE(need(8)));
      case 0xd0: return data.readInt8(need(1));
      case 0xd1: return data.readInt16BE(need(2));
      case 0xd2: return data.readInt32BE(need(4));
      case 0xd3: return Number(data.readBigInt64BE(need(8)));
      case 0xd9: case 0xda: case 0xdb: return text(number(1 << (b - 0xd9)));
      case 0xdc: return list(number(2), depth);
      case 0xdd: return list(number(4), depth);
      case 0xde: return map(number(2), depth);
      case 0xdf: return map(number(4), depth);
      default: throw new Error('Unknown kind');
    }
  };
  return take(0);
}
module.exports = { pack, unpack };
