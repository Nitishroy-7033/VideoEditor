// Live streaming in the record view: makes the scene from its sources, and runs the recording beside the stream when that is wanted.
import { useEffect, useState } from 'react';
import type { Editor } from '../../editor/useEditor';
import { totalLength } from '../../model/project';
import { fromRecording, toRecording, useLive, type OverOf, type Scene } from '../live';
import type { Extra } from './extras';
import { keepSide, lastSide, type Side } from './newRecording';
import { pictures, placeOf } from './places';
import type { Record_ } from './useRecord';

function sceneOf(ed: Editor, extras: Extra[]): Scene {
  const { project, studio } = ed;
  const streamOf = (device: string) => { const s = studio.sources.find((x) => x.id === device); return s?.state === 'on' ? s.stream : undefined; };
  const linked = project.tracks.filter((t) => t.source && !t.cut);
  const kindOf = (device: string) => studio.sources.find((x) => x.id === device)?.kind;
  return {
    color: project.background.color,
    // The list begins with the top layer.
    pictures: [...pictures(project)].reverse().flatMap((t) => { const stream = streamOf(t.source!.device); return stream ? [{ id: t.id, stream, place: placeOf(project, t), crop: t.source!.crop, seen: !t.source!.off }] : []; }),
    sounds: linked.flatMap((t) => { const stream = t.source!.sound ? streamOf(t.source!.device) : undefined; return stream ? [{ id: t.id, stream, on: !t.source!.off, mic: kindOf(t.source!.device) !== 'sound' }] : []; }),
    overs: extras.flatMap((x): OverOf[] => {
      const base = { id: x.id, place: x.place, seen: !x.off };
      if (x.kind === 'text') return [{ ...base, kind: 'text', text: x.text }];
      const files = (x.media ?? []).flatMap((id) => ed.library.find((f) => f.id === id) ?? []);
      if (!files.length) return [];
      return [{ ...base, kind: files[0].kind === 'audio' ? 'sound' : x.kind, urls: files.map((f) => f.url), shape: files[0].width / files[0].height || undefined, seconds: x.seconds }];
    }),
  };
}

export function useOnAir(ed: Editor, rec: Record_) {
  const [mode, setMode] = useState(lastSide);
  const scene = { ...sceneOf(ed, rec.extras), moved: rec.scenes.moved, move: rec.scenes.move };
  const { studio } = ed;
  const { setHolding } = studio;
  const live = useLive(ed, scene, async () => { if (studio.running) await rec.stop(); });
  const { phase } = live;
  useEffect(() => { if (phase === 'off') setHolding(false); }, [phase, setHolding]);
  /** `keep`: every source is recorded on its own layer as in a recording, and the stream too. */
  const start = async (keep: boolean) => {
    rec.setCutting(null);
    rec.setPlaying(false);
    setHolding(true); // a source that is switched off for a moment stays open, so it is back at once
    rec.remember();
    live.setSettings({ last: keep });
    if (!(await live.start(keep))) return setHolding(false);
    if (!keep) return;
    ed.engine.seek(totalLength(ed.now())); // after what is there already, as the copy of the stream
    await studio.start(true);
  };
  const end = async () => {
    await live.end();
    rec.setPlaying(false);
  };
  const onAir = phase !== 'off';
  return {
    mode, setMode: (side: Side) => { setMode(side); keepSide(side); }, live, start, end, onAir,
    ready: scene.pictures.some((p) => p.seen) || scene.overs.some((o) => o.seen) || scene.sounds.some((s) => s.on),
    copy() {
      const { quality, lowered } = fromRecording(rec.settings, live.checked, live.chosen.map((p) => p.kind));
      live.setSettings({ quality, mbit: undefined, chosen: true });
      ed.say(lowered ? 'Copied. The quality was lowered, so it fits your internet and your computer' : 'Copied from the recording settings', true);
    },
    give() { rec.setSettings(toRecording(live.settings.quality)); ed.say('Copied to the recording settings', true); },
    /** The same view, but everything can be changed while it is live. */
    shown: (onAir ? { ...rec, busy: phase === 'ending', remove: (what) => { if ('track' in what && studio.running) { rec.editSource(what.track, { off: true }); ed.say('It is recorded too, so it is only switched off'); } else rec.remove(what); } } : rec) as Record_,
  };
}
export type OnAir = ReturnType<typeof useOnAir>;
