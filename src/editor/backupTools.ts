// Keeping projects safe: a backup file with all media, older states to go back to, and finding a file again that went missing.
import { useCallback, type MutableRefObject } from 'react';
import { BACKUP_TYPE, packBackup, unpackBackup } from '../model/backup';
import * as db from '../model/db';
import { kindOf, type Media } from '../model/media';
import type { History } from '../model/project';
import { openZip } from '../model/zip';

interface Parts {
  history: MutableRefObject<History>;
  media: MutableRefObject<Media[]>;
  save(): Promise<void>;
  openProject(id: string): Promise<boolean>;
  openCamera(part: (name: string) => Promise<Blob | undefined>): Promise<void>;
  listProjects(): Promise<void>;
  saveAs(name: string, blob: Blob): Promise<void>;
  touched(): void;
  say(text: string, ok?: boolean): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const safeName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Project';

export function useBackupTools({ history, media, save, openProject, openCamera, listProjects, saveAs, touched, say }: Parts) {
  /** Writes the project with all its files into one .vproj file. */
  const saveBackup = useCallback(async (id: string) => {
    try {
      if (id === history.current.now.id) await save();
      const saved = await db.loadProject(id);
      if (!saved) return;
      const files = new Map<string, Uint8Array>();
      let lost = 0;
      for (const m of saved.media) {
        const blob = await db.loadFile(m.id).catch(() => undefined);
        if (blob) files.set(m.id, new Uint8Array(await blob.arrayBuffer())); else lost++;
      }
      await saveAs(`${safeName(saved.name)}.vproj`, new Blob(packBackup(saved, files) as BlobPart[], { type: BACKUP_TYPE }));
      if (lost) say(`${lost} missing file${lost > 1 ? 's are' : ' is'} not in the backup`);
    } catch (e) {
      say(`No backup made: ${message(e)}`);
    }
  }, [history, save, saveAs, say]);

  /** Adds the project of a backup file as a new project, and opens it. */
  const openBackup = useCallback(async (file: File) => {
    try {
      const entries = await openZip(file);
      if (entries.has('creatorcam.json')) {
        await openCamera(async (name) => entries.get(name));
        return true;
      }
      const { saved, files } = unpackBackup(new Uint8Array(await file.arrayBuffer()));
      const type = (id: string) => saved.media.find((m) => m.id === id)?.name ?? '';
      for (const [id, data] of files) await db.saveFile(id, new File([data as BlobPart], type(id)));
      await db.saveProject(saved);
      await listProjects();
      await openProject(saved.id);
      say(`Opened "${saved.name}" from the backup`, true);
      return true;
    } catch (e) {
      say(`Could not open the backup: ${message(e)}`);
      return false;
    }
  }, [listProjects, openCamera, openProject, say]);

  const listVersions = useCallback((id: string) => db.listVersions(id).catch(() => [] as db.Version[]), []);

  /** Brings an older state back. The state of now is kept first, so this can be undone the same way. */
  const restoreVersion = useCallback(async (versionId: string) => {
    try {
      const v = await db.loadVersion(versionId);
      if (!v) return;
      if (v.of === history.current.now.id) await save();
      const now = await db.loadProject(v.of);
      if (now) await db.saveVersion(now);
      const at = Date.now();
      await db.saveProject({ ...v.saved, changed: at, project: { ...v.saved.project, changed: at } });
      await listProjects();
      if (v.of === history.current.now.id) await openProject(v.of);
      say('The older version is back. The one before it is in the list too.', true);
    } catch (e) {
      say(`Could not bring it back: ${message(e)}`);
    }
  }, [history, listProjects, openProject, save, say]);

  /** Files of the open project that could not be found on this device. */
  const missing = media.current.filter((m) => !m.url && !m.removed);

  /** Gives a missing file of the project again. It has to be the same kind: a video for a video. */
  const relink = useCallback(async (id: string, file: File) => {
    const m = media.current.find((x) => x.id === id);
    if (!m) return;
    const kind = kindOf(file);
    const fits = kind === m.kind || (kind === 'video' && m.kind === 'audio');
    if (!fits) return say(`"${file.name}" is not a ${m.kind}. Pick the file that was used for "${m.name}".`);
    try {
      await db.saveFile(id, file);
      media.current = media.current.map((x) => (x.id === id ? { ...x, url: URL.createObjectURL(file) } : x));
      touched();
      say(`Found "${m.name}" again`, true);
    } catch (e) {
      say(`Not saved: ${message(e)}`);
    }
  }, [media, say, touched]);

  return { saveBackup, openBackup, listVersions, restoreVersion, missing, relink };
}
