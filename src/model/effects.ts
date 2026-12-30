// The effects of a clip or an effect layer: a list, worked through from the first to the last.
import { EFFECT_GROUPS, EFFECTS, TRANSITIONS, type EffectInfo, type EffectValue } from '../data/catalog.ts';
import { keysFor } from './masks.ts';
import { isPlugged, missingName, offered, plugged } from './plugins.ts';
import { newId, noAuto, type Effect, type Item, type Stop } from './project.ts';

/** Effects with their keyframes, as they are copied. */
export interface CopiedEffects { effects: Effect[]; auto: Record<string, Stop[]> }
type Change = Pick<Item, 'effects' | 'auto' | 'name'>;

const INFO = new Map(EFFECTS.map((e) => [e.id, e]));
export const infoOf = (kind: string | undefined): EffectInfo | undefined => (kind ? INFO.get(kind) ?? plugged.effects.get(kind) : undefined);
/** Those that people can choose here: those of the app, and after them those of the plugins for this workspace. */
export const allEffects = (): EffectInfo[] => [...EFFECTS, ...offered('effects')];
export const effectGroups = (): string[] => [...new Set([...EFFECT_GROUPS, ...allEffects().map((e) => e.group)])];
/** Every transition, those of plugins last. `now`: the one that is chosen, which stays in the list also when its plugin is missing. */
export function allMoves(now?: string): { id: string; name: string }[] {
  const all = [...TRANSITIONS, ...offered('moves').map(({ id, name }) => ({ id, name }))];
  return isPlugged(now) && !all.some((m) => m.id === now) ? [...all, { id: now, name: plugged.moves.get(now)?.name ?? missingName(now) }] : all;
}
/** A number of the effect. One from a newer plugin may have a value that this clip does not know yet. */
export const numberOf = (effect: Effect, v: EffectValue) => (effect as unknown as Record<string, number | undefined>)[v.key] ?? v.normal;
export const effectName = (kind: string) => infoOf(kind)?.name ?? (isPlugged(kind) ? missingName(kind) : 'Effect');
export const effectOf = (item: Item | undefined, id: string | null) => item?.effects?.find((e) => e.id === id);
/** The numbers of a kind in the beginning. They are all written down, so every one of them can have keyframes. */
export const normalOf = (kind: string): Omit<Effect, 'id' | 'kind'> => ({ amount: infoOf(kind)?.amount ?? 60, ...Object.fromEntries((infoOf(kind)?.values ?? []).map((v) => [v.key, v.normal])) });
export const newEffect = (kind: string, from: Partial<Effect> = {}): Effect => ({ ...normalOf(kind), ...from, kind, id: newId() });
/** Those that are switched on. */
export const shownEffects = (item: Pick<Item, 'effects' | 'effectsOff'>): Effect[] => (item.effectsOff ? [] : item.effects?.filter((e) => !e.off) ?? []);

/** What an effect layer is called until people give it a name of their own. */
export const layerName = (effects: Effect[] | undefined) =>
  !effects?.length ? 'Adjustment layer' : effects.length > 1 ? `${effectName(effects[0].kind)} + ${effects.length - 1}` : effectName(effects[0].kind);
/** The list of the clip is now this one. An empty list is no list, so a clip without effects is the same as before it had one. */
const listed = (item: Item, effects: Effect[]): Pick<Item, 'effects' | 'name'> => ({
  effects: effects.length ? effects : undefined,
  name: item.type === 'effect' && item.name === layerName(item.effects) ? layerName(effects) : item.name,
});
const withKeys = (auto: Record<string, Stop[]>) => ({ auto: Object.keys(auto).length ? auto : undefined });

export const withEffect = (item: Item, effect: Effect) => listed(item, [...(item.effects ?? []), effect]);
export const changeEffect = (item: Item, id: string, patch: Partial<Effect>): Pick<Item, 'effects'> => ({ effects: item.effects?.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
/** Another kind in the same place. Its strength and place stay, its other numbers begin again. */
export function changeKind(item: Item, id: string, kind: string): Change {
  const old = effectOf(item, id);
  if (!old) return { effects: item.effects, name: item.name, auto: item.auto };
  const { amount, x, y } = { ...normalOf(kind), ...old };
  const next: Effect = { ...normalOf(kind), kind, id, off: old.off, amount: infoOf(kind)?.both ? amount : Math.max(0, amount) };
  if (next.x !== undefined) [next.x, next.y] = [x, y];
  const gone = Object.keys(item.auto ?? {}).filter((path) => path.startsWith(`effects.${id}.`) && !(path.split('.')[2] in next));
  return { ...listed(item, item.effects!.map((e) => (e === old ? next : e))), auto: noAuto(item, ...gone).auto };
}
export const dropEffect = (item: Item, id: string): Change => ({ ...listed(item, (item.effects ?? []).filter((e) => e.id !== id)), ...noAuto(item, `effects.${id}`) });
/** As if it had no effects, to compare. */
export const uneffected = (item: Item): Item => (item.effects ? { ...item, ...noEffects(item) } : item);
export const noEffects = (item: Item): Change & Pick<Item, 'effectsOff'> => ({ ...listed(item, []), effectsOff: undefined, ...noAuto(item, 'effects') });
/** Its numbers are as in the beginning, and its keyframes are gone. */
export const resetEffect = (item: Item, id: string): Pick<Item, 'effects' | 'auto'> => ({ effects: item.effects?.map((e) => (e.id === id ? { ...e, ...normalOf(e.kind) } : e)), ...noAuto(item, `effects.${id}`) });
/** To another place in the list. A blur after a twirl looks different from a twirl after a blur. */
export function moveEffect(item: Item, id: string, to: number): Pick<Item, 'effects' | 'name'> {
  const moved = effectOf(item, id);
  if (!moved) return { effects: item.effects, name: item.name };
  const all = item.effects!.filter((e) => e !== moved);
  all.splice(Math.max(0, Math.min(all.length, to)), 0, moved);
  return listed(item, all);
}
/** A second one like it, right after it. */
export function twinEffect(item: Item, id: string): { id: string; change: Change } | null {
  const effect = effectOf(item, id);
  if (!effect) return null;
  const twin = { ...structuredClone(effect), id: newId() };
  return { id: twin.id, change: { ...listed(item, item.effects!.flatMap((e) => (e === effect ? [e, twin] : [e]))), ...withKeys({ ...item.auto, ...keysFor('effects', item.auto, new Map([[id, twin.id]])) }) } };
}
export const copyEffects = (item: Item): CopiedEffects => ({ effects: structuredClone(item.effects ?? []), auto: keysFor('effects', item.auto, new Map((item.effects ?? []).map((e) => [e.id, e.id]))) });
/** The copied effects come after those that are there. */
export function pasteEffects(item: Item, copied: CopiedEffects): Change {
  const ids = new Map(copied.effects.map((e) => [e.id, newId()]));
  const added = structuredClone(copied.effects).map((e) => ({ ...e, id: ids.get(e.id)! }));
  return { ...listed(item, [...(item.effects ?? []), ...added]), ...withKeys({ ...item.auto, ...keysFor('effects', copied.auto, ids) }) };
}
