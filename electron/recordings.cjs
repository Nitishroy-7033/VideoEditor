// Recordings are written to the disk piece by piece while they run, so an hour needs no memory, and a crash loses only the last second.
// The page never names a path: it gets the id of a recording. What belongs to it is kept beside it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LARGEST = 32 * 1024 * 1024; // of one piece

function createRecordings(folder) {
  const open = new Map(); // id: the file, and the writing that goes on in it
  const safe = (id) => { if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw new Error('Bad recording'); return path.join(folder, id); };
  return {
    /** `info`: a text of the page, to put the recording at its place later. */
    async open(info) {
      if (typeof info !== 'string' || info.length > 10000) throw new Error('Bad recording');
      await fs.promises.mkdir(folder, { recursive: true });
      const id = crypto.randomUUID();
      const handle = await fs.promises.open(`${safe(id)}.part`, 'wx');
      open.set(id, { handle, work: Promise.resolve() });
      await fs.promises.writeFile(`${safe(id)}.json`, info);
      return id;
    },
    /** Adds a piece at the end. The pieces come one after the other, also when the disk is slow. */
    add(id, data) {
      const rec = open.get(id);
      if (!rec || !(data instanceof Uint8Array) || data.length > LARGEST) throw new Error('Bad recording');
      rec.work = rec.work.then(async () => { for (let at = 0; at < data.length;) at += (await rec.handle.write(data, at)).bytesWritten; });
      return rec.work;
    },
    async end(id) {
      const rec = open.get(id);
      if (rec) {
        try { await rec.work; } finally { open.delete(id); await rec.handle.close(); }
      }
      return (await fs.promises.stat(`${safe(id)}.part`)).size;
    },
    async read(id, at, length) {
      if (!(at >= 0) || !(length > 0) || length > LARGEST) throw new Error('Bad place in a recording');
      const handle = await fs.promises.open(`${safe(id)}.part`, 'r');
      try {
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, at);
        return buffer.subarray(0, bytesRead);
      } finally { await handle.close(); }
    },
    /** `keep`: the file goes there under this name, instead of away. */
    async forget(id, keep) {
      if (open.has(id)) return;
      if (keep) await keep(`${safe(id)}.part`).catch(() => {}); // the copy in the project is safe already
      await fs.promises.rm(`${safe(id)}.part`, { force: true });
      await fs.promises.rm(`${safe(id)}.json`, { force: true });
    },
    /** Recordings that nobody took, because the app was closed or crashed. */
    async left() {
      const names = (await fs.promises.readdir(folder).catch(() => [])).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5));
      const all = await Promise.all(names.filter((id) => !open.has(id)).map(async (id) => {
        try { return { id, info: await fs.promises.readFile(`${safe(id)}.json`, 'utf8'), size: (await fs.promises.stat(`${safe(id)}.part`)).size }; } catch { return null; }
      }));
      return all.filter(Boolean);
    },
    async free() {
      await fs.promises.mkdir(folder, { recursive: true });
      const disk = await fs.promises.statfs(folder);
      return disk.bavail * disk.bsize;
    },
    running: () => open.size,
  };
}

module.exports = { createRecordings };
