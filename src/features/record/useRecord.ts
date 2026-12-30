// The state of the record view: settings, countdown, start to stop, things that are only laid over the picture, and the way to the editor.
import type { RecordKey } from './keys';
import { brandOf, LOWER_THIRD } from './layouts';
import { TEXT_BOX } from '../../data/catalog';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { TEXT } from '../../data/catalog';
import type { PluginPage } from '../../model/plugins';
import { newId, updateTrack, type TrackSource } from '../../model/project';
import type { Source } from '../../editor/sources';
import type { Editor } from '../../editor/useEditor';
import { isPaused, passed } from './clock';
import { layExtras, type Extra, type ExtraKind } from './extras';
import { WHOLE } from './places';
import { keepSettings, onSettings, readSettings, type RecordSettings } from './quality';
import { ADVISED, recommend, type SystemFacts } from './recommend';
import { checkSystem } from './system';
import { itemFilters } from '../filters';
import { pageAddress } from '../live';
import { followScenes } from './scenes';
import { keepLast, keptOf, type Kept } from './setups';
import { useScenes } from './useScenes';
import { hearNothing, hearOnly } from './monitor';
import { keepCare, readCare, syncRecorded, type SoundCare } from './soundCare';

/** One of the two things that can be chosen in the list. */
export type Chosen = { track: string } | { extra: string } | null;

