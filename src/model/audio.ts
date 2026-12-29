/** Changes and measurements of sound. Plain functions only: no screen code, no audio nodes. */
import {
  clamp, copyItem, endOf, intoAt, isFree, isLocked, itemById, lengthOf, noAuto, placeItem, SHORTEST, SOUND, sourceAt, splitItems, totalLength, trimItem, valuesOf, withLinks,
  type Item, type Project,
} from './project.ts';

/** How much of each sound effect, 0 to 100. A missing one is off. */
export interface SoundFx {
  hum?: number; // the hum of power lines
  humHz?: 50 | 60;
  wind?: number; // everything very low
  hiss?: number; // sharp S sounds
  press?: number; // compressor
  pressKind?: PressKind;
  limit?: number;
  chorus?: number;
  dirt?: number; // distortion
  echo?: number;
  gap?: number; // seconds from one echo to the next
  reverb?: number;
  /* What a professional sets. Without a value: what is in REST of project.ts. */
  back?: number; // percent of an echo that comes again
  sides?: boolean; // the echo goes from side to side
  room?: number; // how much of the echo of a room is taken away
  roomFor?: number; // seconds until that echo is gone
  hissHz?: number; // sharp S sounds are above this
  limitTop?: number; // dB that nothing goes over
  /** The compressor with the kind 'own': dB, ratio, dB, milliseconds, milliseconds, dB. */
  pressAt?: number;
  pressRatio?: number;
  pressKnee?: number;
  pressIn?: number;
  pressOut?: number;
  pressGain?: number;
  gate?: number; // how much quieter the pauses get
  gateKind?: 'gate' | 'expand'; // at once, or the more the quieter they are
  gateAt?: number; // dB, louder sound goes through
  gateIn?: number; // milliseconds
  gateHold?: number;
  gateOut?: number;
  flanger?: number;
  phaser?: number;
  excite?: number; // new high tones, made of those that are there
  width?: number; // -100 is mono, 100 is twice as wide
  channels?: 'mono' | 'swap' | 'left' | 'right'; // the last two: this side on both
  flip?: 'both' | 'left' | 'right'; // the wave of this side upside down
}
export type PressKind = 'voice' | 'music' | 'strong' | 'own';
/** Those that change the sound by themselves. The others only say how. */
export const SOUND_AMOUNTS = ['room', 'hum', 'wind', 'hiss', 'press', 'limit', 'gate', 'chorus', 'flanger', 'phaser', 'excite', 'dirt', 'echo', 'reverb', 'width', 'channels', 'flip'] as const satisfies readonly (keyof SoundFx)[];

/** How music gives way. `track`: only to the clips of this layer. `above`: dB that count as voice. The rest in seconds: down before a word, after it, and up again. */
export interface DuckBy { track?: string; above: number; in: number; hold: number; out: number }
export const DUCK: DuckBy = { above: -24, in: 0.3, hold: 0.4, out: 0.4 };

export const ECHO_GAP = 0.3;
export const REVERB_SECONDS = 1.8;

/** Is this value anything else than 0 at some time of the clip? */
export const isUsed = (item: Item, path: string) => valuesOf(item, path).some(Boolean);
/** The keyframes of the sound effects. Volume and "give way" are not among them, because they are not nodes of their own. */
export function effectKeys(item: Item): Item['auto'] {
  const own = Object.entries(item.auto ?? {}).filter(([path]) => { const top = path.split('.')[0]; return top !== 'volume' && top !== 'duck' && (SOUND as readonly string[]).includes(top); });
  return own.length ? Object.fromEntries(own) : undefined;
}

/** How long a clip can be heard after its end, until its echo and reverb are 60 dB quieter. With keyframes: at most. */
export function tailOf(item: Item): number {
  return (isUsed(item, 'fx.echo') ? Math.max(...valuesOf(item, 'fx.gap')) * (1 + Math.ceil(Math.log(0.001) / Math.log(Math.max(...valuesOf(item, 'fx.back')) / 100))) : 0) + (isUsed(item, 'fx.reverb') ? REVERB_SECONDS : 0);
}

/** The shape of a fade from 0 to 1. Two of them over each other always have the same loudness together. */
export const fadeShape = (k: number) => Math.sin((clamp(k, 0, 1) * Math.PI) / 2);

export const isSound = (i: Item) => i.type === 'audio' || i.type === 'video';
/** Without the silent videos whose sound is there as a clip of its own. Else the same sound would be there twice. */
export const ownSound = (items: Item[]) => items.filter((i) => !(i.type === 'video' && i.link && !i.volume && items.some((o) => o.type === 'audio' && o.link === i.link)));

/** Only this clip, from 0 on, as it sounds without the mixer. A muted one is heard again, because somebody asks for its sound. */
export function onlyClip(p: Project, id: string): Project | null {
  const item = itemById(p, id);
  if (!item || !isSound(item)) return null;
  const track = { id: item.track, kind: 'audio' as const, name: '', locked: false, hidden: false, muted: false };
  return { ...p, volume: undefined, tracks: [track], items: [{ ...item, at: 0, duck: undefined, ...noAuto(item, 'duck'), volume: item.volume || (item.auto?.volume ? 0 : 1) }] };
}

