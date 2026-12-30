// Whether the plugin store is open, and what it reads from the store server. It is kept here and not in useEditor.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Place, StorePlugin, StoreState } from '../../platform/desktop';
import { PAGE } from './catalog';

export type StoreTab = 'available' | 'installed';

let open: StoreTab | null = null;
const watchers = new Set<() => void>();
const watch = (cb: () => void) => { watchers.add(cb); return () => { watchers.delete(cb); }; };
const tell = () => { for (const w of watchers) w(); };
/** Only the desktop app has plugins. */
export const hasStore = () => !!window.desktop?.storeList && !!window.desktop.pluginsList;
export const openStore = (tab: StoreTab = 'available') => { if (hasStore()) { open = tab; tell(); } };
export const closeStore = () => { open = null; tell(); };
/** The tab with which the store was opened, or null while it is closed. */
export const useStoreOpen = () => useSyncExternalStore(watch, () => open);

const TYPING = 250; // ms without a new letter before the store is asked

export interface Catalog {
  items: StorePlugin[]; total: number;
  /** looking: the first answer is not here yet. more: the next page is on its way. */
  state: 'looking' | 'more' | 'ready' | 'failed';
  /** Why the store gave no answer, in words for people. */
  error: string;
  more(): void; again(): void;
}

/** The plugins of the store for a search and a workspace. A new question throws away the answers of the old one. */
export function useCatalog(search: string, place: Place | undefined): Catalog {
  const [now, setNow] = useState<Pick<Catalog, 'items' | 'total' | 'state' | 'error'>>({ items: [], total: 0, state: 'looking', error: '' });
  const [tries, setTries] = useState(0);
  const asked = useRef(0);
  const read = useCallback(async (page: number, before: StorePlugin[]) => {
    const mine = ++asked.current;
    const got = await window.desktop!.storeList!({ search, place, page, limit: PAGE }).catch(() => ({ error: 'The plugin store does not answer' } as const));
    if (mine !== asked.current) return;
    if (got.error !== undefined) { setNow({ items: before, total: before.length, state: 'failed', error: got.error }); return; }
    const items = [...before, ...got.value.items.filter((s) => !before.some((b) => b.id === s.id))];
    setNow({ items, total: got.value.total, state: 'ready', error: '' });
  }, [search, place]);
  useEffect(() => {
    setNow((n) => ({ ...n, state: 'looking', error: '' }));
    const timer = setTimeout(() => void read(1, []), search ? TYPING : 0);
    return () => { clearTimeout(timer); asked.current++; };
  }, [read, search, tries]);
  return {
    ...now,
    more() { if (now.state !== 'ready' || now.items.length >= now.total) return; setNow({ ...now, state: 'more' }); void read(Math.floor(now.items.length / PAGE) + 1, now.items); },
    again() { setTries((n) => n + 1); },
  };
}

/** What the store has for the plugins that are installed, to find updates. `stamp` changes when the list of installed plugins changes. */
export function useStoreVersions(ids: string[], stamp: string): StorePlugin[] {
  const [found, setFound] = useState<StorePlugin[]>([]);
  const key = ids.join(',');
  useEffect(() => {
    if (!key) { setFound([]); return; }
    let over = false;
    const all = key.split(',');
    void (async () => {
      const items: StorePlugin[] = [];
      for (let at = 0; at < all.length; at += 50) { // the store answers 50 at most
        const got = await window.desktop!.storeList!({ ids: all.slice(at, at + 50), limit: 50 }).catch(() => null);
        if (got?.value) items.push(...got.value.items);
      }
      if (!over) setFound(items);
    })();
    return () => { over = true; };
  }, [key, stamp]);
  return found;
}

/** Where the store is. `set` answers a text for people when the address cannot be used. */
export function useStoreState(): [StoreState | null, (address: string) => Promise<string | null>] {
  const [state, setState] = useState<StoreState | null>(null);
  useEffect(() => { let over = false; void window.desktop?.storeState?.().then((s) => { if (!over) setState(s); }); return () => { over = true; }; }, []);
  const set = async (address: string) => {
    const done = await window.desktop!.storeSet!(address);
    if (done.error !== undefined) return done.error;
    setState(done.value);
    return null;
  };
  return [state, set];
}
