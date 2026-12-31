// Runs TinyASR (WebAssembly, Apache 2.0, github.com/dkaraush/tinyasr) on 16 kHz sound and gives the words with their times.
import wasmUrl from './tinyasr.wasm?url';
import type { TinyWord } from './words';
export type TinyAsk = { vad: Uint8Array } | { model: string; bytes: Uint8Array } | { sound: Float32Array; model: string; lang: string };
export type TinyAnswer = { ready: true } | { words: TinyWord[] } | { error: string };

type Exports = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };
let x: Exports | null = null;
let vad: Uint8Array | null = null;
const models = new Map<string, number>();
const BEAM = 1; // greedy: about 20% faster than beam 4 in WebAssembly

const mem = () => new Uint8Array(x!.memory.buffer);
const str = (p: number) => { if (!p) return ''; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const put = (b: Uint8Array): [number, number] => { const p = x!.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
const free = ([p, n]: [number, number]) => x!.tinyasr_dealloc(p, n);
const answer = (a: TinyAnswer) => self.postMessage(a);

async function start() {
  if (x) return;
  const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl), { env: { now: () => performance.now() / 1000 } });
  x = instance.exports as unknown as Exports;
}

function load(name: string, bytes: Uint8Array) {
  if (models.has(name)) return;
  if (!vad) throw new Error('The voice finder is not loaded');
  const a = put(bytes), v = put(vad), err = x!.tinyasr_alloc(256);
  mem()[err] = 0;
  const m = x!.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a); free(v);
  const why = str(err);
  x!.tinyasr_dealloc(err, 256);
  if (!m) throw new Error(why || `The speech model ${name} did not load`);
  models.set(name, m);
}

function listen(model: string, lang: string, sound: Float32Array): TinyWord[] {
  const m = models.get(model);
  if (!m) throw new Error('The speech model is not loaded');
  const l = put(new TextEncoder().encode(`${lang}\0`)), err = x!.tinyasr_alloc(512);
  mem()[err] = 0;
  const f = x!.tinyasr_file_new(m, l[0], BEAM, err, 512);
  const why = str(err);
  free(l); x!.tinyasr_dealloc(err, 512);
  if (!f) throw new Error(why || 'The speech model did not start');
  const words: TinyWord[] = [];
  const drain = () => { for (let r; (r = x!.tinyasr_file_next(f));) words.push(...(JSON.parse(str(r)) as TinyWord[])); };
  try {
    const STEP = 80000; // 5 seconds
    for (let off = 0; off < sound.length; off += STEP) {
      const part = sound.subarray(off, Math.min(off + STEP, sound.length));
      const p = x!.tinyasr_alloc(part.length * 4);
      new Float32Array(x!.memory.buffer, p, part.length).set(part);
      x!.tinyasr_file_push(f, p, part.length);
      x!.tinyasr_dealloc(p, part.length * 4);
      drain();
    }
    x!.tinyasr_file_finish(f);
    drain();
  } finally {
    x!.tinyasr_file_free(f);
  }
  return words;
}

self.onmessage = async ({ data }: MessageEvent<TinyAsk>) => {
  try {
    await start();
    if ('vad' in data) { vad = data.vad; return answer({ ready: true }); }
    if ('bytes' in data) { load(data.model, data.bytes); return answer({ ready: true }); }
    answer({ words: listen(data.model, data.lang, data.sound) });
  } catch (e) {
    answer({ error: e instanceof Error ? e.message : String(e) });
  }
};
