// Asks once before a model is downloaded, then shows the download. One question at a time, for the whole app.
import { useSyncExternalStore } from 'react';
import { modelInfo, type ModelId } from './models';
import { isReady, markReady } from './store';

export interface Asking { id: ModelId; phase: 'ask' | 'load'; done: number; file?: string; error?: string; yes(): void; no(): void }
let now: Asking | null = null;
const seen = new Set<() => void>();
const set = (next: Asking | null) => { now = next; seen.forEach((f) => f()); };
export const useAsking = () => useSyncExternalStore((f) => { seen.add(f); return () => seen.delete(f); }, () => now);

export type Progress = (done: number, file?: string) => void;
let line: Promise<unknown> = Promise.resolve();

/**
 * Makes sure that a model is on this device. The first time it asks, then `load` downloads it with a progress.
 * It fails with "Not downloaded" when the person says no.
 */
export function needModel(id: ModelId, load: (onProgress: Progress) => Promise<void>): Promise<void> {
  if (isReady(id)) return load(() => {});
  const job = line.catch(() => {}).then(() => (isReady(id) ? load(() => {}) : askAndLoad(id, load)));
  line = job;
  return job;
}

function askAndLoad(id: ModelId, load: (onProgress: Progress) => Promise<void>): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const no = () => { set(null); reject(new Error('Not downloaded')); };
    const yes = () => {
      const show = (done: number, file?: string) => set({ ...now!, phase: 'load', done, file });
      show(0);
      load(show).then(
        () => { markReady(id); set(null); resolve(); },
        (e: Error) => { set({ ...now!, phase: 'ask', error: `${modelInfo(id).name} did not download. ${e.message}` }); },
      );
    };
    set({ id, phase: 'ask', done: 0, yes, no });
  });
}
