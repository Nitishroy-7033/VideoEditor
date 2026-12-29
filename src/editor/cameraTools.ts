// Projects from CreatorCam: from a file, or sent by the phone over Wi-Fi. See docs/phone-link-plan.md.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import * as db from '../model/db';
import { fromCamera, readCamera, readTable } from '../model/fromCamera';
import { readMedia, type Media, type MediaMeta } from '../model/media';
import type { Lut } from '../model/lut';
import { itemById, type History, type Item, type Project } from '../model/project';
import { landShot } from '../model/shots';
import { answerCamera } from '../model/toCamera';
import { LaterError, type Take } from './studioTools';
import type { LinkEvent } from '../platform/desktop';

const ON = 'video-editor:phone-link';
const PIECE = 8 * 1024 * 1024;
const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');

interface Parts {
  history: RefObject<History>;
  media: RefObject<Media[]>;
  change(fn: (p: Project) => Project): void;
  importFiles(files: Iterable<File>): Promise<string[]>;
  /** The clip of a new file, not placed yet. */
  clipOf(m: Media): Item;
  /** The original of a live recording. */
  openTake(take: Take, name: string, load: () => Promise<Blob | undefined>): Promise<void>;
  /** A phone wants to be a live camera. */
  answerLive(offer: string): Promise<unknown>;
  openProject(id: string): Promise<boolean>;
  listProjects(): Promise<void>;
  /** The film strip and the waveform of a file. It counts only while the project with this file is open. */
  onDetails(id: string, change: Partial<MediaMeta>): void;
  luts: Lut[];
  addLuts(luts: Lut[]): void;
  setHome(on: boolean): void;
  say(text: string, ok?: boolean): void;
}

/** What the phone is sending now. `done` and `total` are bytes. */
export interface Incoming { id: string; title: string; done: number; total: number; opening?: boolean }

