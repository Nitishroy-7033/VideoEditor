// Plain browser: a normal download.
import { memoryFile } from './memory';
import type { PlatformAdapter } from './types';

export const webAdapter: PlatformAdapter = {
  name: 'web',
  async save(name, type) {
    return memoryFile(async (data) => {
      const url = URL.createObjectURL(new Blob([data], { type }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return 'Downloads';
    });
  },
};
