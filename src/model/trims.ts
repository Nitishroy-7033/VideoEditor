// The trim tools of an editor: ripple, roll, slip and slide, and putting a part of a file in with insert or overwrite.
import {
  clamp, endOf, intoAt, isLocked, itemById, keysMoved, MAX_STILL, SHORTEST, sourceAt, splitItem, trimItem, updateItem, withLinks, type Item, type Project,
} from './project.ts';

export type TrimTool = 'ripple' | 'roll' | 'slip' | 'slide';
const NEAR = 0.02; // seconds; closer than this counts as touching

const isStill = (i: Item) => i.source === MAX_STILL;
/** The earliest and latest time a side can reach, from the length of the file. */
const firstTime = (i: Item) => (isStill(i) ? -Infinity : i.at + intoAt(i, 0));
const lastTime = (i: Item) => (isStill(i) ? Infinity : i.at + intoAt(i, i.source));
const neighbour = (p: Project, item: Item, side: 'l' | 'r') => p.items.find((o) => o.track === item.track && o.id !== item.id
  && (side === 'r' ? Math.abs(o.at - endOf(item)) < NEAR : Math.abs(endOf(o) - item.at) < NEAR));

/** Moves these clips, and the clips linked to them, by `by` seconds. */
function shift(p: Project, ids: string[], by: number): Project {
  if (!ids.length || Math.abs(by) < 1e-9) return p;
  const all = new Set(withLinks(p, ids));
  return { ...p, items: p.items.map((i) => (all.has(i.id) && !isLocked(p, i) ? { ...i, at: Math.max(0, i.at + by) } : i)) };
}

/**
 * Ripple: trims one side, and the clips after it on the layer move along, so no gap opens and nothing is covered.
 * The left side keeps the clip where it starts and changes which part of the file it shows.
 */
export function rippleTrim(p: Project, id: string, side: 'l' | 'r', time: number): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return p;
  const end = endOf(item);
  const after = p.items.filter((o) => o.track === item.track && o.id !== id && o.at >= end - 1e-4).map((o) => o.id);
  if (side === 'r') {
    const to = clamp(time, item.at + SHORTEST, lastTime(item));
    const next = updateItem(p, id, { end: isStill(item) ? (to - item.at) * item.speed : Math.min(item.source, sourceAt(item, to - item.at)) });
    return shift(next, after, endOf(itemById(next, id)!) - end);
  }
  // The new first moment of the clip, as if its left side was dragged to `time`.
  const from = clamp(time, firstTime(item), end - SHORTEST);
  const cut = from - item.at;
  const change: Partial<Item> = isStill(item)
    ? { start: 0, end: (end - from) * item.speed }
    : { start: Math.max(0, sourceAt(item, cut)) };
  const next = updateItem(p, id, { ...change, ...keysMoved(item, (k) => k - cut) });
  return shift(next, after, endOf(itemById(next, id)!) - end);
}

/** Roll: moves the cut between two clips that touch. One gets longer by what the other loses. Without a neighbour it is a normal trim. */
export function rollEdit(p: Project, id: string, side: 'l' | 'r', time: number): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return p;
  const other = neighbour(p, item, side);
  if (!other || isLocked(p, other)) return trimItem(p, id, side, time);
  const [a, b] = side === 'r' ? [item, other] : [other, item];
  const cut = b.at;
  const to = clamp(time, Math.max(a.at + SHORTEST, firstTime(b)), Math.min(lastTime(a), endOf(b) - SHORTEST));
  // The clip that gets shorter goes first, so the other has room.
  return to > cut ? trimItem(trimItem(p, b.id, 'l', to), a.id, 'r', to) : trimItem(trimItem(p, a.id, 'r', to), b.id, 'l', to);
}

/** Slip: the clip stays in place with its length, and shows an earlier (`by` > 0) or later part of its file. */
export function slipItem(p: Project, id: string, by: number): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item) || !item.media || isStill(item) || item.ramp?.length) return p;
  const length = item.end - item.start;
  const start = clamp(item.start - by * item.speed, 0, item.source - length);
  return start === item.start ? p : updateItem(p, id, { start, end: start + length });
}

/** Can this clip slip? A picture, a text or a clip with a speed curve cannot. */
export const canSlip = (i: Item) => !!i.media && !isStill(i) && !i.ramp?.length;

/**
 * Slide: the clip keeps what it shows and moves between its neighbours. The one before gets longer or shorter at its end,
 * the one after at its start, so the layer keeps its length. Without a neighbour it stops at the next clip.
 */
export function slideItem(p: Project, id: string, by: number): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return p;
  const before = neighbour(p, item, 'l');
  const after = neighbour(p, item, 'r');
  const end = endOf(item);
  const others = p.items.filter((o) => o.track === item.track && o.id !== item.id);
  let low = before ? before.at + SHORTEST - item.at : Math.max(0, ...others.filter((o) => endOf(o) <= item.at + 1e-4).map(endOf)) - item.at;
  let high = after ? endOf(after) - SHORTEST - end : Math.min(Infinity, ...others.filter((o) => o.at >= end - 1e-4).map((o) => o.at)) - end;
  if (before) high = Math.min(high, lastTime(before) - item.at);
  if (after) low = Math.max(low, firstTime(after) - end);
  if ((before && isLocked(p, before)) || (after && isLocked(p, after))) return p;
  const d = clamp(by, Math.min(0, low), Math.max(0, high));
  if (Math.abs(d) < 1e-9) return p;
  const at = item.at + d;
  let q = p;
  // The neighbour that gets shorter goes first, so the other has room.
  if (d > 0 && after) q = trimItem(q, after.id, 'l', end + d);
  if (d < 0 && before) q = trimItem(q, before.id, 'r', at);
  q = updateItem(q, id, { at });
  if (d > 0 && before) q = trimItem(q, before.id, 'r', at);
  if (d < 0 && after) q = trimItem(q, after.id, 'l', end + d);
  return q;
}

/** Takes everything out of a layer between two times. Clips that reach in are cut first. */
export function clearRange(p: Project, track: string, from: number, to: number): Project {
  if (to - from < 1e-6 || p.tracks.find((t) => t.id === track)?.locked) return p;
  let q = p;
  for (const time of [from, to]) {
    const under = q.items.find((i) => i.track === track && i.at < time - 1e-4 && endOf(i) > time + 1e-4);
    if (!under) continue;
    const cut = splitItem(q, under.id, time);
    if (cut) q = cut[0];
    // A piece too short to cut is trimmed away instead.
    else q = trimItem(q, under.id, time === from ? 'r' : 'l', time);
  }
  return { ...q, items: q.items.filter((i) => i.track !== track || i.at < from - 1e-4 || endOf(i) > to + 1e-4) };
}
