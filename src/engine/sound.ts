// How a clip sounds. Playback and export both use this, so they sound the same.
import { PEAKS_PER_SECOND, type MediaMeta } from '../model/media';
import { endOf, lengthOf, sourceAt, trackLevel, valueAt, type Item, type Project } from '../model/project';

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
  if (item.fadeIn > 0) v *= Math.min(1, Math.max(0, into / item.fadeIn));
  if (item.fadeOut > 0) v *= Math.min(1, Math.max(0, left / item.fadeOut));
  if (item.duck && v) v *= 1 - (item.duck / 100) * talk(p, item, time, mediaOf);
  return v;
}

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
const ready = new WeakSet<BaseAudioContext>();
export function loadDenoise(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    p = ctx.audioWorklet.addModule(new URL('denoise.js', document.baseURI).href).then(() => { ready.add(ctx); });
    loaded.set(ctx, p);
  }
  return p;
}

/** Moves the sound of a layer to the left or right. */
export function panner(ctx: BaseAudioContext, pan = 0): StereoPannerNode {
  // A mono sound becomes stereo first. Else the node would make it quieter, also in the middle.
  return new StereoPannerNode(ctx, { pan, channelCount: 2, channelCountMode: 'explicit' });
}

/** Noise reduction, equalizer and volume of one clip, one behind the other. */
export class Chain {
  readonly input: GainNode;
  readonly gain: GainNode;
  private bands: BiquadFilterNode[];
  private clean: AudioWorkletNode | null = null;
  private ctx: BaseAudioContext;

  constructor(ctx: BaseAudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.gain = ctx.createGain();
    this.bands = ([['lowshelf', 160], ['peaking', 1200], ['highshelf', 5000]] as const).map(([type, hz]) => {
      const band = ctx.createBiquadFilter();
      band.type = type;
      band.frequency.value = hz;
      band.Q.value = 0.8;
      return band;
    });
    this.input.connect(this.bands[0]).connect(this.bands[1]).connect(this.bands[2]).connect(this.gain).connect(out);
  }

  /** Sends the sound to another layer. */
  to(out: AudioNode) {
    this.gain.disconnect();
    this.gain.connect(out);
  }

  set(item: Item) {
    const { low = 0, mid = 0, high = 0 } = item.eq ?? {};
    [low, mid, high].forEach((db, i) => { if (this.bands[i].gain.value !== db) this.bands[i].gain.value = db; });
    const want = item.denoise ?? 0;
    if (want && !ready.has(this.ctx)) loadDenoise(this.ctx).catch(() => {});
    if (want && !this.clean && ready.has(this.ctx)) {
      this.clean = new AudioWorkletNode(this.ctx, 'denoise');
      this.input.disconnect();
      this.input.connect(this.clean).connect(this.bands[0]);
    } else if (!want && this.clean) {
      this.input.disconnect();
      this.dropClean();
      this.input.connect(this.bands[0]);
    }
    const amount = this.clean?.parameters.get('amount');
    if (amount && amount.value !== want / 100) amount.value = want / 100;
  }

  private dropClean() {
    this.clean?.disconnect();
    this.clean?.port.postMessage('stop'); // else it would run until the app is closed
    this.clean = null;
  }

  close() {
    this.input.disconnect();
    this.dropClean();
    this.gain.disconnect();
  }
}
