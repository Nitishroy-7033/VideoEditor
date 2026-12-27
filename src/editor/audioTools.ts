// The work behind the buttons of the sound panels: everything that has to listen to the sound first, or writes a file.
import type { SoundKind, SoundQuality } from '../engine/listen';
import { crossfade, cutOut, isSound, LOUDEST, louder, mostVolume, onlyClip, repeatItem, shiftItem } from '../model/audio';
import { clamp, endOf, isLocked, itemById, withLinks, type Item, type Project } from '../model/project';
import { getPlatform, type SaveFile } from '../platform';
import type { Editor } from './useEditor';

const listen = () => import('../engine/listen');
export const minus = (v: number, digits = 1) => v.toFixed(digits).replace('-', '−');

/** Runs a job that takes a moment, and shows how far it is. Undefined when it did not work. */
async function slowly<T>(ed: Editor, text: string, work: (told: (done: number) => void) => Promise<T>): Promise<T | undefined> {
  if (ed.working) { ed.say('Wait until the other clip is ready'); return; }
  ed.engine.pause();
  ed.setWorking({ text, done: 0 });
  try {
    return await work((done) => ed.setWorking({ text, done }));
  } catch (e) {
    ed.say(e instanceof Error && e.message ? e.message : 'Something went wrong');
  } finally {
    ed.setWorking(null);
  }
}

/** While something was measured, the clips may have been changed. */
const same = (p: Project, was: Project, ids: string[]) => p.id === was.id && ids.every((id) => itemById(p, id) === itemById(was, id));
const CHANGED = 'The clip was changed in the meantime. Try again.';

/* ---------- Loudness ---------- */

export async function setLoudness(ed: Editor, ids: string[] | null, target: number) {
  const was = ed.project;
  const free = (ids ?? []).filter((id) => { const i = itemById(was, id); return i && isSound(i) && !isLocked(was, i); });
  if (ids && !free.length) return ed.say('This layer is locked');
  // Of several clips a muted one stays muted, like a video whose sound has its own layer.
  const loud = free.filter((id) => mostVolume(itemById(was, id)!, 0) > 0);
  const own = loud.length ? loud : free;
  // The whole project is measured as it is, a clip without all others.
  const parts = ids ? own.map((id) => ({ id, project: onlyClip(was, id)!, most: mostVolume(itemById(was, id)!) })) : [{ id: '', project: { ...was, volume: was.volume || 1 }, most: was.volume || 1 }];
  const found = await slowly(ed, ids ? 'Listening to the clip' : 'Listening to the whole project', async (told) => {
    const { measureMix } = await listen();
    const out = [];
    for (const [i, part] of parts.entries()) {
      const heard = await measureMix(part.project, ed.media, (d) => told((i + d) / parts.length));
      if (heard) out.push({ ...part, ...heard, factor: 10 ** ((target - heard.lufs) / 20) });
    }
    return out;
  });
  if (!found) return;
  if (!found.length) return ed.say('There is no sound to measure');
  let fits = true;
  ed.change((p) => {
    if (!same(p, was, own) || (!ids && p !== was)) { fits = false; return p; }
    if (!ids) return { ...p, volume: clamp((p.volume || 1) * found[0].factor, 0, LOUDEST) };
    return { ...p, items: p.items.map((i) => { const f = found.find((x) => x.id === i.id); return f ? louder(i, f.factor) : i; }) };
  });
  if (!fits) return ed.say(CHANGED);
  const quiet = found.find((f) => f.most * f.factor > LOUDEST + 1e-3);
  if (quiet) return ed.say(`This is too quiet for ${minus(target, 0)}. It is at 200% now, that makes ${minus(quiet.lufs + 20 * Math.log10(LOUDEST / quiet.most))} LUFS.${ids ? ' The limiter makes it louder.' : ''}`);
  if (found.some((f) => f.peak * f.factor > 1)) return ed.say(`Set to ${minus(target, 0)} LUFS, but the loudest moments are cut off now.${ids ? ' Turn up the limiter, then set it again.' : ''}`);
  ed.say(`Set to ${minus(target, 0)} LUFS`, true);
}

/* ---------- Two clips ---------- */

