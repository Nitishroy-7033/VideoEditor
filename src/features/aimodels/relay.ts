// A worker cannot reach the app data folder. It asks the page for each file of its model, and the page keeps or downloads it.
import type { ModelId } from './models';
import { modelFile } from './store';
import type { Progress } from './ask';

interface Need { needFile: { id: number; url: string; name: string } }

/** Answers the file questions of a worker that uses `routeFetch`. `progress` follows the current download. */
export function relayFiles(worker: Worker, model: ModelId, progress: { on: Progress }) {
  worker.addEventListener('message', (e: MessageEvent<Need>) => {
    const need = e.data?.needFile;
    if (!need) return;
    modelFile(model, need.name, need.url, (done) => progress.on(done, need.name)).then(
      (bytes) => worker.postMessage({ fileFor: need.id, bytes }, [bytes.buffer]),
      (err: Error) => worker.postMessage({ fileFor: need.id, error: err.message }),
    );
  });
}
