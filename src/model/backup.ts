// A project with all its files in one .vproj file (a zip), so it can be kept safe or opened on another device.
import type { Saved } from './db';
import { newId } from './project.ts';
import { readZip, writeZip, type ZipEntry } from './zip.ts';

export const BACKUP_FORMAT = 1;
export const BACKUP_TYPE = 'application/x-video-editor-project';

interface Head { format: number; saved: Saved }

/** `files`: the bytes of each media file by its id. A file that is missing is left out, and the project asks for it when it opens. */
export function packBackup(saved: Saved, files: Map<string, Uint8Array>): Uint8Array[] {
  const head: Head = { format: BACKUP_FORMAT, saved };
  const entries: ZipEntry[] = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(head)) }];
  for (const m of saved.media) {
    const data = files.get(m.id);
    if (data) entries.push({ name: `media/${m.id}`, data });
  }
  return writeZip(entries);
}

/**
 * Reads a backup. The project gets a new id, so it never replaces one that is already on this device.
 * Media ids stay: the same file in two projects is stored once.
 */
export function unpackBackup(bytes: Uint8Array): { saved: Saved; files: Map<string, Uint8Array> } {
  const entries = readZip(bytes);
  const json = entries.find((e) => e.name === 'project.json');
  if (!json) throw new Error('This is not a project backup');
  const head = JSON.parse(new TextDecoder().decode(json.data)) as Head;
  if (!head.saved?.project || head.format > BACKUP_FORMAT) throw new Error('This backup was made by a newer version of the app');
  const files = new Map<string, Uint8Array>();
  for (const e of entries) if (e.name.startsWith('media/')) files.set(e.name.slice(6), e.data);
  const now = Date.now();
  const id = newId();
  // Proxies are not in a backup. They are made again on the device that opens it.
  const media = head.saved.media.map(({ proxy: _proxy, ...m }) => m);
  const saved: Saved = { ...head.saved, id, changed: now, media, project: { ...head.saved.project, id, changed: now } };
  return { saved, files };
}
