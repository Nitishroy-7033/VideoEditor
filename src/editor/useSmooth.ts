// Makes a heavy part of the project into one file, which the preview plays instead of drawing every picture. Part of useEditor.
import { useCallback, type RefObject } from 'react';
import type { Engine } from '../engine/Engine';
import type { Media } from '../model/media';
import { NORMAL, rangeOf } from '../model/output';
import * as P from '../model/project';
import type { Settings } from '../model/settings';
import { sameLook } from '../model/smooth';

interface Parts {
  engine: Engine;
  history: RefObject<P.History>;
  media: RefObject<Media[]>;
  selection: string[];
  settings: Settings;
  working: { text: string; done: number } | null;
  setWorking(w: { text: string; done: number; stop?(): void } | null): void;
  say(text: string, ok?: boolean): void;
}

/** A file in memory. The parts of a video are not written in order. */
function memoryFile() {
  const parts: { data: Uint8Array<ArrayBuffer>; at: number }[] = [];
  return {
    async write(data: Uint8Array, at: number) { parts.push({ data: new Uint8Array(data), at }); },
    blob(type: string) {
      const all = new Uint8Array(parts.reduce((n, p) => Math.max(n, p.at + p.data.length), 0));
      for (const { data, at } of parts) all.set(data, at);
      return new Blob([all], { type });
    },
  };
}

/** The part to make: the selected clips, else the part between the in and the out point, else everything. */
function partOf(p: P.Project, ids: string[]) {
  const own = p.items.filter((i) => ids.includes(i.id));
  if (own.length) return { from: Math.min(...own.map((i) => i.at)), to: Math.max(...own.map(P.endOf)) };
  return rangeOf(p) ?? { from: 0, to: P.totalLength(p) };
}

export function useSmooth({ engine, history, media, selection, settings, working, setWorking, say }: Parts) {
  /** `all`: the whole project, whatever is selected or marked. */
  return useCallback(async (all = false) => {
    if (working) return say('Wait until the other work is ready');
    const project = history.current.now;
    const { from, to } = all ? { from: 0, to: P.totalLength(project) } : partOf(project, selection);
    if (to - from < P.SHORTEST) return say('Add a clip first');
    const job = new AbortController();
    const show = (done: number) => setWorking({ text: 'Rendering for smooth playback', done, stop: () => job.abort() });
    engine.pause();
    show(0);
    try {
      const { exportVideo } = await import('../engine/exporter');
      const file = memoryFile();
      const output = { ...NORMAL, short: settings.previewShort, fps: P.clamp(settings.exportFps, 30, 60), quality: 'best' as const, keySeconds: 1 };
      await exportVideo({ name: project.name, project, from, to }, media.current, output, file, { signal: job.signal, onProgress: show });
      const { now } = history.current;
      if (now.id !== project.id) return;
      engine.addReady(from, to, project, output.short, file.blob('video/mp4'));
      if (sameLook(project, now, from, to)) say('This part plays smoothly now, until you change it', true);
      else say('This part was changed while it was rendered. Render it again');
    } catch (e) {
      if (!job.signal.aborted) say(`Not rendered: ${e instanceof Error && e.message ? e.message : 'something went wrong'}`);
    } finally {
      setWorking(null);
    }
  }, [engine, history, media, say, selection, setWorking, settings.exportFps, settings.previewShort, working]);
}
