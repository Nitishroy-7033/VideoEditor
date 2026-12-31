// Text to voice on the page side: one worker for the whole app, one text at a time.
import { needModel, type Progress } from './ask';
import type { VoiceId } from './models';
import { relayFiles } from './relay';

let worker: Worker | null = null;
const progress: { on: Progress } = { on: () => {} };
function workerOf() {
  if (!worker) {
    worker = new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' });
    relayFiles(worker, 'kokoro', progress);
  }
  return worker;
}

type Reply = { ready?: true; step?: number; sound?: Float32Array; rate?: number; error?: string; needFile?: unknown };
let line: Promise<unknown> = Promise.resolve();
function call<T>(msg: object, onStep?: (done: number) => void): Promise<T> {
  const job = line.catch(() => {}).then(() => new Promise<T>((resolve, reject) => {
    const w = workerOf();
    const on = (e: MessageEvent<Reply>) => {
      const d = e.data;
      if (d.needFile) return;
      if (d.step !== undefined) return onStep?.(d.step);
      w.removeEventListener('message', on);
      if (d.error) reject(new Error(d.error)); else resolve(d as T);
    };
    w.addEventListener('message', on);
    w.postMessage(msg);
  }));
  line = job;
  return job;
}

/** Reads a text aloud with a voice of Kokoro. The first time it asks to download the model. */
export async function speak(text: string, voice: VoiceId, speed: number, onStep?: (done: number) => void): Promise<{ sound: Float32Array; rate: number }> {
  await needModel('kokoro', async (onProgress) => {
    progress.on = onProgress;
    try { await call({ load: true }); } finally { progress.on = () => {}; }
  });
  return call<{ sound: Float32Array; rate: number }>({ say: text, voice, speed }, onStep);
}
