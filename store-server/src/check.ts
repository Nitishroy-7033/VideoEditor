// Opens an uploaded .ocplugin and checks it. The rules are the ones of the app itself (electron/plugin-check.cjs),
// so the store never has a plugin that the app would refuse.
import { createRequire } from 'node:module';

export type Place = 'record' | 'edit';
export const KINDS = ['effects', 'moves', 'looks', 'sounds', 'sources', 'panels', 'platforms'] as const;
export type Kind = (typeof KINDS)[number];
export type Count = Record<Kind, number>;

/** A plugin.json after the check. The lists have more fields, which the store only keeps. */
export type Manifest = { id: string; name: string; version: string; by: string; about: string; icon: string | null; main: string | null } & Record<Kind, { id: string; name: string }[]>;

const require = createRequire(import.meta.url);
const rules = require('../../electron/plugin-check.cjs') as {
  API: number;
  checkPlugin(raw: unknown, hasFile: (file: string) => boolean): { plugin: Manifest | null; errors: string[] };
  placesOf(plugin: Manifest): Place[];
};
const zip = require('../app/plugin-zip.cjs') as { unzip(data: Buffer): Map<string, Buffer>; MOST_BYTES: number };

/** The number of the plugin rules that this store knows. */
export const API = rules.API;
export const MOST_BYTES = zip.MOST_BYTES;
export const placesOf = rules.placesOf;
export const countOf = (plugin: Manifest) => Object.fromEntries(KINDS.map((k) => [k, plugin[k].length])) as Count;

/** `errors` is empty when the file is a good plugin, and only then there is a `plugin`. */
export function readPlugin(bytes: Buffer): { plugin: Manifest | null; errors: string[] } {
  let files: Map<string, Buffer>;
  try { files = zip.unzip(bytes); } catch (e) { return { plugin: null, errors: [(e as Error).message] }; }
  const text = files.get('plugin.json');
  if (!text) return { plugin: null, errors: ['There is no plugin.json in it'] };
  let raw: unknown;
  try { raw = JSON.parse(text.toString('utf8').replace(/^\uFEFF/, '')); } catch (e) { return { plugin: null, errors: [`plugin.json cannot be read: ${(e as Error).message}`] }; }
  return rules.checkPlugin(raw, (file) => files.has(file));
}

/** Is `a` a later version than `b`? Both are like "1.0.0". */
export function newer(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
