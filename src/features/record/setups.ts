/** Setups: a set of sources with their places under one name, like "Tutorial" or "Podcast", to change between with one click. */
import type { TrackSource } from '../../model/project.ts';
import type { Extra } from './extras.ts';

export type Kept = Pick<TrackSource, 'device' | 'name' | 'place' | 'crop' | 'want' | 'sound' | 'off' | 'filters' | 'only' | 'spots'>;
/** Only texts are kept with it. Files belong to one project. */
export interface Setup { id: string; name: string; sources: Kept[]; texts: Extra[] }

const LAST = 'video-editor:record-sources';
const ALL = 'video-editor:record-setups';
const read = (key: string): unknown[] => { try { const all = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(all) ? all : []; } catch { return []; } };
const isKept = (x: unknown): x is Kept => typeof (x as Kept | null)?.device === 'string';

export const keptOf = ({ device, name, place, crop, want, sound, off, filters, only, spots }: TrackSource): Kept => ({ device, name, place, crop, want, sound, off, filters, ...(only && { only }), ...(spots && { spots }) });
export const readLast = (): Kept[] => read(LAST).filter(isKept);
export const keepLast = (all: Kept[]) => localStorage.setItem(LAST, JSON.stringify(all));
export function cleanSetups(raw: unknown[]): Setup[] {
  return (raw as Partial<Setup>[]).flatMap((s) => (typeof s?.id === 'string' && typeof s.name === 'string' && Array.isArray(s.sources)
    ? [{ id: s.id, name: s.name, sources: s.sources.filter(isKept), texts: Array.isArray(s.texts) ? s.texts.filter((x) => x?.kind === 'text' && !!x.place) : [] }] : []));
}
export const readSetups = () => cleanSetups(read(ALL));
export const keepSetups = (all: Setup[]) => localStorage.setItem(ALL, JSON.stringify(all));
