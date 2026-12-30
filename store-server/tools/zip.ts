// Makes a .ocplugin, which is a normal zip, from the files of a plugin. The same files always give the same bytes,
// so the SHA-256 sum of a plugin does not change when it is packed again.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';

const UTF8 = 0x0800; // the names are UTF-8
const DAY = 0x21; // 1 January 1980, the first day that a zip knows

export function zipFiles(files: Map<string, Buffer>): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const [name, body] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const label = Buffer.from(name, 'utf8');
    const small = zlib.deflateRawSync(body, { level: 9 });
    const packed = small.length < body.length ? small : body;
    const way = packed === small ? 8 : 0;
    const facts = Buffer.alloc(16);
    facts.writeUInt16LE(way, 0);
    facts.writeUInt16LE(0, 2); // time
    facts.writeUInt16LE(DAY, 4);
    facts.writeUInt32LE(zlib.crc32(body), 6);
    facts.writeUInt32LE(packed.length, 10);
    // the size without packing follows below, at the same place in both heads
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(UTF8, 6);
    facts.copy(head, 8, 0, 14);
    head.writeUInt32LE(body.length, 22);
    head.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(UTF8, 8);
    facts.copy(entry, 10, 0, 14);
    entry.writeUInt32LE(body.length, 24);
    entry.writeUInt16LE(label.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, label, packed);
    index.push(entry, label);
    at += head.length + label.length + packed.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

/** Every file of a folder, with / in its path. Files and folders that begin with a dot stay out. */
export function filesOf(folder: string, under = ''): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const one of readdirSync(join(folder, under), { withFileTypes: true })) {
    if (one.name.startsWith('.')) continue;
    const path = under ? `${under}/${one.name}` : one.name;
    if (one.isDirectory()) for (const [name, body] of filesOf(folder, path)) files.set(name, body);
    else if (one.isFile()) files.set(path, readFileSync(join(folder, path)));
  }
  return files;
}
