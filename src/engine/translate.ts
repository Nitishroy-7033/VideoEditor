// Translates subtitles on this device. No text is sent anywhere; only the model comes from the internet, once.
import type { Answer, Ask } from './translate.worker';

const LARGE = 'Xenova/m2m100_418M';
/** Small models that know one pair. They are quick and good at it. */
const PAIRS = new Set(['ar-en', 'de-en', 'de-es', 'de-fr', 'en-ar', 'en-de', 'en-es', 'en-fr', 'en-hi', 'en-id', 'en-it', 'en-nl', 'en-ru', 'en-uk', 'en-vi', 'en-zh', 'es-de', 'es-en', 'es-fr', 'es-it', 'es-ru', 'fr-de', 'fr-en', 'fr-es', 'fr-ru', 'hi-en', 'id-en', 'it-en', 'it-es', 'it-fr', 'ja-en', 'ko-en', 'nl-en', 'nl-fr', 'pl-en', 'ru-en', 'ru-es', 'ru-fr', 'ru-uk', 'tr-en', 'uk-en', 'uk-ru', 'vi-en', 'zh-en']);

/** Languages the large model does not know. */
export const canTranslate = (from: string, to: string) => from !== to && (PAIRS.has(`${from}-${to}`) || (from !== 'te' && to !== 'te'));
export const modelFor = (from: string, to: string): { name: string; size: number } => (PAIRS.has(`${from}-${to}`) ? { name: `Xenova/opus-mt-${from}-${to}`, size: 110 } : { name: LARGE, size: 630 });

/** The texts in the other language, in the same order. */
export async function translate(texts: string[], from: string, to: string, signal: AbortSignal, onProgress: (text: string, done: number) => void): Promise<string[]> {
  if (!canTranslate(from, to)) throw new Error('This pair of languages cannot be translated on this device');
  const worker = new Worker(new URL('./translate.worker.ts', import.meta.url), { type: 'module' });
  try {
    const ask = (message: Ask) => new Promise<Answer>((done, failed) => {
      signal.addEventListener('abort', () => failed(signal.reason), { once: true });
      worker.onerror = (e) => failed(new Error(e.message || 'The translation model did not start'));
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if ('loading' in data) onProgress('Loading the translation model', data.loading);
        else if ('error' in data) failed(new Error(data.error));
        else done(data);
      };
      worker.postMessage(message);
    });
    onProgress('Loading the translation model', 0);
    await ask({ load: modelFor(from, to).name });
    const out: string[] = [];
    for (const text of texts) {
      signal.throwIfAborted();
      onProgress('Translating', out.length / texts.length);
      const got = await ask({ texts: [text.replace(/\s+/g, ' ')], from, to });
      if ('texts' in got) out.push(got.texts[0]);
    }
    return out;
  } finally {
    worker.terminate();
  }
}
