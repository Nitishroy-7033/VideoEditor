/** Who speaks: finds it by comparing the microphones, and chooses the camera for every moment. Plain functions only. */
import { angleTracks, type Switch } from './angles.ts';
import { SCAN, type Scan } from './audio.ts';
import { endOf, sourceAt, type Item, type Project, type Track } from './project.ts';

/** Values for each second. */
export const LOOKS = 10;
const SILENT = -80; // decibel
const APART = 3; // decibel. One microphone has to be this much louder to tell who speaks
const BOTH = 8; // decibel between the ends of the difference of two microphones, when the people of both of them speak
const CHANGE = 0.8 * LOOKS; // a change of the camera has to be worth this many clear moments
const AWAY = -3; // a camera without a picture at this moment

/** The camera shows everyone. It is seen while several people speak. */
export const EVERYONE = 'all';
/** Whose sound tells that the person of this camera speaks: the id of a layer, or EVERYONE. */
export const voiceOf = (t: Track) => t.voice ?? (t.source?.sound ? t.id : EVERYONE);
const heard = (i: Item) => !!i.media && (i.type === 'video' || i.type === 'audio');
const seen = (i: Item) => i.type === 'video' || i.type === 'image';

/** The cameras that have a clip. */
export const filmed = (p: Project) => angleTracks(p).filter((t) => p.items.some((i) => i.track === t.id && seen(i)));
/** The layers with sound that can belong to a person. */
export const voices = (p: Project) => p.tracks.filter((t) => t.kind === 'audio' && p.items.some((i) => i.track === t.id && heard(i)));
export const clipsOf = (p: Project, track: string) => p.items.filter((i) => i.track === track && heard(i));

/** The loudness of a layer in decibel, LOOKS values for each second. NaN where it has no clip. It is what the file has, however loud the clip is set. */
export function levelsOf(clips: Item[], scans: Map<string, Scan | null>, from: number, to: number): Float32Array {
  const out = new Float32Array(Math.ceil((to - from) * LOOKS)).fill(NaN);
  for (const i of clips) {
    const power = scans.get(i.media!)?.power;
    if (!power) continue;
    for (let k = Math.max(0, Math.ceil((i.at - from) * LOOKS)); k < out.length && from + k / LOOKS < endOf(i); k++) {
      // A little of the time around it too, so the short holes between syllables do not count.
      const middle = Math.round(sourceAt(i, from + (k + 0.5) / LOOKS - i.at) * SCAN);
      const [a, b] = [Math.max(0, middle - 15), Math.min(power.length, middle + 15)];
      let sum = 0;
      for (let n = a; n < b; n++) sum += power[n];
      out[k] = Math.max(SILENT, 10 * Math.log10(sum / Math.max(1, b - a) + 1e-9));
    }
  }
  return out;
}