/* ---------- Volume ---------- */

export const LOUDEST = 2;

/** Makes a clip louder or quieter, with all its keyframes. No value goes over 200%. */
export function louder(item: Item, factor: number): Item {
  const to = (v: number) => clamp(v * factor, 0, LOUDEST);
  const stops = item.auto?.volume?.map((s) => ({ ...s, value: to(s.value) }));
  return { ...item, volume: to(item.volume || 1), auto: stops ? { ...item.auto, volume: stops } : item.auto };
}

/** The loudest volume a clip has anywhere. A muted one counts as `muted`. */
export const mostVolume = (item: Item, muted = 1) => Math.max(...(item.auto?.volume?.map((s) => s.value) ?? [item.volume || muted]));

/** Moves one volume keyframe. It stays between its neighbors. */
export function moveStop(item: Item, index: number, at: number, value: number): Item {
  const stops = item.auto?.volume;
  if (!stops?.[index]) return item;
  const near = 0.05;
  const low = Math.max(0, (stops[index - 1]?.at ?? -near) + near);
  const high = Math.min(lengthOf(item), (stops[index + 1]?.at ?? Infinity) - near);
  const next = stops.map((s, i) => (i === index ? { ...s, at: clamp(at, low, high), value: clamp(value, 0, LOUDEST) } : s));
  return { ...item, auto: { ...item.auto, volume: next } };
}

/* ---------- Crossfade and repeat ---------- */

/** The clip alone on an empty timeline, so nothing is in the way when it gets longer. */
const stretchTo = (p: Project, item: Item, side: 'l' | 'r', time: number) => trimItem({ ...p, items: [item] }, item.id, side, time).items[0];

/**
 * One sound fades out while the other fades in. Clips that overlap get fades as long as the overlap.
 * Clips that touch are made longer first, with sound that was trimmed away. Without any, the second one moves a little to the left.
 */
export function crossfade(p: Project, one: string, two: string, seconds = 1): { project: Project; seconds: number; moved: number } | string {
  const pair = [itemById(p, one), itemById(p, two)];
  if (pair.some((i) => !i || i.type !== 'audio')) return 'Select two sound clips first';
  let [a, b] = (pair as Item[]).sort((x, y) => x.at - y.at || endOf(x) - endOf(y));
  if (isLocked(p, a) || isLocked(p, b)) return 'This layer is locked';
  const over = endOf(a) - b.at;
  if (over < -0.05) return 'Put the two clips next to each other first';
  if (over > 0.05) {
    if (endOf(b) <= endOf(a) + 0.05) return 'One clip lies inside the other. Move it so that it ends later';
    const fade = { ...p, items: p.items.map((i) => (i === a ? { ...a, fadeOut: over } : i === b ? { ...b, fadeIn: over } : i)) };
    return { project: fade, seconds: over, moved: 0 };
  }
  const want = Math.min(seconds, lengthOf(a) / 2, lengthOf(b) / 2);
  const [behind, before] = [intoAt(a, a.source) - lengthOf(a), Math.min(b.at, -intoAt(b, 0))]; // sound that was trimmed away
  let left = Math.min(before, want / 2);
  const right = Math.max(0, Math.min(behind, want - left));
  left = Math.max(0, Math.min(before, want - right));
  let moved = 0;
  if (left + right < want - 1e-3) {
    if (b.link) { if (left + right < SHORTEST) return 'There is no more sound at this cut. Make one of the clips a little shorter first'; } else moved = want - left - right;
  }
  const length = left + right + moved;
  if (right > 1e-3) a = stretchTo(p, a, 'r', endOf(a) + right);
  if (left > 1e-3) b = stretchTo(p, b, 'l', b.at - left);
  b = { ...b, at: b.at - moved, fadeIn: length };
  a = { ...a, fadeOut: length };
  // First the longer clip stays where it is, if nothing else is there. Then the second one looks for a free layer.
  const longer = placeItem({ ...p, items: p.items.filter((i) => i.id !== b.id) }, a);
  return { project: placeItem(longer, b), seconds: length, moved };
}

/** Copies of a sound behind each other: as many as asked for, or until everything else ends. Only the first fades in and only the last fades out. */
export function repeatItem(p: Project, id: string, times: number | 'end'): Project | null {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return null;
  const until = times === 'end' ? totalLength(p) : Infinity;
  const made = [id];
  for (let n = 1; n < (times === 'end' ? 1000 : times); n++) {
    const last = itemById(p, made[made.length - 1])!;
    if (until - endOf(last) < SHORTEST) break;
    const [next, copy] = copyItem(p, { ...item, track: last.track, link: undefined, fadeIn: 0 }, endOf(last));
    p = next;
    made.push(copy);
  }
  if (made.length < 2) return null;
  const end = made[made.length - 1];
  if (endOf(itemById(p, end)!) > until) p = trimItem(p, end, 'r', until);
  return { ...p, items: p.items.map((i) => (made.includes(i.id) && i.id !== end ? { ...i, fadeOut: 0 } : i)) };
}

