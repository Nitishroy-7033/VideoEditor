// Connects the queue of exports with the screen.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { queue, textOf, type Job } from '../engine/queue';
import { outputOf, partsOf, storedOutput, type Output, type Part } from '../model/output';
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
    const parts = partsOf(ed.project, ed.exportWhat, ed.selection);
    const output = outputOf(ed.settings);
    // Chapters belong to the whole video, not to one clip of it.
    const chapters = ed.settings.chapterFile && ed.exportWhat !== 'clips' ? (part: Part) => chaptersText(part.project, part.from, part.to) : undefined;
    return await queue.add(parts, ed.media, output, now, ed.settings.exportName === 'date' ? ` ${today()}` : '', chapters);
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
