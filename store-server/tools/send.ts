// Sends one plugin to a store. For tools/publish.ts and tools/seed.ts.
import { readFileSync, statSync } from 'node:fs';
import { readPlugin } from '../src/check.ts';
import { filesOf, zipFiles } from './zip.ts';

export interface Sent { ok: boolean; /** A version that is in the store already. */ there: boolean; text: string }

/** `from`: the folder of a plugin, or a .ocplugin file. The plugin is checked here first, so a mistake is seen without the server. */
export async function send(from: string, notes: string, storeUrl: string, key: string): Promise<Sent> {
  let bytes: Buffer;
  try { bytes = statSync(from).isDirectory() ? zipFiles(filesOf(from)) : readFileSync(from); } catch (e) { return { ok: false, there: false, text: `"${from}" cannot be read: ${(e as Error).message}` }; }
  const { plugin, errors } = readPlugin(bytes);
  if (!plugin) return { ok: false, there: false, text: `This plugin cannot be used. ${errors.join('. ')}` };
  const body = new FormData();
  body.set('notes', notes);
  body.set('file', new Blob([new Uint8Array(bytes)], { type: 'application/zip' }), `${plugin.id}-${plugin.version}.ocplugin`);
  let answer: Response;
  try { answer = await fetch(new URL('/v1/plugins', storeUrl), { method: 'POST', headers: { authorization: `Bearer ${key}` }, body }); } catch (e) {
    return { ok: false, there: false, text: `The store at ${storeUrl} does not answer: ${(e as Error).message}` };
  }
  const said = await answer.json().catch(() => ({})) as { error?: string; code?: string };
  if (answer.ok) return { ok: true, there: false, text: `${plugin.name} ${plugin.version} is in the store (${bytes.length} bytes)` };
  return { ok: false, there: said.code === 'version_exists', text: said.error ?? `The store answered ${answer.status}` };
}

/** Where the store is and its key, from the environment. The key is never an argument: arguments stay in the history of the shell. */
export function target(): { storeUrl: string; key: string } {
  const key = process.env.STORE_ADMIN_KEY ?? '';
  if (!key) { console.error('Set STORE_ADMIN_KEY to the admin key of the store.'); process.exit(1); }
  return { storeUrl: process.env.STORE_URL || 'http://127.0.0.1:4610', key };
}
