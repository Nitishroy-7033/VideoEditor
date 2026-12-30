// The pure rules of the plugin store: what the button of a plugin does, and how things are written.
import { PLUGIN_API } from '../../model/plugins.ts';
import type { Place, PluginInfo, StorePlugin } from '../../platform/desktop.ts';

/** How many plugins the store gives at once. */
export const PAGE = 24;

/** Is `a` a later version than `b`? Both are like "1.0.0". */
export function newer(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => Number(n) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/**
 * What can be done with a plugin of the store:
 * install: it is not here. update: the store has a later version. installed: it is here and as new as the store.
 * essential: it is a part of the app. linked: it is loaded from a folder of the maker, which the store must not replace.
 * tooNew: it is made for a later OneClick.
 */
export type Step = 'install' | 'update' | 'installed' | 'essential' | 'linked' | 'tooNew';
export function stepOf(s: Pick<StorePlugin, 'id' | 'version' | 'api'>, installed: Pick<PluginInfo, 'id' | 'version' | 'locked' | 'linked'>[]): Step {
  const have = installed.find((p) => p.id === s.id);
  if (have?.locked) return 'essential';
  if (have?.linked) return 'linked';
  if (have && !newer(s.version, have.version)) return 'installed';
  if (s.api > PLUGIN_API) return 'tooNew';
  return have ? 'update' : 'install';
}

/** The plugin of the store that is a later version of an installed one. Undefined when there is none, or when it cannot be taken. */
export const updateFor = <S extends Pick<StorePlugin, 'id' | 'version' | 'api'>>(p: Pick<PluginInfo, 'id' | 'version' | 'locked' | 'linked'>, store: S[]) => store.find((s) => s.id === p.id && stepOf(s, [p]) === 'update');

/** "47 KB". Sizes of files, with 1000 bytes in a KB as Windows Explorer and the Finder show them to people. */
export function sizeText(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 999_500) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** Does an installed plugin fit what people typed and the workspace that they chose? */
export function fits(p: Pick<PluginInfo, 'name' | 'about' | 'by' | 'can'>, search: string, where: Place | 'all') {
  const words = search.trim().toLowerCase();
  return (where === 'all' || p.can.includes(where)) && (!words || `${p.name} ${p.about} ${p.by}`.toLowerCase().includes(words));
}

/** The address of a store without its beginning, as people read it: "store.example.com". */
export const shortAddress = (address: string) => address.replace(/^https?:\/\//, '').replace(/\/$/, '');
