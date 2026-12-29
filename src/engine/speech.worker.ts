// Turns speech into words with their times. The model runs on this device; it is loaded once and then kept by the browser.
import { env, LogitsProcessor, LogitsProcessorList, pipeline, Tensor, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

env.allowLocalModels = false;
env.backends.onnx.wasm!.wasmPaths = { wasm }; // from the app itself, not from another server
env.backends.onnx.wasm!.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1;

export type Ask = { load: string } | { sound: Float32Array; language?: string };
export type Answer = { loading: number } | { ready: true } | { words: { text: string; at: number; end: number; sure?: number }[]; language: string } | { error: string };
const answer = (a: Answer) => self.postMessage(a);

let ready: Promise<AutomaticSpeechRecognitionPipeline>;
let spoken = ''; // found once for each run

/** Writes down how likely each chosen token was. It changes nothing. */
class Sure extends LogitsProcessor {
  tokens: number[] = [];
  chance: number[] = [];
  _call(_ids: bigint[][], logits: Tensor) {
    const data = logits.data as Float32Array;
    let top = -Infinity;
    let at = 0;
    for (let i = 0; i < data.length; i++) if (data[i] > top) { top = data[i]; at = i; }
    let all = 0;
    for (let i = 0; i < data.length; i++) if (data[i] > top - 20) all += Math.exp(data[i] - top);
    this.tokens.push(at);
    this.chance.push(1 / all);
    return logits;
  }
}

/** Which language is spoken. The library itself would always take English. */
async function find(listen: AutomaticSpeechRecognitionPipeline, sound: Float32Array): Promise<string> {
  const model = listen.model as unknown as { (inputs: object): Promise<{ logits: Tensor }>; generation_config: { lang_to_id?: Record<string, number>; decoder_start_token_id: number } };
  const { lang_to_id: known, decoder_start_token_id: start } = model.generation_config;
  if (!known) return 'en';
  const { input_features } = await (listen.processor as unknown as (sound: Float32Array) => Promise<{ input_features: Tensor }>)(sound);
  const { logits } = await model({ input_features, decoder_input_ids: new Tensor('int64', BigInt64Array.from([BigInt(start)]), [1, 1]) });
  const data = logits.data as Float32Array;
  return Object.entries(known).reduce((a, b) => (data[b[1]] > data[a[1]] ? b : a))[0].replace(/[<|>]/g, '');
}

/** Gives every word the chance of its least sure token. Both have the same letters in the same order. */
function sureOf(words: string[], { tokens, chance }: Sure, decode: (ids: number[]) => string): (number | undefined)[] {
  const plain = (s: string) => s.replace(/\s+/g, '');
  const ends: number[] = []; // letters after each token
  for (let i = 0; i < tokens.length; i++) ends.push(plain(decode(tokens.slice(0, i + 1))).length);
  let from = 0;
  return words.map((w) => {
    const to = from + plain(w).length;
    const own = chance.filter((_, i) => ends[i] > from && (ends[i - 1] ?? 0) < to);
    from = to;
    return own.length ? Math.min(...own) : undefined;
  });
}

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    if ('load' in data) {
      const files = new Map<string, [number, number]>();
      ready = pipeline('automatic-speech-recognition', data.load, {
        dtype: 'q8', device: 'wasm',
        progress_callback: (p) => {
          if (p.status !== 'progress' || p.total < 1e6) return; // the small files would make the bar jump
          files.set(p.file, [p.loaded, p.total]);
          const [done, all] = [...files.values()].reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
          answer({ loading: all ? done / all : 0 });
        },
      });
      await ready;
      spoken = '';
      return answer({ ready: true });
    }
    const listen = await ready;
    const language = data.language || (spoken ||= await find(listen, data.sound));
    const sure = new Sure();
    const watch = new LogitsProcessorList();
    watch.push(sure);
    const found = await listen(data.sound, { return_timestamps: 'word', language, task: 'transcribe', logits_processor: watch } as Parameters<typeof listen>[1]);
    const { chunks = [] } = (Array.isArray(found) ? found[0] : found) as { chunks?: { text: string; timestamp: [number, number | null] }[] };
    const rated = sureOf(chunks.map((c) => c.text), sure, (ids) => listen.tokenizer.decode(ids, { skip_special_tokens: true }));
    answer({ language, words: chunks.map(({ text, timestamp: [at, end] }, i) => ({ text, at, end: end ?? at + 0.3, sure: rated[i] })) });
  } catch (e) {
    answer({ error: e instanceof Error ? e.message : String(e) });
  }
};
