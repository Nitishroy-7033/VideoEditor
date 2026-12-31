// The live studio: everything that is linked to a layer is recorded at once and lands on its layer, in step. See docs/live-studio-plan.md.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Engine } from '../engine/Engine';
import { needsProxy, proxyKey } from '../engine/proxy';
import { keepName, leftRecordings, startRecording, type Recorded, type Recording } from '../engine/recorder';
import { bitsFor, canRecordExactly, canRecordSound, isPaused, joints, lookOf, newClock, openGrab, passed, pauseAt, readSettings, resumeAt, screensBelow, shapeOf, sizeFor, skipped, startExact, startGrab, wayFor, type Clock, type Grab, type Way } from '../features/record';
import { itemFilters } from '../features/filters';
import { isNeeded, useFormats } from '../features/formats';
import { angleTracks, cutAngles, switchAngle, type Switch } from '../model/angles';
import * as db from '../model/db';
import type { LiveMark, Media } from '../model/media';
import * as P from '../model/project';
import type { History, Item, Project, Track } from '../model/project';
import { besides, heardOf, inHistory, lineIn, LIVE_BITS, roomFor, startFor, takeOriginal, wholeOf, type Laid, type Line } from '../model/takes';
import type { LivePhone, OwnRecording, useLive } from './liveTools';
import { useSources, type Source } from './sources';

const NEAR = 0.8; // seconds that two devices can be apart. A match farther away is a sound that only repeats
const READY = 6000; // ms that the devices have to open
const SHORT = 600; // seconds. With less space on the disk there is a warning
const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');
const minutes = (seconds: number) => (seconds < 120 ? `${Math.floor(seconds)} seconds` : `${Math.floor(seconds / 60)} minutes`);

/** `after`: this file begins so many seconds after the first one of the phone. `more`: another one follows, because this one was full. */
export interface Take { id: string; project: string; device: string; after?: number; more?: boolean }

/** One stretch of a recording on a layer. A device that was away for a moment has two of them. */
export interface LivePart { id: string; track: string; name: string; at: number; picture: boolean; stream: MediaStream; /** Seconds, once it has ended. */ long?: number }
const LEAD = 400; // ms that the recorders have before the clock begins
const TOGETHER = 0.5; // seconds. With many sources on a busy computer the last one opens this late
const FRAME = 0.02; // seconds, less than one picture
/** How a source is recorded. Without it the simple recorder of the browser does it. */
interface How { way: Way | null; bits: number; fps: number; whole?: number; steady?: boolean; size?: [number, number]; /** A screen that the helper of the desktop app records. */ grab?: Grab | null }
interface Slot { track: string; device: string; picture: boolean; sound: boolean; how?: How; part?: { show: LivePart; stream: MediaStream; copy: MediaStream; rec: Recording; /** It leaves the pauses out by itself. Else a new part begins after each one. */ exact: boolean }; /** When the last part was tried. */ tried?: number; told?: boolean }
interface Run { take: string; project: string; at: number; clock: Clock; slots: Slot[]; done: Recording[]; copies: MediaStream[]; presses: Switch[]; own: Map<string, OwnRecording>; lost: Set<string> }

interface Parts {
  engine: Engine;
  history: RefObject<History>;
  media: RefObject<Media[]>;
  loaded: boolean;
  proxies: boolean;
  change(fn: (p: Project) => Project): void;
  importFiles(files: Iterable<File>): Promise<string[]>;
  /** Resolves when the file is stored on this device: false when it could not be. */
  stored(id: string): Promise<boolean>;
  save(): Promise<void>;
  touched(): void;
  live: ReturnType<typeof useLive>['live'];
  say(text: string, ok?: boolean): void;
}

/** The layers that are recorded, from the top one down. */
export const linkedTracks = (p: Project): Track[] => p.tracks.filter((t) => t.source && !t.cut);
/** The phones that layers are linked to, also those of other scenes, because they are recorded too. */
export const phonesOn = (p: Project, sources: Source[]) => sources.flatMap((s) => (s.phone && linkedTracks(p).some((t) => t.source!.device === s.id) ? [s.phone] : []));
/** Clips on the timeline whose original is still on a phone. */
export const waitingFor = (p: Project, media: Media[]) => media.filter((m) => m.live?.waits && !m.removed && p.items.some((i) => i.media === m.id));

/** The phone sent an original for a project that is not open now. It is kept until then. */
export class LaterError extends Error {}

