// Fills the lists of src/model/plugins.ts with what the plugins have that are switched on, at the start of the app and after each change.
import { useSyncExternalStore } from 'react';
import { plug, setPlaces, trouble } from '../../model/plugins';
import type { PluginList } from '../../platform/desktop';
import { addressOf, filesOf, thingsOf } from './things';

let now: PluginList | null = null;
const watchers = new Set<() => void>();
const watch = (cb: () => void) => { watchers.add(cb); return () => { watchers.delete(cb); }; };
/** Every plugin, also those that are switched off or broken. Null: not looked yet, or not the desktop app. */
export const usePluginList = () => useSyncExternalStore(watch, () => now);

const loaded = new Map<string, { stamp: number; urls: string[] }>();
const forget = (id: string) => { loaded.get(id)?.urls.forEach((u) => URL.revokeObjectURL(u)); loaded.delete(id); };
async function loadOne(p: PluginList['plugins'][number]) {
  const texts = new Map<string, string>();
  await Promise.all(filesOf(p).map(async (file) => {
    const answer = await fetch(addressOf(p.id, file)).catch(() => null);
    if (answer?.ok) texts.set(file, await answer.text());
  }));
  const urls: string[] = [];
  const { things, bad } = thingsOf(p, texts, (code) => { const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); urls.push(url); return url; });
  forget(p.id);
  loaded.set(p.id, { stamp: p.stamp, urls });
  plug(p.id, things);
  for (const b of bad) trouble(b.id, b.text);
}

let work = Promise.resolve();
/** One after the other. Something that is exported is finished with the plugins it began with. */
export const readPlugins = (isBusy: () => boolean = () => false) => (work = work.then(async () => {
  while (isBusy()) await new Promise((done) => setTimeout(done, 500));
  const list = await window.desktop!.pluginsList!();
  setPlaces(new Map(list.plugins.map((p) => [p.id, p.places])));
  for (const id of [...loaded.keys()]) if (!list.plugins.some((p) => p.id === id && p.on)) { forget(id); plug(id); }
  for (const p of list.plugins) if (p.on && p.things && loaded.get(p.id)?.stamp !== p.stamp) await loadOne(p);
  now = list;
  for (const w of watchers) w();
}).catch(() => {}));

/** For the whole time that the app is open. */
export function startPlugins(say: (text: string) => void, isBusy: () => boolean): () => void {
  const bridge = window.desktop;
  if (!bridge?.pluginsList || !bridge.onPlugins) return () => {};
  void readPlugins(isBusy);
  return bridge.onPlugins((news) => { if (news.is === 'list') void readPlugins(isBusy); else if (news.is === 'say') say(news.text); });
}
