// The work with colors that needs more than one change of a clip: LUTs, saved grades, stills, automatic colors and the ways to look at them.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { keepLuts } from '../engine/chroma';
import { drawAlone, itemsAt } from '../engine/draw';
import type { Engine } from '../engine/Engine';
import * as db from '../model/db';
import {
  autoColor, gradeClips, gradeOf, linePoints, nearer, statsOf, takesGrade, withCurve, type FullGrade, type Grade, type Lines, type Stats,
} from '../model/grade';
import { parseCube, type Lut } from '../model/lut';
import type { Media } from '../model/media';
import { clamp, endOf, isLocked, itemById, lengthOf, newId, noAuto, posed, sourceAt, updateItem, type History, type Item, type Project } from '../model/project';

const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');
const MEASURED = 160; // pixels: enough to know the colors of a picture

/** A small copy of what the file of a clip shows at this time of the project. */
async function frameOf(item: Item, file: Media, time: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = MEASURED;
  canvas.height = Math.max(1, Math.round((MEASURED * file.height) / Math.max(1, file.width)));
  const put = (from: CanvasImageSource) => canvas.getContext('2d', { willReadFrequently: true })!.drawImage(from, 0, 0, canvas.width, canvas.height);
  if (item.type === 'image') {
    const img = new Image();
    img.src = file.url;
    await img.decode();
    put(img);
    return canvas;
  }
  const { openPicture } = await import('../engine/files');
  const reader = await openPicture(file);
  try {
    const frame = await reader.at(clamp(sourceAt(item, time - item.at), 0, Math.max(0, item.end - 0.02)));
    if (!frame) throw new Error('This picture cannot be read');
    put(frame);
  } finally { reader.close(); }
  return canvas;
}

let measure: CanvasRenderingContext2D | null = null;
/** The pixels of a clip with its colors. */
function pixelsOf(item: Item, frame: HTMLCanvasElement) {
  measure ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  [measure.canvas.width, measure.canvas.height] = [96, 54];
  drawAlone(measure, item, frame);
  return measure.getImageData(0, 0, 96, 54).data;
}

async function statsOfPicture(url: string): Promise<Stats> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const ctx = document.createElement('canvas').getContext('2d')!;
  [ctx.canvas.width, ctx.canvas.height] = [96, 54];
  ctx.drawImage(img, 0, 0, 96, 54);
  return statsOf(ctx.getImageData(0, 0, 96, 54).data);
}

