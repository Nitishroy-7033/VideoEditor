// Takes a .ocplugin file apart. It is a normal zip from a stranger, so nothing in it is believed: sizes, names and places are checked.
const zlib = require('node:zlib');
const { insidePath } = require('../../electron/plugin-check.cjs');

const MOST_FILES = 2000;
const MOST_BYTES = 300e6;

/** Every file with its path. Throws a text for people when it is not a good zip. */
function unzip(data) {
  const broken = () => new Error('This file is broken or is not a plugin');
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) if (data.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw broken();
  const count = data.readUInt16LE(end + 10);
  if (count > MOST_FILES) throw new Error(`A plugin can have at most ${MOST_FILES} files`);
  const files = new Map();
  let at = data.readUInt32LE(end + 16);
  let left = MOST_BYTES;
  try {
    for (let n = 0; n < count; n++) {
      if (data.readUInt32LE(at) !== 0x02014b50) throw broken();
      const [flags, way] = [data.readUInt16LE(at + 8), data.readUInt16LE(at + 10)];
      const [packed, size] = [data.readUInt32LE(at + 20), data.readUInt32LE(at + 24)];
      const [name, more, note] = [28, 30, 32].map((o) => data.readUInt16LE(at + o));
      const local = data.readUInt32LE(at + 42);
      const file = data.toString('utf8', at + 46, at + 46 + name).replace(/\\/g, '/');
      at += 46 + name + more + note;
      if (file.endsWith('/')) continue; // a folder
      if (flags & 1) throw new Error('A plugin cannot have a password');
      const safe = insidePath(file);
      if (!safe) throw new Error(`The file "${file}" has a name that is not allowed`);
      if (size > left) throw new Error('The plugin is too large');
      if (data.readUInt32LE(local) !== 0x04034b50) throw broken();
      const from = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
      const body = data.subarray(from, from + packed);
      if (body.length !== packed || (way !== 0 && way !== 8)) throw broken();
      const out = way ? zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, left) }) : Buffer.from(body);
      if (out.length !== size) throw broken();
      left -= size;
      files.set(safe, out);
    }
  } catch (e) { throw e instanceof RangeError || e.code ? broken() : e; }
  // Many people pack the folder and not what is in it.
  const [first] = [...files.keys()].map((f) => f.split('/')[0]);
  if (!files.has('plugin.json') && first && [...files.keys()].every((f) => f.startsWith(`${first}/`))) return new Map([...files].map(([f, body]) => [f.slice(first.length + 1), body]));
  return files;
}
module.exports = { unzip, MOST_BYTES, MOST_FILES };
