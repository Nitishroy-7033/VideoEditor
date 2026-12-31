// Keeps the files of the AI models: in the app data folder on the computer, else in the cache of the browser.
import type { ModelId } from './models';

const CACHE = (id: ModelId) => `ai-model-${id}`;
const READY = 'ai-models-ready';
const desk = () => (typeof window !== 'undefined' ? window.desktop : undefined);

export const readyModels = (): ModelId[] => { try { return JSON.parse(localStorage.getItem(READY) ?? '[]'); } catch { return []; } };
export const isReady = (id: ModelId) => readyModels().includes(id);
export const markReady = (id: ModelId, on = true) => {
  const rest = readyModels().filter((m) => m !== id);
  localStorage.setItem(READY, JSON.stringify(on ? [...rest, id] : rest));
};

async function kept(id: ModelId, name: string): Promise<Uint8Array | null> {
  const d = desk();
  if (d?.aiModelGet) return d.aiModelGet(id, name);
  const hit = typeof caches !== 'undefined' ? await (await caches.open(CACHE(id))).match(name) : undefined;
  return hit ? new Uint8Array(await hit.arrayBuffer()) : null;
}
async function keep(id: ModelId, name: string, bytes: Uint8Array) {
  const d = desk();
  if (d?.aiModelPut) await d.aiModelPut(id, name, bytes);
  else if (typeof caches !== 'undefined') await (await caches.open(CACHE(id))).put(name, new Response(bytes as BlobPart));
}

/** Downloads with a progress of 0 to 1. */
async function download(url: string, guess: number, onProgress: (done: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`The model did not download (${res.status})`);
  // A packed answer (gzip, br) tells its packed size, but the bytes that are read are unpacked: then the size is not known.
  const total = (res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length'))) || guess;
  const parts: Uint8Array[] = [];
  let got = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress(Math.min(0.99, got / total));
  }
  const all = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

/** A file of a model: kept, or downloaded from `url` and kept. `guess`: its size in bytes, for the progress when the server does not tell it. */
export async function modelFile(id: ModelId, name: string, url: string, onProgress: (done: number) => void = () => {}, signal?: AbortSignal, guess = 0): Promise<Uint8Array> {
  const have = await kept(id, name);
  if (have) return have;
  const bytes = await download(url, guess, onProgress, signal);
  await keep(id, name, bytes);
  return bytes;
}

/** How much space a model uses on this device. */
export async function modelSize(id: ModelId): Promise<number> {
  const d = desk();
  if (d?.aiModelSize) return d.aiModelSize(id);
  if (typeof caches === 'undefined') return 0;
  const cache = await caches.open(CACHE(id));
  let all = 0;
  for (const req of await cache.keys()) all += (await (await cache.match(req))?.arrayBuffer())?.byteLength ?? 0;
  return all;
}

export async function deleteModel(id: ModelId) {
  markReady(id, false);
  const d = desk();
  if (d?.aiModelDelete) await d.aiModelDelete(id);
  if (typeof caches !== 'undefined') await caches.delete(CACHE(id));
}
