// Listens to the sound of a project and writes down what is said. Nothing leaves the device.
import type { Media } from '../model/media';
import { totalLength, type Project } from '../model/project';
import { Mixer } from './exporter';
import type { Answer, Ask } from './speech.worker';

export const MODELS = { fast: 'onnx-community/whisper-tiny_timestamped', good: 'onnx-community/whisper-base_timestamped' };
export type Model = keyof typeof MODELS;
export interface Heard { text: string; at: number; end: number; /** How sure the model is, 0 to 1. */ sure?: number }
/** `from`, `to`: only this part. `onLanguage` tells which language was found. */
export interface Hearing { from?: number; to?: number; onLanguage?(code: string): void }

const RATE = 16000; // what the model expects
const MOST = 28; // seconds it can hear at once
const QUIET = 0.004;

const loud = (data: Float32Array, from: number, to: number) => { let sum = 0; for (let i = from; i < to; i++) sum += data[i] ** 2; return Math.sqrt(sum / Math.max(1, to - from)); };

/** Where to cut: the quietest moment in the last third, so no word is cut in two. */
export function quietEnd(data: Float32Array): number {
  const step = RATE / 10;
  let best = data.length;
  let least = Infinity;
  for (let i = Math.floor(data.length * 0.66); i + step <= data.length; i += step) {
    const v = loud(data, i, i + step);
    if (v < least) { least = v; best = i + step / 2; }
  }
  return Math.round(best);
}

export async function lower(sound: AudioBuffer): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.round(sound.duration * RATE)), RATE);
  const source = ctx.createBufferSource();
  source.buffer = sound;
  source.connect(ctx.destination);
  source.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/** `onProgress` tells what is going on and how far it is, 0 to 1. */
export async function hear(p: Project, mediaOf: (id?: string) => Media | undefined, model: Model, language: string | undefined, signal: AbortSignal, onProgress: (text: string, done: number) => void, { from: start = 0, to: stop = Infinity, onLanguage }: Hearing = {}): Promise<Heard[]> {
  const mixer = new Mixer(p, mediaOf);
  const worker = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
  try {
    if (!(await mixer.open())) throw new Error('There is no sound in this project');
    const ask = (message: Ask) => new Promise<Answer>((done, failed) => {
      signal.addEventListener('abort', () => failed(signal.reason), { once: true });
      worker.onerror = (e) => failed(new Error(e.message || 'The speech model did not start'));
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if ('loading' in data) onProgress('Loading the speech model', data.loading);
        else if ('error' in data) failed(new Error(data.error));
        else done(data);
      };
      worker.postMessage(message);
    });
    onProgress('Loading the speech model', 0);
    await ask({ load: MODELS[model] });
    const total = Math.min(stop, totalLength(p));
    const heard: Heard[] = [];
    for (let from = start; from < total - 0.05;) {
      signal.throwIfAborted();
      onProgress('Listening', (from - start) / (total - start));
      const to = Math.min(total, from + MOST);
      let sound = await lower(await mixer.piece(from, to));
      if (to < total) sound = sound.slice(0, quietEnd(sound));
      // The model invents words when nothing is said.
      if (loud(sound, 0, sound.length) > QUIET) {
        const got = await ask({ sound, language });
        if (!('words' in got)) throw new Error('The speech model gave no answer');
        onLanguage?.(got.language);
        for (const w of got.words) if (!/^\s*[[(♪*]/.test(w.text)) heard.push({ text: w.text, at: from + w.at, end: from + w.end, sure: w.sure });
      }
      from += Math.max(1, sound.length / RATE);
    }
    return heard;
  } finally {
    worker.terminate();
    mixer.close();
  }
}
