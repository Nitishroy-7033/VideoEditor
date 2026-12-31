// AI models that are downloaded once on the first use: text to voice (Kokoro), noise removal (RNNoise, DeepFilterNet) and finding people (MODNet).
import { giveNoiseAi } from '../../engine/effects';
import { giveBestPeople, givePeopleWay } from '../../engine/vision';
import { readSettings } from '../record';
import { findMatte, loadMatte } from './matte';
import { loadNoiseAi, noiseNode } from './noise';

export { AskModel } from './AskModel';
export { ModelList } from './ModelList';
export { TextToVoice } from './TextToVoice';
export { canDub, dubTrack, DubVoice, type DubTrack } from './DubVoice';
export { speak } from './voice';
export type { VoiceId } from './models';
export { fitSpeed, dubLines } from './dub';
export { cleanStream, NOISE_NAMES, prepareNoiseAi, type NoiseAi } from './noise';
export { loadMatte } from './matte';
export { MODELS, scriptParts, toWav, keptName, VOICES, type ModelId } from './models';

/** Gives the models to the engine. Called once at the start of the app. */
export function connectAiModels() {
  giveNoiseAi({ load: loadNoiseAi, node: noiseNode });
  giveBestPeople({ load: loadMatte, find: findMatte });
  givePeopleWay(() => readSettings().peopleBy === 'best');
}
