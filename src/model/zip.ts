// A plain zip file without compression, for project backups. Videos are already compressed, so storing is as small and much faster.
// No zip64: one file and the whole zip have to stay under 4 GB.

const LIMIT = 0xffffffff;

let table: Uint32Array | null = null;
function crcTable() {
  if (table) return table;
  table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

export function crc32(data: Uint8Array, crc = 0): number {
  const t = crcTable();
  let c = ~crc >>> 0;
  for (let i = 0; i < data.length; i++) c = t[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

export interface ZipEntry { name: string; data: Uint8Array }

/** Builds the zip as parts, so large files are not copied into one more buffer. */
export function writeZip(entries: ZipEntry[]): Uint8Array[] {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    if (e.data.length >= LIMIT) throw new Error(`${e.name} is larger than 4 GB, which a backup cannot hold`);
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const local = new Uint8Array(30 + name.length);
    const v = new DataView(local.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 0x0800, true); // names in UTF-8
    v.setUint32(14, crc, true);
    v.setUint32(18, e.data.length, true);
    v.setUint32(22, e.data.length, true);
    v.setUint16(26, name.length, true);
    local.set(name, 30);
    const head = new Uint8Array(46 + name.length);
    const h = new DataView(head.buffer);
    h.setUint32(0, 0x02014b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 20, true);
    h.setUint16(8, 0x0800, true);
    h.setUint32(16, crc, true);
    h.setUint32(20, e.data.length, true);
    h.setUint32(24, e.data.length, true);
    h.setUint16(28, name.length, true);
    h.setUint32(42, offset, true);
    head.set(name, 46);
    parts.push(local, e.data);
    central.push(head);
    offset += local.length + e.data.length;
    if (offset >= LIMIT) throw new Error('The backup would be larger than 4 GB');
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const d = new DataView(end.buffer);
  d.setUint32(0, 0x06054b50, true);
  d.setUint16(8, entries.length, true);
  d.setUint16(10, entries.length, true);
  d.setUint32(12, size, true);
  d.setUint32(16, offset, true);
  return [...parts, ...central, end];
}

/** Reads a zip that was stored without compression, as `writeZip` makes it. */
export function readZip(bytes: Uint8Array): ZipEntry[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This is not a backup file');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('This backup file is broken');
    if (v.getUint16(at + 10, true) !== 0) throw new Error('This backup file is compressed, which is not supported');
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const extra = v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out.push({ name, data: bytes.subarray(start, start + size) });
    at += 46 + nameLength + extra;
  }
  return out;
}

/** Like `readZip`, but for a file on the disk: only its list is read, and each entry stays a part of the file. So large files need no memory. */
export async function openZip(file: Blob): Promise<Map<string, Blob>> {
  const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const tailAt = Math.max(0, file.size - 22 - 0xffff);
  const tail = await view(tailAt, file.size);
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This is not a backup file');
  const count = tail.getUint16(end + 10, true);
  const from = tail.getUint32(end + 16, true);
  const v = await view(from, from + tail.getUint32(end + 12, true));
  const dec = new TextDecoder();
  const out = new Map<string, Blob>();
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > v.byteLength || v.getUint32(at, true) !== 0x02014b50) throw new Error('This backup file is broken');
    if (v.getUint16(at + 10, true) !== 0) throw new Error('This backup file is compressed, which is not supported');
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(new Uint8Array(v.buffer, at + 46, nameLength));
    const head = await view(local, local + 30);
    const start = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    if (start + size > file.size) throw new Error('This backup file is not complete');
    out.set(name, file.slice(start, start + size));
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}
