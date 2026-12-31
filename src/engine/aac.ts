// AAC for computers that cannot write it themselves, as Linux and some phones. The encoder comes with the app and is loaded only when it is needed.
import { canEncodeAudio } from 'mediabunny';

let ready: Promise<void> | undefined;
/** Call this before asking whether AAC works. After it, `canEncodeAudio('aac')` is true on every device that can run the encoder. */
export const readyAac = () => (ready ??= (async () => {
  if (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 128000 })) return;
  (await import('@mediabunny/aac-encoder')).registerAacEncoder();
})().catch(() => { ready = undefined; })); // not loaded: another codec is used, and the next export tries again
