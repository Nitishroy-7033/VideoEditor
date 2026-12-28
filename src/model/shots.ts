/** The shoot list: videos that are still missing. CreatorCam shows them, and a new clip lands at its place. Plain functions only. */
import { addCaptions } from './captions.ts';
import { endOf, itemById, lengthOf, newId, SHORTEST, type Item, type Project, type Shot, type Track } from './project.ts';

const SMALLEST = 0.3; // seconds; a shorter empty space is not a missing shot
const NEAR = 1e-3;

/** The layer the video is told on: the lowest video layer that has clips, else the lowest one. */
export const mainTrack = (p: Project): Track | undefined => {
  const all = p.tracks.filter((t) => t.kind === 'video');
  return all.filter((t) => p.items.some((i) => i.track === t.id)).at(-1) ?? all.at(-1);
};
const onMain = (p: Project) => { const t = mainTrack(p); return p.items.filter((i) => i.track === t?.id).sort((a, b) => a.at - b.at); };

/** Empty spaces before and between the clips of the main layer. */
export function gapsOf(p: Project): { at: number; seconds: number }[] {
  const out: { at: number; seconds: number }[] = [];
  let end = 0;
  for (const i of onMain(p)) {
    if (i.at - end >= SMALLEST) out.push({ at: end, seconds: i.at - end });
    end = Math.max(end, endOf(i));
  }
  return out;
}

/** Where the clip of this shot goes now. It follows the clip before it, so it stays right when the video changes. `room` is the empty space there. */
export function placeOf(p: Project, shot: Shot): { at: number; room: number } {
  const clips = onMain(p);
  const before = clips.find((i) => i.id === shot.after);
  let at = before ? endOf(before) : shot.after ? shot.at : Math.min(shot.at, clips[0]?.at ?? shot.at);
  const under = clips.find((i) => i.at < at - NEAR && endOf(i) > at + NEAR);
  if (under) at = at - under.at < endOf(under) - at ? under.at : endOf(under);
  const next = clips.find((i) => i.at >= at - NEAR);
  return { at, room: next ? Math.max(0, next.at - at) : Infinity };
}

/** Asks for a shot at this time. In an empty space it starts where that starts and says how long it is. */
export function addShot(p: Project, time: number, text = '', id = newId()): Project {
  const clips = onMain(p);
  const gap = gapsOf(p).find((g) => time >= g.at - NEAR && time < g.at + g.seconds);
  const under = clips.find((i) => i.at <= time && endOf(i) > time);
  let at = gap?.at ?? time;
  if (!gap) at = under ? (time - under.at < endOf(under) - time ? under.at : endOf(under)) : Math.max(0, ...clips.map(endOf));
  const after = clips.filter((i) => endOf(i) <= at + NEAR).at(-1)?.id;
  const shot: Shot = { id, text, at, ...(after && { after }), ...(gap && { seconds: gap.seconds }) };
  return { ...p, shots: sorted(p, [...(p.shots ?? []), shot]) };
}

const sorted = (p: Project, shots: Shot[]) => shots.map((s) => ({ s, at: placeOf(p, s).at })).sort((a, b) => a.at - b.at).map((x) => x.s);

/** One shot for each empty space that has none yet. */
export function askForGaps(p: Project): Project {
  return gapsOf(p).filter((g) => !(p.shots ?? []).some((s) => Math.abs(placeOf(p, s).at - g.at) < SMALLEST)).reduce((q, g) => addShot(q, g.at), p);
}

export const updateShot = (p: Project, id: string, patch: Partial<Omit<Shot, 'id'>>): Project => ({ ...p, shots: p.shots?.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
export const removeShot = (p: Project, id: string): Project => ({ ...p, shots: p.shots?.filter((s) => s.id !== id) });

/**
 * Puts the new clip at the place of its shot and takes the shot off the list. An empty space is filled and stays as long as it is.
 * Without one everything behind it moves back, also on the other layers, so texts and sounds stay with their clips.
 */
export function landShot(p: Project, id: string, item: Item): Project {
  const shot = p.shots?.find((s) => s.id === id);
  const track = mainTrack(p);
  if (!shot || !track || track.locked) return p;
  const { at, room } = placeOf(p, shot);
  const filling = room >= SMALLEST;
  const clip: Item = { ...item, at, track: track.id };
  if (filling && lengthOf(clip) > room) clip.end = clip.start + room * clip.speed;
  const by = filling ? 0 : lengthOf(clip);
  const later = (t: number) => (t >= at - NEAR ? t + by : t);
  // Shots that follow on this one go behind its clip.
  const place = p.shots!.indexOf(shot);
  const shots = p.shots!.filter((s) => s !== shot).map((s) => {
    const behind = p.shots!.indexOf(s) > place;
    return behind && s.after === shot.after && Math.abs(placeOf(p, s).at - at) < NEAR ? { ...s, after: clip.id, at: endOf(clip) } : { ...s, at: behind ? later(s.at) : s.at };
  });
  const moved: Project = by ? {
    ...p, items: p.items.map((i) => (i.at >= at - NEAR ? { ...i, at: i.at + by } : i)),
    markers: p.markers.map(later), chapters: p.chapters?.map((c) => (c.at > 0 ? { ...c, at: later(c.at) } : c)),
    range: p.range && { from: later(p.range.from), to: later(p.range.to) },
  } : p;
  const done: Project = { ...moved, items: [...moved.items, clip], shots };
  // A line of the script brings its caption, in the look of the others.
  const like = p.items.find((i) => i.caption && i.text);
  if (!shot.line || !like?.text || !shot.text.trim() || lengthOf(clip) < SHORTEST * 3) return done;
  return addCaptions(done, [{ text: shot.text, at, end: endOf(clip) }], like.text, like.y);
}

/** Lines of a script that nobody said, each behind the clip with the line before it. `clips[i]` is the clip of `said[i]`. */
export function shotsForLines(p: Project, lines: string[], said: string[], clips: string[]): Shot[] {
  const shots: Shot[] = [];
  let next = 0;
  for (const text of lines) {
    if (said[next] === text) { next++; continue; }
    const after = clips[next - 1];
    shots.push({ id: newId(), text, line: true, at: after ? endOf(itemById(p, after)!) : 0, ...(after && { after }) });
  }
  return shots;
}
