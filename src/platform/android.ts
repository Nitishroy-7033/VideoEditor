// Android: Capacitor Filesystem saves into Documents.
import { Filesystem, Directory } from '@capacitor/filesystem';
import { memoryFile } from './memory';
import type { PlatformAdapter } from './types';

function toBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export const androidAdapter: PlatformAdapter = {
  name: 'android',
  async save(name) {
    const path = name.replace(/[<>:"/\\|?*]/g, '_').replace(/(\.\w+)$/, `_${Date.now()}$1`);
    return memoryFile(async (data) => (await Filesystem.writeFile({ path, data: toBase64(data), directory: Directory.Documents })).uri);
  },
};
