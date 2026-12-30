// The studio as things outside of the record view see it: the remote control, and the programs and panels of plugins.
// Plain data and names of actions only. The rules are version 1 for plugins (docs/plugins/), so a name here is never changed or taken away.
import type { Answer } from '../../platform/desktop.ts';

/** `on`: it is seen or heard in this scene. */
export interface StudioItem { id: string; name: string; kind: string; on: boolean }
/** Something with a picture, a sound or a text, in any scene. `volume`: 1 is as it comes in, 2 is twice as loud. */
export interface StudioInput { id: string; name: string; kind: string; sound: boolean; muted: boolean; volume: number; text?: string }
/** Every `since` is a moment as `Date.now()`, or 0. There is never a stream key in here. */
export interface StudioState {
  /** The top layer of a scene comes first. */
  scenes: { id: string; name: string; items: StudioItem[] }[];
  scene: string;
  /** Studio mode: the scene that is ready, or null. */
  next: string | null;
  studioMode: boolean;
  move: { kind: string; ms: number };
  moves: { id: string; name: string }[];
  inputs: StudioInput[];
  live: { phase: 'off' | 'starting' | 'live' | 'ending'; since: number; fps: number; left: number; sent: number };
  record: { on: boolean; paused: boolean; since: number };
  video: { width: number; height: number; fps: number };
}

/** What the record view can do. A text that comes back says why it did not. */
type Done = string | void | Promise<string | void>;
export interface Hands {
  showScene(id: string): Done; nextScene(id: string): Done; switchScene(): Done; studioMode(on: boolean): Done;
  setMove(move: { kind?: string; ms?: number }): Done;
  setText(id: string, text: string): Done; mute(id: string, on: boolean): Done; volume(id: string, volume: number): Done; showSource(id: string, on: boolean): Done;
  goLive(): Done; endLive(): Done; record(): Done; stop(): Done; pause(): Done; resume(): Done; mark(): Done;
}

const LONGEST_TEXT = 2000;
class No extends Error {}
const no = (text: string): never => { throw new No(text); };

/** The names that `oneclick.do` knows. Scenes, sources and movements can be told by their id or by their name. */
const ACTIONS: Record<string, (s: StudioState, h: Hands, args: unknown[]) => Done> = {
  'scene.show': (s, h, [scene]) => h.showScene(sceneOf(s, scene)),
  'scene.next': (s, h, [scene]) => (s.studioMode ? h.nextScene(sceneOf(s, scene)) : 'Studio mode is off'),
  'scene.switch': (s, h) => (s.next ? h.switchScene() : 'No scene is ready'),
  'studio.mode': (_s, h, [on]) => h.studioMode(flag(on)),
  'move.set': (s, h, [move]) => {
    const { kind, ms } = (move && typeof move === 'object' ? move : {}) as { kind?: unknown; ms?: unknown };
    const found = kind === undefined ? undefined : s.moves.find((m) => m.id === kind) ?? s.moves.find((m) => m.name === kind) ?? no(`There is no movement "${String(kind)}"`);
    if (ms !== undefined && !(typeof ms === 'number' && ms >= 0 && ms <= 3000)) no('A movement takes 0 to 3000 milliseconds');
    return h.setMove({ ...(found && { kind: found.id }), ...(ms !== undefined && { ms: ms as number }) });
  },
  'text.set': (s, h, [input, text]) => {
    const found = inputOf(s, input);
    if (found.text === undefined) return `"${found.name}" is not a text`;
    return typeof text === 'string' ? h.setText(found.id, text.slice(0, LONGEST_TEXT)) : 'The new text is missing';
  },
  'sound.mute': (s, h, [input, on]) => h.mute(soundOf(s, input).id, flag(on)),
  'sound.volume': (s, h, [input, volume]) => (typeof volume === 'number' && volume >= 0 && volume <= 2 ? h.volume(soundOf(s, input).id, volume) : 'A volume goes from 0 to 2'),
  'source.show': (s, h, [input, on]) => {
    const { items } = s.scenes.find((x) => x.id === s.scene)!;
    const found = items.find((i) => i.id === input) ?? items.find((i) => i.name === input) ?? no(`There is no source "${String(input)}" in this scene`);
    return h.showSource(found.id, flag(on));
  },
  'live.start': (s, h) => (s.live.phase === 'off' ? h.goLive() : 'You are live already'),
  'live.end': (s, h) => (s.live.phase === 'off' ? 'You are not live' : h.endLive()),
  'record.start': (s, h) => (s.record.on ? 'A recording runs already' : h.record()),
  'record.stop': (s, h) => (s.record.on ? h.stop() : 'No recording runs'),
  'record.pause': (s, h) => (!s.record.on ? 'No recording runs' : s.record.paused ? 'It is paused already' : h.pause()),
  'record.resume': (s, h) => (s.record.paused ? h.resume() : 'It is not paused'),
  'record.mark': (s, h) => (s.record.on ? h.mark() : 'No recording runs'),
};
const flag = (v: unknown) => (typeof v === 'boolean' ? v : no('It needs true or false'));
const sceneOf = (s: StudioState, by: unknown) => (s.scenes.find((x) => x.id === by) ?? s.scenes.find((x) => x.name === by) ?? no(`There is no scene "${String(by)}"`)).id;
const inputOf = (s: StudioState, by: unknown): StudioInput => s.inputs.find((x) => x.id === by) ?? s.inputs.find((x) => x.name === by) ?? no(`There is no source "${String(by)}"`);
const soundOf = (s: StudioState, by: unknown) => { const i = inputOf(s, by); return i.sound ? i : no(`"${i.name}" has no sound`); };
export const actionNames = Object.keys(ACTIONS);

/** Does one action. It never fails: what does not work is told as a text for people. */
export async function act(s: StudioState | null, h: Hands, what: string, args: unknown[]): Promise<Answer> {
  if (!s) return { error: 'Open Record or Go live in OneClick first' };
  if (!Object.hasOwn(ACTIONS, what)) return { error: `OneClick does not know "${what}"` };
  try {
    const why = await ACTIONS[what](s, h, args);
    return why ? { error: why } : { value: null };
  } catch (e) { return { error: e instanceof No ? e.message : 'It did not work' }; }
}

/** The same name twice cannot be told apart from outside, so the second one gets a number. */
export function named<T extends { name: string }>(list: T[]): T[] {
  const used = new Set<string>();
  return list.map((x) => {
    let { name } = x;
    for (let n = 2; used.has(name); n++) name = `${x.name} ${n}`;
    used.add(name);
    return name === x.name ? x : { ...x, name };
  });
}
