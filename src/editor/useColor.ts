// The work with colors that needs more than one change of a clip: LUTs, saved grades, stills, automatic colors and the ways to look at them.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { canColor, keepLuts, recolorTable } from '../engine/chroma';
import { drawAlone, itemsAt } from '../engine/draw';
import type { Engine } from '../engine/Engine';
import * as db from '../model/db';
import {
  autoColor, autoWhite, gradeClips, gradeOf, linePoints, nearer, statsOf, takesGrade, ungraded, withCurve, type FullGrade, type Grade, type Lines, type Stats,
} from '../model/grade';
import { cubePicture, cubeText, exact, lutFromPicture, OWN_SIZE, parseCube, readyLook, type Lut, type LutKind } from '../model/lut';
import type { Media } from '../model/media';
import { clamp, endOf, hasColors, isLocked, itemById, lengthOf, newId, noAuto, posed, sourceAt, updateItem, type History, type Item, type Project } from '../model/project';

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
/** The LUTs with a star, on this device. */
const FAVORITES = 'video-editor:lut-favorites';

type Target = { clip: string } | { still: string };

export function useColor({ engine, history, media, selected, selection, view, change, say, part }: {
  engine: Engine; history: RefObject<History>; media: RefObject<Media[]>; selected: string | null; selection: string[]; view: string;
  change(fn: (p: Project) => Project, group?: string | null): void; say(text: string, ok?: boolean): void;
  /** The part of the grade that is worked on. */
  part: string | null;
}) {
  const [allLuts, setLuts] = useState<Lut[]>([]);
  const [saved, setSaved] = useState<db.SavedGrade[]>([]);
  const [busy, setBusy] = useState(false);
  const clipboard = useRef<FullGrade | null>(null);
  const [hasCopy, setHasCopy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const luts = (await db.listLuts()).map(exact);
        keepLuts(luts);
        engine.redraw();
        setLuts(luts);
        setSaved(await db.listGrades());
      } catch { /* told when the project is opened or saved */ }
    })();
  }, [engine]);

  // Without it a clip would look as if its colors were never changed.
  useEffect(() => { if (!canColor()) say('The graphics card of this device cannot change colors. Clips are shown without their colors.'); }, [say]);

  /* ---------- LUTs ---------- */

  const [favorites, setFavorites] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(FAVORITES) ?? '[]'); } catch { return []; } });
  const toggleFavorite = useCallback((id: string) => setFavorites((all) => {
    const next = all.includes(id) ? all.filter((f) => f !== id) : [...all, id];
    localStorage.setItem(FAVORITES, JSON.stringify(next));
    return next;
  }), []);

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

  /** Another name, or another group. */
  const changeLut = useCallback((id: string, patch: { name?: string; kind?: LutKind }) => {
    const lut = allLuts.find((l) => l.id === id);
    if (!lut) return;
    const next = { ...lut, ...patch };
    setLuts((all) => all.map((l) => (l.id === id ? next : l)));
    keepLuts([next]);
    db.saveLut(next).catch((e) => say(`Not changed: ${message(e)}`));
  }, [allLuts, say]);
  const renameLut = useCallback((id: string, name: string) => { if (name.trim()) changeLut(id, { name: name.trim() }); }, [changeLut]);

  /** The text of a .cube file of a LUT, ready-made or own. */
  const lutFile = useCallback((id: string) => {
    const lut = allLuts.find((l) => l.id === id) ?? readyLook(id);
    return lut && { name: `${lut.name}.cube`, text: cubeText(lut) };
  }, [allLuts]);

  const fileOf = useCallback((item: Item) => {
    if (item.shape) throw new Error('This works for videos and pictures, not for a shape');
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
    const fits = ids.filter((id) => { const i = itemById(p, id); return i && hasColors(i) && !isLocked(p, i); });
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
  const colorsAsLut = useCallback((name: string): Lut | undefined => {
    const own = source();
    if (!own) { say('Select a video or picture first'); return undefined; }
    const size = OWN_SIZE;
    // Only what changes each color by itself fits in a LUT: no blur, no sharpening, no movement.
    const { wheels, ...rest } = posed(own, lookAt(own, engine.time));
    const made = recolorTable(cubePicture(size), size * size, size, wheels, { ...rest, parts: undefined });
    if (!made) { say('Not saved: the graphics card of this device cannot do it'); return undefined; }
    return lutFromPicture(made, name);
  }, [engine, say, source]);
  /** The same as the text of a .cube file, without keeping it here. */
  const colorsAsFile = useCallback((name: string) => { const lut = colorsAsLut(name); return lut && { name: `${name}.cube`, text: cubeText(lut) }; }, [colorsAsLut]);
  const saveAsLut = useCallback(async (name: string) => {
    const lut = colorsAsLut(name);
    if (!lut) return undefined;
    try {
      await db.saveLut(lut);
      keepLuts([lut]);
      setLuts((all) => [...all, lut]);
      say(`"${name}" is in your LUTs`, true);
      return lut;
    } catch (e) { say(`Not saved: ${message(e)}`); return undefined; }
  }, [colorsAsLut, say]);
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

  /** Only temperature and tint, from the pale parts of the picture. */
  const autoBalance = useCallback(() => measured(async (item, frame) => {
    const white = autoWhite(pixels(drawn(ungraded(item), frame)));
    if (!white) throw new Error('There is nothing in this picture that can be measured');
    return { ...noAuto(item, 'adjust.temperature', 'adjust.tint'), adjust: { ...item.adjust, ...white } };
  }, 'The white balance was set from this picture'), [measured]);

  /** The look of another clip or of a still. It is written into the red, green and blue curves, so it can be changed by hand. */
  const wanted = useCallback(async (target: Target): Promise<Stats> => {
    let want: Stats | undefined;
    if ('still' in target) want = saved.find((s) => s.id === target.still)?.look;
    else {
      const other = itemById(history.current.now, target.clip);
      const time = other ? lookAt(other, engine.time) : 0;
      want = other && statsOf(pixels(drawn(posed(other, time), await frameOf(other, fileOf(other), time))));
    }
    if (!want) throw new Error('The other picture is gone');
    return want;
  }, [engine, fileOf, history, saved]);
  const matched = useCallback((item: Item, frame: HTMLCanvasElement, want: Stats): Partial<Item> => {
    const write = (lines: Lines) => (['red', 'green', 'blue'] as const).reduce<Grade | undefined>((g, key, i) => withCurve(g, key, linePoints(...lines[i])), item.grade);
    let lines: Lines = [[1, 0], [1, 0], [1, 0]];
    // What comes after the curves changes the result a little, so it is measured again and corrected.
    for (let i = 0; i < 6; i++) lines = nearer(lines, statsOf(pixels(drawn({ ...item, grade: write(lines) }, frame))), want);
    return { ...noAuto(item, 'grade.curves.red', 'grade.curves.green', 'grade.curves.blue'), grade: write(lines) };
  }, []);
  /** Every selected clip but the one that is matched to. One step for undo. */
  const matchMany = useCallback(async (target: Target) => {
    const p = history.current.now;
    const all = selection.map((id) => itemById(p, id)).filter((i): i is Item => !!i && takesGrade(i) && !isLocked(p, i) && !('clip' in target && target.clip === i.id));
    if (!all.length) return say('Select the clips that should change first');
    setBusy(true);
    try {
      const want = await wanted(target);
      const made: { from: Item; patch: Partial<Item> }[] = [];
      const failed: string[] = [];
      for (const from of all) {
        const time = lookAt(from, engine.time);
        try { made.push({ from, patch: matched(posed(from, time), await frameOf(from, fileOf(from), time), want) }); } catch { failed.push(from.name); }
      }
      // A clip that was changed in the meantime stays as it is.
      change((q) => made.reduce((r, { from, patch }) => (itemById(r, from.id)?.grade === from.grade ? updateItem(r, from.id, patch) : r), q));
      say(failed.length ? `Not matched: ${failed.join(', ')}` : `${made.length} clips have the colors of the other picture`, !failed.length);
    } catch (e) { say(`The colors were not changed: ${message(e)}`); } finally { setBusy(false); }
  }, [change, engine, fileOf, history, matched, say, selection, wanted]);
  const matchTo = useCallback((target: Target) => (selection.length > 1 ? matchMany(target)
    : measured(async (item, frame) => matched(item, frame, await wanted(target)), 'The colors are now like the other picture. The curves show the change.')), [matchMany, matched, measured, selection, wanted]);

  /* ---------- Ways to look ---------- */

  const [falseColors, setFalseColors] = useState(false);
  const [split, setSplit] = useState(false);
  const [beside, setBeside] = useState(false); // both whole, not one picture with a line
  const [at, setAt] = useState(0.5); // the line
  const [still, setStill] = useState<string | null>(null); // it is left of the line
  const [chosen, setChosen] = useState<false | 'color' | 'matte'>(false); // only what "one color only" has chosen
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
  const effects = view === 'effects';
  const kept = effects ? undefined : picture;
  useEffect(() => {
    engine.look({
      falseColors: here && falseColors, chosen: chosen ? selected ?? undefined : undefined, matte: chosen === 'matte', part: part ?? undefined,
      split: (here || effects) && split && (!kept || image) ? { at, picture: kept ? image : undefined, beside, effects } : undefined,
    });
  }, [at, beside, chosen, effects, engine, falseColors, here, image, part, selected, split, kept]);
  const compare = useCallback((id: string | null) => { setStill(id); setSplit(true); }, []);

  const luts = useMemo(() => allLuts.filter((l) => !l.removed), [allLuts]);
  return {
    luts, addLuts, importLut, removeLut, renameLut, changeLut, favorites, toggleFavorite, colorsAsFile, lutFile, saveAsLut, renameSaved, busy, auto, autoBalance, matchTo,
    copyGrade, pasteGrade, hasCopy, applyGrade, useOnAll, useOnSelected,
    presets: saved.filter((s) => s.kind === 'preset'), savePreset, stills, saveStill, removeSaved,
    falseColors, setFalseColors, split, setSplit: (on: boolean) => { setStill(null); setSplit(on); }, at, setAt, beside, setBeside, still, compare, chosen, setChosen,
  };
}
