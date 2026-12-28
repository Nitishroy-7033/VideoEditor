// Presets of the library: parts of clips kept with a name, for every project on this device.
import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { Engine } from '../engine/Engine';
import * as db from '../model/db';
import type { Media } from '../model/media';
import { fits, freeName, KIND_NAMES, makePreset, canKeep, usePreset as withPreset, type Preset, type PresetKind } from '../model/presets';
import { itemById, isLocked, newId, type History, type Item, type Project } from '../model/project';

const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');

export function usePresets({ engine, history, media, selected, selection, change, say, importFiles, addMedia, put }: {
  engine: Engine; history: RefObject<History>; media: RefObject<Media[]>; selected: string | null; selection: string[];
  change(fn: (p: Project) => Project, group?: string | null): void; say(text: string, ok?: boolean): void;
  importFiles(files: Iterable<File>, place?: null): Promise<string[]>;
  addMedia(id: string, at?: number, track?: string, more?: Partial<Item>, insert?: boolean): number | undefined;
  put(item: Item): void;
}) {
  const [list, setList] = useState<Preset[]>([]);
  /** The preset that was just made, so the library can show it with its name ready to change. */
  const [fresh, setFresh] = useState<string | null>(null);

  useEffect(() => { db.listPresets().then(setList).catch(() => { /* told when the project is saved */ }); }, []);

  /** Keeps a part of the selected clip. */
  const keep = useCallback(async (kind: PresetKind) => {
    const item = itemById(history.current.now, selected);
    if (!item) return say('Select a clip first');
    if (!canKeep(item, kind)) return say(kind === 'text' ? 'Select a text clip first' : 'This clip cannot give this preset');
    const made = makePreset(item, kind, freeName(list, kind, `${item.name.replace(/\.[a-z0-9]{2,4}$/i, "")} ${KIND_NAMES[kind].toLowerCase()}`));
    // The first frame of its file; texts and effects have none, so they show the preview.
    made.picture = media.current.find((m) => m.id === item.media)?.frames[0] ?? engine.picture(240) ?? undefined;
    if (kind === 'clip' && item.media) {
      const file = media.current.find((m) => m.id === item.media);
      const blob = await db.loadFile(item.media).catch(() => undefined);
      if (!file || !blob) return say('The file of this clip is not stored on this device');
      made.file = { id: file.id, name: file.name, type: blob.type, blob };
    }
    try {
      await db.savePreset(made);
      setList((all) => [made, ...all]);
      setFresh(made.id);
      say(`"${made.name}" is in your presets`, true);
    } catch (e) { say(`Not saved: ${message(e)}`); }
  }, [engine, history, list, media, say, selected]);

  /** A look, text style or effects on the selected clips; a whole clip at the playhead. */
  const apply = useCallback(async (p: Preset) => {
    if (p.kind === 'clip') return add(p);
    const now = history.current.now;
    const ids = selection.filter((id) => { const i = itemById(now, id); return i && !isLocked(now, i) && fits(p, i); });
    if (!ids.length) return say(selection.length ? `"${p.name}" does not fit the selected clips` : 'Select a clip first');
    change((q) => ({ ...q, items: q.items.map((i) => (ids.includes(i.id) ? withPreset(i, p) : i)) }));
    say(ids.length > 1 ? `"${p.name}" is used on ${ids.length} clips` : `"${p.name}" is used`, true);
  }, [change, history, say, selection]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (p: Preset) => {
    const { media: was, type, name } = p.part;
    if (!type || !name) return;
    if (!was) { put({ ...(p.part as Item), id: newId(), at: engine.time, track: '' }); return say(`"${p.name}" is added`, true); }
    const known = media.current.find((m) => !m.removed && (m.id === was || (p.file && m.name === p.file.name)));
    const id = known?.id ?? (p.file && (await importFiles([new File([p.file.blob], p.file.name, { type: p.file.type })], null))[0]);
    if (!id) return say('The file of this preset is missing');
    const { at: _, track: __, id: ___, media: ____, ...rest } = p.part;
    addMedia(id, engine.time, undefined, rest);
    say(`"${p.name}" is added`, true);
  };

  const rename = useCallback((id: string, name: string) => {
    const p = list.find((x) => x.id === id);
    if (!p || !name.trim()) return;
    const next = { ...p, name: name.trim() };
    setList((all) => all.map((x) => (x.id === id ? next : x)));
    db.savePreset(next).catch((e) => say(`Not renamed: ${message(e)}`));
  }, [list, say]);

  const remove = useCallback((id: string) => {
    setList((all) => all.filter((x) => x.id !== id));
    db.deletePreset(id).catch((e) => say(`Not deleted: ${message(e)}`));
  }, [say]);

  return { list, keep, apply, rename, remove, fresh, setFresh };
}
