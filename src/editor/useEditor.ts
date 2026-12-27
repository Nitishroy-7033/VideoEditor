// Connects the project, the engine and the screen. Desktop and phone layouts share this one state.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CAPTION_LOOKS, LOOPS, makeSound, SHAPES, SOUNDS, STICKERS, TEXT, type Template, NEW_COLORS } from '../data/catalog';
import { boxOf, inPicture, itemsAt, onScene } from '../engine/draw';
import { Engine } from '../engine/Engine';
import { filesOf } from '../model/arrange';
import { addCaptions, captionsOf, cuesOf, cutText, parseSrt, spread, toSrt, type Cue } from '../model/captions';
import * as db from '../model/db';
import { drawnMask, followKeys, followMask, pathKeys, steady } from '../model/follow';
import { readMedia, type Media, type MediaMeta } from '../model/media';
import * as P from '../model/project';
import type { Item, Project } from '../model/project';
import { clearRange, rangeOf, setRange, type What } from '../model/output';
import { cleanSettings, DEFAULTS, type Settings } from '../model/settings';
import { steadyPoint } from '../model/steady';
import { getPlatform } from '../platform';
import { onlyLike } from '../model/grade';
import { useBackupTools } from './backupTools';
import { useEditTools } from './editTools';
import { useSourceTools } from './sourceTools';
import type { TrimTool } from '../model/trims';
import type { Keyed } from './ui';
import { useColor } from './useColor';

const LAST = 'video-editor:last';
const SETTINGS = 'video-editor:settings';

export const CHROMA: P.Chroma = { color: NEW_COLORS.screen, amount: 40, soft: 20, spill: 80 };

const toMeta = ({ url: _url, proxyUrl: _proxy, ...meta }: Media): MediaMeta => meta;
const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');

function readSettings(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS) ?? '{}');
    // Before there was a settings page, the export window kept its own choices.
    const old = JSON.parse(localStorage.getItem('video-editor:export') ?? '{}');
    return cleanSettings({ exportShort: old.short, exportFps: old.fps, exportQuality: old.quality, ...stored });
  } catch { return DEFAULTS; }
}

/** What the next line or box in the picture is for: the edge of a mask, the way of a clip, or the thing that a clip or mask follows. */
export type Drawing = { kind: 'mask' } | { kind: 'path' } | { kind: 'crop' } | { kind: 'follow'; what: 'clip' | 'mask'; grow: boolean };

/** The screens of the desktop, each for one kind of work. */
export const VIEWS = [['edit', 'Edit', 'scissors'], ['audio', 'Audio', 'sound'], ['color', 'Color', 'wheels'], ['effects', 'Effects', 'sparkles'], ['export', 'Export', 'export']] as const;
export type View = (typeof VIEWS)[number][0];
const VIEW = 'video-editor:view';

export type Tab = 'clip' | 'move' | 'cutout' | 'adjust' | 'text' | 'effect' | 'audio';
/** A place on the timeline where something was dropped. `track` is the layer under the pointer. */
export interface Place { at: number; track?: string }

/**
 * A new clip for a file of the library. A layer of another kind is not used.
 * Without a place: videos behind the last clip of the lowest video layer, sounds at `now`.
 */
export function mediaItem(p: Project, m: Media, o: { at?: number; track?: string; now: number; stillLength: number; more?: Partial<Item> }): Item {
  const kind = m.kind === 'audio' ? 'audio' : 'video';
  const still = m.kind === 'image';
  const wished = p.tracks.find((t) => t.id === o.track && t.kind === kind && !t.locked)?.id;
  const lowest = p.tracks.filter((t) => t.kind === 'video' && !t.locked).at(-1)?.id ?? '';
  const own = wished ?? (kind === 'audio' ? p.tracks.find((t) => t.kind === 'audio' && !t.locked)?.id ?? '' : lowest);
  const behind = p.items.filter((i) => i.track === own).reduce((t, i) => Math.max(t, P.endOf(i)), 0);
  return P.newItem({
    type: m.kind, name: m.name, media: m.id, track: own,
    at: o.at ?? (kind === 'audio' ? o.now : behind),
    end: still ? o.stillLength : m.duration, source: still ? P.MAX_STILL : m.duration, ...o.more,
  });
}

