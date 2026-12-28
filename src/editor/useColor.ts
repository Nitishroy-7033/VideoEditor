// The work with colors that needs more than one change of a clip: LUTs, saved grades, stills, automatic colors and the ways to look at them.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { keepLuts } from '../engine/chroma';
import { drawAlone, itemsAt } from '../engine/draw';
import type { Engine } from '../engine/Engine';
import * as db from '../model/db';
import {
  autoColor, gradeClips, gradeOf, linePoints, nearer, statsOf, takesGrade, withCurve, type FullGrade, type Grade, type Lines, type Stats,
} from '../model/grade';
import { cubePicture, cubeText, lutFromPicture, OWN_SIZE, parseCube, readyLook, type Lut } from '../model/lut';
import type { Media } from '../model/media';
import { clamp, endOf, isLocked, isVisual, itemById, lengthOf, newId, noAuto, posed, sourceAt, updateItem, type History, type Item, type Project } from '../model/project';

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
/** A clip alone with its colors, small. Always the same canvas. */
function drawn(item: Item, frame: HTMLCanvasElement) {
  measure ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  [measure.canvas.width, measure.canvas.height] = [96, 54];
  drawAlone(measure, item, frame);
  return measure;
}
const pixels = (ctx: CanvasRenderingContext2D) => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;

