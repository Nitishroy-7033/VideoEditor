// Plays a project: one clock, one media element for each clip that is near the playhead, sound mixed with Web Audio.
import { tailOf } from '../model/audio';
import type { Media } from '../model/media';
import { endOf, type Item, type Project, sceneSize, sourceAt, speedAt, totalLength } from '../model/project';
import { onlyChosen, ungraded } from '../model/grade';
import { inFalseColors } from './chroma';
import { drawScene, itemsAt } from './draw';
import { MixMeter } from './meter';
import { loadPeople, needsPeople } from './vision';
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

/** Ways to look at the colors. They are only in the preview, never in an export or a saved picture. */
export interface Looking {
  /** How bright each part is, in strong colors. */
  falseColors?: boolean;
  /** Left of this place (0 to 1) is the picture without color changes, or this other picture. */
  split?: { at: number; picture?: HTMLImageElement };
  /** Of this clip only the colors chosen in "One color only". */
  chosen?: string;
}

const AHEAD = 2; // seconds before its start that a clip is made ready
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
  private bareChroma = false;
  private looking: Looking = {};
  /** The picture without the ways to look at it, for the scopes and the color picker. */
  private clean: CanvasRenderingContext2D | null = null;
  private looked = false; // the last picture on the screen had one of these ways
  private side: CanvasRenderingContext2D | null = null;
  private volume = 1;
  private last = 0;
  private waited = 0;
  private frame = 0;

  constructor() {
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
    this.project = project;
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
  setBare(id: string | null, chroma = false) {
    if (id === this.bare && chroma === this.bareChroma) return;
    this.bare = id;
    this.bareChroma = chroma;
    this.request();
  }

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
  colorAt(x: number, y: number): [number, number, number] | null {
    const from = this.shown?.getContext('2d');
    if (!from) return null;
    const { width, height } = from.canvas;
    const [r, g, b] = from.getImageData(Math.floor(x * (width - 1)), Math.floor(y * (height - 1)), 1, 1).data;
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
    el.addEventListener('seeked', () => this.request());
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
    const size = this.shape ?? sceneSize(p.ratio);
    const { falseColors, split, chosen } = this.looking;
    const only = chosen && p.items.find((i) => i.id === chosen)?.grade?.only;
    this.paint(ctx, p, size);
    this.looked = !!(falseColors || split || only);
    if (this.looked) {
      this.clean ??= document.createElement('canvas').getContext('2d')!;
      const { canvas } = this.clean;
      if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
      this.clean.drawImage(ctx.canvas, 0, 0);
      if (only) this.paint(ctx, { ...p, items: p.items.map((i) => (i.id === chosen ? onlyChosen(i) : i)) }, size, chosen);
      const colors = falseColors && inFalseColors(ctx.canvas);
      if (colors) ctx.drawImage(colors, 0, 0, ...size);
    }
    if (split) this.drawSplit(ctx, p, split, size, falseColors);
    this.drawn++;
  }

  private drawSplit(ctx: CanvasRenderingContext2D, p: Project, { at, picture }: NonNullable<Looking['split']>, [w, h]: [number, number], falseColors?: boolean) {
    this.side ??= document.createElement('canvas').getContext('2d')!;
    const { side } = this;
    if (picture) {
      // The whole other picture, in the same place, also when it has another shape.
      [side.canvas.width, side.canvas.height] = [w, h];
      const s = Math.min(w / picture.naturalWidth, h / picture.naturalHeight);
      const [pw, ph] = [picture.naturalWidth * s, picture.naturalHeight * s];
      side.fillRect(0, 0, w, h);
      side.drawImage(picture, (w - pw) / 2, (h - ph) / 2, pw, ph);
    } else this.paint(side, { ...p, items: p.items.map(ungraded) }, [w, h]);
    const x = Math.round(at * w);
    if (x < 1) return;
    ctx.drawImage((falseColors && inFalseColors(side.canvas)) || side.canvas, 0, 0, x, h, 0, 0, x, h);
  }

  /** The picture at this moment as a file, larger than the preview. */
  async still(short: number): Promise<Blob | null> {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!this.project || !ctx) return null;
    this.paint(ctx, this.project, sceneSize(this.project.ratio, short));
    return new Promise((done) => ctx.canvas.toBlob(done, 'image/png'));
  }

  private paint(ctx: CanvasRenderingContext2D, p: Project, [w, h]: [number, number], show?: string) {
    if (this.bare) {
      const id = this.bare;
      p = { ...p, items: p.items.map((i) => (i.id === id ? { ...ungraded(i), chroma: this.bareChroma ? undefined : i.chroma } : i)) };
    }
    if (ctx.canvas.width !== w || ctx.canvas.height !== h) { ctx.canvas.width = w; ctx.canvas.height = h; }
    drawScene(ctx, p, this.shownTime(p), this.mediaOf, (item) => {
      if (item.type === 'image') return this.image(item);
      const node = this.nodes.get(item.id);
      return node && !node.failed && node.el.readyState >= 2 ? node.el : null;
    }, show);
  }

  private mediaOf = (id?: string) => (id ? this.media.get(id) : undefined);

  private isReady(p: Project) {
    return itemsAt(p, this.time).every(({ item }) => {
      const node = item.type === 'video' ? this.nodes.get(item.id) : null;
      return !node || node.failed || node.el.readyState >= 2;
    });
  }

  /** Puts every element at the right place in its file. Gives true when all shown videos have their picture. */
  private sync(p: Project): boolean {
    for (const t of p.tracks) { const side = this.buses.get(t.id)?.side; if (side && side.pan.value !== (t.pan ?? 0)) side.pan.value = t.pan ?? 0; }
    const time = this.shownTime(p);
    const held = new Set(itemsAt(p, time).map((d) => d.item.id));
    let ready = true;
    for (const item of p.items) {
      if (item.type !== 'video' && item.type !== 'audio') continue;
      const end = endOf(item);
      const active = time >= item.at && time < end;
      const near = time >= item.at - AHEAD && time < end + 0.5 + tailOf(item);
      if (!active && !near && !held.has(item.id)) {
        this.drop(item.id);
        continue;
      }
      const node = this.node(item);
      if (!node || node.failed) continue;
      const { el } = node;
      const last = Math.min(item.end, Number.isFinite(el.duration) ? el.duration : item.source) - 0.02;
      const want = Math.max(0, Math.min(last, sourceAt(item, time - item.at)));
      const target = time < item.at ? item.start : want;

      if (node.chain) {
        if (node.track !== item.track) { node.track = item.track; node.chain.to(this.bus(item.track).side); }
        node.chain.set(item, time);
        node.chain.turn(loudness(p, item, time, this.mediaOf), !!(item.auto?.volume || item.auto?.duck));
      }
      el.muted = !node.chain;

      // A media element cannot run backwards, so there it jumps from picture to picture without sound.
      if (this.playing && active && this.rate > 0) {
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
