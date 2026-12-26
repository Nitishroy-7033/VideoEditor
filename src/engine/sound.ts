// How a clip sounds. Playback and export both use this, so they sound the same.
import { PEAKS_PER_SECOND, type MediaMeta } from '../model/media';
import { fadeShape } from '../model/audio';
import { endOf, lengthOf, sourceAt, trackLevel, valueAt, type Item, type Project } from '../model/project';
import { isLoaded, isReady, loadEffects, STAGES, type Stage, type StageKind } from './effects';

type MediaOf = (id?: string) => MediaMeta | undefined;

const HEARD = 0.06; // a peak above this counts as sound

/** Is there sound in this clip around this time? The quiet between two words counts as sound. */
function heard(item: Item, media: MediaMeta | undefined, time: number): boolean {
  if (!media?.peaks.length) return false;
  const place = (t: number) => sourceAt(item, t - item.at) * PEAKS_PER_SECOND;
  const from = Math.max(item.start * PEAKS_PER_SECOND, place(time - 0.45));
  const to = Math.min(item.end * PEAKS_PER_SECOND, place(time + 0.2));
  for (let i = Math.floor(from); i < to; i++) if (media.peaks[i] * item.volume > HEARD) return true;
  return false;
}

/** 0 when no other clip is heard, 1 when one is, and in between for a soft change. */
function talk(p: Project, item: Item, time: number, mediaOf: MediaOf): number {
  const others = p.items.filter((o) => o.id !== item.id && (o.type === 'audio' || o.type === 'video') && !o.duck && o.volume > 0
    && time < endOf(o) + 1 && time > o.at - 1 && trackLevel(p, o.track) > 0);
  if (!others.length) return 0;
  let n = 0;
  for (let i = -3; i <= 3; i++) if (others.some((o) => heard(o, mediaOf(o.media), time + i * 0.1))) n++;
  return n / 7;
}

export function loudness(p: Project, item: Item, time: number, mediaOf: MediaOf): number {
  const layer = trackLevel(p, item.track);
  if (!layer) return 0;
  const into = time - item.at;
  const left = lengthOf(item) - into;
  let v = valueAt(item, 'volume', time) * layer;
  if (item.fadeIn > 0) v *= fadeShape(into / item.fadeIn);
  if (item.fadeOut > 0) v *= fadeShape(left / item.fadeOut);
  if (item.duck && v) v *= 1 - (item.duck / 100) * talk(p, item, time, mediaOf);
  return v;
}

/** Moves the sound of a layer to the left or right. */
export function panner(ctx: BaseAudioContext, pan = 0): StereoPannerNode {
  // A mono sound becomes stereo first. Else the node would make it quieter, also in the middle.
  return new StereoPannerNode(ctx, { pan, channelCount: 2, channelCountMode: 'explicit' });
}

/** Everything that changes the sound of one clip, one behind the other. Only what is switched on is there. */
export class Chain {
  readonly input: GainNode;
  readonly gain: GainNode;
  private stages = new Map<StageKind, Stage>();
  private order = ''; // the stages that are connected now
  private ctx: BaseAudioContext;
  private out: AudioNode;
  private since: number;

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

  set(item: Item) {
    const wanted = STAGES.filter((s) => s.on(item));
    if (wanted.some((s) => s.file) && !isLoaded(this.ctx, item)) loadEffects(this.ctx, [item]).catch(() => {});
    const now = wanted.filter((s) => !s.file || isReady(this.ctx, s.file));
    const order = now.map((s) => s.kind).join();
    if (order !== this.order) {
      this.order = order;
      for (const [kind, stage] of this.stages) if (!now.some((s) => s.kind === kind)) { stage.close(); this.stages.delete(kind); }
      for (const s of now) if (!this.stages.has(s.kind)) this.stages.set(s.kind, s.make(this.ctx, this.since));
      this.connect();
    }
    for (const stage of this.stages.values()) stage.set(item);
  }

  /** The volume comes before echo and reverb, so they go on after the end of the clip. */
  private connect() {
    this.input.disconnect();
    this.gain.disconnect();
    for (const stage of this.stages.values()) stage.out.disconnect();
    let last: AudioNode = this.input;
    for (const late of [false, true]) {
      for (const s of STAGES) {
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
