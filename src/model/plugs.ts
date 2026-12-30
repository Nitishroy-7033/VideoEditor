// The sound effects of plugins on a clip or a source: a list, worked through from the first to the last. Pictures have theirs in effects.ts.
import type { EffectInfo } from '../data/catalog.ts';
import { infoOf } from './effects.ts';
import { missingName, plugged, troubleOf, type PluginSound } from './plugins.ts';
import { newId, type Effect, type Item } from './project.ts';

type Info = Pick<EffectInfo, 'name' | 'amount' | 'both' | 'values'>;
/** `sounds`: only plugins have these. `effects`: for pictures. */
export type PlugKind = 'effects' | 'sounds';
export const plugInfo = (list: PlugKind, kind: string): Info | undefined => (list === 'sounds' ? plugged.sounds.get(kind) : infoOf(kind));
export const plugName = (list: PlugKind, kind: string) => plugInfo(list, kind)?.name ?? missingName(kind);
/** With all its numbers, so every one of them can have keyframes. */
export function newPlug(list: PlugKind, kind: string): Effect {
  const info = plugInfo(list, kind);
  return { id: newId(), kind, amount: info?.amount ?? 60, ...Object.fromEntries((info?.values ?? []).map((v) => [v.key, v.normal])) };
}
/** An empty list is no list. */
export const listed = (all: Effect[]) => (all.length ? all : undefined);
export const changePlug = (all: Effect[], id: string, patch: Partial<Effect>) => all.map((e) => (e.id === id ? { ...e, ...patch } : e));
export function movePlug(all: Effect[], id: string, to: number): Effect[] {
  const moved = all.find((e) => e.id === id);
  if (!moved) return all;
  const rest = all.filter((e) => e !== moved);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, moved);
  return rest;
}

/** Those that are heard: switched on, with a plugin that is here and works. */
export const heardPlugs = (item: Pick<Item, 'plugs'>): { plug: Effect; info: PluginSound }[] => (item.plugs ?? []).flatMap((plug) => {
  const info = plugged.sounds.get(plug.kind);
  return info && !plug.off && !troubleOf(plug.kind) ? [{ plug, info }] : [];
});
