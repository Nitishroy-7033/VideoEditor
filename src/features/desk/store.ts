// What the computer knows of the phone desk: on or off, the phones, the question of a new one, and the layouts.
import { useSyncExternalStore } from 'react';
import type { DeskState } from '../../platform/desktop';

let now: DeskState | null = null;
const watchers = new Set<() => void>();
const put = (next: DeskState) => { now = next; for (const w of watchers) w(); };
let asked = false;
const watch = (cb: () => void) => {
  watchers.add(cb);
  if (!asked && window.desktop?.deskState) { asked = true; window.desktop.onDesk?.(put); void window.desktop.deskState().then(put); }
  return () => { watchers.delete(cb); };
};
/** Null in a browser, and until the first answer. */
export const useDesk = () => useSyncExternalStore(watch, () => now);
export const switchDesk = (on: boolean) => void window.desktop!.deskSwitch!(on).then(put);
