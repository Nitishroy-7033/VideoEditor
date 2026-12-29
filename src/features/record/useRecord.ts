// The state of the record view: settings, countdown, start to stop, things that are only laid over the picture, and the way to the editor.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { TEXT } from '../../data/catalog';
import { newId, updateTrack, type TrackSource } from '../../model/project';
import type { Source } from '../../editor/sources';
import type { Editor } from '../../editor/useEditor';
import { isPaused } from './clock';
import { layExtras, type Extra, type ExtraKind } from './extras';
import { WHOLE } from './places';
import { keepSettings, onSettings, readSettings, type RecordSettings } from './quality';
import { ADVISED, recommend, type SystemFacts } from './recommend';
import { checkSystem } from './system';
import { keepLast, keepSetups, keptOf, readLast, readSetups, type Kept, type Setup } from './setups';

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
  const tracks = project.tracks.filter((t) => t.source && !t.cut);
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

  const add = (s: Source) => { setPlaying(false); studio.addSource(s); };
  const lay = (x: Omit<Extra, 'id'>) => { const id = newId(); setPlaying(false); setExtras((all) => [...all, { id, ...x }]); setChosen({ extra: id }); };
  const addText = () => lay({ kind: 'text', name: 'Text', text: 'Your text', place: { x: 0.5, y: 0.9, scale: 1 } });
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
  const remove = (what: NonNullable<Chosen>) => {
    setChosen(null);
    if ('extra' in what) return setExtras((all) => all.filter((x) => x.id !== what.extra));
    if (cutting === what.track) setCutting(null);
    change((p) => {
      const used = p.items.some((i) => i.track === what.track);
      return used ? updateTrack(p, what.track, { source: undefined }) : { ...p, tracks: p.tracks.filter((t) => t.id !== what.track) };
    });
  };

  /* ---------- Sets of sources ---------- */

  // A phone gets a new name with every connection, so it cannot be found again.
  const now = () => tracks.filter((t) => !t.source!.device.startsWith('phone:')).map((t) => keptOf(t.source!));
  const there = (list: Kept[]) => list.flatMap((k) => { const source = sources.find((s) => s.id === k.device); return source ? [{ source, k }] : []; });
  const use = (list: Kept[]) => {
    const found = there(list);
    for (const { source } of found) if (!tracks.some((t) => t.source!.device === source.id)) studio.addSource(source);
    change((p) => ({ ...p, tracks: p.tracks.map((t) => { const k = found.find((x) => x.k.device === t.source?.device)?.k; return k ? { ...t, source: { ...t.source!, ...k } } : t; }) }));
    return found.length;
  };
  const remember = () => keepLast(now());
  const last = there(readLast());
  const addLast = () => { use(last.map((x) => x.k)); };

  const [setups, setSetups] = useState(readSetups);
  const putSetups = (all: Setup[]) => { keepSetups(all); setSetups(all); };
  /** The same name again: the old one is replaced. */
  const saveSetup = (name: string) => putSetups([...setups.filter((s) => s.name !== name), { id: newId(), name, sources: now(), texts: extras.filter((x) => x.kind === 'text') }]);
  const dropSetup = (id: string) => putSetups(setups.filter((s) => s.id !== id));
  /** What does not belong to the setup is switched off, not removed. So nothing is lost by a change. */
  const useSetup = (s: Setup) => {
    setChosen(null);
    setCutting(null);
    setPlaying(false);
    change((p) => ({ ...p, tracks: p.tracks.map((t) => (t.source && !s.sources.some((k) => k.device === t.source!.device) ? { ...t, source: { ...t.source, off: true } } : t)) }));
    const found = use(s.sources);
    setExtras((all) => [...all.filter((x) => x.kind !== 'text'), ...s.texts.map((x) => ({ ...x, id: newId() }))]);
    if (found < s.sources.length) ed.say(`${s.sources.length - found} source${s.sources.length - found > 1 ? 's' : ''} of "${s.name}" ${s.sources.length - found > 1 ? 'are' : 'is'} not connected now`);
  };

  /* ---------- Record ---------- */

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
    if (extras.length) change((p) => layExtras(p, extras, ed.library, from, to, TEXT));
    ed.engine.seek(from);
    setPlaying(true);
    setChosen(null);
  };

  /* ---------- Keys that work in every program, and the small window ---------- */

  const latest = useRef({ start, stop, studio, running, paused, saving });
  latest.current = { start, stop, studio, running, paused, saving };
  /** Set while the keys mean something else than a recording. */
  const keys = useRef<((what: 'record' | 'pause') => void) | null>(null);
  const press = useCallback((what: 'record' | 'pause') => {
    if (keys.current) return keys.current(what);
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
    editSource, add, addText, addFiles, addWeb, remove, last, addLast, setups, saveSetup, dropSetup, useSetup, start, stop, press, edit, leave, remember, keys,
  };
}
export type Record_ = ReturnType<typeof useRecord>;