export function useColor({ engine, history, media, selected, selection, view, change, say }: {
  engine: Engine; history: RefObject<History>; media: RefObject<Media[]>; selected: string | null; selection: string[]; view: string;
  change(fn: (p: Project) => Project, group?: string | null): void; say(text: string, ok?: boolean): void;
}) {
  const [allLuts, setLuts] = useState<Lut[]>([]);
  const [saved, setSaved] = useState<db.SavedGrade[]>([]);
  const [busy, setBusy] = useState(false);
  const clipboard = useRef<FullGrade | null>(null);
  const [hasCopy, setHasCopy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const luts = await db.listLuts();
        keepLuts(luts);
        engine.redraw();
        setLuts(luts);
        setSaved(await db.listGrades());
      } catch { /* told when the project is opened or saved */ }
    })();
  }, [engine]);

  /* ---------- LUTs ---------- */

  const importLut = useCallback(async (file: File) => {
    try {
      if (file.size > 30e6) throw new Error('It is too large');
      const lut = parseCube(await file.text(), file.name);
      keepLuts([lut]);
      setLuts((all) => [...all, lut]);
      await db.saveLut(lut);
      say(`"${lut.name}" is in your LUTs`, true);
      return lut;
    } catch (e) {
      say(`"${file.name}" was not imported. ${message(e)}.`);
    }
  }, [say]);

  /** Projects that use it keep it. */
  const removeLut = useCallback((id: string) => {
    const lut = allLuts.find((l) => l.id === id);
    if (!lut) return;
    setLuts((all) => all.map((l) => (l.id === id ? { ...l, removed: true } : l)));
    db.saveLut({ ...lut, removed: true }).catch((e) => say(`Not removed: ${message(e)}`));
  }, [allLuts, say]);

  /* ---------- Copy, presets, stills ---------- */

  /** The clip whose colors are meant: the selected one, else the top one on the screen. */
  const source = useCallback((): Item | undefined => {
    const p = history.current.now;
    const own = itemById(p, selected);
    if (takesGrade(own)) return own;
    return itemsAt(p, engine.time).map((d) => d.item).filter(takesGrade).at(-1);
  }, [engine, history, selected]);

  const give = useCallback((grade: FullGrade, ids: string[], text: string) => {
    const p = history.current.now;
    const fits = ids.filter((id) => { const i = itemById(p, id); return i && takesGrade(i) && !isLocked(p, i); });
    if (!fits.length) return say(ids.length ? 'Colors can only be used on videos and pictures that are not locked' : 'Select a video or picture first');
    change((q) => gradeClips(q, fits, grade));
    say(fits.length > 1 ? `${text} on ${fits.length} clips` : text, true);
  }, [change, history, say]);

  const copyGrade = useCallback(() => {
    const own = source();
    if (!own) return say('Select a video or picture first');
    clipboard.current = gradeOf(own, engine.time);
    setHasCopy(true);
    say('Colors copied', true);
  }, [engine, say, source]);
  const pasteGrade = useCallback(() => {
    if (!clipboard.current) return say('Copy the colors of a clip first');
    give(clipboard.current, selection, 'Colors pasted');
  }, [give, say, selection]);
  const applyGrade = useCallback((g: db.SavedGrade) => give(g.grade, selection, `"${g.name}" is used`), [give, selection]);
  /** Every video and picture gets the colors of this clip. */
  const useOnAll = useCallback((item: Item) => give(gradeOf(item, engine.time), history.current.now.items.map((i) => i.id), 'Colors used'), [engine, give, history]);
  const useOnSelected = useCallback((item: Item) => give(gradeOf(item, engine.time), selection, 'Colors used'), [engine, give, selection]);

  const keep = useCallback(async (kind: 'preset' | 'still', name: string) => {
    const own = source();
    if (!own) return say('Put the playhead on a video or picture first');
    // A still is compared with the preview in its full size. A preset only needs a small picture.
    const made: db.SavedGrade = { id: newId(), kind, name, made: Date.now(), grade: gradeOf(own, engine.time), picture: engine.picture(kind === 'still' ? 960 : 160) ?? undefined };
    try {
      await db.saveGrade(made);
      setSaved((all) => [made, ...all]);
      say(kind === 'still' ? 'Still saved' : `"${name}" saved`, true);
    } catch (e) { say(`Not saved: ${message(e)}`); }
  }, [engine, say, source]);
  const savePreset = useCallback((name: string) => keep('preset', name), [keep]);
  const stills = saved.filter((s) => s.kind === 'still');
  const saveStill = useCallback(() => keep('still', `Still ${stills.reduce((n, s) => Math.max(n, Number(/^Still (\d+)$/.exec(s.name)?.[1] ?? 0)), 0) + 1}`), [keep, stills]);
  const removeSaved = useCallback(async (id: string) => {
    setSaved((all) => all.filter((s) => s.id !== id));
    setStill((now) => (now === id ? null : now));
    await db.deleteGrade(id).catch((e) => say(`Not deleted: ${message(e)}`));
  }, [say]);

  /* ---------- Automatic ---------- */

  /** Runs `work` with the picture of the selected clip. What it gives is changed, if the clip is still the same. */
  const measured = useCallback(async (work: (item: Item, frame: HTMLCanvasElement) => Promise<Partial<Item>>, done: string) => {
    const p = history.current.now;
    const own = itemById(p, selected);
    const file = media.current.find((m) => m.id === own?.media);
    if (!own || !takesGrade(own) || !file?.url) return say('Select a video or picture first');
    if (isLocked(p, own)) return say('This layer is locked');
    // Without the playhead on it, its middle is looked at.
    const time = engine.time >= own.at && engine.time <= endOf(own) ? engine.time : own.at + lengthOf(own) / 2;
    setBusy(true);
    try {
      const patch = await work(posed(own, time), await frameOf(own, file, time));
      const now = itemById(history.current.now, own.id);
      if (now?.media !== own.media || now?.adjust !== own.adjust || now?.wheels !== own.wheels || now?.grade !== own.grade) return say('The clip was changed in the meantime. Try again.');
      change((q) => updateItem(q, own.id, patch));
      say(done, true);
    } catch (e) {
      say(`The colors were not changed: ${message(e)}`);
    } finally { setBusy(false); }
  }, [change, engine, history, media, say, selected]);

  const auto = useCallback(() => measured(async (item, frame) => ({
    ...noAuto(itemById(history.current.now, item.id)!, 'adjust.temperature', 'adjust.tint', 'adjust.exposure'),
    ...autoColor(item, (now) => pixelsOf({ ...item, ...now }, frame)),
  }), 'Exposure and color balance were set from this picture'), [history, measured]);

  /** The look of another clip or of a still. It is written into the red, green and blue curves, so it can be changed by hand. */
  const matchTo = useCallback((target: { clip: string } | { still: string }) => measured(async (item, frame) => {
    let want: Stats;
    if ('still' in target) want = await statsOfPicture(saved.find((s) => s.id === target.still)!.picture!);
    else {
      const other = itemById(history.current.now, target.clip)!;
      const file = media.current.find((m) => m.id === other.media);
      if (!file?.url) throw new Error('The file of the other clip is missing');
      const time = engine.time >= other.at && engine.time <= endOf(other) ? engine.time : other.at + lengthOf(other) / 2;
      want = statsOf(pixelsOf(posed(other, time), await frameOf(other, file, time)));
    }
    let grade: Grade | undefined = item.grade;
    const write = (lines: Lines) => (['red', 'green', 'blue'] as const).reduce((g, key, i) => withCurve(g, key, linePoints(...lines[i])), item.grade as Grade | undefined);
    let lines: Lines = [[1, 0], [1, 0], [1, 0]];
    // What comes after the curves changes the result a little, so it is measured again and corrected.
    for (let i = 0; i < 6; i++) {
      grade = write(lines);
      lines = nearer(lines, statsOf(pixelsOf({ ...item, grade }, frame)), want);
    }
    return { grade: write(lines) };
  }, 'The colors are now like the other picture. The curves show the change.'), [engine, history, measured, media, saved]);

  /* ---------- Ways to look ---------- */

  const [falseColors, setFalseColors] = useState(false);
  const [split, setSplit] = useState(false);
  const [at, setAt] = useState(0.5); // the line
  const [still, setStill] = useState<string | null>(null); // it is left of the line
  const [chosen, setChosen] = useState(false); // only what "one color only" has chosen
  const picture = saved.find((s) => s.id === still)?.picture;
  const [image, setImage] = useState<HTMLImageElement | undefined>();
  useEffect(() => {
    setImage(undefined);
    if (!picture) return;
    let gone = false;
    const img = new Image();
    img.src = picture;
    img.decode().then(() => { if (!gone) setImage(img); }, () => {});
    return () => { gone = true; };
  }, [picture]);
  const here = view === 'color';
  useEffect(() => {
    engine.look({
      falseColors: here && falseColors, chosen: chosen ? selected ?? undefined : undefined,
      split: here && split && (!picture || image) ? { at, picture: image } : undefined,
    });
  }, [at, chosen, engine, falseColors, here, image, picture, selected, split]);
  const compare = useCallback((id: string | null) => { setStill(id); setSplit(true); }, []);

  const luts = useMemo(() => allLuts.filter((l) => !l.removed), [allLuts]);
  return {
    luts, importLut, removeLut, busy, auto, matchTo,
    copyGrade, pasteGrade, hasCopy, applyGrade, useOnAll, useOnSelected,
    presets: saved.filter((s) => s.kind === 'preset'), savePreset, stills, saveStill, removeSaved,
    falseColors, setFalseColors, split, setSplit: (on: boolean) => { setStill(null); setSplit(on); }, at, setAt, still, compare, chosen, setChosen,
  };
}
