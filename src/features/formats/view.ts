// The record view as one format: every panel reads and changes the layout of that format, and does not have to know it.
import type { Editor } from '../../editor/useEditor';
import type { Project, TrackSource } from '../../model/project';
import type { Extra, Record_ } from '../record';
import type { Format } from './formats';
import { onlyHere, putIn, seenIn } from './spots';

export const projectIn = (p: Project, id: string | null): Project => (id ? { ...p, tracks: p.tracks.map((t) => (t.source?.spots?.[id] ? { ...t, source: seenIn(t.source, id) } : t)) } : p);

/** `id` null: the first format, whose layout is the normal one. `others`: the formats beside the first one. */
export function viewIn(ed: Editor, rec: Record_, format: Format, id: string | null, others: string[]): { ed: Editor; rec: Record_ } {
  const shaped = (p: Project) => ({ ...projectIn(p, id), ratio: `${format.width}:${format.height}` });
  const project = shaped(ed.project);
  const raw = rec.extras;
  const change = <T extends object>(x: T, next: Partial<T>): Partial<T> => (id ? putIn(x, id, next) : onlyHere(x, others, next));
  return {
    ed: { ...ed, project },
    rec: {
      ...rec,
      tracks: project.tracks.filter((t) => rec.tracks.some((x) => x.id === t.id)),
      extras: raw.map((x) => seenIn(x, id)),
      editSource(track: string, next: Partial<TrackSource>) {
        const s = ed.now().tracks.find((t) => t.id === track)?.source;
        if (s) rec.editSource(track, change(s, next));
      },
      editExtra(extra: string, next: Partial<Extra>) { const x = raw.find((o) => o.id === extra); if (x) rec.editExtra(extra, change(x, next)); },
      // Only their order is changed this way.
      setExtras: ((list: Extra[]) => rec.setExtras(list.map((x) => raw.find((o) => o.id === x.id) ?? x))) as Record_['setExtras'],
      scenes: { ...rec.scenes, next: rec.scenes.next && { ...rec.scenes.next, sources: rec.scenes.next.sources.map((k) => seenIn(k, id)), extras: rec.scenes.next.extras.map((x) => seenIn(x, id)) } },
    },
  };
}
/** Everything of the scene gets the layout that it has in the other view. */
export function copyLayout(from: { rec: Record_ }, to: { rec: Record_ }) {
  for (const { id, source } of from.rec.tracks) if (source?.picture) to.rec.editSource(id, { place: source.place, crop: source.crop, off: source.off });
  for (const { id, place, off } of from.rec.extras) to.rec.editExtra(id, { place, off });
}
