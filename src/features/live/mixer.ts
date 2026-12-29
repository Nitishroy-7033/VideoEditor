// Gives the sources of the page to the worker that draws them, and mixes their sound.
import { TEXT } from '../../data/catalog';
import type { FromMixer, ToMixer } from './mixer.worker';
import type { Layer, OverOf, Scene } from './scene';

/** In Chromium, but not yet in the types of TypeScript. */
declare class MediaStreamTrackProcessor<T> { constructor(init: { track: MediaStreamTrack; maxBufferSize?: number }); readable: ReadableStream<T> }

const RATE = 48000;
export const SOUND_BITS = 160e3;
const LARGEST = 1920; // pixels of a picture from a file
const open = () => new Worker(new URL('./mixer.worker.ts', import.meta.url), { type: 'module' });

/** Pictures of 1080p that this computer encodes in a second. */
export function measureSpeed(): Promise<number | null> {
  const worker = open();
  return new Promise<number | null>((done) => {
    const late = setTimeout(() => done(null), 15000);
    worker.onerror = () => done(null);
    worker.onmessage = ({ data }: MessageEvent<FromMixer>) => { if (data.is === 'probed') { clearTimeout(late); done(data.fps || null); } };
    worker.postMessage({ do: 'probe' } satisfies ToMixer);
  }).finally(() => worker.terminate());
}

async function stillOf(url: string): Promise<ImageBitmap> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const s = Math.min(1, LARGEST / Math.max(img.naturalWidth, img.naturalHeight)) || 1;
  const c = new OffscreenCanvas(Math.max(1, Math.round(img.naturalWidth * s)), Math.max(1, Math.round(img.naturalHeight * s)));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.transferToImageBitmap();
}
/** The text as large as it is seen, because a picture of it that is made larger is not sharp. */
function wordsOf(text: string, px: number): ImageBitmap {
  const lines = text.split('\n');
  const c = new OffscreenCanvas(1, 1);
  const font = `${TEXT.weight} ${px}px "${TEXT.font}"`;
  let ctx = c.getContext('2d')!;
  ctx.font = font;
  const high = px * TEXT.height;
  [c.width, c.height] = [Math.min(7680, Math.max(1, ...lines.map((l) => Math.ceil(ctx.measureText(l).width)))), Math.min(4320, Math.max(1, Math.ceil(high * lines.length)))];
  ctx = c.getContext('2d')!;
  Object.assign(ctx, { font, fillStyle: TEXT.color, textAlign: 'center', textBaseline: 'middle' });
  lines.forEach((l, i) => ctx.fillText(l, c.width / 2, high * (i + 0.5)));
  return c.transferToImageBitmap();
}

export interface Mix { update(scene: Scene): void; mute(on: boolean): void; bits(bits: number): void; stop(): Promise<void> }

