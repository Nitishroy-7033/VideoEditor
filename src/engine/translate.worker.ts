// Translates texts. The model runs on this device; it is loaded once and then kept by the browser.
import { env, pipeline } from '@huggingface/transformers';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

env.allowLocalModels = false;
env.backends.onnx.wasm!.wasmPaths = { wasm };
env.backends.onnx.wasm!.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1;

export type Ask = { load: string } | { texts: string[]; from: string; to: string };
export type Answer = { loading: number } | { ready: true } | { texts: string[] } | { error: string };
const answer = (a: Answer) => self.postMessage(a);

type Translate = (texts: string[], options: object) => Promise<{ translation_text: string }[]>;
let ready: Promise<Translate>;
let many = false; // the large model has to be told both languages

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    if ('load' in data) {
      many = data.load.includes('m2m100');
      const files = new Map<string, [number, number]>();
      ready = pipeline('translation', data.load, {
        dtype: 'q8', device: 'wasm',
        progress_callback: (p) => {
          if (p.status !== 'progress' || p.total < 1e6) return;
          files.set(p.file, [p.loaded, p.total]);
          const [done, all] = [...files.values()].reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
          answer({ loading: all ? done / all : 0 });
        },
      }) as unknown as Promise<Translate>;
      await ready;
      return answer({ ready: true });
    }
    const translate = await ready;
    const out: string[] = [];
    // One by one: a short text beside a long one gets worse, and the bar moves.
    for (const text of data.texts) out.push((await translate([text], { max_new_tokens: 200, ...(many && { src_lang: data.from, tgt_lang: data.to }) }))[0].translation_text.trim());
    answer({ texts: out });
  } catch (e) {
    answer({ error: e instanceof Error ? e.message : String(e) });
  }
};
