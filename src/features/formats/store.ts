// The formats of this computer. They are only used while the plugin "Output formats" is on.
import { useSyncExternalStore } from 'react';
import { hasPart, onPlugins, pluginsVersion } from '../../model/plugins.ts';
import type { TrackSource } from '../../model/project.ts';
import { cleanFormats, type Formats } from './formats.ts';
import { seenSomewhere } from './spots.ts';

const KEY = 'video-editor:formats';
let all: Formats | null = null;
let version = 0;
let streaming = false;
const watchers = new Set<() => void>();
const watch = (cb: () => void) => { watchers.add(cb); const off = onPlugins(cb); return () => { watchers.delete(cb); off(); }; };
const tell = () => { version++; for (const w of watchers) w(); };

const read = (): Formats => {
  if (all) return all;
  const stored = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
  return (all = cleanFormats(stored(KEY), stored('video-editor:live')?.shape === 'tall'));
};
export function setFormats(next: Partial<Formats>) {
  all = cleanFormats({ ...read(), ...next });
  localStorage.setItem(KEY, JSON.stringify(all));
  tell();
}
/** Formats belong to streams. While people only record, a source has one place. */
export const setStreaming = (on: boolean) => { if (on !== streaming) { streaming = on; tell(); } };

/** Null: the plugin is off. */
export const formatsNow = (): Formats | null => (hasPart('formats') ? read() : null);
const stamp = () => `${version}:${pluginsVersion()}`;
export function useFormats(): Formats | null {
  useSyncExternalStore(watch, stamp);
  return formatsNow();
}
/** The ids of the formats that have layouts of their own now. */
export const ownLayouts = (): string[] => (streaming ? formatsNow()?.list.slice(1).map((f) => f.id) ?? [] : []);
/** A source that is off in the first format is still needed when another one shows it. */
export const isNeeded = (s: TrackSource) => seenSomewhere(s, ownLayouts());
