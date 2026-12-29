// Android: Capacitor Filesystem saves into Documents.
import { CapacitorHttp } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import type { PlatformAdapter, SaveFile } from './types';

/** A piece for the system, which takes only text. A multiple of 3, so the pieces fit together without a gap. */
const PIECE = 3 << 20;
const ROOM = 'saving';

const toBase64 = (piece: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
  reader.onerror = () => reject(new Error('The video could not be read again'));
  reader.readAsDataURL(piece);
});

/** What was left behind when the app was closed while it saved. Looked for once, before the first save. */
let tidy: Promise<unknown> | null = null;

/**
 * The file grows in the storage of the app and then goes to Documents piece by piece.
 * In one piece it does not work: a video of a minute already stops the app, as all of it has to be one text.
 */
async function growing(path: string): Promise<SaveFile> {
  const root = await navigator.storage.getDirectory();
  await (tidy ??= root.removeEntry(ROOM, { recursive: true }).catch(() => {}));
  const room = await root.getDirectoryHandle(ROOM, { create: true });
  const name = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const handle = await room.getFileHandle(name, { create: true });
  let out: FileSystemWritableFileStream | null = null;
  const settled = async () => { await out?.close(); out = null; return handle.getFile(); };
  const drop = () => room.removeEntry(name).catch(() => {});
  return {
    async write(data, position) {
      out ??= await handle.createWritable({ keepExistingData: true });
      await out.write({ type: 'write', position, data: data as Uint8Array<ArrayBuffer> });
    },
    async read(position, length) { return new Uint8Array(await (await settled()).slice(position, position + length).arrayBuffer()); },
    async done() {
      const file = await settled();
      const to = { path, directory: Directory.Documents };
      try {
        const { uri } = await Filesystem.writeFile({ ...to, data: await toBase64(file.slice(0, PIECE)) });
        for (let at = PIECE; at < file.size; at += PIECE) await Filesystem.appendFile({ ...to, data: await toBase64(file.slice(at, at + PIECE)) });
        return uri;
      } catch (e) {
        await Filesystem.deleteFile(to).catch(() => {}); // half a video is of no use
        throw e;
      } finally {
        await drop();
      }
    },
    async cancel() {
      await out?.abort().catch(() => {});
      out = null;
      await drop();
    },
  };
}

export const androidAdapter: PlatformAdapter = {
  name: 'android',
  awake() {
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const ask = async () => {
      if (over || document.hidden) return;
      const next = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
      void lock?.release(); // never two of them, else one stays for ever
      lock = next;
      if (over) void lock?.release();
    };
    // The system takes it back when the app is left.
    document.addEventListener('visibilitychange', ask);
    void ask();
    return () => { over = true; document.removeEventListener('visibilitychange', ask); void lock?.release(); };
  },
  // The system gets the file: a page may not read from every site. It comes as base64.
  async getSound(url) {
    const { status, data, headers } = await CapacitorHttp.get({ url, responseType: 'blob' });
    if (status !== 200 || typeof data !== 'string') throw new Error('The file could not be loaded');
    const type = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? 'audio/mpeg';
    return new Blob([Uint8Array.from(atob(data.replace(/\s/g, '')), (c) => c.charCodeAt(0))], { type });
  },
  async save(name) {
    const path = name.replace(/[<>:"/\\|?*]/g, '_').replace(/(\.\w+)$/, `_${Date.now()}$1`);
    return {
      ...(await growing(path)),
      also: async (ending, text) => (await Filesystem.writeFile({ path: `${path.replace(/\.\w+$/, '')}${ending}`, data: await toBase64(new Blob([text])), directory: Directory.Documents })).uri,
    };
  },
};
