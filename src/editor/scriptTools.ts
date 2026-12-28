// Makes a rough cut: finds the lines of a script in what was said, and puts the last good take of each in order.
import { useCallback, type RefObject } from 'react';
import { CAPTION_LOOKS, TEXT } from '../data/catalog';
import type { Engine } from '../engine/Engine';
import * as db from '../model/db';
import type { Media, MediaMeta } from '../model/media';
import type { History } from '../model/project';
import { findTakes, linesOf, roughCut, spokenClips } from '../model/roughCut';

type Working = { text: string; done: number; stop?: () => void } | null;
const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');

interface Parts {
  engine: Engine;
  history: RefObject<History>;
  media: RefObject<Media[]>;
  captionLook: string;
  working: Working;
  setWorking(w: Working): void;
  save(): Promise<void>;
  openProject(id: string): Promise<boolean>;
  listProjects(): Promise<void>;
  say(text: string, ok?: boolean): void;
}

export function useScriptTools({ engine, history, media, captionLook, working, setWorking, save, openProject, listProjects, say }: Parts) {
  /** Gives the lines that nobody said, or null when no rough cut was made. */
  const cutToScript = useCallback(async (script: string, model: 'fast' | 'good', language: string, most: number): Promise<string[] | null> => {
    if (working) { say('Wait until the other work is ready'); return null; }
    const p = history.current.now;
    const clips = spokenClips(p);
    if (!clips.length) { say('Add the videos in which the script is spoken first'); return null; }
    const job = new AbortController();
    const show = (text: string, done: number) => setWorking({ text, done, stop: () => job.abort() });
    engine.pause();
    show('Loading the speech model', 0);
    try {
      const { hear } = await import('../engine/speech');
      // Music and other layers would only make it harder to understand.
      const heard = await hear({ ...p, items: clips }, (id) => media.current.find((m) => m.id === id && m.url), model, language || undefined, job.signal, show);
      if (history.current.now.id !== p.id || job.signal.aborted) return null;
      const { takes, missing } = findTakes(p, clips, script, heard);
      if (!takes.length) { say(heard.length ? 'No line of the script was found in the videos' : 'No speech was found'); return null; }
      const look = CAPTION_LOOKS.find((l) => l.name === captionLook)!;
      const made = roughCut({ ...p, script }, takes, { ...TEXT, ...look.style }, look.y, most, missing);
      await save();
      const files: MediaMeta[] = media.current.map(({ url: _url, proxyUrl: _proxy, ...m }) => m);
      await db.saveProject({ id: made.id, name: made.name, changed: made.changed, project: made, media: files });
      await listProjects();
      await openProject(made.id);
      say(missing.length ? `Rough cut with ${takes.length} of ${takes.length + missing.length} lines. "${missing[0]}" was not found${missing.length > 1 ? `, and ${missing.length - 1} more` : ''}. See the shoot list` : `Rough cut with all ${linesOf(script).length} lines`, !missing.length);
      return missing;
    } catch (e) {
      if (!job.signal.aborted) say(`No rough cut: ${/fetch|network/i.test(message(e)) ? 'the speech model could not be loaded. The first time needs internet' : message(e)}`);
      return null;
    } finally {
      setWorking(null);
    }
  }, [captionLook, engine, history, listProjects, media, openProject, save, say, setWorking, working]);
  return { cutToScript };
}
