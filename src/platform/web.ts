// Plain browser: a normal download.
import { memoryFile } from './memory';
import type { PlatformAdapter } from './types';

export const webAdapter: PlatformAdapter = {
  name: 'web',
  async save(name, type) {
    const give = (blob: Blob, as: string) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = as;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return 'Downloads';
    };
    return {
      ...memoryFile(async (data) => give(new Blob([data], { type }), name)),
      also: async (ending, text) => give(new Blob([text], { type: 'text/plain' }), `${name.replace(/\.\w+$/, '')}${ending}`),
    };
  },
};
