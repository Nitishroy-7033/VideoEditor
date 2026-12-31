// Gives the sources of the page to the worker that draws them, and mixes their sound.
import { TEXT } from '../../data/catalog';
import { loadPeople, personMask } from '../../engine/vision';
import { plugged, trouble, type Things } from '../../model/plugins';
import { newVoice, type Voice } from '../filters';
import type { FromMixer, How, ToMixer } from './mixer.worker';
import type { Layer, OutputOf, OverOf, Scene, ViewOf } from './scene';
import type { TextStyle } from '../../model/project';
import { watchPage } from './webPage';

/** In Chromium, but not yet in the types of TypeScript. */
declare class MediaStreamTrackProcessor<T> { constructor(init: { track: MediaStreamTrack; maxBufferSize?: number }); readable: ReadableStream<T> }

const RATE = 48000;
export const SOUND_BITS = 160e3;
const LARGEST = 1920; // pixels of a picture from a file
const LONGEST_SYNC = 1.1; // seconds that a sound can wait
const TALKING = -42; // dB of a microphone that counts as talking
const DUCKED = 0.3; // how loud other sound is while someone talks
const HOLD = 400; // ms that it stays quieter after the last word
const open = () => new Worker(new URL('./mixer.worker.ts', import.meta.url), { type: 'module' });

const LET_GO = 200; // ms that the last picture of a source may take, before its track stops
const PEOPLE = 66; // ms from one look for people to the next. In between the last one is used
/** What plugins can draw, for the worker: it has lists of its own. */
const drawn = (): ToMixer => {
  const own = new Map<string, Things>();
  for (const key of ['effects', 'moves'] as const) for (const one of plugged[key].values()) {
    const things = own.get(one.plugin) ?? {};
    own.set(one.plugin, { ...things, [key]: [...(things[key] ?? []), one] });
  }
  return { do: 'plugins', plugins: [...own] };
};

