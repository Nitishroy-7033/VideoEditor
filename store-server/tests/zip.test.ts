// Opening an uploaded .ocplugin: a normal one, and dangerous or broken ones.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import zlib from 'node:zlib';

const { unzip } = createRequire(import.meta.url)('../app/plugin-zip.cjs') as { unzip(data: Buffer): Map<string, Buffer> };

/** A small zip, as every program writes it. */
function zip(files: Record<string, string>, change: { flags?: number; size?: number } = {}): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name);
    const body = Buffer.from(text);
    const packed = zlib.deflateRawSync(body);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(change.flags ?? 0, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(change.size ?? body.length, 24);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, n, packed);
    list.push(entry, n);
    at += 30 + n.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

test('a file is unpacked, also when its folder was packed with it', () => {
  assert.equal(unzip(zip({ 'plugin.json': '{}', 'a/b.frag': 'x' })).get('a/b.frag')!.toString(), 'x');
  assert.deepEqual([...unzip(zip({ 'glow/plugin.json': '{}', 'glow/a.frag': 'x' })).keys()], ['plugin.json', 'a.frag']);
});

test('a dangerous or broken file is refused', () => {
  assert.throws(() => unzip(zip({ '../evil.js': 'x' })), /not allowed/);
  assert.throws(() => unzip(zip({ 'C:/evil.js': 'x' })), /not allowed/);
  assert.throws(() => unzip(zip({ 'a.txt': 'x' }, { flags: 1 })), /password/);
  assert.throws(() => unzip(zip({ 'a.txt': 'x' }, { size: 4e8 })), /too large/);
  assert.throws(() => unzip(zip({ 'a.txt': 'xx' }, { size: 1 })), /broken/);
  assert.throws(() => unzip(Buffer.from('no zip at all, but long enough')), /broken/);
});
