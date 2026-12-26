// Turns speech into words with their times. The model runs on this device; it is loaded once and then kept by the browser.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

env.allowLocalModels = false;
env.backends.onnx.wasm!.wasmPaths = { wasm }; // from the app itself, not from another server
env.backends.onnx.wasm!.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1;

export type Ask = { load: string } | { sound: Float32Array; language?: string };
export type Answer = { loading: number } | { ready: true } | { words: { text: string; at: number; end: number }[] } | { error: string };
const answer = (a: Answer) => self.postMessage(a);

let ready: Promise<AutomaticSpeechRecognitionPipeline>;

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
      return answer({ ready: true });
    }
    const listen = await ready;
    const found = await listen(data.sound, { return_timestamps: 'word', language: data.language, task: 'transcribe' });
    const { chunks = [] } = (Array.isArray(found) ? found[0] : found) as { chunks?: { text: string; timestamp: [number, number | null] }[] };
    answer({ words: chunks.map(({ text, timestamp: [at, end] }) => ({ text, at, end: end ?? at + 0.3 })) });
  } catch (e) {
    answer({ error: e instanceof Error ? e.message : String(e) });
  }
};