const part = (sorted: ArrayLike<number>, share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
const sorted = (all: Iterable<number>) => Float32Array.from(all).filter((v) => !Number.isNaN(v)).sort();

/** The moments in which anybody speaks: clearly louder than the room. */
function talking(levels: Float32Array[]): boolean[] {
  const rooms = levels.map((l) => part(sorted(l), 0.02)); // people who talk without a pause leave little of it
  const above = Array.from(levels[0], (_, k) => Math.max(0, ...levels.map((l, i) => (Number.isNaN(l[k]) ? 0 : l[k] - rooms[i]))));
  const least = Math.min(12, Math.max(5, 0.4 * part(sorted(above), 0.95)));
  return above.map((v) => v > least);
}

/**
 * Every microphone hears everyone, and no two are set to the same loudness. While the one person speaks the first microphone is louder than the second,
 * and the other way round for the other person. The middle between these two is how much louder the first one is set.
 * When only one of them ever speaks there is no such middle, and the microphones count as they are.
 */
function evened(levels: Float32Array[], talk: boolean[]): Float32Array[] {
  const louder = (a: Float32Array, b: Float32Array) => {
    const by = sorted(talk.flatMap((on, k) => (on ? [a[k] - b[k]] : [])));
    if (!by.length) return 0;
    const [low, high] = [part(by, 0.03), part(by, 0.97)];
    return high - low < BOTH ? 0 : (low + high) / 2;
  };
  return levels.map((a, i) => {
    const gain = levels.reduce((sum, b, k) => sum + (k === i ? 0 : louder(a, b)), 0) / levels.length;
    return a.map((v) => v - gain);
  });
}

/** The row of cameras with the most points, where each stays for at least `least` moments. Gives the camera of every moment. */
function best(points: Float32Array[], least: number): number[] {
  const long = points[0].length;
  const sums = points.map((s) => { const out = new Float64Array(long + 1); s.forEach((v, k) => { out[k + 1] = out[k] + v; }); return out; });
  const top = (value: (i: number) => number, not = -1) => points.reduce((m, _, i) => (i !== not && (m < 0 || value(i) > value(m)) ? i : m), -1);
  if (long <= least || points.length < 2) return new Array<number>(long).fill(top((i) => sums[i][long]));
  // `total[i][t]`: the most points up to moment t, when camera i is seen then and may change. `came[i][t]`: the camera before it, when it came in `least` moments ago.
  const total = points.map(() => new Float64Array(long + 1).fill(-Infinity));
  const came = points.map(() => new Int8Array(long + 1).fill(-1));
  for (let t = least; t <= long; t++) for (let i = 0; i < points.length; i++) {
    total[i][t] = t === least ? sums[i][t] : total[i][t - 1] + points[i][t - 1];
    if (t < 2 * least) continue;
    const before = top((j) => total[j][t - least], i);
    const value = total[before][t - least] - CHANGE + sums[i][t] - sums[i][t - least];
    if (value > total[i][t]) { total[i][t] = value; came[i][t] = before; }
  }
  const out = new Array<number>(long);
  let i = top((k) => total[k][long]);
  for (let t = long; t > 0;) {
    const before = came[i][t];
    const back = before >= 0 ? t - least : t === least ? 0 : t - 1;
    out.fill(i, back, t);
    if (before >= 0) i = before;
    t = back;
  }
  return out;
}

/** `levels`: of the voice of this camera, null when it shows everyone. `there`: when it has a picture. */
export interface Speaker { track: string; levels: Float32Array | null; there(at: number): boolean }

/**
 * When which camera is seen, so that it is the one of the person who speaks. In a pause the camera stays.
 * Null when nobody speaks, or when the microphones do not tell who it is.
 */
export function followSpeakers(all: Speaker[], from: number, shortest: number): Switch[] | null {
  const people = all.filter((s) => s.levels);
  const long = people[0]?.levels!.length;
  if (people.length < 2 || !long) return null;
  const raw = people.map((s) => s.levels!);
  const talk = talking(raw);
  const levels = evened(raw, talk);
  const clear = (v: number) => (Number.isNaN(v) ? -Infinity : v);
  let [spoken, told] = [0, 0];
  const points = all.map(() => new Float32Array(long));
  for (let k = 0; k < long; k++) {
    if (talk[k]) {
      const now = levels.map((l) => clear(l[k]));
      const order = [...now].sort((a, b) => b - a);
      const ahead = Math.min(10, order[0] - order[1]);
      spoken++;
      if (ahead >= APART) told++;
      all.forEach((s, i) => {
        const own = people.indexOf(s);
        // Nearly the same loudness at two microphones means that two people speak.
        points[i][k] = own < 0 ? Math.max(-1, 1 - ahead / APART) : Math.max(-10, Math.min(10, now[own] - (now[own] === order[0] ? order[1] : order[0]))) / 10;
      });
    }
    all.forEach((s, i) => { if (!s.there(from + (k + 0.5) / LOOKS)) points[i][k] = AWAY; });
  }
  if (!spoken || told < spoken * 0.1) return null;
  const row = best(points, Math.max(1, Math.round(shortest * LOOKS)));
  return row.flatMap((i, k) => (i === row[k - 1] ? [] : [{ at: from + k / LOOKS, track: all[i].track }]));
}

/** From the first to the last picture of the cameras. */
export function filmedSpan(p: Project): [from: number, to: number] {
  const ids = new Set(filmed(p).map((t) => t.id));
  const clips = p.items.filter((i) => ids.has(i.track) && seen(i));
  return [Math.min(...clips.map((i) => i.at)), Math.max(...clips.map(endOf))];
}

/** Everything that is needed of the project, once its files were listened to. */
export function speakersOf(p: Project, scans: Map<string, Scan | null>): Speaker[] {
  const [from, to] = filmedSpan(p);
  return filmed(p).map((t) => {
    const own = p.items.filter((i) => i.track === t.id && seen(i));
    const voice = voiceOf(t);
    return { track: t.id, levels: voice === EVERYONE ? null : levelsOf(clipsOf(p, voice), scans, from, to), there: (at) => own.some((i) => i.at <= at && endOf(i) > at) };
  });
}

/** Why it cannot be cut this way. Null when it can. */
export function whyNot(p: Project): string | null {
  const people = filmed(p).map(voiceOf).filter((v) => v !== EVERYONE);
  if (filmed(p).length < 2) return 'This needs recordings of two cameras or more';
  if (people.length < 2) return 'Choose the microphone of two people or more';
  if (new Set(people).size < people.length) return 'Two cameras have the same microphone. Choose another one, or that the camera shows everyone';
  if (people.some((v) => !clipsOf(p, v).length)) return 'One of the microphones has no recording';
  return null;
}