/** Pictures of 1080p that this computer draws and encodes in a second. `effects`: with these on the largest layer. */
export function measureSpeed(effects?: Layer['effects']): Promise<number | null> {
  const worker = open();
  return new Promise<number | null>((done) => {
    const late = setTimeout(() => done(null), 15000);
    worker.onerror = () => done(null);
    worker.onmessage = ({ data }: MessageEvent<FromMixer>) => { if (data.is === 'probed') { clearTimeout(late); done(data.fps || null); } };
    worker.postMessage(drawn());
    worker.postMessage({ do: 'probe', effects } satisfies ToMixer);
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
function wordsOf(text: string, px: number, look: Partial<TextStyle> = {}): ImageBitmap {
  const st = { ...TEXT, ...look };
  const lines = text.split('\n');
  const c = new OffscreenCanvas(1, 1);
  const font = `${st.weight} ${px}px "${st.font}"`;
  // Room for the box behind the text and for its outline.
  const pad = st.back ? px * 0.3 : 0;
  const line = st.border ? (st.borderWidth / 72) * px : 0;
  let ctx = c.getContext('2d')!;
  ctx.font = font;
  const high = px * st.height;
  const wide = Math.max(1, ...lines.map((l) => Math.ceil(ctx.measureText(l).width)));
  const edge = pad + line;
  [c.width, c.height] = [Math.min(7680, wide + 2 * edge), Math.min(4320, Math.max(1, Math.ceil(high * lines.length + 2 * edge)))];
  ctx = c.getContext('2d')!;
  if (st.back) { ctx.fillStyle = st.back; ctx.beginPath(); ctx.roundRect(line, line, c.width - 2 * line, c.height - 2 * line, px * 0.18); ctx.fill(); }
  const x = st.align === 'left' ? edge : st.align === 'right' ? c.width - edge : c.width / 2;
  Object.assign(ctx, { font, fillStyle: st.color, textAlign: st.align, textBaseline: 'middle', lineJoin: 'round' });
  lines.forEach((l, i) => {
    const y = edge + high * (i + 0.5);
    if (st.border && line) { ctx.strokeStyle = st.border; ctx.lineWidth = line * 2; ctx.strokeText(l, x, y); }
    ctx.fillText(l, x, y);
  });
  return c.transferToImageBitmap();
}

export interface Mix { update(scene: Scene): void; /** `all`: nothing is heard. `mics`: only the microphones are silent, as in a pause. */ mute(all: boolean, mics: boolean): void; bits(bits: number, out: string): void; stop(): Promise<void> }

/** `outputs`: the pictures that are made. Each one has its own size, layout and megabits. */
export function startMix({ outputs, fps, how, scene: first, muted, quietMics, hear }: { outputs: OutputOf[]; fps: number; how?: How; scene: Scene; /** Nothing is heard. */ muted: boolean; /** The microphones are silent. */ quietMics: boolean; hear(m: FromMixer): void }): Mix {
  const worker = open();
  const tell = (m: ToMixer, move: unknown[] = []) => worker.postMessage(m, move as Transferable[]);
  const ears = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
  void ears.resume();
  // Several loud sources together would crackle, so the loudest moments are held down.
  const guard = new DynamicsCompressorNode(ears, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
  const trim = new GainNode(ears, { gain: 0.82 }); // takes back what the guard makes louder by itself
  const all = ears.createMediaStreamDestination();
  // The last step, so Mute counts for every sound: microphones, the computer, films and music.
  const door = new GainNode(ears, { gain: muted ? 0 : 1 });
  guard.connect(trim).connect(door).connect(all);
  // Everything that is not a microphone goes through here, to get quieter while someone talks.
  const others = new GainNode(ears);
  others.connect(guard);
  const listen = new AnalyserNode(ears, { fftSize: 1024 });
  listen.connect(new GainNode(ears, { gain: 0 })).connect(guard); // pulled along, else it hears nothing
  // Something always plays, so the sound never stands still.
  const quiet = new ConstantSourceNode(ears, { offset: 0 });
  quiet.connect(guard);
  quiet.start();

  let scene = first;
  let micsOff = quietMics;
  let over = false;
  let stopped!: () => void;
  const ended = new Promise<void>((done) => { stopped = done; });
  const begun = performance.now();
  interface Feed { stream: MediaStream; track: MediaStreamTrack; free: Promise<void> }
  const feeds = new Map<string, Feed>();
  /** By the number of a stream of pictures: what to do when the worker reads no more from it. */
  const freed = new Map<number, () => void>();
  let turns = 0;
  const leaving = new Set<Promise<void>>();
  /** Stops the track of a feed that the worker was told to forget. Chromium loses a picture that comes in while a read waits and the track stops,
      without closing it. So the worker takes the one it waits for first. A still screen sends none, so this has a limit. */
  const letGo = ({ track, free }: Feed) => {
    const end = Promise.race([free, new Promise<void>((done) => setTimeout(done, LET_GO))]).then(() => { track.stop(); leaving.delete(end); });
    leaving.add(end);
  };
  const sounds = new Map<string, { stream: MediaStream; node: MediaStreamAudioSourceNode; late: DelayNode; voice: Voice; gain: GainNode }>();
  const files = new Map<string, { key: string; film?: { el: HTMLVideoElement; gain: GainNode; track?: MediaStreamTrack }; page?: () => void }>();

  const feed = (id: string, stream: MediaStream) => {
    const track = stream.getVideoTracks()[0]?.clone();
    if (!track) return;
    const before = feeds.get(id);
    const turn = ++turns;
    feeds.set(id, { stream, track, free: new Promise((done) => freed.set(turn, done)) });
    const pictures = new MediaStreamTrackProcessor<VideoFrame>({ track, maxBufferSize: 2 }).readable;
    tell({ do: 'feed', id, turn, pictures }, [pictures]);
    if (before) letGo(before);
  };
  const still = (id: string, picture: Promise<ImageBitmap> | ImageBitmap) => void Promise.resolve(picture).then((p) => { if (over) p.close(); else tell({ do: 'still', id, picture: p }, [p]); }, () => {});
  const film = (o: OverOf) => {
    const el = Object.assign(document.createElement('video'), { src: o.urls![0], playsInline: true });
    const gain = new GainNode(ears);
    // Its sound goes into the stream, not to the speakers.
    ears.createMediaElementSource(el).connect(gain).connect(others);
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
    f?.page?.();
    const own = feeds.get(id);
    feeds.delete(id);
    tell({ do: 'drop', id });
    if (own) letGo(own);
  };
  const slide = (o: OverOf) => Math.floor((performance.now() - begun) / 1000 / (o.seconds ?? 5)) % o.urls!.length;

  let told = '';
  let movedAt = first.moved ?? 0;
  /** A thing as it is in one output. */
  const inside = <T extends ViewOf & { id: string }>(x: T, out: OutputOf): T => { const v = scene.views?.[out.id]?.[x.id]; return v ? { ...x, crop: undefined, ...v } : x; };
  const seenAny = (x: ViewOf & { id: string }) => outputs.some((o) => inside(x, o).seen);
  /** Each output has its own picture of a text, because a text is drawn as large as it is seen. */
  const wordsId = (id: string, out: OutputOf) => (out === outputs[0] ? id : `${id}@${out.id}`);
  const layersOf = (out: OutputOf): Layer[] => [
    ...scene.pictures.map((p) => inside(p, out)).filter((p) => p.seen).map((p): Layer => ({ from: p.id, place: p.place, crop: p.crop, fit: 'fill', ...(p.tone && { tone: p.tone }), ...(p.effects && { effects: p.effects }) })),
    ...scene.overs.map((o) => inside(o, out)).filter((o) => o.seen && o.kind !== 'sound').map((o): Layer => (o.kind === 'text' ? { from: wordsId(o.id, out), place: o.place, fit: 'own' } : { from: o.kind === 'slides' ? `${o.id}/${slide(o)}` : o.id, place: o.place, fit: 'whole', shape: o.shape })),
  ];
  const lay = () => {
    const layers = Object.fromEntries(outputs.map((o) => [o.id, layersOf(o)]));
    const next = JSON.stringify([scene.color, layers]);
    const moving = (scene.moved ?? 0) !== movedAt;
    if (next === told && !moving) return;
    told = next;
    movedAt = scene.moved ?? 0;
    tell({ do: 'scene', color: scene.color, layers, ...(moving && scene.move && { move: scene.move }) });
  };

  /* ---------- People, for effects that need them ---------- */

  const watched = new Map<string, HTMLVideoElement>();
  const watchPeople = () => {
    const wanted = scene.pictures.filter((p) => seenAny(p) && p.effects?.some((e) => !e.off && plugged.effects.get(e.kind)?.people));
    for (const [id, el] of watched) if (!wanted.some((p) => p.id === id && p.stream === el.srcObject)) { el.srcObject = null; watched.delete(id); }
    for (const p of wanted) if (!watched.has(p.id)) {
      const el = Object.assign(document.createElement('video'), { srcObject: p.stream, muted: true, playsInline: true });
      watched.set(p.id, el);
      void el.play().catch(() => {});
    }
    if (wanted.length) loadPeople().catch(() => {});
  };
  const looking = setInterval(() => {
    for (const [id, el] of watched) {
      const found = el.videoWidth ? personMask(el, 0.2) : null;
      // It lies the other way around on the graphics card, and a bitmap cannot be turned there.
      if (found) void createImageBitmap(found, { imageOrientation: 'flipY' }).then((mask) => { if (over) mask.close(); else tell({ do: 'people', id, mask }, [mask]); }, () => {});
    }
  }, PEOPLE);

  const update = (next: Scene) => {
    if (over) return;
    scene = next;
    watchPeople();
    for (const p of scene.pictures) if (feeds.get(p.id)?.stream !== p.stream) feed(p.id, p.stream);
    for (const s of scene.sounds) {
      let own = sounds.get(s.id);
      if (own?.stream !== s.stream && s.stream.getAudioTracks().length) {
        own?.node.disconnect();
        own?.late.disconnect();
        own?.voice.close();
        own?.gain.disconnect();
        const node = ears.createMediaStreamSource(new MediaStream(s.stream.getAudioTracks()));
        const gain = new GainNode(ears, { gain: 0 });
        if (s.mic) { gain.connect(guard); gain.connect(listen); } else gain.connect(others);
        // It waits when it comes earlier than the picture, then goes through the voice filter, then on or off.
        const late = new DelayNode(ears, { maxDelayTime: LONGEST_SYNC });
        const voice = newVoice(ears, gain);
        node.connect(late).connect(voice.input);
        sounds.set(s.id, own = { stream: s.stream, node, late, voice, gain });
      }
      own?.voice.set(s.voice, s.plugs);
      if (own && Math.abs(own.late.delayTime.value - (s.delay ?? 0)) > 0.001) own.late.delayTime.value = Math.min(LONGEST_SYNC, Math.max(0, s.delay ?? 0));
      // A very short fade, because a hard cut makes a click.
      own?.gain.gain.setTargetAtTime(s.on && !(s.mic && micsOff) ? (s.volume ?? 1) : 0, ears.currentTime, 0.01);
    }
    for (const [id, s] of sounds) if (!scene.sounds.some((x) => x.id === id)) { s.node.disconnect(); s.late.disconnect(); s.voice.close(); s.gain.disconnect(); sounds.delete(id); }
    for (const o of scene.overs) {
      if (o.kind === 'text') {
        for (const out of outputs) {
          const id = wordsId(o.id, out);
          const px = (TEXT.size / 1080) * Math.min(out.width, out.height) * inside(o, out).place.scale;
          const key = JSON.stringify([o.kind, o.text, px, o.style]);
          if (files.get(id)?.key === key) continue;
          files.set(id, { key });
          still(id, wordsOf(o.text || ' ', px, o.style));
        }
        continue;
      }
      const key = JSON.stringify([o.kind, o.urls]);
      let own = files.get(o.id);
      if (own?.key !== key) {
        if (own) forget(o.id);
        files.set(o.id, own = { key });
        if (o.kind === 'image') still(o.id, stillOf(o.urls![0]));
        else if (o.kind === 'slides') o.urls!.forEach((url, i) => still(`${o.id}/${i}`, stillOf(url)));
        else if (o.kind === 'web') own.page = watchPage(o.urls![0], (picture) => { if (over) picture.close(); else tell({ do: 'picture', id: o.id, picture }, [picture]); });
        else own.film = film(o);
      }
      if (own.film) { own.film.el.loop = !!o.loop; own.film.gain.gain.value = o.volume ?? 1; }
      if (own.film) { const { el } = own.film; const seen = seenAny(o); if (seen && el.paused && !el.ended) void el.play().catch(() => {}); else if (!seen && !el.paused) el.pause(); }
    }
    for (const id of files.keys()) if (!scene.overs.some((o) => o.id === id.split('@')[0])) forget(id);
    for (const id of feeds.keys()) if (!files.has(id) && !scene.pictures.some((p) => p.id === id)) forget(id);
    lay();
  };

  worker.onerror = () => hear({ is: 'failed', why: 'This computer cannot mix the picture' });
  worker.onmessage = ({ data }: MessageEvent<FromMixer>) => { if (data.is === 'stopped') stopped(); else if (data.is === 'free') { freed.get(data.turn)?.(); freed.delete(data.turn); } else if (data.is === 'trouble') trouble(data.id, data.text); else hear(data); };
  tell(drawn());
  update(first);
  const sound = new MediaStreamTrackProcessor<AudioData>({ track: all.stream.getAudioTracks()[0], maxBufferSize: 100 }).readable;
  tell({ do: 'start', outputs, fps, sound, soundBits: SOUND_BITS, how }, [sound]);
  const slides = setInterval(lay, 250);
  // Other sound gets quieter while a microphone is heard, and comes back a moment after the last word.
  const heard = new Float32Array(listen.fftSize);
  let talked = 0;
  const ducking = setInterval(() => {
    listen.getFloatTimeDomainData(heard);
    let sum = 0;
    for (const v of heard) sum += v * v;
    if (20 * Math.log10(Math.sqrt(sum / heard.length) || 1e-9) > TALKING) talked = performance.now();
    const quiet = !!scene.duck && performance.now() - talked < HOLD;
    others.gain.setTargetAtTime(quiet ? DUCKED : 1, ears.currentTime, quiet ? 0.05 : 0.25);
  }, 50);
  let ending: Promise<void> | undefined;
  return {
    update,
    mute(silent, mics) { micsOff = mics; door.gain.setTargetAtTime(silent ? 0 : 1, ears.currentTime, 0.01); update(scene); },
    bits(b, out) { tell({ do: 'bits', bits: b, out }); },
    stop: () => (ending ??= (async () => {
      tell({ do: 'stop' });
      await Promise.race([ended, new Promise((done) => setTimeout(done, 5000))]);
      over = true;
      clearInterval(slides);
      clearInterval(ducking);
      clearInterval(looking);
      for (const el of watched.values()) el.srcObject = null;
      watched.clear();
      for (const id of [...files.keys(), ...feeds.keys()]) forget(id);
      await Promise.all(leaving);
      await new Promise((done) => setTimeout(done, 100)); // pictures that are on their way arrive and are closed
      worker.terminate();
      await ears.close().catch(() => {});
    })()),
  };
}
