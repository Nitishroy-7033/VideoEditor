// Plays a project: one clock, one media element for each clip that is near the playhead, sound mixed with Web Audio.
import { tailOf } from '../model/audio';
import { plainSound } from '../model/enhance';
import type { Media } from '../model/media';
import { type Item, type Project, sceneSize, sourceAt, spansOf, speedAt, totalLength } from '../model/project';
import { sameLook } from '../model/smooth';
import { uneffected } from '../model/effects';
import { onlyChosen, ungraded } from '../model/grade';
import { lookInto, lookOut } from '../model/parts';
import { inFalseColors } from './chroma';
import { drawScene, itemsAt, type Fast } from './draw';
import { MixMeter } from './meter';
import { Pace } from './pace';
import { loadPeople, needsPeople, onMasks } from './vision';
import { Chain, loudness, panner } from './sound';

interface Node {
  el: HTMLVideoElement;
  url: string;
  chain: Chain | null;
  /** The place asked for with the last jump. The same jump is not asked twice. */
  wanted: number;
  failed: boolean;
  track: string;
}

/** All clips of one layer come together here. */
interface Bus { side: StereoPannerNode; meter: AnalyserNode }

/** A part of the project that was made into one file, so it plays like one plain video. `project`: as it was then. */
interface Ready { from: number; to: number; project: Project; short: number; url: string; el: HTMLVideoElement; heard: boolean; fits: boolean; on: boolean }

/** Ways to look at the colors. They are only in the preview, never in an export or a saved picture. */
export interface Looking {
  /** How bright each part is, in strong colors. */
  falseColors?: boolean;
  /** Left of this place (0 to 1) is the picture without color changes, or this other picture. */
  split?: { at: number; picture?: HTMLImageElement; /** Both are shown whole, side by side. */ beside?: boolean; /** Before and after of the effects, not of the colors. */ effects?: boolean };
  /** Of this clip only the colors chosen in "One color only". */
  chosen?: string;
  /** And only those of this part of its grade. */
  part?: string;
  /** They are white then, and everything else is black. */
  matte?: boolean;
}

const AHEAD = 2; // seconds before its start that a clip is made ready
const ROLL = 0.5; // seconds before its start that a clip already runs unseen, so nothing has to start at the cut
const BLURS = 8; // pictures for each motion blur while it plays. An export takes more
const MOST_READY = 8; // ready-made parts that are kept
const WAIT_MOST = 2500; // ms the clock waits for a video that is not ready

export class Engine {
  time = 0;
  playing = false;
  loop = false;
  /** 1 is normal, 2 twice as fast, below zero backwards. Every normal start sets it to 1. */
  rate = 1;
  /** Called at every change of time or of playing. */
  onChange: (() => void) | null = null;

  /** Size of the drawn scene. The preview sets it, because it changes in steps when the ratio changes. */
  private shape: [number, number] | null = null;
  private project: Project | null = null;
  private media = new Map<string, Media>();
  private nodes = new Map<string, Node>();
  private images = new Map<string, HTMLImageElement>();
  private ctx: CanvasRenderingContext2D | null = null;
  private audio: AudioContext | null = null;
  private master: GainNode | null = null;
  private mix: AnalyserNode | null = null; // everything, before the listening volume
  private buses = new Map<string, Bus>();
  /** Loudness, highest point and the wave of everything, for the meters. */
  readonly meter = new MixMeter();
  /** Goes up with every drawn picture, so the scopes know when to look again. */
  drawn = 0;
  /** This clip is shown with its real colors, to pick one of them. */
  private bare: string | null = null;
  private bareEffects = false;
  /** How smooth it plays. It makes the picture smaller when the computer cannot keep up. */
  readonly pace = new Pace();
  /** Off: the picture always has the chosen quality. */
  autoQuality = true;
  private ready: Ready[] = [];
  private short = 720;
  private bareChroma = false;
  private looking: Looking = {};
  /** This clip is heard without the changes of its sound, to compare. Never in an export. */
  private unchanged: string | null = null;
  /** The picture without the ways to look at it, for the scopes and the color picker. */
  private clean: CanvasRenderingContext2D | null = null;
  private looked = false; // the last picture on the screen had one of these ways
  private side: CanvasRenderingContext2D | null = null;
  private pair: CanvasRenderingContext2D | null = null;
  private volume = 1;
  private last = 0;
  private waited = 0;
  private frame = 0;

