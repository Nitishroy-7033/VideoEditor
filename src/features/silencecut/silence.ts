// "Cut by silence": finds the quiet parts of one clip and cuts every layer at those times. Plain functions only.
import { SCAN } from '../../model/audio.ts';
import { endOf, intoAt, isLocked, itemById, lengthOf, SHORTEST, splitItems, trimItem, type Item, type Project } from '../../model/project.ts';

/** Remove: the silent parts go away and what follows moves up. Keep: they stay, cut apart and marked, for the user to delete. */
export type SilenceMode = 'remove' | 'keep';

export const NORMAL_BELOW = -40; // dB
export const NORMAL_SHORTEST = 1; // seconds of silence before it counts
export const NORMAL_PAD = 0.3; // seconds of the silence that stay after the sound ends and before it starts again

const NEAR = 1e-4;
const EDGE = 1e-6;

/** Only clips with a file that has sound can be followed. */
export const canFollow = (i: Item) => (i.type === 'video' || i.type === 'audio') && !!i.media;

/**
 * Parts of the clip that are quieter than `below` dB for at least `shortest` seconds, as times on the timeline.
 * `pad` seconds stay at both sides of each silence. At the start and the end of the clip there is no sound outside it, so nothing stays there.
 */
export function silencesOf(item: Item, peak: Float32Array, below: number, shortest: number, pad: number): [number, number][] {
  const most = 10 ** (below / 20);
  const length = lengthOf(item);
  const first = Math.max(0, Math.floor(item.start * SCAN));
  const last = Math.min(peak.length, Math.ceil(item.end * SCAN));
  const found: [number, number][] = [];
  let from = -1;
  for (let i = first; i <= last; i++) {
    const quiet = i < last && peak[i] <= most;
    if (quiet) { if (from < 0) from = i; continue; }
    if (from < 0) continue;
    const a = intoAt(item, Math.max(item.start, from / SCAN));
    const b = intoAt(item, Math.min(item.end, i / SCAN));
    from = -1;
    if (b - a < shortest) continue;
    const start = a < EDGE ? 0 : a + pad;
    const stop = length - b < EDGE ? length : b - pad;
    if (stop - start >= SHORTEST) found.push([item.at + start, item.at + stop]);
  }
  // A piece between two silences that is too short to be a clip goes away with them.
  const joined: [number, number][] = [];
  for (const cut of found) {
    const prev = joined[joined.length - 1];
    if (prev && cut[0] - prev[1] < SHORTEST) prev[1] = cut[1]; else joined.push([...cut]);
  }
  return joined;
}

export const silentSeconds = (cuts: [number, number][]) => cuts.reduce((n, [a, b]) => n + b - a, 0);

/** Is the whole clip silent? Then there is nothing left to keep. */
export const allSilent = (item: Item, cuts: [number, number][]) => silentSeconds(cuts) > lengthOf(item) - 0.01;

/** A time on the timeline after the part from a to b is taken out. */
const without = (t: number, a: number, b: number) => (t >= b ? t - (b - a) : t > a ? a : t);

/**
 * Cuts every clip that is not on a locked layer at the start and the end of each silence.
 * `remove` takes the silent parts out of all these layers and moves what follows up, with the markers and chapters.
 * `keep` leaves them in place with `silent` set, so the timeline shows them in gold.
 * Gives the new project and the ids of the silent parts that stay (only with `keep`).
 */
export function cutEverywhere(p: Project, cuts: [number, number][], mode: SilenceMode): { project: Project; silent: string[] } {
  const silent: string[] = [];
  for (const [a, b] of [...cuts].sort((x, y) => y[0] - x[0])) {
    const open = (q: Project) => q.items.filter((i) => !isLocked(q, i));
    const across = (q: Project, t: number) => open(q).filter((i) => i.at < t - NEAR && endOf(i) > t + NEAR).map((i) => i.id);
    let q = splitItems(p, across(p, b), b)[0];
    q = splitItems(q, across(q, a), a)[0];
    // What lies in the silence. A rest shorter than a clip next to it goes with it.
    const inside = (i: Item) => i.at < b - NEAR && endOf(i) > a + NEAR && i.at > a - SHORTEST && endOf(i) < b + SHORTEST;
    // A clip that could not be cut, because one side would be too short, is trimmed to the silence instead.
    for (const id of across(q, a)) if (!inside(itemById(q, id)!)) q = trimItem(q, id, 'r', a);
    for (const id of across(q, b)) if (!inside(itemById(q, id)!)) q = trimItem(q, id, 'l', b);
    const gone = new Set(open(q).filter(inside).map((i) => i.id));
    if (mode === 'keep') {
      silent.push(...gone);
      p = { ...q, items: q.items.map((i) => (gone.has(i.id) ? { ...i, silent: true } : i)) };
      continue;
    }
    const by = b - a;
    p = {
      ...q,
      items: q.items.filter((i) => !gone.has(i.id)).map((i) => (!isLocked(q, i) && i.at >= b - NEAR ? { ...i, at: i.at - by } : i)),
      markers: q.markers.filter((m) => m <= a || m >= b).map((m) => without(m, a, b)),
      chapters: q.chapters?.filter((c) => c.at <= a || c.at >= b).map((c) => ({ ...c, at: without(c.at, a, b) })),
      range: q.range && { from: without(q.range.from, a, b), to: without(q.range.to, a, b) },
    };
  }
  return { project: p, silent: silent.filter((id) => itemById(p, id)) };
}

/** The silent parts that "Keep" marked. */
export const silentIds = (p: Project) => p.items.filter((i) => i.silent).map((i) => i.id);

/** Takes the gold mark away from all clips. */
export const clearSilent = (p: Project): Project => (p.items.some((i) => i.silent) ? { ...p, items: p.items.map((i) => (i.silent ? { ...i, silent: undefined } : i)) } : p);