export function useEditor() {
  const engine = useMemo(() => new Engine(), []);
  const [, refresh] = useState(0);
  // Kept in refs, so two changes in the same moment build on each other.
  const history = useRef(P.startHistory(P.newProject()));
  const media = useRef<Media[]>([]);
  const [loaded, setLoaded] = useState(false);
  // The last one is the main one: the panels show it.
  const [selection, select] = useState<string[]>([]);
  const selected = selection.at(-1) ?? null;
  const setSelected = useCallback((id: string | null) => select(id ? [id] : []), []);
  const toggleSelected = useCallback((id: string) => select((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id])), []);
  const [exporting, setExporting] = useState(false);
  const [exportWhat, setWhat] = useState<What>('all');
  const [view, setViewState] = useState<View>(() => VIEWS.find(([v]) => v === localStorage.getItem(VIEW))?.[0] ?? 'edit');
  const setView = useCallback((v: View) => { localStorage.setItem(VIEW, v); setViewState(v); }, []);
  const [adjusting, setAdjusting] = useState(false); // the settings page is open
  const [working, setWorking] = useState<{ text: string; done: number; stop?(): void } | null>(null); // a slow job, 0 to 1
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState<{ at: number; failed?: boolean } | null>(null);
  const [busy, setBusy] = useState(0);
  const [settings, setSettingsState] = useState(readSettings);
  const [zoom, setZoom] = useState(60); // pixels for one second
  const [tool, setTool] = useState<'select' | 'cut' | TrimTool>('select');
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [picking, setPicking] = useState<false | 'neutral' | 'chroma' | 'only'>(false); // choosing a color in the picture
  const [recording, setRecording] = useState(false);
  const [projects, setProjects] = useState<db.Saved[]>([]);
  // The home page with all projects is open. The last project is loaded behind it, so going on with it is at once.
  const [home, setHome] = useState(() => settings.start === 'home');
  const clipboard = useRef<Item[]>([]);
  const recorder = useRef<{ stop(): void } | null>(null);

  const project = history.current.now;
  const item = P.itemById(project, selected);

  const say = useCallback((text: string, ok = false) => setToast({ text, ok }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), settings.noteSeconds * 1000);
    return () => clearTimeout(timer);
  }, [toast, settings.noteSeconds]);

  /* ---------- Saving ---------- */

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** When each project last kept an older state. The first save after the app starts keeps one. */
  const kept = useRef(new Map<string, number>());
  const save = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const now = history.current.now;
    try {
      const saved = { id: now.id, name: now.name, changed: now.changed, project: now, media: media.current.map(toMeta) };
      await db.saveProject(saved);
      localStorage.setItem(LAST, now.id);
      if (Date.now() - (kept.current.get(now.id) ?? 0) >= db.VERSION_EVERY) {
        kept.current.set(now.id, Date.now());
        await db.saveVersion(saved).catch(() => undefined); // an older state is a help, not a must
      }
      setSaved({ at: Date.now() });
    } catch (e) {
      setSaved({ at: Date.now(), failed: true });
      say(`Not saved: ${message(e)}`);
    }
  }, [say]);

  const touched = useCallback(() => {
    engine.setProject(history.current.now, media.current);
    refresh((n) => n + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 500);
  }, [engine, save]);

  useEffect(() => {
    const flush = () => { if (timer.current) void save(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [save]);

  /* ---------- Changes and undo ---------- */

  const change = useCallback((fn: (p: Project) => Project, group: string | null = null) => {
    const next = P.step(history.current, fn(history.current.now), group);
    if (next === history.current) return;
    history.current = next;
    touched();
  }, [touched]);
  /** Ends a group, so the next drag of the same slider is its own step. */
  const settle = useCallback(() => { history.current = { ...history.current, group: null }; }, []);
  /** Where the playhead was before a change of the speed moved it, for the project that undo goes back to. `by`: the projects such a change made. */
  const moved = useRef({ from: new WeakMap<Project, number>(), by: new WeakSet<Project>() });
  const undo = useCallback(() => {
    const left = history.current.now;
    history.current = P.undo(history.current);
    const time = moved.current.by.has(left) ? moved.current.from.get(history.current.now) : undefined;
    touched();
    if (time !== undefined) engine.seek(time);
  }, [engine, touched]);
  const redo = useCallback(() => { history.current = P.redo(history.current); touched(); }, [touched]);

  const edit = useCallback((patch: Partial<Item>, group?: string) => {
    if (!selected) return;
    change((p) => P.editItem(p, selected, patch, engine.time), group ? `${selected}:${group}` : null);
  }, [change, engine, selected]);
  /** The same change for every selected clip that can take it. */
  const editAll = useCallback((patch: Partial<Item>, fits: (i: Item) => boolean, group?: string) => {
    change((p) => selection.reduce((q, id) => { const i = P.itemById(q, id); return i && fits(i) ? P.editItem(q, id, patch, engine.time) : q; }, p), group ? `all:${group}` : null);
  }, [change, engine, selection]);

  const color = useColor({ engine, history, media, selected, selection, view, change, say });

  /* ---------- Projects ---------- */

  const listProjects = useCallback(async () => { try { setProjects(await db.listProjects()); } catch { /* shown when saving */ } }, []);

  const show = useCallback((now: Project, files: Media[]) => {
    engine.pause();
    for (const m of media.current) if (m.url) URL.revokeObjectURL(m.url);
    media.current = files;
    history.current = P.startHistory(now);
    setSelected(null);
    setWhat('all');
    engine.setProject(now, files);
    engine.seek(0);
    localStorage.setItem(LAST, now.id);
    refresh((n) => n + 1);
  }, [engine]);

  const openProject = useCallback(async (id: string) => {
    if (timer.current) await save();
    const found = await db.loadProject(id);
    if (!found) return false;
    const used = new Set(found.project.items.flatMap(filesOf));
    const files = await Promise.all(found.media.filter((m) => !m.removed || used.has(m.id)).map(async (m) => {
      const file = await db.loadFile(m.id).catch(() => undefined);
      return { ...m, url: file ? URL.createObjectURL(file) : '' };
    }));
    show(found.project, files);
    const lost = files.filter((f) => !f.url).length;
    if (lost) say(`${lost} file${lost > 1 ? 's' : ''} of this project could not be found. Import again to use them.`);
    return true;
  }, [save, say, show]);

  /** Without a ratio it has the one of the settings. */
  const newProject = useCallback(async (ratio?: string) => {
    if (timer.current) await save();
    const all = await db.listProjects().catch(() => []);
    show(P.newProject(`Project ${all.length + 1}`, ratio ?? settings.ratio), []);
    await save();
    await listProjects();
  }, [listProjects, save, settings.ratio, show]);

  const duplicateProject = useCallback(async (id: string) => {
    if (timer.current) await save();
    const found = await db.loadProject(id);
    if (!found) return;
    const now = Date.now();
    const copy = { ...found.project, id: P.newId(), name: `${found.name} copy`, created: now, changed: now };
    await db.saveProject({ ...found, id: copy.id, name: copy.name, changed: now, project: copy });
    await listProjects();
  }, [listProjects, save]);

  const deleteProject = useCallback(async (id: string) => {
    if (id === history.current.now.id) { clearTimeout(timer.current); timer.current = undefined; }
    else await save(); // so that files of the open project count as used
    await db.deleteProject(id);
    if (id === history.current.now.id) {
      const left = await db.listProjects();
      const [next] = left;
      // On the home page nothing else opens, and no empty project is stored in its place.
      if (home) show(P.newProject(`Project ${left.length + 1}`, settings.ratio), []);
      else if (next) await openProject(next.id); else await newProject();
    }
    await listProjects();
  }, [home, listProjects, newProject, openProject, save, settings.ratio, show]);

  const renameProject = useCallback(async (id: string, name: string) => {
    const next = name.trim();
    if (!next) return;
    if (id === history.current.now.id) {
      change((p) => ({ ...p, name: next }));
      await save();
    } else {
      const found = await db.loadProject(id);
      if (!found) return;
      const now = Date.now();
      await db.saveProject({ ...found, name: next, changed: now, project: { ...found.project, name: next, changed: now } });
    }
    await listProjects();
  }, [change, listProjects, save]);

  /** Shows the home page. The open project is saved first, so the list shows it as it is. */
  const goHome = useCallback(async () => {
    engine.pause();
    setAdjusting(false);
    if (timer.current) await save();
    await listProjects();
    setHome(true);
  }, [engine, listProjects, save]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const last = localStorage.getItem(LAST);
        // A new project is stored with its first change, so starting often leaves no empty ones behind.
        if (last && settings.start === 'new') show(P.newProject(`Project ${(await db.listProjects()).length + 1}`, settings.ratio), []);
        else if (!last || !(await openProject(last))) show(P.newProject('Project 1', settings.ratio), []);
        void navigator.storage?.persist?.();
      } catch (e) {
        say(`Saved projects cannot be opened: ${message(e)}`);
      }
      setLoaded(true);
      void listProjects();
    })();
  }, [listProjects, openProject, say, settings, show]);

  useEffect(() => { void listProjects(); }, [saved, listProjects]);

  /* ---------- Files ---------- */

  const onDetails = useCallback((id: string, patch: Partial<MediaMeta>) => {
    if (!media.current.some((m) => m.id === id)) return;
    media.current = media.current.map((m) => (m.id === id ? { ...m, ...patch } : m));
    touched();
  }, [touched]);

  /**
   * Puts a file of the library on the timeline. Without a place: videos behind the last one, sounds at the playhead.
   * With `insert` it goes exactly to that time and layer, and clips in the way move to the right. Gives the end of the new clip.
   */
  const addMedia = useCallback((id: string, at?: number, track?: string, more: Partial<Item> = {}, insert = false) => {
    const m = media.current.find((x) => x.id === id);
    if (!m) return undefined;
    let added: Item | undefined;
    change((p) => {
      const empty = !p.items.some((i) => i.type === 'video' || i.type === 'image');
      const next = mediaItem(p, m, { at, track, now: engine.time, stillLength: settings.stillLength, more });
      const sized = empty && settings.fitRatio && m.kind === 'video' ? { ...p, ratio: P.ratioFor(m.width, m.height) } : p;
      const done = insert ? P.insertItems(sized, [next]) : P.placeItem(sized, next);
      added = P.itemById(done, next.id);
      return done;
    });
    if (!added) return undefined;
    setSelected(added.id);
    return P.endOf(added);
  }, [change, engine, settings.fitRatio, settings.stillLength]);

  const [captionLook, setCaptionLook] = useState(CAPTION_LOOKS[0].name);
  const putCaptions = useCallback((cues: Cue[]) => {
    if (!cues.length) return say('No captions were found in this text');
    change((p) => {
      const like = captionsOf(p)[0]; // new ones look like those that are there
      const basic = CAPTION_LOOKS.find((l) => l.name === captionLook)!;
      return addCaptions(p, cues, like?.text ?? { ...TEXT, ...basic.style }, like?.y ?? basic.y);
    });
    say(`${cues.length} caption${cues.length > 1 ? 's' : ''} added`, true);
  }, [captionLook, change, say]);

  /** All captions get this look, and new ones too. */
  const lookCaptions = useCallback((name: string) => {
    const { y, style } = CAPTION_LOOKS.find((l) => l.name === name)!;
    setCaptionLook(name);
    if (captionsOf(history.current.now).length) change((p) => ({ ...p, items: p.items.map((i) => (i.caption && i.text ? { ...i, ...P.noAuto(i, 'y', 'text'), y, text: { ...TEXT, ...style, content: i.text.content } } : i)) }));
  }, [change]);

  /** With `place` the files go on the timeline. With `insert` there too, one behind the other, on the layer under the pointer. */
  const importFiles = useCallback(async (files: Iterable<File>, place?: { at?: number; track?: string; insert?: boolean } | null) => {
    const owner = history.current.now.id;
    const ids: string[] = [];
    let nextAt = place?.at;
    for (const file of files) {
      if (/\.(srt|vtt)$/i.test(file.name)) { putCaptions(parseSrt(await file.text())); continue; }
      if (/\.cube$/i.test(file.name)) { await color.importLut(file); continue; }
      setBusy((n) => n + 1);
      try {
        const m = await readMedia(file, onDetails);
        if (history.current.now.id !== owner) { URL.revokeObjectURL(m.url); break; }
        media.current = [...media.current, m];
        ids.push(m.id);
        touched();
        db.saveFile(m.id, file).catch((e) => say(`"${file.name}" works now but could not be stored: ${message(e)}`));
        if (place?.insert) nextAt = addMedia(m.id, nextAt, place.track, {}, true) ?? nextAt;
        else if (place) addMedia(m.id, ids.length === 1 ? place.at : undefined, m.kind === 'audio' ? undefined : place.track);
      } catch (e) {
        say(`"${file.name}" was not imported. ${message(e)}.`);
      } finally {
        setBusy((n) => n - 1);
      }
    }
    return ids;
  }, [addMedia, color.importLut, onDetails, putCaptions, say, touched]);

  const removeMedia = useCallback((id: string) => {
    const used = history.current.now.items.filter((i) => i.media === id).length;
    media.current = media.current.map((m) => (m.id === id ? { ...m, removed: true } : m));
    if (used) {
      change((p) => ({ ...p, items: p.items.filter((i) => i.media !== id) }));
      say(`Removed, with ${used} clip${used > 1 ? 's' : ''} on the timeline. Undo brings the clips back.`, true);
    } else touched();
  }, [change, say, touched]);

  // With `place` (a drop on the timeline) these go exactly there, and clips in the way move to the right.
  const addShape = useCallback(async (index: number, color: string, place?: Place) => {
    const { name, draw } = SHAPES[index];
    const file = new File([draw(color)], `${name}.svg`, { type: 'image/svg+xml' });
    await importFiles([file], place ? { ...place, insert: true } : { at: engine.time, track: topTrack(history.current.now) });
  }, [engine, importFiles]);

  const addSticker = useCallback(async (index: number, place?: Place) => {
    const { name, file, loop } = STICKERS[index];
    const known = media.current.find((m) => m.name === `${name}.svg` && !m.removed);
    const [id] = known ? [known.id] : await importFiles([new File([file], `${name}.svg`, { type: 'image/svg+xml' })]);
    if (!id) return;
    const look = { scale: 0.3, x: 0.75, y: 0.3, loop: { kind: loop, amount: 40, seconds: LOOPS.find((l) => l.id === loop)!.seconds } };
    if (place) addMedia(id, place.at, place.track, look, true);
    else addMedia(id, engine.time, topTrack(history.current.now), look);
  }, [addMedia, engine, importFiles]);

  const addSound = useCallback(async (index: number, place?: Place) => {
    const name = `${SOUNDS[index].name}.wav`;
    const known = media.current.find((m) => m.name === name && !m.removed);
    if (known) addMedia(known.id, place?.at, place?.track, {}, !!place);
    else await importFiles([makeSound(index)], place ? { ...place, insert: true } : {});
  }, [addMedia, importFiles]);

  /* ---------- Text, effects, templates ---------- */

  const put = useCallback((next: Item) => {
    change((p) => P.placeItem(p, next));
    setSelected(next.id);
  }, [change]);

  /** A new text clip at the playhead, in the look of the settings. */
  const textItem = useCallback((style: Partial<P.TextStyle> = {}, y = 0.5, more: Partial<Item> = {}) => {
    const text = { ...TEXT, font: settings.font, color: settings.textColor, ...style };
    return P.newItem({ type: 'text', name: 'Text', at: engine.time, end: settings.textLength, y, text, ...more });
  }, [engine, settings]);
  const effectItem = useCallback((kind: string, name: string) =>
    P.newItem({ type: 'effect', name, at: engine.time, end: settings.effectLength, effect: { kind, amount: 60 } }), [engine, settings]);

  const addText = useCallback((style: Partial<P.TextStyle> = {}, y = 0.5, more: Partial<Item> = {}) => put(textItem(style, y, more)), [put, textItem]);

  const addEffect = useCallback((kind: string, name: string) => {
    if (item?.effect) return edit({ effect: { ...P.posed(item, engine.time).effect!, kind }, name });
    put(effectItem(kind, name));
  }, [edit, effectItem, engine, item, put]);

  /** A clip dropped on the timeline: exactly at its time and layer. Clips in the way move to the right. */
  const dropItem = useCallback((next: Item) => {
    change((p) => P.insertItems(p, [next]));
    setSelected(next.id);
  }, [change]);

  /** A transition dropped on one end of a clip. */
  const dropTransition = useCallback((id: string, kind: string, side: 'tIn' | 'tOut') => {
    const found = P.itemById(history.current.now, id);
    if (!found || found.type === 'audio' || found.type === 'effect') return;
    if (P.isLocked(history.current.now, found)) return say('This layer is locked');
    const seconds = found[side]?.seconds ?? Math.min(settings.transition, P.lengthOf(found) / 2);
    change((p) => P.updateItem(p, id, { [side]: { kind, seconds } }));
    setSelected(id);
    engine.pause();
    engine.seek(side === 'tIn' ? found.at : Math.max(found.at, P.endOf(found) - 1));
    engine.play();
  }, [change, engine, settings.transition]);

  const addTransition = useCallback((kind: string, side: 'tIn' | 'tOut') => {
    if (!item || item.type === 'audio' || item.type === 'effect') return say('Select a video, picture or text clip first');
    edit({ [side]: { kind, seconds: item[side]?.seconds ?? Math.min(settings.transition, P.lengthOf(item) / 2) } });
    // Shows the new transition at once.
    engine.pause();
    engine.seek(side === 'tIn' ? item.at : Math.max(item.at, P.endOf(item) - 1));
    engine.play();
  }, [edit, engine, item, say, settings.transition]);

  /** `from`: where it starts on the timeline, when it is dropped there. */
  const applyTemplate = useCallback((t: Template, from = 0) => {
    change((p) => {
      let next: Project = { ...p, ratio: t.ratio };
      for (const x of t.texts) {
        const text = { ...TEXT, ...x.style };
        next = P.placeItem(next, P.newItem({ type: 'text', name: 'Text', at: from + x.at, end: x.length, y: x.y, text, tIn: x.tIn ? { kind: x.tIn, seconds: 0.6 } : null }));
      }
      for (const x of t.effects) next = P.placeItem(next, P.newItem({ type: 'effect', name: x.kind, at: from + x.at, end: x.length, effect: { kind: x.kind, amount: x.amount } }));
      return next;
    });
    engine.seek(from + 0.8);
    say(`"${t.name}" was added. Click a text to change it.`, true);
  }, [change, engine, say]);

  /* ---------- Tools ---------- */

  const lockedNote = useCallback((id: string | null) => {
    const p = history.current.now;
    const found = P.itemById(p, id);
    if (found && P.isLocked(p, found)) { say('This layer is locked'); return true; }
    return false;
  }, [say]);

  const splitOne = useCallback((id: string, time: number) => {
    if (lockedNote(id)) return;
    const [next, made] = P.splitItems(history.current.now, [id], time);
    if (!made.length) return say('Move the playhead further into the clip to split it');
    change(() => next);
    // The part behind the cut, on the same layer.
    const own = P.itemById(next, id);
    setSelected(made.find((m) => P.itemById(next, m)!.track === own?.track) ?? made[0]);
  }, [change, lockedNote, say]);

  /** Splits the selected clip. With none under the playhead: every clip there. */
  const split = useCallback(() => {
    const p = history.current.now;
    const time = engine.time;
    const under = (i: Item) => time > i.at && time < P.endOf(i);
    const own = P.itemById(p, selected);
    if (selection.length < 2 && own && under(own)) return splitOne(own.id, time);
    const [next, made] = P.splitItems(p, p.items.filter((i) => under(i) && (selection.length < 2 || selection.includes(i.id))).map((i) => i.id), time);
    if (!made.length) return say('Move the playhead over a clip to split it');
    change(() => next);
  }, [change, engine, say, selected, selection, splitOne]);

  const remove = useCallback((closeGap = settings.closeGap) => {
    if (!selected) return say('Select a clip first');
    if (selection.length < 2 && lockedNote(selected)) return;
    change((p) => P.withLinks(p, selection).reduce((q, id) => P.removeItem(q, id, closeGap), p));
    setSelected(null);
  }, [change, lockedNote, say, selected, selection, setSelected, settings.closeGap]);

  const chosenItems = useCallback(() => {
    const ids = P.withLinks(history.current.now, selection);
    return history.current.now.items.filter((i) => ids.includes(i.id));
  }, [selection]);

  const duplicate = useCallback(() => {
    const own = chosenItems();
    if (!own.length) return say('Select a clip first');
    const [next, ids] = P.copyItems(history.current.now, own, Math.max(...own.map(P.endOf)));
    change(() => next);
    // Of linked clips only the copy of the selected one is selected, so its settings stay open.
    select(selection.length > 1 ? ids : [ids[own.findIndex((i) => i.id === selection[0])]]);
  }, [change, chosenItems, say, selection]);

  /** Links the selected clips. When they are already linked with each other, the link is taken away. */
  const linked = P.isLinked(project, selection);
  const link = useCallback(() => {
    if (P.isLinked(history.current.now, selection)) {
      change((p) => P.unlinkItems(p, selection));
      return say('The clips are not linked any more', true);
    }
    if (selection.length < 2) return say('Select two or more clips first. Hold Ctrl and click them.');
    change((p) => P.linkItems(p, selection));
    say(`${selection.length} clips linked: they are moved, trimmed and cut together`, true);
  }, [change, say, selection]);

  const copy = useCallback(() => {
    const own = chosenItems();
    if (!own.length) return say('Select a clip first');
    clipboard.current = own;
    say(own.length > 1 ? `${own.length} clips copied` : 'Copied', true);
  }, [chosenItems, say]);

  const paste = useCallback(() => {
    if (!clipboard.current.length) return say('Copy a clip first');
    const held = clipboard.current.filter((i) => !i.media || media.current.some((m) => m.id === i.media));
    if (!held.length) return say('The file of this clip is not in this project');
    const [next, ids] = P.copyItems(history.current.now, held, engine.time);
    change(() => next);
    select(ids);
  }, [change, engine, say]);

  const detach = useCallback(() => {
    if (lockedNote(selected)) return;
    const own = P.itemById(history.current.now, selected);
    const done = own && P.detachAudio(history.current.now, own.id);
    if (!done) return say('Select a video clip first');
    change(() => done[0]);
    setSelected(done[1]);
  }, [change, lockedNote, say, selected]);

  /** Linked sound keeps running with its video, as long as both have the same speed. */
  const retime = useCallback((run: (p: P.Project, id: string) => P.Project, group?: string) => {
    if (!selected) return;
    change((p) => P.retimeLinked(p, selected, run), group ? `${selected}:${group}` : null);
  }, [change, selected]);
  const setSpeed = useCallback((speed: number) => retime((p, id) => P.setSpeed(p, id, speed), 'speed'), [retime]);
  const setRamp = useCallback((points: P.RampPoint[] | null) => retime((p, id) => P.setRamp(p, id, points), 'ramp'), [retime]);

  /* ---------- Freeze, reverse, replace, snapshot ---------- */

  const freeze = useCallback(async () => {
    if (lockedNote(selected)) return;
    const own = P.itemById(history.current.now, selected);
    const file = media.current.find((m) => m.id === own?.media);
    engine.pause();
    const time = engine.time;
    if (own?.type !== 'video' || !file?.url || time < own.at || time > P.endOf(own)) return say('Select a video clip and put the playhead on it first');
    try {
      const { openPicture } = await import('../engine/files');
      const reader = await openPicture(file);
      const frame = await reader.at(P.clamp(P.sourceAt(own, time - own.at), 0, own.end - 0.02));
      const canvas = document.createElement('canvas');
      canvas.width = file.width;
      canvas.height = file.height;
      if (frame) canvas.getContext('2d')!.drawImage(frame, 0, 0, canvas.width, canvas.height);
      reader.close();
      const png = frame && (await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png')));
      if (!png) throw new Error('This frame cannot be read');
      const [id] = await importFiles([new File([png], `Freeze ${tc(time, false).replace(':', '-')}.png`, { type: 'image/png' })]);
      const done = id && P.freezeItem(history.current.now, own.id, time, id, settings.stillLength);
      if (!done) return;
      change(() => done[0]);
      setSelected(done[1]);
    } catch (e) {
      say(`No freeze frame: ${message(e)}`);
    }
  }, [change, engine, importFiles, lockedNote, say, selected, setSelected, settings.stillLength]);

  const reverse = useCallback(async () => {
    if (lockedNote(selected)) return;
    const own = P.itemById(history.current.now, selected);
    if (own?.forward) {
      if (!media.current.some((m) => m.id === own.forward!.media)) return say('The first file is not in this project any more');
      return change((p) => P.forwardItem(p, own.id));
    }
    const file = media.current.find((m) => m.id === own?.media);
    if (!own || !file?.url || (own.type !== 'video' && own.type !== 'audio')) return say('Select a video or sound clip first');
    if (working) return say('Wait until the other clip is ready');
    const owner = history.current.now.id;
    const text = `Turning "${own.name}" around`;
    engine.pause();
    setWorking({ text, done: 0 });
    try {
      const { reverseMedia } = await import('../engine/reverse');
      const made = await reverseMedia(file, own.start, own.end, (done) => setWorking({ text, done }));
      const now = P.itemById(history.current.now, own.id);
      if (history.current.now.id !== owner) return;
      if (now?.media !== own.media || now?.start !== own.start || now?.end !== own.end) return say('The clip was changed in the meantime. Try again.');
      const [id] = await importFiles([made]);
      if (id) change((p) => P.reverseItem(p, own.id, id));
    } catch (e) {
      say(`Not reversed: ${message(e)}`);
    } finally {
      setWorking(null);
    }
  }, [change, engine, importFiles, lockedNote, say, selected, working]);

  const replace = useCallback((mediaId: string) => {
    const file = media.current.find((m) => m.id === mediaId);
    if (file && selected) change((p) => P.replaceMedia(p, selected, file));
  }, [change, selected]);

  const saveAs = useCallback(async (name: string, blob: Blob) => {
    try {
      const file = await getPlatform().save(name, blob.type);
      if (!file) return;
      await file.write(new Uint8Array(await blob.arrayBuffer()), 0);
      say(`Saved: ${await file.done()}`, true);
    } catch (e) {
      say(`Not saved: ${message(e)}`);
    }
  }, [say]);

  const sources = useSourceTools({ engine, history, media, settings, mediaItem, change, setSelected, touched, say });
  const { runProxies } = sources;
  const files = media.current.length;
  useEffect(() => { void runProxies(); }, [files, project.id, runProxies]);

  const backup = useBackupTools({ history, media, save, openProject, listProjects, saveAs, touched, say });

  const snapshot = useCallback(async () => {
    const png = await engine.still(1080);
    if (png) await saveAs(`${history.current.now.name} ${tc(engine.time, false).replace(':', '-')}.png`, png);
  }, [engine, saveAs]);

  const editTools = useEditTools({ engine, history, media, selected, settings, working, setWorking, chosenItems, change, select, importFiles, lockedNote, say });

  /* ---------- Captions and keyframes ---------- */

  /** Cuts a text into captions, from the playhead to the end of the project. */
  const captionText = useCallback((text: string, most: number) => {
    const pieces = cutText(text, most);
    const from = engine.time >= P.totalLength(history.current.now) - 0.5 ? 0 : engine.time;
    // About 15 letters a second can be read. An empty project gets that time.
    const reading = pieces.reduce((n, s) => n + Math.max(1, s.length / 15), 0);
    const total = P.totalLength(history.current.now);
    putCaptions(spread(pieces, from, total - from > 1 ? total : from + reading));
  }, [engine, putCaptions]);

  /** Writes down what is said in the project and makes captions of it. */
  const hearCaptions = useCallback(async (model: 'fast' | 'good', language: string, most: number) => {
    if (working) return say('Wait until the other work is ready');
    const p = history.current.now;
    const job = new AbortController();
    const show = (text: string, done: number) => setWorking({ text, done, stop: () => job.abort() });
    engine.pause();
    show('Loading the speech model', 0);
    try {
      const { hear } = await import('../engine/speech');
      const heard = await hear(p, (id) => media.current.find((m) => m.id === id && m.url), model, language || undefined, job.signal, show);
      if (history.current.now.id !== p.id || job.signal.aborted) return;
      if (heard.length) putCaptions(cuesOf(heard, most)); else say('No speech was found');
    } catch (e) {
      if (!job.signal.aborted) say(`No captions: ${/fetch|network/i.test(message(e)) ? 'the speech model could not be loaded. The first time needs internet' : message(e)}`);
    } finally {
      setWorking(null);
    }
  }, [engine, putCaptions, say, working]);

  const saveCaptions = useCallback(() => {
    const cues = captionsOf(history.current.now).map((i) => ({ at: i.at, end: P.endOf(i), text: i.text!.content }));
    void saveAs(`${history.current.now.name}.srt`, new Blob([toSrt(cues)], { type: 'text/plain' }));
  }, [saveAs]);

  /** Adds a keyframe at the playhead, or takes the one there away. */
  const toggleKey = useCallback(() => {
    const own = P.itemById(history.current.now, selected);
    const { time } = engine;
    if (!own || !P.isVisual(own)) return say('Select a video, picture or text clip first');
    if (lockedNote(own.id)) return;
    if (time < own.at - 1e-3 || time > P.endOf(own) + 1e-3) return say('Put the playhead on the clip first');
    change((p) => P.updateItem(p, own.id, P.isPosed(own, time) ? P.removePose(own, time) : P.setPose(own, time)));
  }, [change, engine, lockedNote, say, selected]);

  /** A keyframe for one value, like `volume` or `adjust.exposure`, at the playhead. */
  const toggleStop = useCallback((path: string) => {
    const own = P.itemById(history.current.now, selected);
    const { time } = engine;
    if (!own || lockedNote(own.id)) return;
    if (time < own.at - 1e-3 || time > P.endOf(own) + 1e-3) return say('Put the playhead on the clip first');
    change((p) => ({ ...p, items: p.items.map((i) => (i.id !== own.id ? i : P.stopAt(i, path, time) ? P.removeStop(i, path, time) : P.setStop(i, path, time))) }));
  }, [change, engine, lockedNote, say, selected]);
  /** The same for the speed: a point of its curve. */
  const toggleRamp = useCallback(() => {
    const own = P.itemById(history.current.now, selected);
    const { time } = engine;
    if (!own || lockedNote(own.id)) return;
    if (time < own.at - 1e-3 || time > P.endOf(own) + 1e-3) return say('Put the playhead on the clip first');
    retime((p, id) => P.toggleRampPoint(p, id, time));
  }, [engine, lockedNote, retime, say, selected]);

  /** The speed slider: for the whole clip, or for the point at the playhead when the clip has a speed curve. */
  const changeSpeed = useCallback((speed: number) => {
    const own = P.itemById(history.current.now, selected);
    if (!own?.ramp || lockedNote(own.id)) return setSpeed(speed);
    const { time } = engine;
    if (time < own.at - 1e-3 || time > P.endOf(own) + 1e-3) return say('Put the playhead on the clip first');
    const at = P.rampPointAt(own, time)?.at ?? P.sourceAt(own, time - own.at);
    const step = history.current.past.at(-1);
    retime((p, id) => P.setSpeedAt(p, id, time, speed), 'speed-at');
    const back = history.current.past.at(-1);
    if (back && back !== step) moved.current.from.set(back, time); // not for the next steps of a drag
    moved.current.by.add(history.current.now);
    // Another speed moves the picture in time. The playhead stays on it, so the next step of a drag changes the same point.
    const now = P.itemById(history.current.now, own.id)!;
    engine.seek(now.at + P.intoAt(now, at));
  }, [engine, lockedNote, retime, say, selected, setSpeed]);

  const marker = useCallback(() => change((p) => P.toggleMarker(p, engine.time)), [change, engine]);

  /* ---------- What to export ---------- */

  /** The in or the out point at the playhead. From now on only that part is exported. */
  const markRange = useCallback((side: 'from' | 'to') => {
    if (!P.totalLength(history.current.now)) return say('Add a clip first');
    change((p) => setRange(p, side, engine.time, true));
    setWhat('range');
    const range = rangeOf(history.current.now);
    if (range && view !== 'export') say(`Export from ${tc(range.from, false)} to ${tc(range.to, false)}. Change it on the Export screen.`, true);
  }, [change, engine, say, view]);
  /** "Range" without one starts with everything, so its ends can be dragged. */
  const setExportWhat = useCallback((what: What) => {
    if (what === 'range' && !rangeOf(history.current.now)) change((p) => setRange(p, 'from', 0));
    setWhat(what);
  }, [change]);
  const dropRange = useCallback(() => { change(clearRange); setWhat('all'); }, [change]);

  /* ---------- Voice ---------- */

  const record = useCallback(async () => {
    if (recorder.current) return recorder.current.stop();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return say('The microphone cannot be used. Check that one is connected and allowed.');
    }
    const parts: Blob[] = [];
    const rec = new MediaRecorder(stream);
    const at = engine.time >= P.totalLength(history.current.now) ? 0 : engine.time;
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      recorder.current = null;
      setRecording(false);
      engine.pause();
      const n = media.current.filter((m) => m.name.startsWith('Voice ')).length + 1;
      void importFiles([new File(parts, `Voice ${n}.webm`, { type: 'audio/webm' })], { at });
    };
    rec.start();
    recorder.current = { stop: () => rec.stop() };
    setRecording(true);
    engine.seek(at);
    engine.play();
  }, [engine, importFiles, say]);

  /* ---------- Playback settings ---------- */

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(SETTINGS, JSON.stringify(next));
      return next;
    });
  }, []);
  /** Adds a chapter at the playhead and shows the lane, so it can be named. */
  const chapter = useCallback(() => {
    const at = Math.round(engine.time);
    if ((history.current.now.chapters ?? []).some((c) => Math.round(c.at) === at)) return say('There is a chapter at this second already');
    change((p) => P.addChapter(p, at));
    setSettings({ chapterLane: true });
  }, [change, engine, say, setSettings]);
  useEffect(() => engine.setVolume(settings.volume), [engine, settings.volume]);
  const { loop } = settings;
  const setLoop = useCallback((on: boolean) => setSettings({ loop: on }), [setSettings]);
  useEffect(() => { engine.loop = loop; }, [engine, loop]);

  /** Frees the space of files that no project uses any more. */
  const cleanStorage = useCallback(async () => {
    try {
      await save(); // so that files of the open project count as used
      await db.cleanFiles();
      say('Unused files were removed', true);
    } catch (e) {
      say(`Not cleaned: ${message(e)}`);
    }
  }, [save, say]);

  useEffect(() => engine.setBare(picking === 'chroma' || picking === 'only' ? selected : null, picking !== 'only'), [engine, picking, selected]);

  /**
   * Green screen: the chosen color becomes see-through.
   * One color only: colors like this one are chosen.
   * White balance: the chosen place becomes neutral grey, by adding the opposite of its color.
   */
  const pickColor = useCallback((x: number, y: number) => {
    setPicking(false);
    const found = engine.colorAt(x, y);
    const plain = P.itemById(history.current.now, selected);
    if (!found || !plain) return;
    const item = P.posed(plain, engine.time);
    const [r, g, b] = found;
    if (picking === 'only') return edit({ grade: { ...item.grade, only: onlyLike(r, g, b, item.grade?.only) } });
    if (picking === 'chroma') {
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
      return edit({ chroma: { ...(item.chroma ?? CHROMA), color: hex } });
    }
    const { temperature, tint } = item.adjust;
    edit({ adjust: {
      ...item.adjust,
      temperature: Math.round(P.clamp(temperature + ((b - r) / 255) * 150, -100, 100)),
      tint: Math.round(P.clamp(tint + ((g - (r + b) / 2) / 255) * 150, -100, 100)),
    } });
  }, [edit, engine, picking, selected]);

  /* ---------- Drawing in the picture, and following ---------- */

  useEffect(() => setDrawing(null), [selected]);

  /** Moves the selected clip, or its mask, with something in a video. `box` are two corners in the scene; without them it is a face. */
  const follow = useCallback(async (what: 'clip' | 'mask', grow: boolean, box?: [number, number][]) => {
    const p = history.current.now;
    const target = P.itemById(p, selected);
    if (!target || lockedNote(target.id)) return;
    if (working) return say('Wait until the other work is ready');
    const time = engine.time;
    if (time < target.at || time >= P.endOf(target)) return say('Move the playhead into the clip first');
    const [W, H] = P.sceneSize(p.ratio);
    const mediaOf = (id?: string) => media.current.find((m) => m.id === id);
    const own = what === 'mask' && target.type === 'video';
    const middle = box && [(box[0][0] + box[1][0]) / 2, (box[0][1] + box[1][1]) / 2];
    const video = own ? target : itemsAt(p, time).reverse().map((d) => d.item).find((i) => {
      if (i.type !== 'video' || i.id === target.id || time < i.at || time >= P.endOf(i)) return false;
      const [x, y] = middle ? inPicture(P.posed(i, time), mediaOf(i.media), W, H, middle[0], middle[1]) : [0.5, 0.5];
      return x >= 0 && x <= 1 && y >= 0 && y <= 1;
    });
    const file = mediaOf(video?.media);
    if (!video || !file?.url) return say('There is no video here to follow');
    const shown = P.posed(video, time);
    /** The left upper corner and the size of what is left after the crop. */
    const cropped = ({ crop: { l, t, r, b } }: Item) => [l, t, Math.max(0.05, 1 - l - r), Math.max(0.05, 1 - t - b)];
    const [l, t, cw, ch] = cropped(shown);
    let area = null;
    if (box) {
      const place = boxOf(shown, file, W, H)!;
      const [x, y] = inPicture(shown, file, W, H, middle![0], middle![1]);
      const [ax, ay] = steadyPoint(shown.steady, P.sourceAt(video, time - video.at), l + x * cw, t + y * ch, file.width / file.height, true);
      area = { x: ax, y: ay, w: (Math.abs(box[1][0] - box[0][0]) * W * cw) / place.w, h: (Math.abs(box[1][1] - box[0][1]) * H * ch) / place.h };
    }
    const [from, to] = [Math.max(target.at, video.at), Math.min(P.endOf(target), P.endOf(video))];
    const job = new AbortController();
    const show = (done: number) => setWorking({ text: box ? 'Following it through the video' : 'Following the face', done, stop: () => job.abort() });
    engine.pause();
    show(0);
    try {
      const { track } = await import('../engine/track');
      const found = await track(file, P.sourceAt(video, from - video.at), P.sourceAt(video, to - video.at) - 0.02, P.sourceAt(video, time - video.at), area, job.signal, show);
      const now = P.itemById(history.current.now, target.id);
      if (history.current.now.id !== p.id || !now) return;
      if (found.length < 3) return say('It could not be followed. Mark something with clear edges');
      const spots = steady(found.map((f) => {
        const at = video.at + P.intoAt(video, f.source);
        const then = P.posed(video, at);
        const [fx, fy] = steadyPoint(then.steady, f.source, f.x, f.y, file.width / file.height); // it is looked for in the shaky file
        const [left, top, wide, high] = cropped(then);
        const [x, y] = [(fx - left) / wide, (fy - top) / high];
        const [sx, sy] = own ? [x, y] : onScene(then, file, W, H, x, y);
        return { time: at, x: sx, y: sy, size: own ? f.w : f.w * then.scale };
      }));
      const here = P.posed(now, time);
      if (what === 'mask' && here.mask && !box) { // a face is found, so the mask goes there first
        const place = own ? { w: W, h: H } : boxOf(shown, file, W, H)!;
        const face = found.reduce((a, f) => (Math.abs(f.source - P.sourceAt(video, time - video.at)) < Math.abs(a.source - P.sourceAt(video, time - video.at)) ? f : a));
        const at = spots[found.indexOf(face)];
        here.mask = { ...here.mask, x: at.x, y: at.y, w: ((face.w / cw) * place.w * 1.3) / W, h: ((face.h / ch) * place.h * 1.6) / H };
      }
      change((q) => P.updateItem(q, now.id, what === 'mask' ? { mask: here.mask, ...followMask({ ...now, mask: here.mask }, spots, time, grow) } : followKeys(here, spots, time, grow)));
      const last = spots.at(-1)!.time;
      say(last < to - 0.25 ? `Followed until ${tc(last)}. After that it was not found` : 'It follows now. Every keyframe can be changed', true);
    } catch (e) {
      if (!job.signal.aborted) say(`Not followed: ${message(e)}`);
    } finally {
      setWorking(null);
    }
  }, [change, engine, lockedNote, say, selected, working]);

  /** What was drawn in the picture. The points are places in the scene, 0 to 1. */
  const drawn = useCallback((points: [number, number][]) => {
    setDrawing(null);
    const plain = P.itemById(history.current.now, selected);
    if (!plain || !drawing || lockedNote(plain.id)) return;
    if (drawing.kind === 'follow') return void follow(drawing.what, drawing.grow, points);
    if (drawing.kind === 'path') return change((p) => P.updateItem(p, plain.id, pathKeys(plain, points)));
    const [W, H] = P.sceneSize(history.current.now.ratio);
    const now = P.posed(plain, engine.time);
    const file = media.current.find((m) => m.id === plain.media);
    const line = drawnMask(points.map(([x, y]) => inPicture(now, file, W, H, x, y)));
    edit({ ...P.noAuto(plain, 'mask'), mask: { feather: 0, invert: false, ...now.mask, shape: 'path', turn: 0, ...line } });
  }, [change, drawing, edit, engine, follow, lockedNote, selected]);

  // An item that an undo took away cannot stay selected.
  useEffect(() => {
    const there = selection.filter((id) => P.itemById(project, id));
    if (there.length !== selection.length) select(there);
  }, [selection, project]);

  const library = media.current.filter((m) => !m.removed);
  return {
    engine, project, media: media.current, library, loaded, total: P.totalLength(project),
    selected, setSelected, selection, select, toggleSelected, item, change, edit, editAll,
    view, setView, exporting, setExporting, exportWhat, setExportWhat, markRange, dropRange, adjusting, setAdjusting, saveAs, cleanStorage, working, freeze, reverse, replace, snapshot, captionText, hearCaptions, captionLook, lookCaptions, saveCaptions, toggleKey,
    settle, undo, redo, setWorking,
    canUndo: history.current.past.length > 0, canRedo: history.current.future.length > 0,
    toast, setToast, say, saved, save, busy,
    settings, setSettings, zoom, setZoom, tool, setTool, loop, setLoop, picking, setPicking, pickColor, drawing, setDrawing, drawn, follow,
    projects, openProject, newProject, ...backup, ...sources, duplicateProject, deleteProject, renameProject, home, setHome, goHome,
    importFiles, addMedia, removeMedia, addShape, addSticker, addSound, addText, addEffect, addTransition, applyTemplate,
    textItem, effectItem, dropItem, dropTransition,
    color, split, splitOne, link, linked, remove, duplicate, copy, paste, detach, setSpeed, setRamp, toggleRamp, changeSpeed, toggleStop, marker, chapter, record, recording, ...editTools,
  };
}

