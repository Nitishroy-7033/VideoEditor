// Connects the queue of exports with the screen.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { queue, textOf, type Job } from '../engine/queue';
import { cleanOutput, fitted, NORMAL, outputOf, partsOf, PRESETS, storedOutput, wantedRatio, type Output, type Part } from '../model/output';
import { subtitleTracks } from '../model/subtitles';
import { fileFor } from './subtitleTools';
import { chaptersText } from '../model/project';
import type { Editor } from './useEditor';

/** The queue. Whoever uses this is drawn again when something in it changes. */
export function useQueue() {
  useSyncExternalStore(queue.listen, () => queue.version);
  return queue;
}

/** The choices for the next export, and how to change them. */
export function useOutput(ed: Editor): [Output, (patch: Partial<Output>) => void] {
  const { settings, setSettings } = ed;
  return [outputOf(settings), (patch) => setSettings(storedOutput(settings, patch))];
}

/** The local date, like 2026-12-27. */
const today = () => new Date().toLocaleDateString('sv');

/** Asks where to save, then adds what is chosen. Gives the ids of the new jobs. */
export async function addExport(ed: Editor, now: boolean): Promise<string[]> {
  try {
    const parts = partsOf(ed.now(), ed.exportWhat, ed.selection);
    const output = outputOf(ed.settings);
    // Chapters belong to the whole video, not to one clip of it.
    const chapters = ed.settings.chapterFile && ed.exportWhat !== 'clips' ? (part: Part) => chaptersText(part.project, part.from, part.to) : undefined;
    const ending = ed.settings.exportName === 'date' ? ` ${today()}` : '';
    return await queue.addAll(parts.map((part) => ({ part, output, ending, chapters: chapters?.(part), beside: subsBeside(part, output) })), ed.media, now);
  } catch (e) {
    ed.say(`Not added: ${textOf(e)}`);
    return [];
  }
}

let shown = 0;
/** For the panel that shows the queue, so nothing is told twice. */
export function useShown() {
  useEffect(() => { shown++; return () => { shown--; }; }, []);
}

/** Tells how an export ended, when the queue is not on the screen. */
export function useExportNotes(ed: Editor) {
  const latest = useRef(ed);
  latest.current = ed;
  useEffect(() => {
    queue.onEnd = (job: Job, done) => {
      const now = latest.current;
      if (done && now.settings.exportShow && !queue.waiting.length) queue.reveal(done.id); // once, after the last one
      if (now.exporting || shown) return;
      if (done) now.say(`"${job.name}" is ready`, true); else now.say(`"${job.name}" was not made: ${job.error}`);
    };
    return () => { queue.onEnd = null; };
  }, []);
}

/* ---------- Own ready-made choices, and several exports at once ---------- */

export interface OwnPreset { name: string; set: Output }
const OWN = 'video-editor:export-presets';
const readOwn = (): OwnPreset[] => {
  try {
    const list = JSON.parse(localStorage.getItem(OWN) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x?.name === 'string').map((x) => ({ name: x.name, set: { ...NORMAL, ...cleanOutput(x.set), short: Number(x.set?.short) || NORMAL.short, fps: Number(x.set?.fps) || NORMAL.fps, quality: x.set?.quality in { small: 1, good: 1, best: 1 } ? x.set.quality : 'good' } })) : [];
  } catch { return []; }
};
let own = readOwn();
const heard = new Set<() => void>();
export const useOwnPresets = () => useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f); }; }, () => own);
export function keepPresets(list: OwnPreset[]) {
  own = list;
  localStorage.setItem(OWN, JSON.stringify(own));
  heard.forEach((f) => f());
}

/** What is chosen for one place: its own choices, in its own shape. The way to fit it in is the one that is chosen now. */
export function outputFor(ed: Editor, id: string): Output | null {
  const now = outputOf(ed.settings);
  const mine = own.find((x) => `own:${x.name}` === id);
  if (mine) return mine.set;
  const preset = PRESETS.find((x) => x.id === id);
  return preset ? fitted({ ...now, ...preset.set, preset: id, ratio: wantedRatio(ed.project, preset) ?? '' }) : null;
}
/** One video for each place. All of them wait in the queue, or start now. */
export async function addSeveral(ed: Editor, ids: string[], now: boolean): Promise<string[]> {
  const day = ed.settings.exportName === 'date' ? ` ${today()}` : '';
  const orders = ids.flatMap((id) => {
    const output = outputFor(ed, id);
    const name = id.startsWith('own:') ? id.slice(4) : PRESETS.find((x) => x.id === id)?.full ?? id;
    return output ? partsOf(ed.project, ed.exportWhat, ed.selection).map((part) => ({ part, output, ending: `${day} - ${name}`, beside: subsBeside(part, output) })) : [];
  });
  try { return await queue.addAll(orders, ed.media, now); } catch (e) { ed.say(`Not added: ${textOf(e)}`); return []; }
}

/** The files with subtitles beside a video, one for each language. */
function subsBeside(part: Part, o: Output): (readonly [string, string])[] | undefined {
  if (!o.subs) return undefined;
  const tracks = subtitleTracks(part.project);
  const used = new Set<string>();
  const files = tracks.flatMap((t, n) => {
    const { end, text, empty } = fileFor(part.project, t, o.subs as 'srt', part.from, part.to);
    if (empty) return [];
    const ending = used.has(end) ? end.replace(/(\.\w+)$/, ` ${n + 1}$1`) : end;
    used.add(end);
    return [[ending, text] as const];
  });
  return files.length ? files : undefined;
}

/** About how long it takes, in seconds, from what the exports before it took. Null while there was none. */
export function timeFor(pixels: number, codec: string): number | null {
  const paces = (all: typeof queue.finished) => all.flatMap((f) => (f.pace && f.pace > 0 ? [f.pace] : [])).slice(0, 5).sort((a, b) => a - b);
  const same = paces(queue.finished.filter((f) => f.codec === codec));
  const list = same.length ? same : paces(queue.finished);
  return list.length ? pixels / 1e6 / list[Math.floor(list.length / 2)] : null;
}
