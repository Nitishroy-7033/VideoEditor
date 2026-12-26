// Projects and their files, kept on this device in IndexedDB.
import type { MediaMeta } from './media';
import type { Project } from './project';

export interface Saved { id: string; name: string; changed: number; project: Project; media: MediaMeta[] }

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('video-editor', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('projects', { keyPath: 'id' });
      req.result.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  // The next try has to open it again, not get the same error.
  opened.catch(() => { opened = null; });
  return opened;
}

async function run<T>(store: 'projects' | 'files', mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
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
export const loadProject = (id: string) => run<Saved | undefined>('projects', 'readonly', (s) => s.get(id));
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
}
