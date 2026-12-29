// The slower tools of the Edit screen: several clips as one, cuts at scene changes, a steady picture. Part of useEditor.
import { useCallback, useRef, type RefObject } from 'react';
import type { Engine } from '../engine/Engine';
import { cutAt, cutsOf, mergeItems, mergeScene, needsScene, takeApart, type Change } from '../model/arrange';
import type { Media } from '../model/media';
import * as P from '../model/project';
import type { Item, Project } from '../model/project';
import type { Settings } from '../model/settings';
import { withCredits } from '../model/sounds';

interface Parts {
  engine: Engine;
  history: RefObject<P.History>;
  media: RefObject<Media[]>;
  selected: string | null;
  settings: Settings;
  working: { text: string; done: number } | null;
  setWorking(w: { text: string; done: number } | null): void;
  chosenItems(): Item[];
  change(fn: (p: Project) => Project): void;
  select(ids: string[]): void;
  importFiles(files: File[]): Promise<string[]>;
  lockedNote(id: string | null): boolean;
  say(text: string, ok?: boolean): void;
}

const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');

export function useEditTools({ engine, history, media, selected, settings, working, setWorking, chosenItems, change, select, importFiles, lockedNote, say }: Parts) {
  /** The last look at a file, so another sensitivity is there at once. */
  const seen = useRef<{ key: string; list: Change[] } | null>(null);

  /** Runs a slow job. The project and these clips have to be the same afterwards, else its result is thrown away. */
  const work = useCallback(async <T,>(text: string, own: Item[], run: (tell: (done: number) => void) => Promise<T>, use: (result: T) => unknown) => {
    if (working) return say('Wait until the other clip is ready');
    const owner = history.current.now.id;
    engine.pause();
    setWorking({ text, done: 0 });
    try {
      const result = await run((done) => setWorking({ text, done }));
      const { now } = history.current;
      if (now.id !== owner) return;
      if (own.some((i) => P.itemById(now, i.id) !== i)) return say('The clip was changed in the meantime. Try again.');
      await use(result);
    } catch (e) {
      say(`${text} did not work: ${message(e)}`);
    } finally {
      setWorking(null);
    }
  }, [engine, history, say, setWorking, working]);

  /** The selected video clip with its file. */
  const video = useCallback((): [Item, Media] | null => {
    const own = P.itemById(history.current.now, selected);
    const file = media.current.find((m) => m.id === own?.media);
    if (!own || !file?.url || own.type !== 'video') { say('Select a video clip first'); return null; }
    return lockedNote(own.id) ? null : [own, file];
  }, [history, lockedNote, media, say, selected]);

  const merge = useCallback(async () => {
    const p = history.current.now;
    const own = chosenItems();
    if (own.length < 2) return say('Select two or more clips first. Hold Ctrl and click them.');
    if (own.some((i) => P.isLocked(p, i))) return say('One of these clips is on a locked layer');
    if (own.some((i) => i.type !== 'audio' && p.tracks.find((t) => t.id === i.track)?.hidden)) return say('One of these clips is on a hidden layer');
    if (own.every((i) => i.type === 'effect')) return say('Select a picture, a text or a sound too');
    const ids = own.map((i) => i.id);
    const scene = mergeScene(p, ids);
    const cutOff = scene.background.color === 'transparent' && own.some(needsScene);
    const name = `Merged clip ${media.current.filter((m) => m.name.startsWith('Merged clip ')).length + 1}`;
    await work(`Merging ${own.length} clips`, own, async (tell) => {
      const { mergeClips } = await import('../engine/merge');
      return mergeClips(scene, media.current, { name, short: settings.exportShort, fps: settings.exportFps, color: p.background.color }, tell);
    }, async ({ file, clear }) => {
      const [id] = await importFiles([file]);
      media.current = withCredits(media.current, id, own.map((i) => i.media));
      const made = media.current.find((m) => m.id === id);
      const { now } = history.current;
      if (!made || now.id !== p.id || own.some((i) => P.itemById(now, i.id) !== i)) return;
      const [next, item] = mergeItems(now, ids, made);
      change(() => next);
      select([item]);
      if (!clear && made.kind === 'video') say('Merged. This device cannot keep empty parts see-through, so they have the color of the scene.');
      else if (cutOff) say('Merged. Effects and blending in it do not change the layers below any more.');
      else say(`${own.length} clips are one clip now`, true);
    });
  }, [change, chosenItems, history, importFiles, media, say, select, settings.exportFps, settings.exportShort, work]);

  const apart = useCallback(() => {
    if (lockedNote(selected)) return;
    const done = selected && takeApart(history.current.now, selected);
    if (!done) return say('Select a merged clip first');
    change(() => done[0]);
    select(done[1]);
  }, [change, history, lockedNote, say, select, selected]);

  /** `sense`: 0 finds only the hardest cuts, 100 also small changes. */
  const cutScenes = useCallback(async (sense: number) => {
    const found = video();
    if (!found) return;
    const [own, file] = found;
    const key = `${file.id} ${own.start} ${own.end}`;
    await work('Looking for scenes', [own], async (tell) => {
      if (seen.current?.key === key) return seen.current.list;
      const { findChanges } = await import('../engine/analyze');
      const list = await findChanges(file, own.start, own.end, tell);
      seen.current = { key, list };
      return list;
    }, (list) => {
      const [next, count] = cutAt(history.current.now, own.id, cutsOf(list, sense));
      if (!count) return say('No scene change was found. Try a higher sensitivity.');
      change(() => next);
      say(`${count} cut${count > 1 ? 's' : ''} made`, true);
    });
  }, [change, history, say, video, work]);

  /** Looks at the used part of the file and makes its picture steady. */
  const makeSteady = useCallback(async () => {
    const found = video();
    if (!found) return;
    const [own, file] = found;
    await work('Making the picture steady', [own], async (tell) => {
      const { findSteady } = await import('../engine/analyze');
      return findSteady(file, own.start, own.end, tell);
    }, (steady) => change((p) => P.updateItem(p, own.id, { steady: { ...steady, strength: own.steady?.strength ?? steady.strength } })));
  }, [change, video, work]);

  return { merge, takeApart: apart, cutScenes, makeSteady };
}
