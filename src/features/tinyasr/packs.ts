// Which TinyASR model pack knows which language. Each pack is one download of 30 to 34 MB and is kept after that.
export interface Pack { file: string; mb: number }

/** The languages offered first, with the pack that writes them and the code the pack takes. */
export const TINY_LANGUAGES = [
  { code: 'en', name: 'English', pack: { file: 'en-ru-uk.tzf', mb: 33.4 }, as: 'en' },
  { code: 'es', name: 'Spanish', pack: { file: 'en-es-it-pt.tzf', mb: 32.2 }, as: 'es' },
  { code: 'hi', name: 'Hindi', pack: { file: 'hi-mr-ur.tzf', mb: 31.8 }, as: 'hi' },
  { code: 'fr', name: 'French', pack: { file: 'fr-de.tzf', mb: 32.3 }, as: 'fr' },
] as const;

export type TinyLanguage = (typeof TINY_LANGUAGES)[number]['code'];
export const tinyLanguage = (code?: string) => TINY_LANGUAGES.find((l) => l.code === code) ?? TINY_LANGUAGES[0];

/** Where the packs come from. */
export const BASE = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/';
/** The voice finder that every pack needs. */
export const VAD = { file: 'silero-vad.onnx', from: 'silero_vad.onnx', mb: 1.9 };
