// Whether the plugin manager is open, and its pure rules.
import type { Place, PluginInfo, PluginThings } from '../../platform/desktop.ts';

const NAMES: Record<keyof PluginThings, [one: string, many: string, icon: string]> = {
  effects: ['effect', 'effects', 'wand'], moves: ['transition', 'transitions', 'transitions'], looks: ['look', 'looks', 'wheels'], sounds: ['sound effect', 'sound effects', 'sound'],
  sources: ['source', 'sources', 'image'], panels: ['panel', 'panels', 'panel'], platforms: ['platform', 'platforms', 'live'], parts: ['tool', 'tools', 'sliders'],
};
const KINDS = Object.keys(NAMES) as (keyof PluginThings)[];
/** "2 effects, 1 panel". */
export const countText = (t: PluginThings) => KINDS.filter((k) => t[k].length).map((k) => `${t[k].length} ${NAMES[k][t[k].length === 1 ? 0 : 1]}`).join(', ');
/** The icon of the first kind of thing that it adds. */
export const iconOf = (t: PluginThings | null) => { const kind = t && KINDS.find((k) => t[k].length); return kind ? NAMES[kind][2] : 'plugin'; };

/** The two workspaces, with their short name and with the words of their switch. */
export const PLACES: readonly (readonly [id: Place, name: string, use: string])[] = [['record', 'Recording', 'Use in recording'], ['edit', 'Video editing', 'Use in video editing']];
/** The places in their order, with one of them switched. */
export const switched = (now: Place[], id: Place, on: boolean) => PLACES.map(([p]) => p).filter((p) => (p === id ? on : now.includes(p)));

/** Does a plugin fit what people typed and the workspace that they chose? */
export function fits(p: Pick<PluginInfo, 'name' | 'about' | 'can'>, search: string, where: Place | 'all') {
  const words = search.trim().toLowerCase();
  return (where === 'all' || p.can.includes(where)) && (!words || `${p.name} ${p.about}`.toLowerCase().includes(words));
}

let open = false;
const watchers = new Set<() => void>();
export const onManager = (cb: () => void) => { watchers.add(cb); return () => { watchers.delete(cb); }; };
export const isManagerOpen = () => open;
const set = (next: boolean) => { open = next; for (const w of watchers) w(); };
/** Only the desktop app has plugins. */
export const hasPlugins = () => !!window.desktop?.pluginsList;
export const openManager = () => { if (hasPlugins()) set(true); };
export const closeManager = () => set(false);
