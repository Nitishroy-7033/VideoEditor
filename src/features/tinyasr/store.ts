// Gets a model file: from the app data folder on the computer, else from the cache of the browser, else from the internet once.
import { BASE } from './packs';

const CACHE = 'tinyasr-models';

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** Downloads with a progress of 0 to 1. */
async function download(url: string, signal: AbortSignal, onProgress: (done: number) => void): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`The speech model did not download (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const parts: Uint8Array[] = [];
  let got = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress(got / total);
  }
  const all = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

/** `name` is the name it is kept as, `from` the name on the server (without .gz). */
export async function modelFile(name: string, from: string, signal: AbortSignal, onProgress: (done: number) => void): Promise<Uint8Array> {
  const desk = typeof window !== 'undefined' ? window.desktop : undefined;
  if (desk?.asrModelGet) {
    const kept = await desk.asrModelGet(name);
    if (kept) return kept;
  }
  const cache = !desk?.asrModelPut && typeof caches !== 'undefined' ? await caches.open(CACHE) : null;
  const hit = await cache?.match(name);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const bytes = await gunzip(await download(`${BASE}${from}.gz`, signal, onProgress));
  if (desk?.asrModelPut) await desk.asrModelPut(name, bytes);
  else await cache?.put(name, new Response(bytes as BlobPart));
  return bytes;
}