export function useStudio({ engine, history, media, loaded, proxies, change, importFiles, stored, save, touched, live, say }: Parts) {
  const { phones, startOn, stopOn, onRecording } = live;
  const project = history.current.now;
  const [open, setOpen] = useState(false);
  /** Its clock, and where on the timeline it began. */
  const [running, setRunning] = useState<{ clock: Clock; at: number } | null>(null);
  /** Pictures that the computer was too slow for. */
  const [lost, setLost] = useState(0);
  const [parts, setParts] = useState<LivePart[]>([]);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  /** The window that asks how to cut by who speaks. See speakerCut.tsx. */
  const [asking, setAsking] = useState(false);
  /** The camera that is in the picture now, a layer. */
  const [onAir, setOnAir] = useState<string | null>(null);
  /** Seconds that fit on the disk, and when that was asked. */
  const [room, setRoom] = useState<{ seconds: number; asked: number } | null>(null);
  const run = useRef<Run | null>(null);

  /** While it is live nothing is closed, so a source that was switched off is back at once. */
  const [holding, setHolding] = useState(false);

  useFormats(); // another format can need a source that the first one does not show
  const links = linkedTracks(project);
  const active = open || !!running || starting;
  const { sources, looked, lookAgain, tryAgain } = useSources(phones, active || links.length > 0, active ? links.filter((t) => isNeeded(t.source!) || t.source!.kept).map((t) => t.source!.device) : [], !!running || holding, say, Object.fromEntries(links.flatMap((t) => (t.source!.want ? [[t.source!.device, t.source!.want]] : []))));
  const latest = useRef({ sources, onAir });
  latest.current = { sources, onAir };

  /* ---------- Layers and their sources ---------- */

  const linkSource = useCallback((track: string, source: Source | null, sound = true) => {
    change((p) => P.updateTrack(p, track, { source: source ? { device: source.id, name: source.name, picture: source.picture && p.tracks.find((t) => t.id === track)?.kind === 'video', sound: source.sound && sound } : undefined }));
  }, [change]);

  /** Links a source to a layer of its own. An empty layer is used first. A new camera goes below the others, so their numbers stay. */
  const giveLayer = (q: Project, s: { id: string; name: string; picture: boolean; sound: boolean }): Project => {
    const kind = s.picture ? 'video' : 'audio';
    const source = { device: s.id, name: s.name, picture: s.picture, sound: s.sound };
    const free = q.tracks.find((t) => t.kind === kind && !t.source && !t.cut && !t.locked && !q.items.some((i) => i.track === t.id));
    if (free) return P.updateTrack(q, free.id, { source });
    const track = { ...P.newTrack(kind, q.tracks), source };
    const last = q.tracks.reduce((n, t, i) => (t.kind === kind && (t.source || kind === 'audio') ? i : n), -1);
    const place = last >= 0 ? last + 1 : kind === 'audio' ? q.tracks.length : Math.max(0, q.tracks.findIndex((t) => t.kind === kind));
    return { ...q, tracks: [...q.tracks.slice(0, place), track, ...q.tracks.slice(place)] };
  };
  const addSource = useCallback((source: Source) => change((p) => screensBelow(giveLayer(p, source), source.id)), [change]);
  /** Every phone that is live gets a layer. True when one was missing. */
  const linkPhones = useCallback(() => {
    const has = (p: Project, x: LivePhone) => p.tracks.some((t) => t.source?.device === `phone:${x.id}`);
    const loose = phones.filter((x) => x.on && !has(history.current.now, x));
    if (loose.length) change((p) => loose.reduce((q, x) => giveLayer(q, { id: `phone:${x.id}`, name: x.name, picture: x.stream.getVideoTracks().length > 0, sound: true }), p));
    return loose.length > 0;
  }, [change, history, phones]);

  /* ---------- Recording ---------- */

  const showParts = useCallback(() => setParts((all) => all.map((x) => {
    const slot = run.current?.slots.find((s) => s.part?.show.id === x.id);
    return slot || x.long !== undefined || !run.current ? x : { ...x, long: Math.max(0, passed(run.current.clock, performance.now()) + run.current.at - x.at) };
  })), []);

  const endPart = useCallback((slot: Slot) => {
    if (!slot.part || !run.current) return;
    run.current.done.push(slot.part.rec);
    run.current.copies.push(slot.part.copy);
    void slot.part.rec.stop().catch(() => null);
    slot.part = undefined;
    showParts();
  }, [showParts]);

  const stopNow = useRef<() => Promise<unknown>>(async () => {});
  const beginPart = useCallback((slot: Slot, source: Source) => {
    const r = run.current;
    if (!r || !source.stream) return;
    const tracks = [...(slot.picture ? source.stream.getVideoTracks() : []), ...(slot.sound ? source.stream.getAudioTracks() : [])].filter((t) => t.readyState === 'live');
    if (!tracks.length) return;
    const copy = new MediaStream(tracks.map((t) => t.clone()));
    const now = performance.now();
    slot.tried = now;
    const own = r.own.get(slot.device);
    const { how } = slot;
    const exact = !!how && (!!how.way || !copy.getVideoTracks().length);
    // The sources are opened one after the other. An exact one that is there from the start on begins at the same second 0 as all others.
    const late = passed(r.clock, now);
    const from = exact && late < TOGETHER ? 0 : late;
    const at = r.at + from;
    try {
      const about = {
        project: r.project, take: r.take, track: slot.track, name: source.name, at, device: source.id, kind: source.kind, made: Date.now(),
        waits: own ? true : undefined, clock: own?.at === undefined ? undefined : (Math.max(now, r.clock.begun) - own.at) / 1000, skipped: skipped(r.clock, now) / 1000 || undefined, exact: (exact && !source.phone) || undefined,
      };
      const ended = (why?: string) => {
        if (run.current !== r) return;
        if (slot.part?.rec === rec) endPart(slot);
        if (why) { say(`The recording stopped. ${why}`); void stopNow.current(); }
      };
      // A phone gets a whole picture every second, because its live copy is what the editor plays later.
      const rec: Recording = how?.grab && !how.grab.used ? startGrab(how.grab, about, { clock: () => r.clock, fps: how.fps, from }, ended) : exact ? startExact(copy, about, { ...how, clock: () => r.clock, from, ...(source.phone && { whole: 1 }) }, ended) : startRecording(copy, about, ended);
      const show: LivePart = { id: P.newId(), track: slot.track, name: source.name, at, picture: slot.picture, stream: copy };
      slot.part = { show, stream: source.stream, copy, rec, exact: exact && !source.phone };
      setParts((all) => [...all, show]);
    } catch {
      copy.getTracks().forEach((t) => t.stop());
      if (!slot.told) say(`${source.name} cannot be recorded`);
      slot.told = true;
    }
  }, [endPart, say]);

  // A device that went away ends its part. When it is back during the recording, a new one begins on the same layer.
  useEffect(() => {
    const r = run.current;
    if (!r || saving) return;
    let later = Infinity;
    for (const slot of r.slots) {
      const source = sources.find((s) => s.id === slot.device);
      if (slot.part && (slot.part.stream !== source?.stream || source?.state !== 'on')) endPart(slot);
      if (slot.part || source?.state !== 'on' || !source.stream || isPaused(r.clock)) continue;
      // One that breaks again at once must not keep the app busy, so it is tried once a second.
      const rest = slot.tried === undefined ? 0 : slot.tried + 1000 - performance.now();
      if (rest <= 0) beginPart(slot, source); else later = Math.min(later, rest);
    }
    if (later === Infinity) return;
    const timer = setTimeout(showParts, later);
    return () => clearTimeout(timer);
  });

  const askRoom = useCallback(async (pictures: number, sounds: number, bits?: number) => {
    const free = await window.desktop?.recFree?.().catch(() => undefined);
    if (free === undefined) return null;
    const seconds = roomFor(free, pictures, sounds, bits);
    setRoom({ seconds, asked: performance.now() });
    return seconds;
  }, []);

  /** Records every linked layer. `phonesToo`: phones without a layer get one first. */
  const start = useCallback(async (phonesToo = false) => {
    if (run.current || starting || saving) return;
    setStarting(true); // opens the devices
    setOpen(true);
    const hows = new Map<string, How>();
    try {
      const fresh = phonesToo && linkPhones();
      // A source of another scene is recorded too, so a change of scene can be undone in the editor.
      const wish = linkedTracks(history.current.now).filter((t) => !t.locked && (isNeeded(t.source!) || t.source!.kept));
      if (!wish.length) return say('Link a layer to a camera or a microphone first, with the button at the layer');
      const find = (t: Track) => latest.current.sources.find((s) => s.id === t.source!.device);
      for (const until = performance.now() + READY; performance.now() < until;) {
        await new Promise((done) => setTimeout(done, 100));
        // One that is not connected is not waited for.
        if (wish.every((t) => { const s = find(t); return !s || s.state === 'on' || s.state === 'failed'; }) && wish.some((t) => find(t)?.stream)) break;
      }
      const ready = wish.filter((t) => find(t)?.state === 'on');
      if (!ready.length) return say('None of the linked devices is connected');
      if (canRecordExactly() && (await canRecordSound())) {
        const chosen = readSettings();
        for (const t of ready) {
          const s = find(t)!;
          const shown = t.source!.picture ? s.stream?.getVideoTracks()[0]?.getSettings() : undefined;
          if (!shown) { hows.set(t.id, { way: null, bits: 0, fps: 0 }); continue; }
          const { width = 1920, height = 1080, frameRate = 30 } = shown;
          const fps = s.kind === 'screen' ? chosen.fps : Math.max(1, Math.min(chosen.fps, Math.round(frameRate)));
          const [w, h] = sizeFor(width, height, s.phone ? 0 : chosen.size);
          const bits = s.phone ? LIVE_BITS : bitsFor(chosen, w, h, fps);
          hows.set(t.id, { way: await wayFor(w, h, fps, bits, chosen.encoder, chosen.codec, chosen.steady), bits, fps, whole: chosen.whole, steady: chosen.steady, size: w < (width & ~1) ? [w, h] : undefined });
        }
        // The helper is faster than the browser. It runs before the clock does, and without it the browser records the screen.
        if (chosen.encoder === 'auto' && chosen.codec === 'auto') await Promise.all(ready.filter((t) => find(t)!.kind === 'screen').map(async (t) => { const how = hows.get(t.id)!; how.grab = await openGrab(find(t)!.id, how.fps, how.bits, chosen.size, chosen.pointer, chosen.whole, chosen.steady); }));
      }
      const pictureBits = ready.filter((t) => t.source!.picture).reduce((sum, t) => sum + (hows.get(t.id)?.bits || LIVE_BITS), 0);
      const left = await askRoom(ready.filter((t) => t.source!.picture).length, ready.length, pictureBits);
      if (left !== null && left < 30) return say('There is no space left on the disk for a recording');
      const now = history.current.now;
      const take = P.newId();
      // The phones start first, so what they keep themselves begins before the live copy.
      const own = new Map<string, OwnRecording>();
      await Promise.all([...new Set(ready.map((t) => find(t)!).filter((s) => s.phone?.records))].map(async (s) => {
        const r = await startOn(s.phone!.id, take, now.id);
        if (r) own.set(s.id, r); else say(`${s.name} does not record itself, so the live picture is used`);
      }));
      if (history.current.now.id !== now.id) { for (const id of own.keys()) stopOn(id.slice(6), take); return; }
      const ids = ready.map((t) => t.id);
      const at = fresh ? P.totalLength(history.current.now) : startFor(history.current.now, ids, engine.time);
      engine.pause();
      // The clock begins a moment later, when all recorders already listen. Else the first words are lost.
      const clock = newClock(performance.now() + (hows.size ? LEAD : 0));
      run.current = {
        take, project: now.id, at, clock, done: [], copies: [], own, lost: new Set(),
        slots: ready.map((t) => ({ track: t.id, device: t.source!.device, picture: t.source!.picture, sound: t.source!.sound, how: hows.get(t.id) })),
        presses: latest.current.onAir && ids.includes(latest.current.onAir) ? [{ at, track: latest.current.onAir }] : [],
      };
      setParts([]);
      for (const slot of run.current.slots) { const s = latest.current.sources.find((x) => x.id === slot.device); if (s) beginPart(slot, s); }
      if (!run.current.slots.some((s) => s.part)) {
        for (const id of own.keys()) stopOn(id.slice(6), take);
        run.current = null;
        return;
      }
      setLost(0);
      setRunning({ clock, at });
      if (left !== null && left < SHORT) say(`Only about ${minutes(left)} fit on the disk`);
      const away = wish.filter((t) => !ready.includes(t));
      if (away.length) say(`Not connected, so not recorded: ${away.map((t) => t.source!.name).join(', ')}`);
    } finally {
      for (const { grab } of hows.values()) if (grab && !grab.used) grab.stop(); // the recording did not begin
      setStarting(false);
    }
  }, [askRoom, beginPart, engine, history, linkPhones, say, saving, startOn, starting, stopOn]);

  useEffect(() => {
    if (!running) return;
    const r = run.current!;
    const pictures = r.slots.filter((s) => s.picture);
    const bits = pictures.reduce((sum, s) => sum + (s.how?.bits || LIVE_BITS), 0);
    const timer = setInterval(() => void askRoom(pictures.length, r.slots.length, bits), 15000);
    const count = setInterval(() => setLost([...r.done, ...r.slots.flatMap((s) => s.part?.rec ?? [])].reduce((sum, x) => sum + (x.lost?.() ?? 0), 0)), 1000);
    return () => { clearInterval(timer); clearInterval(count); };
  }, [askRoom, running]);

  /** All sources stop at the same moment and stay open, so going on needs no waiting. A phone records on by itself, and what it keeps is cut later. */
  const pause = useCallback(() => {
    const r = run.current;
    if (!r || saving || isPaused(r.clock)) return;
    r.clock = pauseAt(r.clock, performance.now());
    for (const slot of r.slots) if (slot.part && !slot.part.exact) endPart(slot);
    setRunning({ clock: r.clock, at: r.at });
  }, [endPart, saving]);
  const resume = useCallback(() => {
    const r = run.current;
    if (!r || saving || !isPaused(r.clock)) return;
    r.clock = resumeAt(r.clock, performance.now());
    for (const slot of r.slots) slot.tried = undefined;
    setRunning({ clock: r.clock, at: r.at }); // the parts that ended begin again with this
  }, [saving]);

  /** Puts recordings on their layers, in step. */
  const land = useCallback(async (all: Recorded[], presses: Switch[], end: number, late: boolean, marks: number[] = []) => {
    const owner = history.current.now.id;
    const { remux } = await import('../engine/remux');
    const landed: { rec: Recorded; file: Media; at: number; start: number }[] = [];
    for (const rec of [...all].sort((a, b) => a.info.at - b.info.at)) {
      const { info } = rec;
      const time = new Date(info.made).toTimeString().slice(0, 5).replace(':', '-');
      // With a table of contents, so jumping in it is fast. When that fails the recording works too, only slower.
      const blob = await remux([{ blob: rec.blob, from: 0, rate: 1 }]).catch(() => rec.blob);
      const [id] = await importFiles([new File([blob], `${info.name} ${time}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`, { type: info.type })]);
      if (history.current.now.id !== owner) { all.forEach((x) => x.leave()); return say('Another project was opened. The recording lands in its own project when you open that again'); }
      if (!id) continue;
      landed.push({ rec, file: media.current.find((m) => m.id === id)!, at: info.at, start: 0 });
    }
    if (!landed.length) return say('Nothing was recorded');

    // All of them run on the clock of this computer, but a picture takes its time through the air. The same sound puts them exactly in step.
    // Not every device hears the same, so each one is compared with those that are in step already. The largest group counts.
    const inRoom = landed.filter((x) => x.rec.info.sound && x.rec.info.kind !== 'sound').sort((a, b) => b.file.duration - a.file.duration);
    const { lineUp } = await import('../engine/listen');
    const groups: (typeof landed)[] = [];
    for (let left = inRoom; left.length;) {
      const group = [left[0]];
      left = left.slice(1);
      // The list grows while it is walked through.
      for (const known of group) {
        const others = left;
        for (const x of others) {
          const line = await lineUp(known.file, x.file, x.at - known.at, NEAR).catch(() => null);
          if (!line) continue;
          x.at = known.at + line.from;
          group.push(x);
          left = left.filter((o) => o !== x);
        }
      }
      groups.push(group);
    }
    const best = groups.reduce<typeof landed>((a, g) => (g.length > a.length ? g : a), []);
    const unsure = inRoom.filter((x) => !best.includes(x) && !x.rec.info.exact).map((x) => x.file.name);
    if (history.current.now.id !== owner) { all.forEach((x) => x.leave()); return; }

    const from = Math.min(...all.map((x) => x.info.at));
    const by = Math.max(0, from - Math.min(...landed.map((x) => x.at)));
    for (const x of landed) { x.at += by; if (Math.abs(x.at - from) < FRAME) x.at = from; } // else the first picture would be empty
    // The part after a lost connection must not reach into the one before it.
    for (const x of landed) {
      const before = Math.max(0, ...landed.filter((o) => o !== x && o.rec.info.track === x.rec.info.track && o.rec.info.at < x.rec.info.at).map((o) => o.at + o.file.duration - o.start));
      if (before > x.at && before - x.at < x.file.duration / 2) { x.start = before - x.at; x.at = before; }
    }
    // Originals that come later find their place by this.
    for (const { rec: { info }, file, at, start } of landed) {
      if (info.kind === 'screen' || info.kind === 'sound') continue;
      const mark: LiveMark = { take: info.take, device: info.device, clock: info.clock, waits: info.waits, place: at - start, begun: info.at, skipped: info.skipped, cut: marks.some((m) => m > info.at + 0.01 && m < info.at + file.duration - 0.01) || undefined };
      media.current = media.current.map((m) => (m.id === file.id ? { ...m, live: mark } : m));
    }
    const layers = [...new Set(landed.map((x) => x.rec.info.track))];
    const heard = heardOf(layers.map((t) => { const own = landed.filter((x) => x.rec.info.track === t); const { info } = own[0].rec; return { audio: own[0].file.kind === 'audio', sound: info.sound, room: info.kind !== 'sound' }; }));
    change((p) => {
      const trackOf = (id: string) => p.tracks.find((t) => t.id === id);
      // The lowest picture fills the video, so an empty project gets its shape.
      const lowest = p.items.some((x) => x.type === 'video' || x.type === 'image') ? undefined
        : landed.filter((x) => x.file.kind === 'video').sort((a, b) => p.tracks.findIndex((t) => t.id === b.rec.info.track) - p.tracks.findIndex((t) => t.id === a.rec.info.track))[0];
      const sized = lowest ? { ...p, ratio: P.ratioFor(...shapeOf(trackOf(lowest.rec.info.track)?.source, lowest.file.width, lowest.file.height)) } : p;
      const q = landed.reduce((r, { rec, file, at, start }) => {
        return P.placeItem(r, P.newItem({
          ...(file.kind === 'video' && lookOf(p, trackOf(rec.info.track))),
          ...itemFilters(trackOf(rec.info.track)?.source?.filters, file.kind === 'video'),
          type: file.kind === 'video' ? 'video' : 'audio', name: file.name, media: file.id, track: rec.info.track, at, start, end: file.duration, source: file.duration,
          ...(!heard[layers.indexOf(rec.info.track)] && { volume: 0 }),
        }));
      }, sized);
      const marked = marks.reduce((r, m) => (r.markers.some((x) => Math.abs(x - m) < 0.05) ? r : { ...r, markers: [...r.markers, m].sort((a, b) => a - b) }), q);
      return cutAngles(marked, presses, end);
    });
    const kept = await Promise.all(landed.map((x) => stored(x.file.id)));
    await save();
    // Only now it is safe to let the recording itself go.
    for (const [i, x] of landed.entries()) if (kept[i]) await x.rec.forget(keepName(x.rec.info, history.current.now.name, readSettings().naming));
    const cameras = landed.every((x) => x.file.kind === 'video');
    const count = layers.length === 1 ? (cameras ? 'one camera' : 'one source') : `${layers.length} ${cameras ? 'cameras' : 'sources'}, in step`;
    if (late) say('A recording that was cut off is on the timeline again', true);
    else say(unsure.length ? `Recorded. ${unsure.map((n) => `"${n}"`).join(', ')} may be a moment off, because the sound did not match` : `Recorded ${count}`, !unsure.length);
  }, [change, history, importFiles, media, save, say, stored]);

  /** What is put on the timeline now. An original that arrives meanwhile waits for it. */
  const landing = useRef<Promise<void>>(Promise.resolve());

  /** Gives where the recording lies on the timeline, or null when nothing came of it. */
  const stop = useCallback(async (): Promise<{ from: number; to: number } | null> => {
    const r = run.current;
    if (!r || saving) return null;
    setSaving(true);
    const end = r.at + passed(r.clock, performance.now());
    let good = false;
    const recs = [...r.done, ...r.slots.flatMap((s) => s.part?.rec ?? [])];
    const work = (async () => {
      const all = (await Promise.all(recs.map((x) => x.stop().catch(() => null)))).filter((x) => x !== null);
      // The phones stop last, so what they keep themselves covers the live copy.
      for (const id of r.own.keys()) stopOn(id.slice(6), r.take);
      for (const c of [...r.copies, ...r.slots.flatMap((s) => s.part?.copy ?? [])]) c.getTracks().forEach((t) => t.stop());
      run.current = null;
      setRunning(null);
      if (!all.length) return say('Nothing was recorded');
      for (const x of all) if (r.lost.has(x.info.device)) x.info.waits = false;
      if (history.current.now.id !== r.project && window.desktop?.recLeft) {
        all.forEach((x) => x.leave());
        return say('The recording belongs to another project. It lands there when you open that again');
      }
      await land(all, r.presses, end, false, joints(r.clock).map((s) => r.at + s).filter((m) => m > r.at + 0.05 && m < end - 0.05));
      good = true;
    })();
    landing.current = work.catch(() => {});
    try {
      await work;
    } catch (e) {
      say(`The recording could not be added: ${message(e)}`);
    } finally {
      run.current = null;
      setRunning(null);
      setParts([]);
      setOnAir(null);
      setSaving(false);
    }
    return good ? { from: r.at, to: end } : null;
  }, [history, land, say, saving, stopOn]);
  stopNow.current = stop;

  // Recordings that were cut off by a crash or by closing the app come back when their project is open.
  const landRef = useRef(land);
  landRef.current = land;
  useEffect(() => {
    if (!loaded || !window.desktop?.recLeft) return;
    let gone = false;
    const look = async () => {
      await landing.current;
      if (gone || run.current) return;
      const known = new Set((await db.listProjects()).map((p) => p.id));
      const left = await leftRecordings(project.id, (id) => known.has(id));
      if (gone) return left.forEach((x) => x.leave());
      for (const take of new Set(left.map((x) => x.info.take))) await landRef.current(left.filter((x) => x.info.take === take), [], 0, true);
    };
    landing.current = look().catch((e) => say(`A recording could not be put back: ${message(e)}`));
    return () => { gone = true; };
  }, [loaded, project.id, say]);

  /* ---------- Switching ---------- */

  /** Shows camera `n`, from 1 on: in the recording that runs, or in the video from the playhead on. */
  const showAngle = useCallback((n: number) => {
    const track = angleTracks(history.current.now)[n - 1];
    if (!track) return;
    const r = run.current;
    if (r) {
      if (saving || !r.slots.some((s) => s.track === track.id)) return;
      r.presses.push({ at: r.at + passed(r.clock, performance.now()), track: track.id });
      return setOnAir(track.id);
    }
    if (open) return setOnAir((was) => (was === track.id ? null : track.id));
    const before = history.current.now;
    if (!before.items.some((i) => i.track === track.id && i.at <= engine.time + 1e-3 && P.endOf(i) > engine.time)) return say(`"${track.name}" has nothing at the playhead`);
    change((p) => switchAngle(p, engine.time, track.id));
  }, [change, engine, history, open, say, saving]);

  /* ---------- The originals of the phones ---------- */

  const patchLive = useCallback((fits: (m: LiveMark) => boolean) => {
    if (!media.current.some((m) => m.live?.waits && fits(m.live))) return;
    media.current = media.current.map((m) => (m.live?.waits && fits(m.live) ? { ...m, live: { ...m.live, waits: undefined } } : m));
    touched();
  }, [media, touched]);
  /** The live copies stay in the video for good. An original that still comes is put in its place anyway. */
  const stopWaiting = useCallback(() => patchLive(() => true), [patchLive]);

  useEffect(() => {
    onRecording.current = (id, r) => {
      const device = `phone:${id}`;
      const name = phones.find((p) => p.id === id)?.name ?? 'A phone';
      const now = run.current;
      // It still records something that has ended here, because it was away at that moment.
      if (r.on && now?.take !== r.take && !starting) return void stopOn(id, r.take);
      if (!r.lost) return;
      if (now?.take === r.take) now.lost.add(device);
      patchLive((m) => m.take === r.take && m.device === device);
      say(`${name} could not keep its own recording. The live picture stays in the video`);
    };
    return () => { onRecording.current = null; };
  }, [onRecording, patchLive, phones, say, starting, stopOn]);

  /** The original of a phone arrived. It takes the place of the live copy, everywhere it is used. */
  const openTake = useCallback(async (take: Take, name: string, load: () => Promise<Blob | undefined>) => {
    await landing.current;
    const now = history.current.now;
    if (now.id !== take.project && (await db.listProjects()).some((p) => p.id === take.project)) throw new LaterError();
    const blob = await load();
    if (!blob) throw new Error('The clip is missing');
    const [id] = await importFiles([new File([blob], name)]);
    const file = media.current.find((m) => m.id === id);
    if (!file) throw new Error('This clip cannot be played on this computer');
    const copies = media.current.filter((m) => m.live?.take === take.id && m.live.device === `phone:${take.device}`);
    if (!copies.length) return say(`"${file.name}" is in the library`, true);
    const { lineUp } = await import('../engine/listen');
    const own: Laid[] = [];
    for (const m of copies) {
      const place = (m.live!.place ?? 0) + (m.live!.skipped ?? 0); // on a clock without pauses, as that of the phone
      const clock = m.live!.clock === undefined ? undefined : m.live!.clock - (take.after ?? 0);
      const line = await lineUp(file, m, clock ?? 0, clock === undefined ? 4 : 1).catch(() => null);
      own.push({ place, seconds: m.duration, line: line ?? { from: clock ?? 0, rate: 1 }, sure: !!line });
    }
    let whole = wholeOf(own);
    let unsure = !own.some((x) => x.sure);
    // The sound of a live copy is stretched a little whenever the Wi-Fi is slow. Clean recordings of the same moment tell the place better.
    const others = media.current.filter((m) => m.live?.take === take.id && m.live.device !== `phone:${take.device}`);
    // The clocks of the phones were compared all the time, so between two originals they are right to a few hundredths of a second.
    const timed = copies.find((m) => m.live!.clock !== undefined && m.live!.begun !== undefined)?.live;
    const zero = timed && timed.begun! + (timed.skipped ?? 0) - timed.clock! + (take.after ?? 0);
    const originals = others.flatMap((m) => (m.live!.originals ?? []).flatMap((o) => { const f = media.current.find((x) => x.id === o.file); return f ? [{ ...o, file: f }] : []; }));
    const clean = [
      ...originals.map((o) => (zero !== undefined && o.zero !== undefined ? { file: o.file, whole: o.whole, at: o.whole.zero + zero - o.zero, near: 0.25 } : { file: o.file, whole: o.whole, at: whole.zero, near: NEAR })),
      ...others.filter((m) => !m.live!.device.startsWith('phone:') && m.live!.place !== undefined && !m.live!.cut).map((m) => ({ file: m as Media, whole: { zero: m.live!.place! + (m.live!.skipped ?? 0), rate: 1 }, at: whole.zero, near: NEAR })),
    ];
    let found = false;
    for (const other of clean) {
      const guess = (other.at - other.whole.zero) * other.whole.rate;
      let line = await lineUp(other.file, file, guess, other.near).catch(() => null);
      // A phone that was too busy can name a wrong start. The sound still tells it, further away.
      if (!line && other.near < NEAR) line = await lineUp(other.file, file, guess, NEAR).catch(() => null);
      if (!line) continue;
      whole = besides(other.whole, line);
      found = true;
      break;
    }
    const byClock = clean.find((c) => c.near < NEAR);
    if (!found && byClock) whole = { zero: byClock.at, rate: 1 };
    unsure &&= !found;
    const lines = new Map<string, Line>(copies.map((m, i) => [m.id, lineIn(whole, own[i].place)]));
    // The live copy is small and has a whole picture every second, so it is the best copy for playback. Only when it covers everything.
    const seen = copies.filter((m) => m.kind === 'video');
    const line = seen.length === 1 ? lines.get(seen[0].id)! : null;
    const covers = !!line && line.from < 1 && line.from + line.rate * seen[0].duration > file.duration - 1;
    if (proxies && line && covers && needsProxy(file, true) && Math.abs(Math.log((file.width / file.height) / (seen[0].width / seen[0].height))) < 0.02) {
      try {
        const { remux } = await import('../engine/remux');
        const small = await remux([{ blob: (await db.loadFile(seen[0].id)) ?? (await (await fetch(seen[0].url)).blob()), ...line }]);
        await db.saveFile(proxyKey(file.id), small);
        if (history.current.now.id === now.id) media.current = media.current.map((m) => (m.id === file.id ? { ...m, proxy: true, proxyUrl: URL.createObjectURL(small) } : m));
      } catch { /* it gets another copy, or plays from the original */ }
    }
    if (history.current.now.id !== now.id) throw new LaterError();
    // Undo must not bring the live copy back, so every step of the history gets the original.
    history.current = inHistory(history.current, (p) => copies.reduce((q, m) => takeOriginal(q, m.id, lines.get(m.id)!, file), p));
    const used = (m: Media) => [...history.current.past, history.current.now, ...history.current.future].some((p) => p.items.some(function has(i: Item): boolean { return i.media === m.id || !!i.merged?.some(has); }));
    media.current = media.current.map((m) => (copies.some((c) => c.id === m.id) ? { ...m, removed: !take.more, live: { ...m.live!, originals: [...(m.live!.originals ?? []), { file: file.id, whole, zero }], waits: used(m) && take.more ? m.live!.waits : undefined } } : m));
    touched();
    await stored(file.id);
    await save();
    say(unsure ? `"${file.name}" is in the video now. Look if it is in step, because the sound did not match` : `"${file.name}" is in the video now, in full quality`, !unsure);
  }, [history, importFiles, media, proxies, save, say, stored, touched]);

  return {
    openTake,
    studio: {
      open, setOpen, setHolding, asking, setAsking, sources, looked, lookAgain, tryAgain, linkSource, addSource, start, stop, pause, resume, lost, running, parts, saving, starting, onAir, showAngle, room,
      waiting: waitingFor(project, media.current).length, stopWaiting,
    },
  };
}
