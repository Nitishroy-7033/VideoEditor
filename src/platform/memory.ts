import type { SaveFile } from './types';

/** Collects a file in memory, for platforms that can only save a finished one. */
export function memoryFile(finish: (data: Uint8Array<ArrayBuffer>) => Promise<string>): SaveFile {
  let parts: { data: Uint8Array; position: number }[] = [];
  /** All of it in one piece, which then takes the place of the parts. */
  const whole = () => {
    if (parts.length === 1 && !parts[0].position) return parts[0].data as Uint8Array<ArrayBuffer>;
    const out = new Uint8Array(parts.reduce((n, p) => Math.max(n, p.position + p.data.length), 0));
    for (const p of parts) out.set(p.data, p.position);
    parts = [{ data: out, position: 0 }];
    return out;
  };
  return {
    async write(data, position) { parts.push({ data: data.slice(), position }); },
    async read(position, length) { return whole().subarray(position, position + length); },
    async done() {
      const out = whole();
      parts = [];
      return finish(out);
    },
    async cancel() { parts = []; },
  };
}