/** What the computer can do. It is looked at once, and again when the user asks. */
let known: SystemFacts | null = null;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function useRecord(ed: Editor) {
  const { studio, change, project } = ed;
  const settings = useSyncExternalStore(onSettings, readSettings);
  const setSettings = (next: Partial<RecordSettings>) => keepSettings({ ...readSettings(), ...next });
  const [counting, setCounting] = useState(0);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [chosen, setChosen] = useState<Chosen>(null);
  /** The part of a screen is being chosen in the picture, on this layer. */
  const [cutting, setCutting] = useState<string | null>(null);
  /** Shows what was recorded in place of the live picture. */
  const [playing, setPlaying] = useState(false);
  const { running, saving, starting, sources } = studio;
  const paused = !!running && isPaused(running.clock);
  const all = project.tracks.filter((t) => t.source && !t.cut);
  /** The sources of the scene that is shown. Those of other scenes are open and recorded, but not listed. */
  const tracks = all.filter((t) => !t.source!.kept);
  const busy = !!running || saving || starting || counting > 0;
  const has = project.items.length > 0;

  /* ---------- What fits this computer ---------- */

  const [facts, setFacts] = useState(known);
  const [looking, setLooking] = useState(false);
  const active = tracks.filter((t) => !t.source!.off && !t.locked);
  const shapes = active.filter((t) => t.source!.picture).map((t) => {
    const source = sources.find((s) => s.id === t.source!.device);
    const { width = 1920, height = 1080 } = source?.stream?.getVideoTracks()[0]?.getSettings() ?? {};
    return { camera: source?.kind === 'camera', width, height };
  });
  const sounds = active.filter((t) => t.source!.sound).length;
  const shape = JSON.stringify(shapes);
  const advice = useMemo(() => (facts ? recommend(facts, JSON.parse(shape), sounds) : null), [facts, shape, sounds]);
  const advised = !!advice && ADVISED.every((k) => settings[k] === advice.settings[k]);
  const look = async () => {
    setLooking(true);
    try { known = await checkSystem(); setFacts(known); return known; } catch { return null; } finally { setLooking(false); }
  };
  /** One click: looks at the computer when that was not done yet, and uses everything that fits it. */
  const useAdvice = async () => {
    const there = facts ?? await look();
    if (!there) return ed.say('This computer could not be checked. Your settings stay as they are');
    setSettings(recommend(there, shapes, sounds).settings);
    ed.say('The recommended settings are in use', true);
  };

  const { setOpen } = studio;
  useEffect(() => { setOpen(true); return () => setOpen(false); }, [setOpen]);

  const editSource = useCallback((track: string, next: Partial<TrackSource>) => change((p) => {
    const t = p.tracks.find((x) => x.id === track);
    return t?.source ? updateTrack(p, track, { source: { ...t.source, ...next } }) : p;
  }), [change]);
  const editExtra = useCallback((id: string, next: Partial<Extra>) => setExtras((all) => all.map((x) => (x.id === id ? { ...x, ...next } : x))), []);

  const scenes = useScenes(ed, all, extras, setExtras);
  /** A source of another scene is only taken into this one. True when it is there now. */
  const add = (s: Source) => {
    const there = all.find((t) => t.source!.device === s.id && t.source!.kept);
    // Its layer is for a picture or for sound, and it may already have clips, so this cannot change here.
    if (there && there.source!.picture !== s.picture) { ed.say(`${s.name} is used for ${s.picture ? 'its audio only' : 'its video'} in another scene. Remove it there first`); return false; }
    setPlaying(false);
    if (there) editSource(there.id, { kept: undefined, off: undefined, spots: undefined, ...(s.kind === 'phone' && { sound: s.sound }) }); else studio.addSource(s);
    added.current = s.id;
    return true;
  };
  // A new source is chosen, so its settings open in Properties: its size, place, look and sound.
  const added = useRef<string | null>(null);
  useEffect(() => {
    const t = added.current && all.find((x) => x.source!.device === added.current && !x.source!.kept);
    if (t) { added.current = null; setChosen({ track: t.id }); }
  }, [all]);
  const lay = (x: Omit<Extra, 'id'>) => { const id = newId(); setPlaying(false); setExtras((all) => [...all, { id, ...x }]); setChosen({ extra: id }); };
  const brand = () => { const b = brandOf(); return Object.keys(b).length ? { style: b } : {}; };
  const addText = () => lay({ kind: 'text', name: 'Text', text: 'Your text', place: { x: 0.5, y: 0.9, scale: 1 }, ...brand() });
  const addLowerThird = () => lay({ kind: 'text', name: 'Lower third', text: LOWER_THIRD.text, place: LOWER_THIRD.place, style: { align: 'left', back: TEXT_BOX, ...brandOf() } });
  const addFiles = async (kind: ExtraKind, files: File[]) => {
    const media = await ed.importFiles(files);
    if (!media.length) return;
    if (kind === 'slides') return lay({ kind: media.length > 1 ? 'slides' : 'image', name: media.length > 1 ? `${media.length} slides` : files[0].name, media, place: WHOLE });
    for (const [i, id] of media.entries()) lay({ kind, name: files[i]?.name ?? 'File', media: [id], place: kind === 'image' ? { x: 0.9, y: 0.12, scale: 0.15 } : { x: 0.14, y: 0.86, scale: 0.24 } });
  };
  /** A page of the web gets a window of its own, and that window is the source. */
  const addWeb = async (address: string) => {
    const page = await window.desktop?.recordWeb(address).catch(() => null);
    if (!page) return ed.say('This page cannot be opened. Check the address');
    await studio.lookAgain();
    add({ id: `screen:${page.id}`, name: page.name, kind: 'screen', picture: true, sound: false, state: 'off' });
  };
  /** A page of the web over the picture, with a clear background. Only the stream shows it. */
  const addPage = (address: string) => {
    const url = pageAddress(address);
    if (!url) return ed.say('This is not an address of a page. Check it');
    lay({ kind: 'web', name: new URL(url).hostname.replace(/^www\./, ''), url, place: WHOLE });
  };
  /** The page of a plugin. It gets what the plugin may know of the stream, other pages get nothing. */
  const addPlugged = (page: PluginPage) => lay({ kind: 'web', name: page.name, url: page.url, place: WHOLE });
  const remove = (what: NonNullable<Chosen>) => {
    setChosen(null);
    scenes.emptied.current = true;
    if ('extra' in what) return setExtras((all) => all.filter((x) => x.id !== what.extra));
    if (cutting === what.track) setCutting(null);
    const device = all.find((t) => t.id === what.track)?.source?.device;
    if (device && scenes.elsewhere(device)) return editSource(what.track, { off: true, kept: true });
    change((p) => {
      const used = p.items.some((i) => i.track === what.track);
      return used ? updateTrack(p, what.track, { source: undefined }) : { ...p, tracks: p.tracks.filter((t) => t.id !== what.track) };
    });
  };

  /* ---------- Sets of sources ---------- */

  // A phone gets a new name with every connection, so it cannot be found again.
  const now = () => tracks.filter((t) => !t.source!.device.startsWith('phone:')).map((t) => keptOf(t.source!));
  const there = (list: Kept[]) => list.flatMap((k) => { const source = sources.find((s) => s.id === k.device); return source ? [{ source, k }] : []; });
  const remember = () => keepLast(now());
  const last = there(scenes.now.sources);
  const addLast = () => { setChosen(null); setCutting(null); setPlaying(false); scenes.showNow(); };

  /** A marker on the timeline at this moment of the recording, to find it again in the editor. */
  const mark = () => {
    const now = studio.running;
    if (!now) return ed.say('Nothing is recorded now, so there is nothing to mark. Keep a recording of the stream to have marks');
    const at = now.at + passed(now.clock, performance.now());
    change((p) => (p.markers.some((m) => Math.abs(m - at) < 0.05) ? p : { ...p, markers: [...p.markers, at].sort((a, b) => a - b) }));
    ed.say('Marked. It is a marker on the timeline', true);
  };

  /* ---------- Care for the sound, and hearing it here ---------- */

  const [care, setCareState] = useState<SoundCare>(readCare);
  const setCare = (next: Partial<SoundCare>) => setCareState((old) => { const all = { ...old, ...next }; keepCare(all); return all; });
  /** The devices that are heard on this computer. Not kept, so nobody is surprised by a loud speaker the next time. */
  const [heard, setHeard] = useState<string[]>([]);
  useEffect(() => {
    hearOnly(tracks.flatMap((t) => { const d = t.source!.device; return heard.includes(d) && !t.muted && !t.source!.off ? [{ device: d, stream: sources.find((s) => s.id === d)?.stream, volume: t.volume ?? 1 }] : []; }));
  });
  useEffect(() => hearNothing, []);

  /* ---------- Record ---------- */

  /** Set while a stream has output formats: how the recording shows a source, because it has one format only. */
  const recordAs = useRef<(<T extends Kept | Extra>(x: T) => T) | null>(null);

  const stopCount = useRef(false);
  const start = async () => {
    if (busy) { stopCount.current = true; return; }
    setCutting(null);
    setPlaying(false);
    stopCount.current = false;
    if (settings.countdown) {
      for (let n: number = settings.countdown; n > 0 && !stopCount.current; n--) { setCounting(n); await wait(1000); }
      setCounting(0);
      if (stopCount.current) return;
    }
    remember();
    await studio.start(true);
  };
  const stop = async () => {
    const done = await studio.stop();
    if (!done) return;
    const { from, to } = done;
    const as = recordAs.current;
    const stretches = scenes.takeStretches(!!as).map((s) => (as ? { ...s, sources: s.sources.map(as), extras: s.extras.map(as) } : s));
    if (stretches.length) change((p) => followScenes(p, from, to, stretches, ed.library, TEXT, (k, picture) => itemFilters(k.filters, picture)));
    else if (extras.length) change((p) => layExtras(p, extras, ed.library, from, to, TEXT));
    change((p) => syncRecorded(p, from, to, care, (d) => ['mic', 'sound'].includes(studio.sources.find((x) => x.id === d)?.kind ?? '')));
    ed.engine.seek(from);
    setPlaying(true);
    setChosen(null);
  };

  /* ---------- Keys that work in every program, and the small window ---------- */

  const latest = useRef({ start, stop, studio, running, paused, saving });
  latest.current = { start, stop, studio, running, paused, saving };
  /** Set by the view. True when it took the key, so it does not also mean a recording. */
  const keys = useRef<((what: RecordKey) => boolean) | null>(null);
  const press = useCallback((what: RecordKey) => {
    if (keys.current?.(what)) return;
    if (what !== 'record' && what !== 'pause') return;
    const now = latest.current;
    if (now.saving) return;
    if (what === 'record') return void (now.running ? now.stop() : now.start());
    if (now.running) (now.paused ? now.studio.resume : now.studio.pause)();
  }, []);
  useEffect(() => {
    const bridge = window.desktop;
    if (!bridge?.recordView) return;
    const off = bridge.onRecordKey(press);
    return () => { off(); bridge.recordView({ open: false, hide: false }); };
  }, [press]);
  useEffect(() => { window.desktop?.recordView?.({ open: true, hide: settings.hideApp }); }, [settings.hideApp]);

  /* ---------- Where it goes from here ---------- */

  const edit = () => { ed.engine.pause(); setOpen(false); ed.setView('edit'); ed.setRecordView(false); };
  /** Without a recording nothing is left behind on the home page. */
  const leave = async () => {
    const { id, items } = ed.project;
    await ed.goHome();
    ed.setRecordView(false);
    if (!items.length) await ed.deleteProject(id, true);
  };

  return {
    settings, setSettings, facts, looking, look, advice, advised, useAdvice, counting, extras, editExtra, chosen, setChosen, cutting, setCutting, playing, setPlaying, paused, busy, has, tracks,
    editSource, add, addText, addLowerThird, addFiles, addWeb, addPage, addPlugged, remove, care, setCare, heard, setHeard, mark, last, addLast, scenes, setExtras, start, stop, press, edit, leave, remember, keys, recordAs,
  };
}
export type Record_ = ReturnType<typeof useRecord>;