/* ---------- Silence ---------- */

/** Loudness of a file, SCAN values for each second: the highest point and the power of each short part. */
export interface Scan { peak: Float32Array; power: Float32Array }
export const SCAN = 100;
/** This much of a pause stays at both sides, so no word loses its start or its end. */
const REST = 0.06;
const TOO_SHORT = SHORTEST + 0.01;

/** Parts of the clip that are quieter than `below` dB for at least `shortest` seconds. As times on the timeline. */
export function pausesOf(item: Item, peak: Float32Array, below: number, shortest: number): [number, number][] {
  const most = 10 ** (below / 20);
  const end = Math.min(peak.length, Math.ceil(item.end * SCAN));
  const found: [number, number][] = [];
  let from = -1;
  for (let i = Math.floor(item.start * SCAN); i <= end; i++) {
    const quiet = i < end && peak[i] <= most;
    if (quiet && from < 0) from = i;
    if (quiet || from < 0) continue;
    const a = Math.max(item.start, from / SCAN);
    const b = Math.min(item.end, i / SCAN);
    const [start, stop] = [intoAt(item, a), intoAt(item, b)];
    if (stop - start >= shortest) {
      // At the ends of the clip there is no word on that side, or none that is long enough.
      const cut: [number, number] = [start + REST < TOO_SHORT ? 0 : start + REST, stop - REST > lengthOf(item) - TOO_SHORT ? lengthOf(item) : stop - REST];
      if (cut[1] - cut[0] >= SHORTEST) found.push(cut);
    }
    from = -1;
  }
  // A piece between two pauses that is too short to be a clip goes away with them.
  const joined: [number, number][] = [];
  for (const cut of found) {
    const last = joined[joined.length - 1];
    if (last && cut[0] - last[1] < TOO_SHORT) last[1] = cut[1]; else joined.push(cut);
  }
  return joined.map(([a, b]) => [item.at + a, item.at + b]);
}
export const pauseSeconds = (cuts: [number, number][]) => cuts.reduce((n, [a, b]) => n + b - a, 0);

/** Takes these times out of a clip and of the clips linked to it. What follows on their layers moves forward. */
export function cutOut(p: Project, id: string, cuts: [number, number][]): Project {
  const near = 1e-4;
  for (const [a, b] of [...cuts].sort((x, y) => y[0] - x[0])) {
    const own = withLinks(p, [id]);
    const layers = new Set(p.items.filter((i) => own.includes(i.id)).map((i) => i.track));
    const [first] = splitItems(p, own, b);
    const [second, made] = splitItems(first, own, a);
    // A linked clip may start or end a little next to the cut. Such a small rest cannot be a clip of its own.
    const inside = (i: Item) => i.at < b - near && endOf(i) > a + near && i.at > a - SHORTEST && endOf(i) < b + SHORTEST;
    const gone = new Set([...own, ...made].filter((x) => inside(itemById(second, x)!)));
    const follows = new Set(second.items.filter((i) => layers.has(i.track) && i.at >= b - near).map((i) => i.id));
    p = { ...second, items: second.items.filter((i) => !gone.has(i.id)).map((i) => (follows.has(i.id) ? { ...i, at: i.at - (b - a) } : i)) };
    // Next to a shorter linked clip there may be another clip that stays. What runs into it goes to a free layer.
    for (const i of p.items) if (follows.has(i.id) && !isFree(p, i.track, i)) p = placeItem(p, i);
    if (gone.has(id)) break; // the first piece of the clip itself, so nothing is left in front of it
  }
  return p;
}

/* ---------- Two recordings of the same sound ---------- */

/** Moves a clip, and what is linked to it, by this time. A part that would lie before 0 is trimmed away, so it stays in step. Null when nothing would be left. */
export function shiftItem(p: Project, id: string, by: number): Project | null {
  const own = p.items.filter((i) => withLinks(p, [id]).includes(i.id) && !isLocked(p, i));
  let next: Project = { ...p, items: p.items.filter((i) => !own.includes(i)) };
  for (const i of own) {
    const moved = { ...i, at: i.at + by };
    if (endOf(moved) <= SHORTEST) return null;
    next = placeItem(next, moved.at < 0 ? stretchTo(p, moved, 'l', 0) : moved);
  }
  return next;
}

/** How far the second clip has to move, when this second of its file is the same moment as that second of the first file. */
export const stepTo = (first: Item, inFirst: number, second: Item, inSecond: number) =>
  first.at + intoAt(first, inFirst) - (second.at + intoAt(second, inSecond));

/** The part of the file that is played, in seconds. */
export const usedPart = (i: Item): [number, number] => [sourceAt(i, 0), sourceAt(i, lengthOf(i))];
