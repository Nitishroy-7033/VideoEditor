// The page side of the AI in electron/brain.cjs: is it there, get it, ask it.
import type { Ask } from './pick';

const desk = () => (typeof window !== 'undefined' ? window.desktop : undefined);
/** Only the desktop app can run it. */
export const canThink = () => !!desk()?.brainAsk;
/** `left`: bytes that are still to download. */
export const brainState = async () => (await desk()?.brainState?.()) ?? { can: false, ready: false, left: 0, size: 0 };

/** Runs a job of the AI. To stop it means to stop its program. */
async function until<T>(signal: AbortSignal, job: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const stop = () => desk()?.brainStop?.();
  signal.addEventListener('abort', stop, { once: true });
  try { return await job(); } catch (e) {
    signal.throwIfAborted();
    // Electron puts the name of its channel in front of the message.
    throw new Error((e as Error).message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''));
  } finally { signal.removeEventListener('abort', stop); }
}

/** Downloads what is missing. It goes on where an earlier download stopped. */
export async function getBrain(signal: AbortSignal, told: (text: string, done: number) => void): Promise<void> {
  const off = desk()!.onBrain!(({ done, checking }) => told(checking ? 'Checking the download' : 'Downloading the AI', done));
  try { await until(signal, () => desk()!.brainGet!()); } finally { off(); }
}
export const deleteBrain = async () => { await desk()?.brainDelete?.(); };
export const startBrain = (signal: AbortSignal) => until(signal, () => desk()!.brainStart!());
/** Gives its memory back to the computer. */
export const endBrain = () => desk()?.brainStop?.();
/** `pictures`: JPEG files as data addresses. */
export const askBrain = (ask: Ask, signal: AbortSignal, pictures: string[] = []) => until(signal, () => desk()!.brainAsk!({
  messages: [{ role: 'user', content: pictures.length ? [...pictures.map((url) => ({ type: 'image_url', image_url: { url } })), { type: 'text', text: ask.text }] : ask.text }],
  schema: ask.schema, most: ask.most,
}));
