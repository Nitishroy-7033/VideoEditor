// Live streaming in the record view: makes the scene from its sources, and runs the recording beside the stream when that is wanted.
import { useEffect, useRef, useState } from 'react';
import type { Editor } from '../../editor/useEditor';
import { totalLength, type TrackSource } from '../../model/project';
import { cssOf } from '../filters';
import { grouped, largest, offEverywhere, ownLayouts, projectIn, recordedIn, seenIn, seenSomewhere, setStreaming, shownAgain } from '../formats';
import { fromRecording, PAGE, toRecording, useLive, type Break, type CameraOf, type OverOf, type Scene } from '../live';
import { applyBundle, BUNDLES, type BundleId } from '../output';
import type { Extra } from './extras';
import type { SoundCare } from './soundCare';
import { keepSide, lastSide, type Side } from './newRecording';
import { pictures, placeOf } from './places';
import type { Record_ } from './useRecord';

/** `others`: the output formats beside the first one, which can have layouts of their own. */
function sceneOf(ed: Editor, extras: Extra[], care: SoundCare, others: string[]): Scene {
  const { project, studio } = ed;
  const streamOf = (device: string) => { const s = studio.sources.find((x) => x.id === device); return s?.state === 'on' ? s.stream : undefined; };
  const linked = project.tracks.filter((t) => t.source && !t.cut);
  const kindOf = (device: string) => studio.sources.find((x) => x.id === device)?.kind;
  const views = Object.fromEntries(others.map((id) => {
    const p = projectIn(project, id);
    return [id, Object.fromEntries([
      ...pictures(p).map((t) => [t.id, { place: placeOf(p, t), crop: t.source!.crop, seen: !t.source!.off && t.source!.only !== 'record' }] as const),
      ...extras.map((x) => { const s = seenIn(x, id); return [x.id, { place: s.place, seen: !s.off && s.only !== 'record' }] as const; }),
    ])];
  }));
  return {
    views, color: project.background.color,
    // The list begins with the top layer.
    pictures: [...pictures(project)].reverse().flatMap((t) => { const stream = streamOf(t.source!.device); return stream ? [{ id: t.id, stream, place: placeOf(project, t), crop: t.source!.crop, seen: !t.source!.off && t.source!.only !== 'record', tone: cssOf(t.source!.filters?.picture), effects: t.source!.filters?.effects }] : []; }),
    sounds: linked.flatMap((t) => { const stream = t.source!.sound ? streamOf(t.source!.device) : undefined; return stream ? [{ id: t.id, stream, on: seenSomewhere(t.source!, others) && t.source!.only !== 'record' && !t.muted, mic: kindOf(t.source!.device) !== 'sound', voice: t.source!.filters?.voice, plugs: t.source!.filters?.plugs, volume: t.volume ?? 1, delay: (care.sync[t.source!.device] ?? 0) / 1000 }] : []; }),
    duck: care.duck,
    overs: extras.flatMap((x): OverOf[] => {
      const base = { id: x.id, place: x.place, seen: !x.off && x.only !== 'record' };
      if (x.kind === 'text') return [{ ...base, kind: 'text', text: x.text, style: x.style }];
      if (x.kind === 'web') return x.url ? [{ ...base, kind: 'web', urls: [x.url], shape: PAGE.shape }] : [];
      const files = (x.media ?? []).flatMap((id) => ed.library.find((f) => f.id === id) ?? []);
      if (!files.length) return [];
      return [{ ...base, kind: files[0].kind === 'audio' ? 'sound' : x.kind, urls: files.map((f) => f.url), shape: files[0].width / files[0].height || undefined, seconds: x.seconds, loop: x.loop, volume: x.volume }];
    }),
  };
}

