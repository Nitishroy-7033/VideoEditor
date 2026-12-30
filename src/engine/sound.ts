// How a clip sounds. Playback and export both use this, so they sound the same.
import { PEAKS_PER_SECOND, type MediaMeta } from '../model/media.ts';
import { DUCK, effectKeys, fadeShape, isUsed } from '../model/audio.ts';
import { clamp, endOf, intoAt, lengthOf, noAuto, posed, sourceAt, trackLevel, valueAt, valuesOf, type Item, type Project } from '../model/project.ts';
import { glide, isLoaded, isReady, line, loadEffects, put, stagesOf, type Put, type Stage, type StageKind, type StageMaker } from './effects.ts';

type MediaOf = (id?: string) => MediaMeta | undefined;

const HEARD = 0.06; // a peak above this counts as sound

/** Is there sound in this clip around this time? The quiet between two words counts as sound. */
function heard(item: Item, media: MediaMeta | undefined, time: number): boolean {
  if (!media?.peaks.length) return false;
  const place = (t: number) => sourceAt(item, t - item.at) * PEAKS_PER_SECOND;
  const from = Math.max(item.start * PEAKS_PER_SECOND, place(time - 0.45));
  const to = Math.min(item.end * PEAKS_PER_SECOND, place(time + 0.2));
  const volume = (i: number) => (item.auto?.volume ? valueAt(item, 'volume', item.at + intoAt(item, i / PEAKS_PER_SECOND)) : item.volume);
  for (let i = Math.floor(from); i < to; i++) if (media.peaks[i] * volume(i) > HEARD) return true;
  return false;
}

/** With its own values: 1 from the start of a sound until `hold` after it. It is down already when the first word comes. */
function near(item: Item, media: MediaMeta | undefined, time: number, by: typeof DUCK): number {
  if (!media?.peaks.length) return 0;
  const most = 10 ** (by.above / 20);
  let best = 0;
  const step = 1 / PEAKS_PER_SECOND;
  // Always the same moments, so the way down and up is a straight line.
  const [first, last] = [Math.max(Math.ceil((time - by.hold - by.out - item.at) / step), 0), Math.min(Math.floor((time + by.in - item.at) / step), Math.floor(lengthOf(item) / step))];
  for (let i = first; i <= last; i++) {
    const at = item.at + i * step;
    const k = at > time ? 1 - (at - time) / Math.max(by.in, step) : time <= at + by.hold ? 1 : 1 - (time - at - by.hold) / Math.max(by.out, step);
    if (k > best && media.peaks[Math.floor(sourceAt(item, i * step) * PEAKS_PER_SECOND)] * valueAt(item, 'volume', at) > most) best = k;
  }
  return best;
}

/** 0 when no other clip is heard, 1 when one is, and in between for a soft change. */
function talk(p: Project, item: Item, time: number, mediaOf: MediaOf): number {
  const by = item.duckBy && { ...DUCK, ...item.duckBy };
  const [before, after] = by ? [by.hold + by.out, by.in] : [1, 1];
  const track = by?.track && p.tracks.some((t) => t.id === by.track) ? by.track : null; // a look from another project names a layer that is not here
  const others = p.items.filter((o) => o.id !== item.id && (!track || o.track === track) && (o.type === 'audio' || o.type === 'video') && !isUsed(o, 'duck') && isUsed(o, 'volume')
    && time < endOf(o) + before && time > o.at - after && trackLevel(p, o.track) > 0);
  if (!others.length) return 0;
  if (by) return Math.max(...others.map((o) => near(o, mediaOf(o.media), time, by)));
  let n = 0;
  for (let i = -3; i <= 3; i++) if (others.some((o) => heard(o, mediaOf(o.media), time + i * 0.1))) n++;
  return n / 7;
}

/** How much of its volume a clip keeps while it gives way to others. 1 is all of it. */
export function giveWay(p: Project, item: Item, time: number, mediaOf: MediaOf): number {
  const duck = clamp(valueAt(item, 'duck', time), 0, 100);
  return duck ? 1 - (duck / 100) * talk(p, item, time, mediaOf) : 1;
}

/** "Give way" as keyframes of the volume, so each of them can be changed. Only as many as the line needs. */
export function wayAsKeys(p: Project, item: Item, mediaOf: MediaOf): Item {
  const count = Math.max(1, Math.round(lengthOf(item) * PEAKS_PER_SECOND));
  const all = Array.from({ length: count + 1 }, (_, i) => { const at = (i / count) * lengthOf(item); return { at, value: valueAt(item, 'volume', item.at + at) * giveWay(p, item, item.at + at, mediaOf) }; });
  const keep = new Set([0, count]);
  const parts: [number, number][] = [[0, count]];
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [a, b] = part;
    let [far, most] = [-1, 0.02];
    for (let i = a + 1; i < b; i++) { const off = Math.abs(all[i].value - (all[a].value + ((all[b].value - all[a].value) * (i - a)) / (b - a))); if (off > most) { most = off; far = i; } }
    if (far > 0) { keep.add(far); parts.push([a, far], [far, b]); }
  }
  const { auto } = noAuto(item, 'duck');
  return { ...item, duck: undefined, duckBy: undefined, auto: { ...auto, volume: all.filter((_, i) => keep.has(i)).map((s) => ({ ...s, value: Math.round(s.value * 1000) / 1000, ease: 'linear' as const })) } };
}

