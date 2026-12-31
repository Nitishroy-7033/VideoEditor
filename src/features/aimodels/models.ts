// The AI models that the app downloads once, on the first use. Plain data and names, no browser parts.

export type ModelId = 'kokoro' | 'deepfilter' | 'modnet';
export interface ModelInfo { id: ModelId; name: string; use: string; mb: number; license: string }

export const MODELS: readonly ModelInfo[] = [
  { id: 'kokoro', name: 'Text to voice', use: 'Kokoro-82M, English voices', mb: 92, license: 'Apache 2.0' },
  { id: 'deepfilter', name: 'Best noise removal', use: 'DeepFilterNet3', mb: 34, license: 'MIT or Apache 2.0' },
  { id: 'modnet', name: 'Best background removal', use: 'MODNet', mb: 7, license: 'Apache 2.0' },
];
export const modelInfo = (id: ModelId) => MODELS.find((m) => m.id === id)!;

const HF = 'https://huggingface.co/';
export const KOKORO_REPO = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const MODNET_REPO = 'Xenova/modnet';
export const DEEPFILTER_WASM = 'https://cdn.jsdelivr.net/npm/@lofcz/deepfilternet-web@0.1.0/dist/df_bg.wasm';

/** The name a file of a model repository is kept as, or null when the address is not of that repository. One flat folder for each model. */
export function keptName(url: string, repo: string): string | null {
  const start = `${HF}${repo}/resolve/`;
  if (!url.startsWith(start)) return null;
  const rest = url.slice(start.length).split('?')[0];
  const path = rest.slice(rest.indexOf('/') + 1); // without the branch, as main
  const name = path.split('/').filter(Boolean).join('--');
  return /^[a-z0-9][a-z0-9_.-]{0,100}$/i.test(name) && !name.includes('..') ? name : null;
}

/** The voices of Kokoro that speak English well enough, by their grade. US first. */
export const VOICES = [
  ['af_heart', 'Heart', 'US, woman'], ['af_bella', 'Bella', 'US, woman'], ['af_nicole', 'Nicole', 'US, woman'], ['af_sarah', 'Sarah', 'US, woman'],
  ['am_michael', 'Michael', 'US, man'], ['am_fenrir', 'Fenrir', 'US, man'], ['am_puck', 'Puck', 'US, man'],
  ['bf_emma', 'Emma', 'UK, woman'], ['bf_isabella', 'Isabella', 'UK, woman'], ['bm_george', 'George', 'UK, man'], ['bm_fable', 'Fable', 'UK, man'],
] as const;
export type VoiceId = (typeof VOICES)[number][0];

/** A sound as a WAV file: 16 bit, one channel. */
export function toWav(samples: Float32Array, rate: number): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); out.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, 'data'); out.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) out.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return new Uint8Array(out.buffer);
}

/** Splits a script into parts that the voice reads one after the other. Kokoro reads at most about 500 sounds at once. */
export function scriptParts(text: string, most = 300): string[] {
  const parts: string[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    let now = '';
    for (const s of para.replace(/\s+/g, ' ').trim().match(/[^.!?]+[.!?]*\s*/g) ?? []) {
      if (now && now.length + s.length > most) { parts.push(now.trim()); now = ''; }
      now += s;
    }
    if (now.trim()) parts.push(now.trim());
  }
  return parts;
}