/** Low in the middle, where a title would be. */
const COUNT_PLACE = { x: 0.5, y: 0.82, scale: 1 };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function useOnAir(ed: Editor, rec: Record_) {
  const [mode, setMode] = useState(lastSide);
  /** "Starting soon": the moment the countdown ends, while it runs. */
  const [countEnd, setCountEnd] = useState<number | null>(null);
  const [, tick] = useState(0);
  const left = countEnd === null ? 0 : Math.max(0, Math.ceil((countEnd - Date.now()) / 1000));
  const base = sceneOf(ed, rec.extras, rec.care, ownLayouts());
  const counter: OverOf[] = countEnd === null ? [] : [{ id: 'countdown', kind: 'text', place: COUNT_PLACE, seen: true, text: `Starting in ${clock(left)}` }];
  const scene = { ...base, overs: [...base.overs, ...counter], moved: rec.scenes.moved, move: rec.scenes.move };
  const { studio } = ed;
  const { setHolding } = studio;
  const live = useLive(ed, scene, async () => { if (studio.running) await rec.stop(); }, rec.settings.naming);
  const { phase, formats } = live;
  useEffect(() => { setStreaming(mode === 'live'); return () => setStreaming(false); }, [mode]);
  /** The format whose layout is seen and changed in the picture. */
  const [shownFormat, setShownFormat] = useState<string | null>(null);
  const format = mode === 'live' && formats ? formats.list.find((f) => f.id === shownFormat) ?? formats.list[0] : null;
  useEffect(() => { if (phase === 'off') rec.recordAs.current = null; }, [phase, rec.recordAs]);
  useEffect(() => { if (phase === 'off') { setHolding(false); setCountEnd(null); } }, [phase, setHolding]);
  // The countdown ends with the scene that was chosen for after it.
  const after = useRef<string | undefined>(undefined);
  const choose = useRef(rec.scenes.choose);
  choose.current = rec.scenes.choose;
  useEffect(() => {
    if (countEnd === null) return;
    const timer = setInterval(() => { if (Date.now() < countEnd) return tick((n) => n + 1); setCountEnd(null); if (after.current) choose.current(after.current); }, 250);
    return () => clearInterval(timer);
  }, [countEnd]);
  // A pause: `scene` is shown now, `back` was shown before.
  const [brk, setBrk] = useState<{ scene: string; back: string } | null>(null);
  const { setQuietMics } = live;
  const { on } = rec.scenes;
  const known = (id?: string) => (id && rec.scenes.list.some((x) => x.id === id) ? id : undefined);
  const breakOver = () => { setQuietMics(false); setBrk(null); };
  // Another scene chosen by hand, or the end of the stream, ends the pause too. Nobody stays muted without knowing it.
  useEffect(() => { if (brk && (phase === 'off' || on !== brk.scene)) breakOver(); }, [phase, on, brk]);
  const pause: Break = {
    on: !!brk, scene: known(live.settings.breakScene), scenes: rec.scenes.list.map(({ id, name }) => ({ id, name })),
    link: (id) => live.setSettings({ breakScene: id }),
    start(id) {
      const scene = known(id ?? live.settings.breakScene);
      if (!scene || brk) return;
      if (id) live.setSettings({ breakScene: id });
      if (live.settings.breakMute) setQuietMics(true);
      setBrk({ scene, back: on });
      rec.scenes.choose(scene);
    },
    end() {
      if (!brk) return;
      breakOver();
      if (known(brk.back)) rec.scenes.choose(brk.back);
    },
  };
  // The cameras of the scene that is shown, a phone too. They are hidden and shown in all formats together.
  const cameras = rec.tracks.filter((t) => t.source!.picture && ['camera', 'phone'].includes(studio.sources.find((s) => s.id === t.source!.device)?.kind ?? ''));
  const hidden = useRef(new Map<string, TrackSource>());
  const camera: CameraOf = {
    there: cameras.length > 0, on: cameras.some((t) => seenSomewhere(t.source!, ownLayouts())),
    set(show) {
      // Only those that the button hid come back. When it hid none, all of them do.
      const mine = cameras.filter((t) => hidden.current.has(`${on}:${t.id}`));
      for (const t of show && mine.length ? mine : cameras) {
        const key = `${on}:${t.id}`;
        if (show) { rec.editSource(t.id, shownAgain(t.source!, hidden.current.get(key))); hidden.current.delete(key); }
        else if (seenSomewhere(t.source!, ownLayouts())) { hidden.current.set(key, t.source!); rec.editSource(t.id, offEverywhere(t.source!)); }
      }
    },
  };
  /** `keep`: every source is recorded on its own layer as in a recording, and the stream too. */
  const start = async (keep: boolean) => {
    rec.setCutting(null);
    rec.setPlaying(false);
    setHolding(true); // a source that is switched off for a moment stays open, so it is back at once
    rec.remember();
    live.setSettings({ last: keep });
    const { countdown, countFrom, countTo } = live.settings;
    if (countdown && known(countFrom)) rec.scenes.choose(countFrom!);
    if (formats && live.goes.length) {
      // The recording has one format: the largest one that is sent. The first one uses the normal places.
      const main = largest(grouped(formats, live.goes).map((g) => g.format));
      const [as, others] = [main.id === formats.list[0].id ? null : main.id, formats.list.slice(1).map((f) => f.id)];
      rec.recordAs.current = (x) => recordedIn(x, as, others);
    }
    if (!(await live.start(keep))) { rec.recordAs.current = null; return setHolding(false); }
    if (countdown) { after.current = known(countTo); setCountEnd(Date.now() + countdown * 1000); }
    if (!keep) return;
    ed.engine.seek(totalLength(ed.now())); // after what is there already, as the copy of the stream
    await studio.start();
  };
  const end = async () => {
    setCountEnd(null);
    await live.end();
    rec.setPlaying(false);
  };
  const onAir = phase !== 'off';
  return {
    /** What viewers see and hear. */
    scene,
    format, showFormat: setShownFormat,
    mode, setMode: (side: Side) => { setMode(side); keepSide(side); }, live, start, end, onAir, pause, camera,
    /** Seconds left of "Starting soon", 0 when there is none. */
    left: countEnd === null ? 0 : left,
    /** Ends the countdown at once. */
    startNow: () => setCountEnd((t) => (t === null ? t : Date.now())),
    /** Begins to record the sources too, while it is live. */
    async recordToo() { setHolding(true); ed.engine.seek(totalLength(ed.now())); await studio.start(); },
    ready: scene.pictures.some((p) => p.seen) || scene.overs.some((o) => o.seen) || Object.values(scene.views ?? {}).some((v) => Object.values(v).some((x) => x.seen)) || scene.sounds.some((s) => s.on),
    copy() {
      const { quality, lowered } = fromRecording(rec.settings, live.checked, live.chosen.map((p) => p.kind));
      live.setSettings({ quality, mbit: undefined, size: undefined, fps: undefined, chosen: true });
      ed.say(lowered ? 'Copied. The quality was lowered, so it fits your internet and your computer' : 'Copied from the recording settings', true);
    },
    give() { rec.setSettings(toRecording(live.settings.quality)); ed.say('Copied to the recording settings', true); },
    /** One bundle for the recording and the stream. */
    pick(id: BundleId) {
      const { record, live: stream } = applyBundle(id);
      rec.setSettings(record);
      live.setSettings(stream);
      ed.say(`${BUNDLES.find((b) => b.id === id)!.name} is in use for recording and streaming`, true);
    },
    async auto() { live.auto(); await rec.useAdvice(); },
    /** The same view, but everything can be changed while it is live. */
    shown: (onAir ? { ...rec, busy: phase === 'ending', remove: (what) => { if ('track' in what && studio.running) { rec.editSource(what.track, offEverywhere(ed.now().tracks.find((t) => t.id === what.track)?.source)); ed.say('It is recorded too, so it is only switched off'); } else rec.remove(what); } } : rec) as Record_,
  };
}
export type OnAir = ReturnType<typeof useOnAir>;
