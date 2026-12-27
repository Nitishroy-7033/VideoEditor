// Desktop: the Electron main process asks for the place and writes straight to the disk, so any size works.
import type { PlatformAdapter, SaveFile } from './types';

interface DesktopBridge {
  saveOpen(name: string): Promise<number | null>;
  saveFolder(names: string[]): Promise<number[] | null>;
  saveWrite(id: number, data: Uint8Array, position: number): Promise<void>;
  saveEnd(id: number, keep: boolean): Promise<string>;
  /** Writes a text file next to the finished file. Gives its place. */
  saveBeside(id: number, text: string): Promise<string>;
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

const fileOf = (bridge: DesktopBridge, id: number): SaveFile => ({
  write: (data, position) => plain(bridge.saveWrite(id, data, position), 'The disk is full or was removed'),
  done: () => plain(bridge.saveEnd(id, true), 'The file with this name is in use. Close it or choose another name'),
  cancel: async () => { await bridge.saveEnd(id, false); },
  reveal: () => bridge.reveal(id),
  beside: (text) => bridge.saveBeside(id, text),
});

export const desktopAdapter = (bridge: DesktopBridge): PlatformAdapter => ({
  name: 'desktop',
  async save(name) {
    const id = await plain(bridge.saveOpen(name), 'Nothing can be saved in this folder');
    return id === null ? null : fileOf(bridge, id);
  },
  async saveMany(names) {
    const ids = await plain(bridge.saveFolder(names), 'Nothing can be saved in this folder');
    return ids && ids.map((id) => fileOf(bridge, id));
  },
});