export function startMix({ width, height, fps, bits, scene: first, muted, hear }: { width: number; height: number; fps: number; bits: number; scene: Scene; muted: boolean; hear(m: FromMixer): void }): Mix {
  const worker = open();
  const tell = (m: ToMixer, move: unknown[] = []) => worker.postMessage(m, move as Transferable[]);
  const ears = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
  void ears.resume();
  // Several loud sources together would crackle, so the loudest moments are held down.
  const guard = new DynamicsCompressorNode(ears, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
  const trim = new GainNode(ears, { gain: 0.82 }); // takes back what the guard makes louder by itself
  const all = ears.createMediaStreamDestination();
  guard.connect(trim).connect(all);
  // Something always plays, so the sound never stands still.
  const quiet = new ConstantSourceNode(ears, { offset: 0 });
  quiet.connect(guard);
  quiet.start();

  let scene = first;
  let mute = muted;
  let over = false;
  let stopped!: () => void;
  const ended = new Promise<void>((done) => { stopped = done; });
  const begun = performance.now();
  const feeds = new Map<string, { stream: MediaStream; track: MediaStreamTrack }>();
  const sounds = new Map<string, { stream: MediaStream; node: MediaStreamAudioSourceNode; gain: GainNode }>();
  const files = new Map<string, { key: string; film?: { el: HTMLVideoElement; gain: GainNode; track?: MediaStreamTrack } }>();

  const feed = (id: string, stream: MediaStream) => {
    const track = stream.getVideoTracks()[0]?.clone();
    if (!track) return;
    feeds.get(id)?.track.stop();
    feeds.set(id, { stream, track });
    const pictures = new MediaStreamTrackProcessor<VideoFrame>({ track, maxBufferSize: 2 }).readable;
    tell({ do: 'feed', id, pictures }, [pictures]);
  };
  const still = (id: string, picture: Promise<ImageBitmap> | ImageBitmap) => void Promise.resolve(picture).then((p) => { if (over) p.close(); else tell({ do: 'still', id, picture: p }, [p]); }, () => {});
  const film = (o: OverOf) => {
    const el = Object.assign(document.createElement('video'), { src: o.urls![0], playsInline: true });
    const gain = new GainNode(ears);
    // Its sound goes into the stream, not to the speakers.
    ears.createMediaElementSource(el).connect(gain).connect(guard);
    const own: { el: HTMLVideoElement; gain: GainNode; track?: MediaStreamTrack } = { el, gain };
    if (o.kind === 'media') el.addEventListener('playing', () => {
      const stream = (el as HTMLVideoElement & { captureStream(): MediaStream }).captureStream();
      const track = stream.getVideoTracks()[0];
      if (!track || over || files.get(o.id)?.film !== own) return;
      own.track = track;
      feed(o.id, stream);
    }, { once: true });
    return own;
  };
  const forget = (id: string) => {
    const f = files.get(id);
    files.delete(id);
    if (f?.film) { f.film.el.pause(); f.film.el.removeAttribute('src'); f.film.track?.stop(); f.film.gain.disconnect(); }
    feeds.get(id)?.track.stop();
    feeds.delete(id);
    tell({ do: 'drop', id });
  };
  const slide = (o: OverOf) => Math.floor((performance.now() - begun) / 1000 / (o.seconds ?? 5)) % o.urls!.length;

  let told = '';
  let movedAt = first.moved ?? 0;
  const lay = () => {
    const layers: Layer[] = [
      ...scene.pictures.filter((p) => p.seen).map((p): Layer => ({ from: p.id, place: p.place, crop: p.crop, fit: 'fill' })),
      ...scene.overs.filter((o) => o.seen && o.kind !== 'sound').map((o): Layer => (o.kind === 'text' ? { from: o.id, place: o.place, fit: 'own' } : { from: o.kind === 'slides' ? `${o.id}/${slide(o)}` : o.id, place: o.place, fit: 'whole', shape: o.shape })),
    ];
    const next = JSON.stringify([scene.color, layers]);
    const moving = (scene.moved ?? 0) !== movedAt;
    if (next === told && !moving) return;
    told = next;
    movedAt = scene.moved ?? 0;
    tell({ do: 'scene', color: scene.color, layers, ...(moving && scene.move && { move: scene.move }) });
  };

  const update = (next: Scene) => {
    if (over) return;
    scene = next;
    for (const p of scene.pictures) if (feeds.get(p.id)?.stream !== p.stream) feed(p.id, p.stream);
    for (const s of scene.sounds) {
      let own = sounds.get(s.id);
      if (own?.stream !== s.stream && s.stream.getAudioTracks().length) {
        own?.node.disconnect();
        own?.gain.disconnect();
        const node = ears.createMediaStreamSource(new MediaStream(s.stream.getAudioTracks()));
        const gain = new GainNode(ears, { gain: 0 });
        node.connect(gain).connect(guard);
        sounds.set(s.id, own = { stream: s.stream, node, gain });
      }
      // A very short fade, because a hard cut makes a click.
      own?.gain.gain.setTargetAtTime(s.on && !(s.mic && mute) ? 1 : 0, ears.currentTime, 0.01);
    }
    for (const [id, s] of sounds) if (!scene.sounds.some((x) => x.id === id)) { s.node.disconnect(); s.gain.disconnect(); sounds.delete(id); }
    for (const o of scene.overs) {
      const px = o.kind === 'text' ? (TEXT.size / 1080) * Math.min(width, height) * o.place.scale : 0;
      const key = JSON.stringify([o.kind, o.text, px, o.urls]);
      let own = files.get(o.id);
      if (own?.key !== key) {
        if (own && o.kind !== 'text') forget(o.id); // a text is only replaced, so it does not blink
        files.set(o.id, own = { key });
        if (o.kind === 'text') still(o.id, wordsOf(o.text || ' ', px));
        else if (o.kind === 'image') still(o.id, stillOf(o.urls![0]));
        else if (o.kind === 'slides') o.urls!.forEach((url, i) => still(`${o.id}/${i}`, stillOf(url)));
        else own.film = film(o);
      }
      if (own.film) { const { el } = own.film; if (o.seen && el.paused && !el.ended) void el.play().catch(() => {}); else if (!o.seen && !el.paused) el.pause(); }
    }
    for (const id of files.keys()) if (!scene.overs.some((o) => o.id === id)) forget(id);
    for (const id of feeds.keys()) if (!files.has(id) && !scene.pictures.some((p) => p.id === id)) forget(id);
    lay();
  };

  worker.onerror = () => hear({ is: 'failed', why: 'This computer cannot mix the picture' });
  worker.onmessage = ({ data }: MessageEvent<FromMixer>) => { if (data.is === 'stopped') stopped(); else hear(data); };
  update(first);
  const sound = new MediaStreamTrackProcessor<AudioData>({ track: all.stream.getAudioTracks()[0], maxBufferSize: 100 }).readable;
  tell({ do: 'start', width, height, fps, bits, sound, soundBits: SOUND_BITS }, [sound]);
  const slides = setInterval(lay, 250);
  let ending: Promise<void> | undefined;
  return {
    update,
    mute(on) { mute = on; update(scene); },
    bits(b) { tell({ do: 'bits', bits: b }); },
    stop: () => (ending ??= (async () => {
      tell({ do: 'stop' });
      await Promise.race([ended, new Promise((done) => setTimeout(done, 5000))]);
      over = true;
      clearInterval(slides);
      for (const id of [...files.keys(), ...feeds.keys()]) forget(id);
      worker.terminate();
      await ears.close().catch(() => {});
    })()),
  };
}