  constructor() {
    onMasks(() => this.redraw()); // a mask of the best way of finding people is ready
    // A hidden window gets no frames, so the sound would run on alone.
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
  }

  setCanvas(canvas: HTMLCanvasElement | null) {
    this.ctx = canvas?.getContext('2d', { willReadFrequently: false }) ?? null;
    this.request();
  }

  /** Draws at once, so the picture and its frame on the screen always change together. */
  setShape(shape: [number, number] | null) {
    if (shape && this.shape?.[0] === shape[0] && this.shape[1] === shape[1]) return;
    this.shape = shape;
    if (shape && this.ctx && this.project) this.draw(this.project);
  }

  setProject(project: Project, media: Media[]) {
    if (project.id !== this.project?.id) this.clearReady();
    this.project = project;
    this.checkReady();
    if (!this.playing) this.pace.reset();
    this.media = new Map(media.map((m) => [m.id, m]));
    if (needsPeople(project)) loadPeople().then(() => this.request(), () => {}); // until then the picture shows without it
    for (const [id, bus] of this.buses) if (!project.tracks.some((t) => t.id === id)) { bus.side.disconnect(); bus.meter.disconnect(); this.buses.delete(id); }
    const ids = new Set(project.items.map((i) => i.id));
    for (const id of [...this.nodes.keys()]) if (!ids.has(id)) this.drop(id);
    const total = totalLength(project);
    if (this.time > total) this.seek(total);
    this.request();
  }

  /** `chroma`: a green screen is shown again too. */
  setBare(id: string | null, chroma = false, effects = false) {
    if (id === this.bare && chroma === this.bareChroma && effects === this.bareEffects) return;
    this.bareEffects = effects;
    this.bare = id;
    this.bareChroma = chroma;
    this.request();
  }

  hearPlain(id: string | null) { this.unchanged = id; this.request(); }

  /** Shows what the green screen of this clip leaves, white on black. Only in the preview. */
  private keyed: string | null = null;
  showKey(id: string | null) { if (id === this.keyed) return; this.keyed = id; this.request(); }

  look(looking: Looking) {
    this.looking = looking;
    this.request();
  }

  /** Draws again, because something changed that is not in the project. */
  redraw() { this.request(); }

  /** The shown picture as a small file. */
  picture(width: number): string | null {
    const from = this.shown;
    if (!from?.width) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(width, from.width);
    canvas.height = Math.max(1, Math.round((canvas.width * from.height) / from.width));
    canvas.getContext('2d')!.drawImage(from, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.86);
  }
  /** The canvas with the real colors, as it was drawn last. */
  private get shown() { return (this.looked ? this.clean : this.ctx)?.canvas; }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  seek(time: number) {
    this.time = Math.max(0, time);
    this.request();
    this.onChange?.();
  }

  play() {
    const total = this.project ? totalLength(this.project) : 0;
    if (!total || this.playing) return;
    this.rate = 1;
    if (this.time >= total - 0.05) this.time = 0;
    this.openAudio();
    this.meter.restart();
    this.playing = true;
    this.last = performance.now();
    this.waited = 0;
    this.pace.start();
    this.request();
    this.onChange?.();
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.request();
    this.onChange?.();
  }

  /** Plays in this direction. Each call more makes it faster, up to four times. The other direction starts at normal speed. */
  shuttle(way: 1 | -1) {
    if (this.playing && Math.sign(this.rate) === way) this.rate = way * Math.min(4, Math.abs(this.rate) * 2);
    else {
      const end = this.project && way < 0 && this.time <= 0.05;
      if (end) return;
      if (!this.playing) {
        // Backwards from the end has to stay at the end.
        const from = this.time;
        this.play();
        if (way < 0) this.time = from;
      }
      this.rate = way;
    }
    this.onChange?.();
  }

  toggle() { if (this.playing) this.pause(); else this.play(); }

