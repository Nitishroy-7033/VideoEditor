// Desktop: the Electron main process asks for the place and writes straight to the disk, so any size works.
import type { PlatformAdapter } from './types';

interface DesktopBridge {
  saveOpen(name: string): Promise<number | null>;
  saveWrite(id: number, data: Uint8Array, position: number): Promise<void>;
  saveEnd(id: number, keep: boolean): Promise<string>;
  reveal(id: number): void;
  zoom(factor: number): void;
  windowDo(what: 'minimize' | 'large' | 'close'): void;
  onLarge(cb: (large: boolean) => void): () => void;
}

declare global {
  interface Window { desktop?: DesktopBridge }
}

/** The error of the main process has a technical text, so the user gets a plain one. */
const plain = <T,>(work: Promise<T>, text: string): Promise<T> => work.catch((cause) => { throw new Error(text, { cause }); });

export const desktopAdapter = (bridge: DesktopBridge): PlatformAdapter => ({
  name: 'desktop',
  async save(name) {
    const id = await plain(bridge.saveOpen(name), 'Nothing can be saved in this folder');
    if (id === null) return null;
    return {
      write: (data, position) => plain(bridge.saveWrite(id, data, position), 'The disk is full or was removed'),
      done: () => plain(bridge.saveEnd(id, true), 'The file with this name is in use. Close it or choose another name'),
      cancel: async () => { await bridge.saveEnd(id, false); },
      reveal: () => bridge.reveal(id),
    };
  },
});
