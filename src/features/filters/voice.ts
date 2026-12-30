// The voice filter of one microphone in the live mixer: the same effects as a clip of the editor, so stream and recording sound alike.
import { loadEffects } from '../../engine/effects.ts';
import { Chain } from '../../engine/sound.ts';
import { newItem, type Effect, type VoiceFilter } from '../../model/project.ts';
import { voiceItem } from './filters.ts';

export interface Voice { input: AudioNode; set(v?: VoiceFilter, plugs?: Effect[]): void; close(): void }

/** From `input` through the effects to `out`. Effects that run on the audio thread come in once they are loaded. */
export function newVoice(ctx: AudioContext, out: AudioNode): Voice {
  const chain = new Chain(ctx, out);
  let told = '';
  let closed = false;
  return {
    input: chain.input,
    set(v, plugs) {
      const key = JSON.stringify([v, plugs]);
      if (key === told || closed) return;
      told = key;
      const item = newItem({ type: 'audio', name: 'Voice', ...voiceItem(v), plugs });
      chain.set(item, 0);
      void loadEffects(ctx, [item]).then(() => { if (!closed && told === key) chain.set(item, 0); }, () => {});
    },
    close() { closed = true; chain.close(); },
  };
}