  /** The color of the scene at this place, 0 to 1 in both directions. */
  /** `around`: the middle of the pixels this far to each side, because one pixel of a video has noise. */
  colorAt(x: number, y: number, around = 0): [number, number, number] | null {
    const from = this.shown?.getContext('2d');
    if (!from) return null;
    const { width, height } = from.canvas;
    const [px, py] = [Math.floor(x * (width - 1)), Math.floor(y * (height - 1))];
    const [l, t] = [Math.max(0, px - around), Math.max(0, py - around)];
    const { data } = from.getImageData(l, t, Math.min(width, px + around + 1) - l, Math.min(height, py + around + 1) - t);
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i++) if (i % 4 < 3) sum[i % 4] += data[i];
    const [r, g, b] = sum.map((s) => (s * 4) / data.length);
    return [r, g, b];
  }

  private openAudio() {
    if (!this.audio) {
      this.audio = new AudioContext();
      this.master = this.audio.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.audio.destination);
      this.mix = new AnalyserNode(this.audio, { fftSize: 2048 });
      this.mix.connect(this.master);
      this.meter.listen(this.audio, this.mix);
      for (const node of this.nodes.values()) this.connect(node);
      for (const r of this.ready) this.hear(r);
    }
    void this.audio.resume();
  }

  private connect(node: Node) {
    if (!this.audio || node.chain) return;
    node.chain = new Chain(this.audio, this.bus(node.track).side);
    this.audio.createMediaElementSource(node.el).connect(node.chain.input);
  }

  private bus(track: string): Bus {
    let bus = this.buses.get(track);
    if (!bus) {
      bus = { side: panner(this.audio!), meter: new AnalyserNode(this.audio!, { fftSize: 2048 }) };
      bus.side.connect(bus.meter).connect(this.mix!);
      this.buses.set(track, bus);
    }
    return bus;
  }

  /** The loudest point just now, 0 to 1 and above. Without a layer: of everything. */
  peak(track?: string): number {
    const meter = track ? this.buses.get(track)?.meter : this.mix;
    if (!meter || !this.playing) return 0;
    const wave = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(wave);
    return wave.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  }

  private small: CanvasRenderingContext2D | null = null;
  /** The shown picture, small, to measure its colors. */
  sample(w: number, h: number): Uint8ClampedArray | null {
    const from = this.shown;
    if (!from) return null;
    this.small ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const { canvas } = this.small;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    this.small.drawImage(from, 0, 0, w, h);
    return this.small.getImageData(0, 0, w, h).data;
  }

  /* ---------- Ready-made parts ---------- */

  /** From now on this file is played for this part, for as long as the project looks and sounds the same there. */
  addReady(from: number, to: number, project: Project, short: number, file: Blob) {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    el.playsInline = true;
    el.preload = 'auto';
    el.src = url;
    const ready: Ready = { from, to, project, short, url, el, heard: false, on: false, fits: false };
    for (const old of this.ready.filter((r) => r.short === short && r.from < to && r.to > from)) this.dropReady(old);
    this.ready.push(ready);
    if (this.ready.length > MOST_READY) this.dropReady(this.ready[0]);
    this.checkReady();
    if (this.audio) this.hear(ready);
    this.request();
  }

  /** The quality of the preview. Only parts that were made in it are played, so a new choice is always seen. */
  setQuality(short: number) { this.short = short; this.checkReady(); this.request(); }
  private checkReady() {
    for (const r of this.ready) r.fits = r.short === this.short && !!this.project && sameLook(r.project, this.project, r.from, r.to);
  }

  /** The ready-made parts that can be played now. */
  readyParts() { return this.ready.filter((r) => r.fits).map(({ from, to }) => ({ from, to })); }
  clearReady() { for (const r of [...this.ready]) this.dropReady(r); }

  private dropReady(r: Ready) {
    this.ready = this.ready.filter((x) => x !== r);
    r.el.pause();
    r.el.removeAttribute('src');
    r.el.load();
    URL.revokeObjectURL(r.url);
  }

  private hear(r: Ready) {
    if (r.heard || !this.audio) return;
    r.heard = true;
    this.audio.createMediaElementSource(r.el).connect(this.mix!);
  }

  /** The ready-made part that plays now. It takes over when its picture is there; until then the clips play as always. */
  private readyNow(): Ready | null {
    let found: Ready | null = null;
    // To judge colors the real picture has to be drawn.
    const plain = this.playing && this.rate > 0 && !this.bare && !this.looking.falseColors && !this.looking.split && !this.looking.chosen && !this.keyed && !this.unchanged;
    for (const r of this.ready) {
      const { el } = r;
      const want = this.time - r.from;
      if (!plain || !r.fits || want < 0 || this.time >= r.to || el.error) {
        r.on = false;
        if (!el.paused) el.pause();
        if (want < 0 && r.fits && el.currentTime > 0.05 && !el.seeking) el.currentTime = 0;
        continue;
      }
      const off = el.currentTime - want;
      if (!r.on) {
        if (el.readyState < 3 || el.seeking) continue;
        // It waits a little ahead of the clock, until the clock is there.
        if (off < -0.1 || off > 1) { el.currentTime = Math.min(want + 0.3, r.to - r.from); continue; }
        if (off > 0.05) continue;
        r.on = true;
      }
      const far = Math.abs(off) > 0.3 * Math.max(1, this.rate);
      if (far && !el.seeking) el.currentTime = want;
      const rate = this.rate * (far || Math.abs(off) < 0.04 ? 1 : off > 0 ? 0.95 : 1.05);
      if (Math.abs(el.playbackRate - rate) > 0.001) el.playbackRate = rate;
      el.muted = !r.heard;
      if (el.paused && !el.ended) el.play().catch(() => {});
      found = r;
    }
    return found;
  }

  private node(item: Item): Node | null {
    const media = item.media ? this.media.get(item.media) : undefined;
    if (!media?.url) return null;
    // A large video plays from its small copy when there is one.
    const url = media.proxyUrl ?? media.url;
    const known = this.nodes.get(item.id);
    if (known?.url === url) return known;
    if (known) this.drop(item.id);
    const el = document.createElement('video');
    el.playsInline = true;
    el.preload = 'auto';
    const node: Node = { el, url, chain: null, wanted: -1, failed: false, track: item.track };
    el.addEventListener('loadeddata', () => this.request());
    el.addEventListener('seeked', () => {
      this.request();
      // On Android the picture comes a moment after this event.
      el.requestVideoFrameCallback?.(() => this.request());
    });
    el.addEventListener('error', () => { node.failed = true; this.request(); });
    el.src = url;
    this.connect(node);
    this.nodes.set(item.id, node);
    return node;
  }

  private drop(id: string) {
    const node = this.nodes.get(id);
    if (!node) return;
    this.nodes.delete(id);
    node.el.pause();
    node.chain?.close();
    node.el.removeAttribute('src');
    node.el.load();
  }

  private image(item: Item): HTMLImageElement | null {
    const url = item.media && this.media.get(item.media)?.url;
    if (!url) return null;
    let img = this.images.get(url);
    if (!img) {
      img = new Image();
      img.onload = () => this.request();
      img.src = url;
      this.images.set(url, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  /** Asks for one drawn frame. While playing, frames follow by themselves. */
  private request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      this.tick(now);
    });
  }

  private tick(now: number) {
    const p = this.project;
    if (!p) return;
    if (this.playing) {
      const passed = (now - this.last) / 1000;
      this.pace.frame(now - this.last, this.autoQuality);
      this.last = now;
      // Backwards every picture is a jump. Waiting for each one would make it much slower than asked.
      if (this.rate < 0 || this.isReady(p) || this.waited > WAIT_MOST) {
        this.waited = 0;
        this.time += Math.max(0, passed) * this.rate;
      } else {
        this.waited += passed * 1000;
      }
      const total = totalLength(p);
      if (this.time <= 0 && this.rate < 0) { this.time = 0; this.playing = false; }
      if (this.time >= total && this.rate > 0) {
        if (this.loop && total) this.time = 0;
        else { this.time = total; this.playing = false; }
      }
      this.onChange?.();
    }
    const ready = this.sync(p);
    // While paused, the old picture stays until the new one is there, instead of a black flash.
    if (this.ctx && (ready || this.playing)) this.draw(p);
    if (this.playing) this.request();
  }

  /** The end of the project shows its last picture, not an empty scene. */
  private shownTime(p: Project) {
    const total = totalLength(p);
    return (!this.playing || this.rate < 0) && total && this.time >= total ? total - 0.001 : this.time;
  }

  private draw(p: Project) {
    const ctx = this.ctx!;
    const full = this.shape ?? sceneSize(p.ratio);
    const less = this.playing && this.autoQuality ? this.pace.scale : 1;
    const size: [number, number] = less === 1 ? full : [Math.round((full[0] * less) / 2) * 2, Math.round((full[1] * less) / 2) * 2];
    const made = this.ready.find((r) => r.on);
    if (made && made.el.readyState >= 2) {
      if (ctx.canvas.width !== full[0] || ctx.canvas.height !== full[1]) [ctx.canvas.width, ctx.canvas.height] = full;
      ctx.reset();
      ctx.drawImage(made.el, 0, 0, ...full);
      this.looked = false;
      this.drawn++;
      return;
    }
    const { falseColors, split, chosen, matte, part } = this.looking;
    const looked = chosen ? p.items.find((i) => i.id === chosen) : undefined;
    const only = !!looked && lookInto(looked, part ?? null).grade?.only;
    this.paint(ctx, p, size);
    const { keyed } = this;
    this.looked = !!(falseColors || split || only || keyed);
    if (this.looked) {
      this.clean ??= document.createElement('canvas').getContext('2d')!;
      const { canvas } = this.clean;
      if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
      this.clean.drawImage(ctx.canvas, 0, 0);
      if (only) this.paint(ctx, { ...p, items: p.items.map((i) => (i.id !== chosen ? i : part ? { ...lookOut(onlyChosen(lookInto(i, part))), lens: { id: part, own: {}, parts: [] } } : { ...onlyChosen(i), parts: undefined })) }, size, chosen, { small: true, blurs: this.playing ? BLURS : undefined, matte });
      if (keyed) this.paint(ctx, p, size, undefined, { small: true, blurs: this.playing ? BLURS : undefined, key: keyed });
      const colors = falseColors && inFalseColors(ctx.canvas);
      if (colors) ctx.drawImage(colors, 0, 0, ...size);
    }
    if (split && !(split.beside && this.bare)) this.drawSplit(ctx, p, split, size, falseColors);
    this.drawn++;
  }

  private drawSplit(ctx: CanvasRenderingContext2D, p: Project, { at, picture, beside, effects }: NonNullable<Looking['split']>, [w, h]: [number, number], falseColors?: boolean) {
    this.side ??= document.createElement('canvas').getContext('2d')!;
    const { side } = this;
    if (picture) {
      // The whole other picture, in the same place, also when it has another shape.
      [side.canvas.width, side.canvas.height] = [w, h];
      const s = Math.min(w / picture.naturalWidth, h / picture.naturalHeight);
      const [pw, ph] = [picture.naturalWidth * s, picture.naturalHeight * s];
      side.fillRect(0, 0, w, h);
      side.drawImage(picture, (w - pw) / 2, (h - ph) / 2, pw, ph);
    } else this.paint(side, { ...p, items: p.items.map(effects ? uneffected : ungraded) }, [w, h]);
    if (beside) {
      const now = (this.pair ??= document.createElement('canvas').getContext('2d')!);
      [now.canvas.width, now.canvas.height] = [w, h];
      now.drawImage(ctx.canvas, 0, 0);
      ctx.reset();
      ctx.fillRect(0, 0, w, h);
      const old = (falseColors && inFalseColors(side.canvas)) || side.canvas;
      for (const [i, one] of [old, now.canvas].entries()) ctx.drawImage(one, i * (w / 2) + 1, h / 4, w / 2 - 2, h / 2);
      return;
    }
    const x = Math.round(at * w);
    if (x < 1) return;
    ctx.drawImage((falseColors && inFalseColors(side.canvas)) || side.canvas, 0, 0, x, h, 0, 0, x, h);
  }

  /** The picture at this moment as a file, larger than the preview. */
  async still(short: number): Promise<Blob | null> {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!this.project || !ctx) return null;
    this.paint(ctx, this.project, sceneSize(this.project.ratio, short), undefined, {});
    return new Promise((done) => ctx.canvas.toBlob(done, 'image/png'));
  }

  private paint(ctx: CanvasRenderingContext2D, p: Project, [w, h]: [number, number], show?: string, fast: Fast = { small: true, blurs: this.playing ? BLURS : undefined }) {
    if (this.bare) {
      const id = this.bare;
      p = { ...p, items: p.items.map((i) => (i.id !== id ? i : this.bareEffects ? uneffected(i) : { ...ungraded(i), chroma: this.bareChroma ? undefined : i.chroma })) };
    }
    if (ctx.canvas.width !== w || ctx.canvas.height !== h) { ctx.canvas.width = w; ctx.canvas.height = h; }
    drawScene(ctx, p, this.shownTime(p), this.mediaOf, (item) => {
      if (item.type === 'image') return this.image(item);
      const node = this.nodes.get(item.id);
      return node && !node.failed && node.el.readyState >= 2 ? node.el : null;
    }, show, fast);
  }

  private mediaOf = (id?: string) => (id ? this.media.get(id) : undefined);

  private isReady(p: Project) {
    const made = this.ready.find((r) => r.on);
    if (made) return made.el.readyState >= 2;
    return itemsAt(p, this.time).every(({ item }) => {
      const node = item.type === 'video' ? this.nodes.get(item.id) : null;
      return !node || node.failed || node.el.readyState >= 2;
    });
  }

  /** Puts every element at the right place in its file. Gives true when all shown videos have their picture. */
  private sync(p: Project): boolean {
    for (const t of p.tracks) { const side = this.buses.get(t.id)?.side; if (side && side.pan.value !== (t.pan ?? 0)) side.pan.value = t.pan ?? 0; }
    const made = this.readyNow();
    // While a ready-made part plays, the clips wait at its end.
    const time = made ? Math.min(made.to, totalLength(p) - 0.001) : this.shownTime(p);
    const forward = this.playing && !made && this.rate > 0;
    const { ends, total } = spansOf(p.items);
    const held = new Set(itemsAt(p, time).map((d) => d.item.id));
    let ready = true;
    for (const [n, item] of p.items.entries()) {
      if (item.type !== 'video' && item.type !== 'audio') continue;
      const end = ends[n];
      const active = time >= item.at && time < end;
      const again = this.loop && forward && !active && time > total - AHEAD && item.at < 0.05; // soon it starts again
      const near = again || (time >= item.at - AHEAD && time < end + 0.5 + tailOf(item));
      if (!active && !near && !held.has(item.id)) {
        this.drop(item.id);
        continue;
      }
      const node = this.node(item);
      if (!node || node.failed) continue;
      const { el } = node;
      const last = Math.min(item.end, Number.isFinite(el.duration) ? el.duration : item.source) - 0.02;
      const want = Math.max(0, Math.min(last, sourceAt(item, time - item.at)));
      // A clip that starts soon runs already, unseen and unheard, when its file has something before its start.
      const early = sourceAt(item, -ROLL);
      const before = forward && time < item.at && early >= 0;
      const rolling = before && time >= item.at - ROLL;
      const target = before ? early : time < item.at || again ? item.start : want;

      if (node.chain) {
        if (node.track !== item.track) { node.track = item.track; node.chain.to(this.bus(item.track).side); }
        const own = item.id === this.unchanged ? plainSound(item) : item;
        node.chain.set(own, time);
        node.chain.turn(time < item.at ? 0 : loudness(p, own, time, this.mediaOf), !!(own.auto?.volume || own.auto?.duck || own.duckBy));
      }
      el.muted = !node.chain;

      // A media element cannot run backwards, so there it jumps from picture to picture without sound.
      if (forward && (active || rolling)) {
        node.wanted = -1;
        const off = el.currentTime - want;
        const speed = speedAt(item, time - item.at);
        const far = Math.abs(off) > 0.3 * Math.max(1, speed * this.rate);
        if (far && !el.seeking) el.currentTime = want;
        // A small difference is made up by playing a little faster or slower.
        const rate = speed * this.rate * (far || Math.abs(off) < 0.04 ? 1 : off > 0 ? 0.95 : 1.05);
        if (Math.abs(el.playbackRate - rate) > 0.001) el.playbackRate = rate;
        if (el.paused && want < last) el.play().catch(() => {});
        continue;
      }
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - target) > 0.015 && node.wanted !== target && !el.seeking && el.readyState >= 1) {
        el.currentTime = target;
        node.wanted = target;
      } else if (el.readyState === 0) {
        node.wanted = -1;
      }
      if (item.type === 'video' && held.has(item.id) && (el.seeking || el.readyState < 2)) ready = false;
    }
    return ready;
  }
}