/** The clip that stays, and the one that moves: the sound next to a video, else the one that was selected last. */
export function pairOf(ed: Editor): [Item, Item] | null {
  const items = ed.selection.map((id) => itemById(ed.project, id)).filter((i): i is Item => !!i && isSound(i));
  if (items.length !== 2 || ed.selection.length !== 2) return null;
  return items[0].type === 'audio' && items[1].type === 'video' ? [items[1], items[0]] : [items[0], items[1]];
}

/** The ways to put many clips in step. */
export type SyncWay = 'sound' | 'start' | 'end' | 'playhead' | 'marker';
export const SYNC_WAYS = [['sound', 'Sound'], ['start', 'Starts'], ['end', 'Ends'], ['playhead', 'Playhead'], ['marker', 'Markers']] as const;

/** The first marker inside a clip. */
const markerIn = (p: Project, i: Item) => p.markers.find((m) => m >= i.at && m < endOf(i));
const names = (list: Item[]) => list.map((i) => `"${i.name}"`).join(', ');

/** Puts all selected clips in step. The video with sound stays, else the first selected clip; the others move. Linked clips move together. */
export async function syncClips(ed: Editor, way: SyncWay) {
  const was = ed.project;
  const all = ed.selection.map((id) => itemById(was, id)).filter((i): i is Item => !!i);
  if (all.length < 2) return ed.say('Select two or more clips first');
  const anchor = way === 'playhead' ? null : (all.find((i) => i.type === 'video' && i.volume > 0) ?? all.find((i) => i.type === 'video') ?? all[0]);
  // One clip for each group of linked clips, and none of the group of the clip that stays.
  const taken = new Set(anchor ? withLinks(was, [anchor.id]) : []);
  const movers: Item[] = [];
  for (const i of all) {
    if (taken.has(i.id)) continue;
    withLinks(was, [i.id]).forEach((id) => taken.add(id));
    movers.push(i);
  }
  if (!movers.length) return ed.say('These clips are linked. Unlink them first.');
  const missed: Item[] = [];
  const locked = movers.filter((i) => withLinks(was, [i.id]).some((id) => isLocked(was, itemById(was, id)!)));
  const free = movers.filter((i) => !locked.includes(i));
  const shifts = new Map<string, number>();
  if (way === 'sound') {
    const file = (i: Item) => ed.media.find((m) => m.id === i.media && m.url);
    if (!anchor || !isSound(anchor) || !file(anchor)) return ed.say(`"${anchor?.name}" has no sound to compare with`);
    const can = free.filter((i) => {
      const ok = isSound(i) && !!file(i) && i.speed === anchor.speed && !i.ramp && !anchor.ramp;
      if (!ok) missed.push(i);
      return ok;
    });
    if (!can.length) return ed.say('Select clips with sound and the same speed first');
    const found = await slowly(ed, `Comparing the sound of ${can.length + 1} clips`, async (told) => {
      const out: (number | null)[] = [];
      for (const [k, i] of can.entries()) out.push(await (await listen()).matchClips(anchor, file(anchor)!, i, file(i)!, (d) => told((k + d) / can.length)));
      return out;
    });
    if (found === undefined) return;
    can.forEach((i, k) => (found[k] === null ? missed.push(i) : shifts.set(i.id, found[k]!)));
    if (!shifts.size) return ed.say('No match was found. The clips do not seem to have the same sound.');
  } else {
    const mark = anchor && way === 'marker' ? markerIn(was, anchor) : undefined;
    if (way === 'marker' && mark === undefined) return ed.say(`Put a marker inside "${anchor!.name}" first`);
    for (const i of free) {
      const by = way === 'start' ? anchor!.at - i.at : way === 'end' ? endOf(anchor!) - endOf(i) : way === 'playhead' ? ed.engine.time - i.at : (() => { const m = markerIn(was, i); return m === undefined ? null : mark! - m; })();
      if (by === null) missed.push(i); else shifts.set(i.id, by);
    }
  }
  let fits = true;
  const early: Item[] = [];
  let moved = 0;
  ed.change((p) => {
    fits = same(p, was, [...shifts.keys(), ...(anchor ? [anchor.id] : [])]);
    if (!fits) return p;
    let next = p;
    for (const [id, by] of shifts) {
      if (Math.abs(by) < 5e-4) continue;
      const done = shiftItem(next, id, by);
      if (done) { next = done; moved++; } else early.push(itemById(p, id)!);
    }
    return next;
  });
  if (!fits) return ed.say(CHANGED);
  const notes = [
    moved ? `${moved} clip${moved > 1 ? 's' : ''} moved into step${anchor ? ` with "${anchor.name}"` : ''}` : 'The clips are in step already',
    missed.length ? `${way === 'marker' ? 'No marker inside' : 'No match for'} ${names(missed)}` : '',
    locked.length ? `On a locked layer: ${names(locked)}` : '',
    early.length ? `Would end before the start of the timeline: ${names(early)}` : '',
  ].filter(Boolean);
  ed.say(notes.join('. '), !missed.length && !locked.length && !early.length);
}