export function loudness(p: Project, item: Item, time: number, mediaOf: MediaOf): number {
  const layer = trackLevel(p, item.track);
  if (!layer) return 0;
  const into = time - item.at;
  const left = lengthOf(item) - into;
  let v = valueAt(item, 'volume', time) * layer;
  if (item.fadeIn > 0) v *= fadeShape(into / item.fadeIn);
  if (item.fadeOut > 0) v *= fadeShape(left / item.fadeOut);
  return v && v * giveWay(p, item, time, mediaOf);
}

/** Moves the sound of a layer to the left or right. */
export function panner(ctx: BaseAudioContext, pan = 0): StereoPannerNode {
  // A mono sound becomes stereo first. Else the node would make it quieter, also in the middle.
  return new StereoPannerNode(ctx, { pan, channelCount: 2, channelCountMode: 'explicit' });
}

/** So often the values of a clip with keyframes are set in an export. In between they go in a straight line. */
const STEPS = 50; // for each second

/**
 * The clip as it sounds at this time. Two values never jump, also not at a keyframe that holds: they are the middle of the time around.
 * An echo that comes nearer at once would whistle, and the compressor changes its volume in steps that are heard.
 */
export function soundAt(item: Item, time: number): Item {
  const now = posed(item, time);
  for (const key of ['gap', 'press'] as const) {
    if (!now.fx || !item.auto?.[`fx.${key}`]) continue;
    const all = valuesOf(item, `fx.${key}`);
    const around = key === 'press' ? 0.1 : 2 * (Math.max(...all) - Math.min(...all)); // seconds. So an echo changes its pitch by half at most
    const steps = Math.round(around * STEPS * 2);
    if (!steps) continue;
    let sum = 0;
    for (let i = 0; i < steps; i++) sum += valueAt(item, `fx.${key}`, time + ((i + 0.5) / steps - 0.5) * around);
    now.fx = { ...now.fx, [key]: sum / steps };
  }
  return now;
}

/** Everything that changes the sound of one clip, one behind the other. Only what is switched on is there, or will be by a keyframe. */
export class Chain {
  readonly input: GainNode;
  readonly gain: GainNode;
  private stages = new Map<StageKind, Stage>();
  private order = ''; // the stages that are connected now
  private row: StageMaker[] = [];
  private ctx: BaseAudioContext;
  private out: AudioNode;
  private since: number;
  private turned = false; // it has a volume, so the next one can be reached from there

  /** `since`: the time of the project when the sound starts, for effects that move. */
  constructor(ctx: BaseAudioContext, out: AudioNode, since = 0) {
    this.ctx = ctx;
    this.out = out;
    this.since = since;
    this.input = ctx.createGain();
    this.gain = ctx.createGain();
    this.input.connect(this.gain).connect(out);
  }

  /** Sends the sound to another layer. */
  to(out: AudioNode) {
    this.out = out;
    this.connect();
  }

  /** The clip as it sounds at this time of the project. */
  set(item: Item, time: number) {
    const fresh = this.build(item);
    const keys = effectKeys(item);
    const now = keys ? soundAt({ ...item, auto: keys }, time) : item;
    for (const stage of this.stages.values()) stage.set(now, keys && !fresh.includes(stage) ? glide(this.ctx) : put);
  }

  /** The volume at this moment. With keyframes it changes with every picture, so it goes there softly. */
  turn(level: number, soft: boolean) {
    (soft && this.turned ? glide(this.ctx) : put)(this.gain.gain, level);
    this.turned = true;
  }

  /** For an export: the values of all this time at once. The steps are the same in every piece, so nothing jumps where two of them meet. */
  run(item: Item, from: number, to: number) {
    const keys = effectKeys(item);
    if (!keys) return this.set(item, from);
    this.build(item);
    const own = { ...item, auto: keys };
    const draw = line();
    const step = (time: number) => {
      const now = soundAt(own, time);
      const go: Put = (param, value) => draw(param, value, time - this.since);
      for (const stage of this.stages.values()) stage.set(now, go);
    };
    step(from);
    for (let n = Math.floor(from * STEPS + 1e-6) + 1; n / STEPS < to; n++) step(n / STEPS);
    step(to);
  }

  /** Puts the stages together that this clip needs at any time. So nothing is taken apart while it plays. Gives the new ones. */
  private build(item: Item): Stage[] {
    const fresh: Stage[] = [];
    const wanted = stagesOf(item);
    if (wanted.some((s) => s.file) && !isLoaded(this.ctx, item)) loadEffects(this.ctx, [item]).catch(() => {});
    const now = wanted.filter((s) => !s.file || isReady(this.ctx, s.file));
    const order = now.map((s) => s.kind).join();
    if (order !== this.order) {
      this.order = order;
      this.row = now;
      for (const [kind, stage] of this.stages) if (!now.some((s) => s.kind === kind)) { stage.close(); this.stages.delete(kind); }
      for (const s of now) if (!this.stages.has(s.kind)) { const stage = s.make(this.ctx, this.since); this.stages.set(s.kind, stage); fresh.push(stage); }
      this.connect();
    }
    return fresh;
  }

  /** The volume comes before echo and reverb, so they go on after the end of the clip. */
  private connect() {
    this.input.disconnect();
    this.gain.disconnect();
    for (const stage of this.stages.values()) stage.out.disconnect();
    let last: AudioNode = this.input;
    for (const late of [false, true]) {
      for (const s of this.row) {
        const stage = !!s.late === late && this.stages.get(s.kind);
        if (stage) { last.connect(stage.in); last = stage.out; }
      }
      if (!late) { last.connect(this.gain); last = this.gain; }
    }
    last.connect(this.out);
  }

  close() {
    this.input.disconnect();
    this.gain.disconnect();
    for (const stage of this.stages.values()) stage.close();
    this.stages.clear();
  }
}
