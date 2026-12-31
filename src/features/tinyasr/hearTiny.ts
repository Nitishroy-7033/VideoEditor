// Listens to a part of the project with TinyASR. It gives the same words with times as the Whisper models do.
import type { Heard, Hearing } from '../../engine/speech';
import { lower, quietEnd } from '../../engine/speech';
import { Mixer } from '../../engine/exporter';
import type { Media } from '../../model/media';
import { totalLength, type Project } from '../../model/project';
import { tinyLanguage, VAD } from './packs';
import { modelFile } from './store';
import type { TinyAnswer, TinyAsk } from './tinyasr.worker';
import { toHeard } from './words';

const PIECE = 60; // seconds of sound sent at once; the library finds the pauses itself
const RATE = 16000;

/** `language`: one of TINY_LANGUAGES. `onProgress` tells what is going on and how far it is, 0 to 1. */
export async function hearTiny(p: Project, mediaOf: (id?: string) => Media | undefined, language: string | undefined, signal: AbortSignal, onProgress: (text: string, done: number) => void, { from: begin = 0, to: stop = Infinity, onLanguage }: Hearing = {}): Promise<Heard[]> {
  const lang = tinyLanguage(language);
  const mixer = new Mixer(p, mediaOf);
  const worker = new Worker(new URL('./tinyasr.worker.ts', import.meta.url), { type: 'module' });
  const ask = (message: TinyAsk, move: Transferable[] = []) => new Promise<TinyAnswer>((done, failed) => {
    signal.addEventListener('abort', () => failed(signal.reason), { once: true });
    worker.onerror = (e) => failed(new Error(e.message || 'The speech model did not start'));
    worker.onmessage = ({ data }: MessageEvent<TinyAnswer>) => ('error' in data ? failed(new Error(data.error)) : done(data));
    worker.postMessage(message, move);
  });
  try {
    if (!(await mixer.open())) throw new Error('There is no sound in this project');
    const loading = `Loading the ${lang.name} speech model`;
    onProgress(loading, 0);
    const vad = await modelFile(VAD.file, VAD.from, signal, (d) => onProgress(loading, d * 0.05));
    await ask({ vad }, [vad.buffer]);
    const bytes = await modelFile(lang.pack.file, lang.pack.file, signal, (d) => onProgress(loading, 0.05 + d * 0.95));
    await ask({ model: lang.pack.file, bytes }, [bytes.buffer]);
    onLanguage?.(lang.code);
    const total = Math.min(stop, totalLength(p));
    const heard: Heard[] = [];
    for (let from = begin; from < total - 0.05;) {
      signal.throwIfAborted();
      onProgress('Listening', (from - begin) / (total - begin));
      const to = Math.min(total, from + PIECE);
      let sound = await lower(await mixer.piece(from, to));
      if (to < total) sound = sound.slice(0, quietEnd(sound)); // no word is cut in two
      const next = from + Math.max(1, sound.length / RATE);
      const got = await ask({ sound, model: lang.pack.file, lang: lang.as }, [sound.buffer]);
      if (!('words' in got)) throw new Error('The speech model gave no answer');
      heard.push(...toHeard(got.words, from));
      from = next;
    }
    return heard;
  } finally {
    worker.terminate();
    mixer.close();
  }
}

