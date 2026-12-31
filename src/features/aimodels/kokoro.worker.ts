// Kokoro-82M reads a text aloud. It runs here, so the screen stays smooth. Its files come through the page (route.ts).
/// <reference lib="webworker" />
import type { KokoroTTS } from 'kokoro-js';
// Kokoro brings its own copy of the AI library, with its own engine. These are its files, from the app itself.
import wasm from '../../../node_modules/kokoro-js/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm?url';
import mjs from '../../../node_modules/kokoro-js/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs?url';
import { KOKORO_REPO, keptName, scriptParts } from './models';
import { routeFetch } from './route';

routeFetch((url) => keptName(url, KOKORO_REPO));

let tts: Promise<KokoroTTS> | null = null;
async function start() {
  const kokoro = await import('kokoro-js');
  kokoro.env.wasmPaths = { wasm, mjs } as unknown as string;
  return kokoro.KokoroTTS.from_pretrained(KOKORO_REPO, { dtype: 'q8', device: 'wasm' });
}
const ready = () => (tts ??= start().catch((e) => { tts = null; throw e; }));

type Ask = { load: true } | { say: string; voice: string; speed: number };
self.onmessage = async (e: MessageEvent<Ask & { fileFor?: number }>) => {
  const d = e.data;
  if (typeof d.fileFor === 'number') return; // an answer for route.ts
  try {
    const t = await ready();
    if ('load' in d) return self.postMessage({ ready: true });
    const parts = scriptParts(d.say);
    const sounds: Float32Array[] = [];
    let rate = 24000;
    for (const [i, part] of parts.entries()) {
      const out = await t.generate(part, { voice: d.voice as 'af_heart', speed: d.speed });
      rate = out.sampling_rate;
      sounds.push(out.audio, new Float32Array(Math.round(rate * 0.25))); // a short rest between sentences
      self.postMessage({ step: (i + 1) / parts.length });
    }
    const all = new Float32Array(sounds.reduce((n, s) => n + s.length, 0));
    let at = 0;
    for (const s of sounds) { all.set(s, at); at += s.length; }
    self.postMessage({ sound: all, rate }, [all.buffer]);
  } catch (err) {
    self.postMessage({ error: (err as Error).message || String(err) });
  }
};