export function makeCrossfade(ed: Editor) {
  const [a, b] = ed.selection;
  const done = crossfade(ed.project, a, b);
  if (typeof done === 'string') return ed.say(done);
  ed.change(() => done.project);
  ed.say(`Crossfade of ${minus(done.seconds)} s${done.moved > 0.01 ? `. The second clip moved ${minus(done.moved)} s to the left` : ''}`, true);
}

export function repeatSound(ed: Editor, id: string, times: number | 'end') {
  const next = repeatItem(ed.project, id, times);
  if (!next) return ed.say(times === 'end' ? 'Nothing goes on after this sound, so there is no place to fill' : 'This layer is locked');
  ed.change(() => next);
}

export function cutPauses(ed: Editor, item: Item, cuts: [number, number][]) {
  if (withLinks(ed.project, [item.id]).some((id) => isLocked(ed.project, itemById(ed.project, id)!))) return ed.say('A linked clip is on a locked layer');
  ed.change((p) => cutOut(p, item.id, cuts));
  ed.say(`${cuts.length} pause${cuts.length > 1 ? 's' : ''} cut out`, true);
}

/* ---------- Files ---------- */

const plainName = (name: string) => name.replace(/\.\w{2,4}$/, '');

/** One file for each clip, or one of the whole project. All places are asked for first, so nobody has to wait for the next question. */
export async function saveSound(ed: Editor, ids: string[] | null, kind: SoundKind, quality: SoundQuality) {
  const jobs = (ids ? ids.map((id) => ({ name: plainName(itemById(ed.project, id)?.name ?? ''), project: onlyClip(ed.project, id) })) : [{ name: ed.project.name, project: ed.project }])
    .filter((j): j is { name: string; project: Project } => !!j.project);
  if (!jobs.length) return ed.say('Select a clip with sound first');
  const { typeOf, writeSound } = await listen();
  const files: { name: string; project: Project; file: SaveFile }[] = [];
  const used = new Map<string, number>();
  const places: string[] = [];
  let silent = 0;
  await slowly(ed, 'Saving the sound', async (told) => {
    try {
      for (const job of jobs) {
        const n = (used.get(job.name) ?? 0) + 1;
        used.set(job.name, n);
        const file = await getPlatform().save(`${job.name}${n > 1 ? ` ${n}` : ''}.${kind}`, typeOf(kind));
        if (file) files.push({ ...job, file });
      }
      const count = files.length;
      while (files.length) {
        const { project, file } = files[0];
        if (await writeSound(project, ed.media, kind, quality, file, (d) => told((count - files.length + d) / count), !!ids)) places.push(await file.done());
        else { silent++; await file.cancel(); }
        files.shift();
      }
    } catch (e) {
      throw new Error(`The sound was not saved: ${e instanceof Error && e.message ? e.message : 'something went wrong'}`);
    } finally {
      for (const { file } of files) await file.cancel().catch(() => {});
    }
  });
  if (files.length) return; // it was not finished, and that was told already
  const without = silent > 1 ? `${silent} clips have no sound` : `${jobs.length > 1 ? 'One clip' : ids ? 'This clip' : 'This project'} has no sound`;
  if (places.length) ed.say(`${places.length > 1 ? `${places.length} sounds saved` : `Saved: ${places[0]}`}${silent ? `. ${without}` : ''}`, true);
  else if (silent) ed.say(without);
}
