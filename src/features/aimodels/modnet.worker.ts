// MODNet finds the person (or the main thing) in a picture, with soft edges. Its files come through the page (route.ts).
/// <reference lib="webworker" />
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { keptName, MODNET_REPO } from './models';
import { routeFetch } from './route';

routeFetch((url) => keptName(url, MODNET_REPO));

/** The side of the answer: as the masks of engine/vision.ts. */
const OUT = 256;

async function start() {
  const t = await import('@huggingface/transformers');
  t.env.allowLocalModels = false;
  t.env.useBrowserCache = false; // the page keeps the files
  t.env.backends.onnx.wasm!.wasmPaths = { wasm };
  t.env.backends.onnx.wasm!.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1;
  const [model, processor] = await Promise.all([t.AutoModel.from_pretrained(MODNET_REPO, { dtype: 'q8', device: 'wasm' }), t.AutoProcessor.from_pretrained(MODNET_REPO)]);
  return { t, model, processor };
}
let ready: ReturnType<typeof start> | null = null;
const load = () => (ready ??= start().catch((e) => { ready = null; throw e; }));

type Ask = { load: true; id: number } | { id: number; width: number; height: number; pixels: Uint8ClampedArray };
self.onmessage = async (e: MessageEvent<Ask & { fileFor?: number }>) => {
  const d = e.data;
  if (typeof d.fileFor === 'number') return;
  try {
    const { t, model, processor } = await load();
    if ('load' in d) return self.postMessage({ id: d.id, ready: true });
    const { pixel_values } = await processor(new t.RawImage(d.pixels, d.width, d.height, 4));
    const out = await model({ input: pixel_values });
    const matte = (out.output ?? Object.values(out)[0]) as { dims: number[]; data: Float32Array };
    const [h, w] = matte.dims.slice(-2);
    const sure = new Float32Array(OUT * OUT);
    for (let y = 0; y < OUT; y++) for (let x = 0; x < OUT; x++) sure[y * OUT + x] = matte.data[Math.floor((y * h) / OUT) * w + Math.floor((x * w) / OUT)];
    self.postMessage({ id: d.id, sure }, [sure.buffer]);
  } catch (err) {
    self.postMessage({ id: d.id, error: (err as Error).message || String(err) });
  }
};