export type Editor = ReturnType<typeof useEditor>;

function topTrack(p: Project) {
  return p.tracks.find((t) => t.kind === 'video' && !t.locked)?.id;
}

/* ---------- Clock: only what shows the time is drawn again at every frame ---------- */

const listeners = new WeakMap<Engine, Set<() => void>>();
function listen(engine: Engine, fn: () => void) {
  let set = listeners.get(engine);
  if (!set) {
    const all = new Set<() => void>();
    listeners.set(engine, (set = all));
    engine.onChange = () => all.forEach((f) => f());
  }
  set.add(fn);
  return () => { set.delete(fn); };
}
export const useTime = (engine: Engine) => useSyncExternalStore((fn) => listen(engine, fn), () => engine.time);
/** Like useTime, but it only follows the clock while `on`. */
export const useTimeIf = (engine: Engine, on: boolean) => useSyncExternalStore((fn) => listen(engine, fn), () => (on ? engine.time : 0));
export const usePlaying = (engine: Engine) => useSyncExternalStore((fn) => listen(engine, fn), () => engine.playing);
export const onTime = listen;

/** What a slider needs to show and set keyframes of one value. `item` is the clip as it is now. */
export const keyedOf = (ed: Editor, item: Item, path: string): Keyed => ({
  state: P.stopAt(item, path, ed.engine.time) ? 'here' : item.auto?.[path] ? 'other' : 'none', toggle: () => ed.toggleStop(path),
});
/** Between two keyframes a number has many digits. A box shows only a few of them, but all of what was typed in. */
export const between = (ed: Editor, item: Item, path: string, value: number, digits = 0) =>
  (!item.auto?.[path] || P.stopAt(item, path, ed.engine.time) ? value : Math.round(value * 10 ** digits) / 10 ** digits);

export const tc = (s: number, frames = true) => {
  const whole = Math.floor(s + 1e-6);
  const p = (n: number) => String(n).padStart(2, '0');
  const short = `${p(Math.floor(whole / 60) % 60)}:${p(whole % 60)}`;
  return frames ? `${p(Math.floor(whole / 3600))}:${short}:${p(Math.min(29, Math.floor((s - whole) * 30 + 1e-4)))}` : short;
};
