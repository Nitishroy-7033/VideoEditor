// What plugins have added to the app while it runs: effects, moves, looks, sound effects, sources, platforms and panels.
// The model, the engine and the screens look here after their own lists. It is filled by src/features/plugins, and empty without plugins.
import type { EffectInfo, EffectValue } from '../data/catalog.ts';
import type { Lut } from './lut.ts';

/** The number of our rules for plugins. A change that breaks plugins makes a new number. */
export const PLUGIN_API = 1;

/** Every added thing has the name `plugin id/its own id`. A project file keeps that name. `stamp` is another one after each loading. */
interface Added { id: string; name: string; plugin: string; pluginName: string; stamp: number }
export interface PluginEffect extends Added, EffectInfo { code: string; /** It gets a picture of where people are. */ people?: boolean }
/** From one picture to another. */
export interface PluginMove extends Added { code: string }
export interface PluginLook extends Added { lut: Lut; kind: 'creative' | 'log' | 'technical' }
/** `url`: the code for the audio thread. */
export interface PluginSound extends Added { url: string; amount?: number; values?: EffectValue[] }
/** A page: a source over the picture, or a panel. */
export interface PluginPage extends Added { url: string }
export interface PluginPlatform extends Added { server: string; help: string; mbit: number; tallest: number }
/** A part of the app that is only there while the plugin is on, as `formats`. Its code is in src/features. */
export type PluginPart = Added;

interface Lists {
  effects: Map<string, PluginEffect>; moves: Map<string, PluginMove>; looks: Map<string, PluginLook>; sounds: Map<string, PluginSound>;
  sources: Map<string, PluginPage>; panels: Map<string, PluginPage>; platforms: Map<string, PluginPlatform>;
  parts: Map<string, PluginPart>;
}
export type Things = { [K in keyof Lists]?: Lists[K] extends Map<string, infer T> ? T[] : never };

export const plugged: Lists = { effects: new Map(), moves: new Map(), looks: new Map(), sounds: new Map(), sources: new Map(), panels: new Map(), platforms: new Map(), parts: new Map() };

let version = 0;
const watchers = new Set<() => void>();
/** For useSyncExternalStore: another number after each change of the lists. */
export const pluginsVersion = () => version;
export const onPlugins = (cb: () => void) => { watchers.add(cb); return () => { watchers.delete(cb); }; };
const tell = () => { version++; for (const w of watchers) w(); };

/** Puts everything of one plugin in, in place of what it had before. Nothing: it is taken out. */
export function plug(plugin: string, things: Things = {}) {
  for (const [key, list] of Object.entries(plugged) as [keyof Lists, Map<string, Added>][]) {
    for (const [id, one] of list) if (one.plugin === plugin) list.delete(id);
    for (const one of (things[key] ?? []) as Added[]) list.set(one.id, one);
  }
  for (const key of troubles.keys()) if (key.startsWith(`${plugin}/`)) troubles.delete(key);
  tell();
}

/* ---------- Where a plugin is used ---------- */

/** A workspace of the app. People use a plugin for recording, for video editing, or for both. */
export type Place = 'record' | 'edit';
/** Where each plugin is used. One that is not in here is used everywhere. */
let used = new Map<string, readonly Place[]>();
let place: Place = 'edit';
/** The workspace that is on the screen now. */
export const setPlace = (now: Place) => { place = now; };
/** Is this plugin for the workspace on the screen? */
export const isOffered = (plugin: string) => used.get(plugin)?.includes(place) ?? true;
export function setPlaces(next: Map<string, readonly Place[]>) {
  const same = next.size === used.size && [...next].every(([id, places]) => used.get(id)?.join() === places.join());
  used = next;
  if (!same) tell();
}
/**
 * The things of one list that people can choose in the workspace on the screen.
 * `plugged` keeps everything that is loaded, so a clip always finds its effect. This is only for the menus where a thing is added.
 */
export const offered = <K extends keyof Lists>(list: K) => [...plugged[list].values()].filter((x) => isOffered(x.plugin)) as (Lists[K] extends Map<string, infer T> ? T[] : never);

/** Is this part of the app switched on by a plugin? */
export const hasPart = (name: 'formats') => offered('parts').some((x) => x.id.endsWith(`/${name}`));

/** Is it the name of a thing from a plugin? Names of the app have no slash. */
export const isPlugged = (id: string | undefined): id is string => !!id && id.includes('/');
/** Of a thing whose plugin is not here: the project keeps it, and it is shown with this name. */
export const missingName = (id: string) => `Plugin missing: ${id}`;

/* ---------- What went wrong ---------- */

const troubles = new Map<string, string>();
/** A thing that cannot be used, as a shader with a mistake. It is told once, and the app goes on without it. */
export function trouble(id: string, text: string) {
  if (troubles.has(id)) return;
  troubles.set(id, text);
  queueMicrotask(tell); // it may be found out in the middle of drawing
}
export const troubleOf = (id: string) => troubles.get(id);
export const troublesOf = (plugin: string) => [...troubles].filter(([id]) => id.startsWith(`${plugin}/`)).map(([id, text]) => ({ id, text }));
