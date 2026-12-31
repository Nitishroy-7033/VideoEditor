// Inside a worker: the files of a model come from the page (see relay.ts), not from the internet directly.
// Libraries that keep their own copy in the cache of the browser get a cache that keeps nothing, so a file is kept only once.

type Answer = { fileFor: number; bytes?: Uint8Array; error?: string };

export function routeFetch(nameOf: (url: string) => string | null) {
  const scope = self as unknown as DedicatedWorkerGlobalScope;
  const own = scope.fetch.bind(scope);
  const waiting = new Map<number, { ok(b: Uint8Array): void; bad(e: Error): void }>();
  let count = 0;
  scope.addEventListener('message', (e: MessageEvent<Answer>) => {
    const a = e.data;
    if (typeof a?.fileFor !== 'number') return;
    const w = waiting.get(a.fileFor);
    waiting.delete(a.fileFor);
    if (a.bytes) w?.ok(a.bytes); else w?.bad(new Error(a.error ?? 'The model file is missing'));
  });
  scope.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const name = nameOf(url);
    if (!name) return own(input, init);
    const id = ++count;
    const bytes = await new Promise<Uint8Array>((ok, bad) => { waiting.set(id, { ok, bad }); scope.postMessage({ needFile: { id, url, name } }); });
    return new Response(bytes as BlobPart, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.byteLength) } });
  };
  const empty = { match: async () => undefined, put: async () => {}, delete: async () => false, keys: async () => [] };
  Object.defineProperty(scope, 'caches', { configurable: true, value: { open: async () => empty, has: async () => false, delete: async () => false, keys: async () => [], match: async () => undefined } });
}
