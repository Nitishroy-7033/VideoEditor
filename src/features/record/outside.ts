// The record view for things outside of it: what the remote control and plugins see, and what they may do.
import type { Editor } from '../../editor/useEditor';
import { offered } from '../../model/plugins';
import { RATIOS, updateTrack } from '../../model/project';
import { liveLook } from '../live';
import { named, useStudio, type Hands, type StudioInput, type StudioItem, type StudioState } from '../remote';
import type { Extra } from './extras';
import type { OnAir } from './onAir';
import { MOVES, type Move, type SceneOf } from './scenes';
import type { Record_ } from './useRecord';

/** A moment of `performance.now()` as `Date.now()`. It is the same number each time. */
const moment = (at: number) => Math.round(performance.timeOrigin + at);

function stateOf(ed: Editor, rec: Record_, air: OnAir): StudioState {
  const { studio, project } = ed;
  const { scenes, extras } = rec;
  const { live } = air;
  const layers = project.tracks.filter((t) => t.source && !t.cut);
  const kindOf = (device: string) => studio.sources.find((s) => s.id === device)?.kind ?? device.split(':')[0];
  // The scene that is shown is known from the view itself, because it may have changed just now.
  const list = scenes.list.map((s): SceneOf => (s.id === scenes.on ? { ...s, sources: layers.filter((t) => !t.source!.kept).map((t) => t.source!), extras } : s));
  const inputs = new Map<string, StudioInput>();
  for (const s of list) {
    for (const k of s.sources) {
      if (inputs.has(k.device)) continue;
      const t = layers.find((x) => x.source!.device === k.device);
      inputs.set(k.device, { id: k.device, name: k.name, kind: kindOf(k.device), sound: !!k.sound, muted: !!t?.muted, volume: t?.volume ?? 1 });
    }
    for (const x of s.extras) if (!inputs.has(x.id)) inputs.set(x.id, { id: x.id, name: x.name, kind: x.kind, sound: false, muted: false, volume: 1, ...(x.kind === 'text' && { text: x.text ?? '' }) });
  }
  const all = named([...inputs.values()]);
  const item = (id: string, off?: boolean): StudioItem => { const i = all.find((x) => x.id === id)!; return { id, name: i.name, kind: i.kind, on: !off }; };
  const { running } = studio;
  const pauses = running?.clock.pauses.reduce((sum, p) => sum + (p.to === undefined ? 0 : p.to - p.from), 0) ?? 0;
  const look = liveLook(live.settings, live.chosen.map((p) => p.kind));
  const { format } = air;
  const isLive = air.mode === 'live';
  const [w, h] = isLive ? (live.settings.shape === 'tall' ? [9, 16] : [16, 9]) : (RATIOS.includes(project.ratio) ? project.ratio : '16:9').split(':').map(Number);
  const short = isLive ? look.size : rec.settings.size || 1080;
  const long = Math.round((short * Math.max(w, h)) / Math.min(w, h) / 2) * 2;
  return {
    // What was added last lies on top.
    scenes: named(list.map((s) => ({ id: s.id, name: s.name, items: [...[...s.extras].reverse().map((x) => item(x.id, x.off)), ...s.sources.map((k) => item(k.device, k.off))] }))),
    scene: scenes.on, next: scenes.studioMode ? scenes.next?.id ?? null : null, studioMode: isLive && scenes.studioMode,
    move: { kind: scenes.move.kind, ms: scenes.move.ms },
    moves: named([...MOVES.map(([id, name]) => ({ id: id as string, name: name as string })), ...offered('moves').map(({ id, name }) => ({ id, name }))]),
    inputs: all,
    live: { phase: live.phase, since: live.phase === 'live' ? moment(live.since) : 0, fps: live.stats?.fps ?? 0, left: live.stats?.left ?? 0, sent: live.stats?.sent ?? 0 },
    record: { on: !!running, paused: rec.paused, since: running ? moment(running.clock.begun + pauses) : 0 },
    video: { width: format?.width ?? (w >= h ? long : short), height: format?.height ?? (w >= h ? short : long), fps: isLive ? look.fps : rec.settings.fps },
  };
}

function handsOf(ed: Editor, rec: Record_, air: OnAir): Hands {
  const { scenes } = rec;
  const { studio } = ed;
  const { live } = air;
  const still = () => (rec.counting > 0 ? 'The countdown runs' : studio.saving ? 'The recording is being saved' : undefined);
  const layerOf = (device: string) => ed.now().tracks.find((t) => t.source?.device === device && !t.cut);
  const extraOf = (id: string): Extra | undefined => rec.extras.find((x) => x.id === id);
  const track = (device: string, patch: Parameters<typeof updateTrack>[2], group: string) => {
    const t = layerOf(device);
    if (!t) return 'This source is not connected';
    ed.change((p) => updateTrack(p, t.id, patch), `${t.id}:${group}`);
  };
  return {
    showScene: (id) => still() ?? scenes.choose(id),
    nextScene: (id) => scenes.pick(id),
    switchScene: () => scenes.switchNow(),
    studioMode: (on) => (air.mode === 'live' ? scenes.setStudio(on) : 'Studio mode is only there for streaming'),
    setMove: (move) => scenes.setMove(move as Partial<Move>),
    setText: (id, text) => (extraOf(id) ? rec.editExtra(id, { text }) : scenes.editExtra(id, { text })),
    mute: (id, on) => track(id, { muted: on }, 'mute'),
    volume: (id, v) => track(id, { volume: v === 1 ? undefined : v }, 'volume'),
    showSource: (id, on) => {
      if (extraOf(id)) return rec.editExtra(id, { off: on ? undefined : true });
      const t = layerOf(id);
      return t ? rec.editSource(t.id, { off: on ? undefined : true }) : 'This source is not connected';
    },
    goLive() {
      if (studio.running || rec.busy) return 'Stop the recording first';
      if (!live.chosen.some((p) => p.ready)) return live.chosen.length ? 'The stream key is missing' : 'Choose a platform first';
      if (!air.ready) return 'Nothing is seen or heard yet. Add a source first';
      air.setMode('live');
      // It can take long until a platform takes it. The state tells when it is live.
      void air.start(live.settings.keep === 'ask' ? live.settings.last : live.settings.keep === 'always');
    },
    endLive: () => { void air.end(); },
    async record() {
      const why = still();
      if (why) return why;
      if (live.phase === 'starting' || live.phase === 'ending') return 'Wait until the stream has started or ended';
      if (!rec.tracks.some((t) => !t.source!.off)) return 'Add a source first';
      if (live.phase === 'live') return air.recordToo();
      air.setMode('record');
      void rec.start();
    },
    stop: () => { void rec.stop(); },
    pause: () => studio.pause(),
    resume: () => studio.resume(),
    mark: () => rec.mark(),
  };
}

export const useOutside = (ed: Editor, rec: Record_, air: OnAir) => useStudio(stateOf(ed, rec, air), handsOf(ed, rec, air));