export function useCameraTools({ history, media, change, importFiles, clipOf, answerLive, openTake, openProject, listProjects, onDetails, luts, addLuts, setHome, say }: Parts) {
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<Incoming | null>(null);

  /** A new clip for the shoot list. It lands at its place, in the project that asked for it. */
  const openShot = useCallback(async (json: string, part: (name: string) => Promise<Blob | undefined>) => {
    const { shot, files } = JSON.parse(json) as { shot: { id: string; project: string }; files?: { name?: string }[] };
    const blob = await part('media/0');
    if (!blob) throw new Error('The clip is missing');
    if (history.current.now.id !== shot.project && !(await openProject(shot.project))) say('The project of this shot is gone. The clip is put into the open project');
    const file = new File([blob], String(files?.[0]?.name || 'Shot.mp4'));
    const [id] = await importFiles([file]);
    const m = media.current.find((x) => x.id === id);
    if (!m) throw new Error('This clip cannot be played on this computer');
    const clip = clipOf(m);
    change((p) => landShot(p, shot.id, clip));
    setHome(false);
    if (itemById(history.current.now, clip.id)) say(`"${m.name}" is at its place`, true);
    else say(`"${m.name}" is in the library, because its place in the video is gone or locked`);
  }, [change, clipOf, history, importFiles, media, openProject, say, setHome]);

  /** Makes a new project of what the phone packed, and opens it. `part` gives a file of the package by its name. */
  const openCamera = useCallback(async (part: (name: string) => Promise<Blob | undefined>) => {
    const head = await part('creatorcam.json');
    if (!head) throw new Error('This is not a project of CreatorCam');
    const text = await head.text();
    const { shot, take, files } = JSON.parse(text) as { shot?: unknown; take?: Take; files?: { name?: string }[] };
    if (shot) return openShot(text, part);
    if (take) return openTake(take, String(files?.[0]?.name || 'Recording.mp4'), () => part('media/0'));
    const pack = readCamera(text);
    const tables = [];
    const count = Object.values(pack.looks).reduce((n, l) => Math.max(n, (l.file ?? -1) + 1), 0);
    for (let n = 0; n < count; n++) {
      const file = await part(`luts/${n}`);
      if (!file) throw new Error('A LUT of this project is missing');
      tables.push(readTable(new Uint8Array(await file.arrayBuffer())));
    }

    const ids = new Map<string, string>();
    const media = new Map<string, MediaMeta>();
    // The film strips are made while the project is not open yet. Until then they are kept here.
    let open = false;
    const details = (id: string, change: Partial<MediaMeta>) => {
      if (open) return onDetails(id, change);
      const m = media.get(id);
      if (m) media.set(id, { ...m, ...change });
    };
    const bad: string[] = [];
    const urls: string[] = [];
    for (const [n, f] of pack.files.entries()) {
      const blob = await part(`media/${n}`);
      if (!blob) { bad.push(f.name); continue; }
      const file = new File([blob], f.name);
      let meta: MediaMeta;
      try {
        const { url, proxyUrl: _proxy, ...read }: Media = await readMedia(file, details);
        urls.push(url);
        meta = read;
      } catch {
        // It cannot be shown here, but it stays in the project, so it works after a missing codec was installed.
        bad.push(f.name);
        meta = { id: `cam${Date.now().toString(36)}${n}`, name: f.name, kind: f.kind === 'photo' ? 'image' : f.kind, duration: f.seconds, width: f.width, height: f.height, frames: [], peaks: [] };
      }
      ids.set(f.uri, meta.id);
      media.set(meta.id, { ...meta, ...media.get(meta.id) });
      await db.saveFile(meta.id, file);
    }
    const { project, luts } = fromCamera(pack, ids, tables);
    for (const lut of luts) await db.saveLut(lut);
    addLuts(luts);
    await db.saveProject({ id: project.id, name: project.name, changed: project.changed, project, media: [...media.values()] });
    await listProjects();
    await openProject(project.id);
    open = true;
    for (const m of media.values()) onDetails(m.id, { frames: m.frames, peaks: m.peaks });
    setHome(false);
    // The film strips read from these addresses for a while.
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 120000);
    if (bad.length) say(`Opened "${project.name}", but ${bad.length === 1 ? `"${bad[0]}" cannot` : `${bad.length} files cannot`} be played on this computer`);
    else say(`Opened "${project.name}" from CreatorCam`, true);
  }, [addLuts, listProjects, onDetails, openProject, openShot, openTake, say, setHome]);

  /* ---------- Over Wi-Fi: only the desktop app can receive ---------- */

  const queue = useRef<Promise<void>>(Promise.resolve());
  const later = useRef(new Map<string, string>()); // originals of a project that is not open
  const taken = useRef(new Set<string>()); // the dialog asks again for what is waiting
  const take = useCallback((id: string, title: string) => {
    const bridge = window.desktop;
    if (!bridge?.linkRead || taken.current.has(id)) return;
    taken.current.add(id);
    // One after the other: each one opens its project.
    queue.current = queue.current.then(async () => {
      setIncoming({ id, title, done: 1, total: 1, opening: true });
      try {
        const sizes = await bridge.linkSizes(id);
        const load = async (n: number) => {
          const parts: Blob[] = [];
          for (let at = 0; at < sizes[n]; at += PIECE) parts.push(new Blob([await bridge.linkRead(id, n, at, Math.min(PIECE, sizes[n] - at)) as BlobPart]));
          return new Blob(parts);
        };
        // The first file is the list of the others: their names in the order they were sent.
        const names = JSON.parse(await (await load(0)).text()) as string[];
        await openCamera(async (name) => { const n = names.indexOf(name); return n < 0 ? undefined : load(n + 1); });
        await bridge.linkForget(id);
      } catch (e) {
        if (e instanceof LaterError) { later.current.set(id, title); return say(`"${title}" is here. It goes into its project when you open that`, true); }
        say(`"${title}" could not be opened: ${message(e)}`);
      } finally {
        taken.current.delete(id);
        setIncoming(null);
      }
    });
  }, [openCamera, say]);

  const latest = useRef(take);
  latest.current = take;
  // Another project is open now. Maybe something waited for this one.
  const { id: opened } = history.current.now;
  useEffect(() => {
    const all = [...later.current];
    later.current.clear();
    for (const [id, title] of all) latest.current(id, title);
  }, [opened]);
  useEffect(() => window.desktop?.onLink?.((e: LinkEvent) => {
    if (e.kind === 'phone') setPhone(e.name);
    else if (e.kind === 'begin' || e.kind === 'progress') setIncoming({ id: e.id, title: e.title, done: e.done, total: e.total });
    else if (e.kind === 'ready') latest.current(e.id, e.title);
    else if (e.kind === 'cut') { setIncoming(null); say(`The phone stopped sending "${e.title}". Send it again to go on where it stopped.`); }
  }), [say]);

  const known = useRef(luts);
  known.current = luts;
  const live = useRef(answerLive);
  live.current = answerLive;
  useEffect(() => window.desktop?.onLinkAsk?.((what) => {
    if (what.startsWith('live:')) return live.current(what.slice(5));
    if (what === 'shots') {
      const { id, name, shots = [] } = history.current.now;
      return { project: { id, name }, shots: shots.map((s) => ({ id: s.id, text: s.text, seconds: s.seconds })) };
    }
    return answerCamera(what, known.current);
  }), [history]);

  /** Starts to listen for the phone. `fresh`: a new code, so phones that knew the old one cannot connect any more. */
  const startLink = useCallback(async (fresh = false) => {
    try {
      const made = await window.desktop!.linkOpen(fresh);
      localStorage.setItem(ON, '1');
      setLink(made);
      if (fresh) setPhone(null);
      for (const w of made.waiting) latest.current(w.id, w.title);
    } catch (e) {
      say(`The phone cannot connect: ${message(e)}`);
    }
  }, [say]);
  const stopLink = useCallback(async () => {
    localStorage.removeItem(ON);
    setLink(null);
    setPhone(null);
    await window.desktop?.linkClose();
  }, []);
  // Once connected, it works again after a restart without a new code.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !window.desktop?.linkOpen || !localStorage.getItem(ON)) return;
    started.current = true;
    void startLink();
  }, [startLink]);

  return { openCamera, phoneLink: { link, phone, incoming, startLink, stopLink } };
}
