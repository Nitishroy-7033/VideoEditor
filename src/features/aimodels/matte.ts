// The page side of MODNet: one worker, one picture at a time.
import { needModel, type Progress } from './ask';
import { relayFiles } from './relay';

let worker: Worker | null = null;
const progress: { on: Progress } = { on: () => {} };
const waiting = new Map<number, { ok(v: Float32Array | null): void; bad(e: Error): void }>();
let count = 0;
function workerOf() {
  if (!worker) {
    worker = new Worker(new URL('./modnet.worker.ts', import.meta.url), { type: 'module' });
    relayFiles(worker, 'modnet', progress);
    worker.addEventListener('message', (e: MessageEvent<{ id?: number; sure?: Float32Array; ready?: true; error?: string }>) => {
      const d = e.data;
      if (typeof d.id !== 'number') return;
      const w = waiting.get(d.id);
      waiting.delete(d.id);
      if (d.error) w?.bad(new Error(d.error)); else w?.ok(d.sure ?? null);
    });
  }
  return worker;
}
function ask(msg: object, move: Transferable[] = []) {
  const id = ++count;
  return new Promise<Float32Array | null>((ok, bad) => { waiting.set(id, { ok, bad }); workerOf().postMessage({ ...msg, id }, move); });
}

let loaded: Promise<void> | null = null;
/** Makes sure that MODNet is there. The first time it asks to download it. */
export const loadMatte = () => (loaded ??= needModel('modnet', async (onProgress) => {
  progress.on = onProgress;
  try { await ask({ load: true }); } finally { progress.on = () => {}; }
}).catch((e) => { loaded = null; throw e; }));

/** How sure MODNet is of the person, for each pixel of a square of 256. */
export async function findMatte(image: ImageData): Promise<Float32Array> {
  await loadMatte();
  return (await ask({ width: image.width, height: image.height, pixels: image.data }, [image.data.buffer]))!;
}