/** The time to look at a clip. Without the playhead on it: its middle. */
const lookAt = (item: Item, time: number) => (time >= item.at && time <= endOf(item) ? time : item.at + lengthOf(item) / 2);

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

  /** Those that are stored already, for example with a project of another app. */
  const addLuts = useCallback((more: Lut[]) => { keepLuts(more); setLuts((all) => [...all, ...more]); }, []);

  const importLut = useCallback(async (file: File) => {
    try {
      if (file.size > 30e6) throw new Error('It is too large');
      const lut = parseCube(await file.text(), file.name);
      // Stored first: a clip must not use a LUT that is gone after a restart.
      await db.saveLut(lut);
      keepLuts([lut]);
      setLuts((all) => [...all, lut]);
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

  const renameLut = useCallback((id: string, name: string) => {
    const lut = allLuts.find((l) => l.id === id);
    if (!lut || !name.trim()) return;
    const next = { ...lut, name: name.trim() };
    setLuts((all) => all.map((l) => (l.id === id ? next : l)));
    keepLuts([next]);
    db.saveLut(next).catch((e) => say(`Not renamed: ${message(e)}`));
  }, [allLuts, say]);

  /** The text of a .cube file of a LUT, ready-made or own. */
  const lutFile = useCallback((id: string) => {
    const lut = allLuts.find((l) => l.id === id) ?? readyLook(id);
    return lut && { name: `${lut.name}.cube`, text: cubeText(lut) };
  }, [allLuts]);

  const fileOf = useCallback((item: Item) => {
    const file = media.current.find((m) => m.id === item.media);
    if (!file?.url) throw new Error(`The file of "${item.name}" is missing`);
    return file;
  }, [media]);

  /** The clip whose colors are meant: the selected one, else the top one on the screen. `seen`: it has to be on the screen. */
  const source = useCallback((seen = false): Item | undefined => {
    const p = history.current.now;
    const own = itemById(p, selected);
    const shown = itemsAt(p, engine.time).map((d) => d.item).filter(takesGrade);
    if (takesGrade(own) && (!seen || shown.some((i) => i.id === own!.id))) return own;
    return shown.at(-1);
  }, [engine, history, selected]);

  const give = useCallback((grade: FullGrade, ids: string[], text: string) => {
    const p = history.current.now;
    const fits = ids.filter((id) => { const i = itemById(p, id); return i && isVisual(i) && !isLocked(p, i); });
    if (!fits.length) return say(ids.length ? 'Sounds, effects and locked layers cannot take colors' : 'Select a video or picture first');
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
  /** These clips get the colors of this one, which keeps its own keyframes. */
  const share = useCallback((item: Item, ids: string[]) => {
    const others = ids.filter((id) => id !== item.id);
    if (!others.length) return say('There is no other video or picture');
    give(gradeOf(item, engine.time), others, 'Colors used');
  }, [engine, give, say]);
  const useOnAll = useCallback((item: Item) => share(item, history.current.now.items.filter(takesGrade).map((i) => i.id)), [history, share]);
  const useOnSelected = useCallback((item: Item) => share(item, selection), [selection, share]);

  const keep = useCallback(async (kind: 'preset' | 'still', name: string) => {
    const still = kind === 'still';
    const own = source(still);
    if (!own) return say('Put the playhead on a video or picture first');
    // Taken at once, because the video may be playing. It is compared with the preview in its full size.
    const { time } = engine;
    const made: db.SavedGrade = { id: newId(), kind, name, made: Date.now(), grade: gradeOf(own, time), picture: (still && engine.picture(960)) || undefined };
    try {
      const at = lookAt(own, time);
      const ctx = drawn(posed(own, at), await frameOf(own, fileOf(own), at));
      if (still) made.look = statsOf(pixels(ctx)); else made.picture = ctx.canvas.toDataURL('image/webp');
      await db.saveGrade(made);
      setSaved((all) => [made, ...all]);
      say(kind === 'still' ? 'Still saved' : `"${name}" saved`, true);
    } catch (e) { say(`Not saved: ${message(e)}`); }
  }, [engine, fileOf, say, source]);
  const savePreset = useCallback((name: string) => keep('preset', name), [keep]);

  /** All colors of the clip at the playhead become one LUT of the library: wheels, curves, light, the filter and its LUT. */
  const saveAsLut = useCallback(async (name: string) => {
    const own = source();
    if (!own) { say('Select a video or picture first'); return undefined; }
    const size = OWN_SIZE;
    const from = document.createElement('canvas');
    [from.width, from.height] = [size * size, size];
    from.getContext('2d')!.putImageData(new ImageData(cubePicture(size), size * size, size), 0, 0);
    const to = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    [to.canvas.width, to.canvas.height] = [size * size, size];
    const at = posed(own, lookAt(own, engine.time));
    // Only what changes each color by itself fits in a LUT: no blur, no sharpening, no movement.
    const plain: Item = { ...at, adjust: { ...at.adjust, blur: 0, sharpness: 0 }, effect: undefined, smear: undefined, person: undefined, loop: undefined, tIn: null, tOut: null, fadeIn: 0, fadeOut: 0, auto: undefined };
    drawAlone(to, plain, from);
    const lut = lutFromPicture(to.getImageData(0, 0, size * size, size).data, name);
    try {
      await db.saveLut(lut);
      keepLuts([lut]);
      setLuts((all) => [...all, lut]);
      say(`"${name}" is in your LUTs`, true);
      return lut;
    } catch (e) { say(`Not saved: ${message(e)}`); return undefined; }
  }, [engine, say, source]);
  const renameSaved = useCallback((id: string, name: string) => {
    const g = saved.find((s) => s.id === id);
    if (!g || !name.trim()) return;
    const next = { ...g, name: name.trim() };
    setSaved((all) => all.map((s) => (s.id === id ? next : s)));
    db.saveGrade(next).catch((e) => say(`Not renamed: ${message(e)}`));
  }, [saved, say]);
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
    if (!own || !takesGrade(own)) return say('Select a video or picture first');
    if (isLocked(p, own)) return say('This layer is locked');
    const time = lookAt(own, engine.time);
    setBusy(true);
    try {
      const patch = await work(posed(own, time), await frameOf(own, fileOf(own), time));
      const now = itemById(history.current.now, own.id);
      if (now?.media !== own.media || now?.adjust !== own.adjust || now?.wheels !== own.wheels || now?.grade !== own.grade || now?.auto !== own.auto) return say('The clip was changed in the meantime. Try again.');
      change((q) => updateItem(q, own.id, patch));
      say(done, true);
    } catch (e) {
      say(`The colors were not changed: ${message(e)}`);
    } finally { setBusy(false); }
  }, [change, engine, fileOf, history, say, selected]);

  const auto = useCallback(() => measured(async (item, frame) => ({
    // It is for the whole clip, so the keyframes of what it sets go away.
    ...noAuto(item, 'adjust.temperature', 'adjust.tint', 'adjust.exposure', ...(item.wheels?.log ? [] : ['wheels.high'])),
    ...autoColor(item, (now) => pixels(drawn({ ...item, ...now }, frame))),
  }), 'Exposure and color balance were set from this picture'), [measured]);

  /** The look of another clip or of a still. It is written into the red, green and blue curves, so it can be changed by hand. */
  const matchTo = useCallback((target: { clip: string } | { still: string }) => measured(async (item, frame) => {
    let want: Stats | undefined;
    if ('still' in target) want = saved.find((s) => s.id === target.still)?.look;
    else {
      const other = itemById(history.current.now, target.clip);
      const time = other ? lookAt(other, engine.time) : 0;
      want = other && statsOf(pixels(drawn(posed(other, time), await frameOf(other, fileOf(other), time))));
    }
    if (!want) throw new Error('The other picture is gone');
    const write = (lines: Lines) => (['red', 'green', 'blue'] as const).reduce<Grade | undefined>((g, key, i) => withCurve(g, key, linePoints(...lines[i])), item.grade);
    let lines: Lines = [[1, 0], [1, 0], [1, 0]];
    // What comes after the curves changes the result a little, so it is measured again and corrected.
    for (let i = 0; i < 6; i++) lines = nearer(lines, statsOf(pixels(drawn({ ...item, grade: write(lines) }, frame))), want);
    return { ...noAuto(item, 'grade.curves.red', 'grade.curves.green', 'grade.curves.blue'), grade: write(lines) };
  }, 'The colors are now like the other picture. The curves show the change.'), [engine, fileOf, history, measured, saved]);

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
    luts, addLuts, importLut, removeLut, renameLut, lutFile, saveAsLut, renameSaved, busy, auto, matchTo,
    copyGrade, pasteGrade, hasCopy, applyGrade, useOnAll, useOnSelected,
    presets: saved.filter((s) => s.kind === 'preset'), savePreset, stills, saveStill, removeSaved,
    falseColors, setFalseColors, split, setSplit: (on: boolean) => { setStill(null); setSplit(on); }, at, setAt, still, compare, chosen, setChosen,
  };
}
