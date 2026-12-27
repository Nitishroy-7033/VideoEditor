// Projects and their files, kept on this device in IndexedDB. Also what belongs to no project: LUTs, saved grades and stills.
import type { FullGrade, Stats } from './grade';
import type { Lut } from './lut';
import type { MediaMeta } from './media';
import { upgrade, type Project } from './project';

export interface Saved { id: string; name: string; changed: number; project: Project; media: MediaMeta[] }

/**
 * Colors of a clip that were kept: with a name as a preset, or as a still with the whole picture of that moment.
 * `look` is measured from the clip alone, so black bars and other layers do not count when another clip is matched to it.
 */
export interface SavedGrade { id: string; kind: 'preset' | 'still'; name: string; made: number; grade: FullGrade; picture?: string; look?: Stats }

const STORES: Record<string, IDBObjectStoreParameters> = { projects: { keyPath: 'id' }, files: {}, luts: { keyPath: 'id' }, grades: { keyPath: 'id' } };
type Store = 'projects' | 'files' | 'luts' | 'grades';

let opened: Promise<IDBDatabase> | null = null;

/** Without a version: as it is. A store that is missing is added with the next version, and all others keep their data. */
function connect(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('video-editor', version);
    req.onupgradeneeded = () => {
      for (const [name, how] of Object.entries(STORES)) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, how);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another window needs a newer version: this one lets go, and opens it again when it is needed.
      db.onversionchange = () => { db.close(); opened = null; };
      if (Object.keys(STORES).every((name) => db.objectStoreNames.contains(name))) return resolve(db);
      const next = db.version + 1;
      db.close();
      resolve(connect(next));
    };
    // Another window was faster and has made a newer version. That one is as good.
    req.onerror = () => (version && req.error?.name === 'VersionError' ? resolve(connect()) : reject(req.error));
  });
}

function open(): Promise<IDBDatabase> {
  opened ??= connect();
  // The next try has to open it again, not get the same error.
  opened.catch(() => { opened = null; });
  return opened;
}

async function run<T>(store: Store, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Storage is full'));
  });
}

export const listProjects = async () =>
  (await run<Saved[]>('projects', 'readonly', (s) => s.getAll())).sort((a, b) => b.changed - a.changed);
export async function loadProject(id: string): Promise<Saved | undefined> {
  const saved = await run<Saved | undefined>('projects', 'readonly', (s) => s.get(id));
  return saved && { ...saved, project: upgrade(saved.project) };
}
export const saveProject = (saved: Saved) => run('projects', 'readwrite', (s) => s.put(saved));
export const saveFile = (id: string, file: Blob) => run('files', 'readwrite', (s) => s.put(file, id));
export const loadFile = (id: string) => run<Blob | undefined>('files', 'readonly', (s) => s.get(id));

/** Removes a project, and the files that no other project uses. */
export async function deleteProject(id: string) {
  await run('projects', 'readwrite', (s) => s.delete(id));
  await cleanFiles();
}

export async function cleanFiles() {
  const used = new Set((await listProjects()).flatMap((p) => p.media.map((m) => m.id)));
  const keys = await run<IDBValidKey[]>('files', 'readonly', (s) => s.getAllKeys());
  for (const key of keys) if (!used.has(String(key))) await run('files', 'readwrite', (s) => s.delete(key));
  await cleanLuts();
}

/* ---------- Colors ---------- */

export const listLuts = () => run<Lut[]>('luts', 'readonly', (s) => s.getAll());
export const saveLut = (lut: Lut) => run('luts', 'readwrite', (s) => s.put(lut));
export const listGrades = async () => (await run<SavedGrade[]>('grades', 'readonly', (s) => s.getAll())).sort((a, b) => b.made - a.made);
export const saveGrade = (g: SavedGrade) => run('grades', 'readwrite', (s) => s.put(g));
export const deleteGrade = (id: string) => run('grades', 'readwrite', (s) => s.delete(id));

/** Deletes the LUTs that were taken out of the library and that nothing uses any more. */
async function cleanLuts() {
  const removed = (await listLuts()).filter((l) => l.removed);
  if (!removed.length) return;
  const used = new Set([...(await listProjects()).flatMap((p) => p.project.items), ...(await listGrades()).map((g) => g.grade)].map((x) => x.grade?.lut?.id));
  for (const l of removed) if (!used.has(l.id)) await run('luts', 'readwrite', (s) => s.delete(l.id));
}
