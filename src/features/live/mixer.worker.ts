// Draws everything into one picture and encodes it, away from the page. So it goes on evenly, also when the page is busy or behind another program.
import { onPlugins, plug, troublesOf, type Things } from '../../model/plugins.ts';
import { canvasPainter } from './canvas';
import { onCardPainter } from './paint';
import type { Layer, OutputOf, Painter, Pictures, SceneMove, SceneNow } from './scene';

declare const self: { postMessage(message: unknown, move?: Transferable[]): void; onmessage: ((e: MessageEvent<ToMixer>) => void) | null };

export type ToMixer =
  | { do: 'start'; outputs: OutputOf[]; fps: number; sound: ReadableStream<AudioData>; soundBits: number; how?: How }
  /** `turn`: the number of this stream, to say when nothing is read from it any more. */
  | { do: 'feed'; id: string; turn: number; pictures: ReadableStream<VideoFrame> }
  /** One picture of a page. Not as a stream: a stream copies each picture and does not close the first one. */
  | { do: 'picture'; id: string; picture: VideoFrame }
  | { do: 'still'; id: string; picture: ImageBitmap }
  /** Where the people are in the picture of a source. */
  | { do: 'people'; id: string; mask: ImageBitmap }
  /** What plugins can draw. */
  | { do: 'plugins'; plugins: [id: string, things: Things][] }
  | { do: 'drop'; id: string }
  | { do: 'scene'; color: string; /** Of each output. */ layers: Record<string, Layer[]>; /** A change of scene: the one before goes away with this movement. */ move?: SceneMove }
  | { do: 'bits'; bits: number; /** The output. */ out: string }
  | { do: 'stop' }
  /** `effects`: as many effects as this on the largest layer. */
  | { do: 'probe'; effects?: Layer['effects'] };
export type FromMixer =
  /** `out`: the output that a picture is of. The sound is the same for all. */
  /** Nothing is read from this stream any more, so its track can stop. */
  | { is: 'free'; turn: number }
  | { is: 'head'; of: 'video' | 'audio'; out?: string; config: { codec: string; description: Uint8Array; codedWidth?: number; codedHeight?: number; sampleRate?: number; numberOfChannels?: number } }
  | { is: 'piece'; of: 'video' | 'audio'; out?: string; whole: boolean; /** Seconds. */ time: number; long: number; data: Uint8Array }
  | { is: 'speed'; fps: number; left: number }
  | { is: 'failed'; why: string }
  /** Something of a plugin does not work. */
  | { is: 'trouble'; id: string; text: string }
  | { is: 'stopped' }
  | { is: 'probed'; fps: number; by: Painter['kind'] };

const RATE = 48000;
/** How the picture is encoded. `whole`: seconds between two whole pictures, most platforms ask for 2. */
export interface How { whole: number; encoder: 'auto' | 'processor'; speed: 'fast' | 'quality' }
const NORMAL_HOW: How = { whole: 2, encoder: 'auto', speed: 'fast' };
const BEHIND = 3; // pictures that may wait for the encoder
const RESYNC = 0.06; // seconds that the sound may be off
const QUIET = 0.5; // seconds without any sound, before silence is sent
const send = (m: FromMixer, move?: Transferable[]) => self.postMessage(m, move);

const feeds = new Map<string, { frame: VideoFrame | null; reader?: ReadableStreamDefaultReader<VideoFrame> }>();
const stills = new Map<string, ImageBitmap>();
const masks = new Map<string, ImageBitmap>();
const pictures: Pictures = { get: (id) => feeds.get(id)?.frame ?? stills.get(id), mask: (id) => masks.get(id) };
/** One output: what it shows, and what draws it. `leaving`: the scene before, while the new one comes in. */
interface View { scene: SceneNow; leaving: { scene: SceneNow; move: SceneMove; begun: number } | null; painter: Painter | null }
/** The scene comes before the start, so a view is made by whatever comes first. */
const views = new Map<string, View>();
const viewOf = (id: string) => { let v = views.get(id); if (!v) views.set(id, v = { scene: { color: 'black', layers: [] }, leaving: null, painter: null }); return v; };

const level = (w: number, h: number, fps: number) => { const rate = w * h * fps; return rate <= 28e6 ? '1f' : rate <= 63.9e6 ? '28' : rate <= 134e6 ? '2a' : rate <= 251e6 ? '33' : '34'; };
async function wayFor(width: number, height: number, fps: number, bits: number, how: How = NORMAL_HOW): Promise<VideoEncoderConfig | null> {
  const ways = how.encoder === 'processor' ? ['prefer-software', 'no-preference'] as const : ['prefer-hardware', 'prefer-software'] as const;
  for (const hardwareAcceleration of ways) {
    const config: VideoEncoderConfig = { codec: `avc1.6400${level(width, height, fps)}`, width, height, framerate: fps, bitrate: bits, bitrateMode: 'constant', latencyMode: how.speed === 'quality' ? 'quality' : 'realtime', hardwareAcceleration, avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return config;
  }
  return null;
}

function take(id: string, turn: number, pictures: ReadableStream<VideoFrame>) {
  drop(id);
  const feed = { frame: null as VideoFrame | null, reader: pictures.getReader() };
  feeds.set(id, feed);
  void (async () => {
    for (;;) {
      const { value, done } = await feed.reader.read();
      if (done || !value) return; // the last picture stays
      // Not wanted any more: this was the last one that was asked for. The page stops the camera only now, see `letGo` in mixer.ts.
      if (feeds.get(id) !== feed) { value.close(); return; }
      feed.frame?.close();
      feed.frame = value;
    }
  })().catch(() => {}).finally(() => send({ is: 'free', turn }));
}
function drop(id: string) {
  const feed = feeds.get(id);
  feeds.delete(id);
  feed?.frame?.close();
  stills.get(id)?.close();
  stills.delete(id);
  masks.get(id)?.close();
  masks.delete(id);
  for (const v of views.values()) v.painter?.drop(id);
}

const painterFor = (W: number, H: number, from: Pictures): Painter => onCardPainter(W, H, from) ?? canvasPainter(W, H, from);
/** Draws what is seen now, and gives the canvas with it. */
function draw(v: View, W: number, H: number): OffscreenCanvas {
  const t = v.leaving ? (performance.now() - v.leaving.begun) / v.leaving.move.ms : 1;
  if (t >= 1) v.leaving = null;
  const paint = () => v.painter!.draw(v.scene, v.leaving && { ...v.leaving, t: Math.max(0, t) }, performance.now() / 1000);
  paint();
  // The computer can take the graphics card away at any moment. The stream goes on without it.
  if (v.painter!.lost()) { v.painter = canvasPainter(W, H, pictures); paint(); }
  return v.painter!.canvas;
}

let running: { bits(bits: number, out: string): void; stop(): Promise<void> } | null = null;

async function start({ outputs, fps, sound, soundBits, how = NORMAL_HOW }: Extract<ToMixer, { do: 'start' }>) {
  const configs = await Promise.all(outputs.map((o) => wayFor(o.width, o.height, fps, o.bits, how)));
  const WHOLE = how.whole;
  if (configs.some((c) => !c)) return send({ is: 'failed', why: 'This computer cannot encode the picture' });
  let over = false;
  const fail = (why: string) => { if (over) return; over = true; send({ is: 'failed', why }); };
  const bytes = (b: AllowSharedBufferSource) => (ArrayBuffer.isView(b) ? new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) : new Uint8Array(b.slice(0) as ArrayBuffer));
  const piece = (of: 'video' | 'audio', chunk: EncodedVideoChunk | EncodedAudioChunk, out?: string) => {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    send({ is: 'piece', of, out, whole: chunk.type === 'key', time: chunk.timestamp / 1e6, long: (chunk.duration ?? 0) / 1e6, data }, [data.buffer]);
  };
  const lines = outputs.map((o, i) => {
    const line = { ...o, view: viewOf(o.id), config: configs[i]!, video: null as unknown as VideoEncoder, lastWhole: -Infinity, out: 0 };
    line.video = new VideoEncoder({
      output: (chunk, meta) => {
        const d = meta?.decoderConfig;
        if (d?.description) send({ is: 'head', of: 'video', out: o.id, config: { codec: d.codec, codedWidth: d.codedWidth, codedHeight: d.codedHeight, description: bytes(d.description) } });
        piece('video', chunk, o.id);
        line.out++;
      },
      error: () => fail('This computer cannot encode the picture'),
    });
    line.video.configure(line.config);
    line.view.painter = painterFor(o.width, o.height, pictures);
    return line;
  });
  const audio = new AudioEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig;
      if (d?.description) send({ is: 'head', of: 'audio', config: { codec: d.codec, sampleRate: d.sampleRate, numberOfChannels: d.numberOfChannels, description: bytes(d.description) } });
      piece('audio', chunk);
    },
    error: () => fail('This computer cannot encode the sound'),
  });
  audio.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: soundBits });

  const zero = performance.now();
  const second = () => (performance.now() - zero) / 1000;

  /* ---------- Sound: one piece after the other, without a hole ---------- */

  let next = 0; // samples that were given to the encoder
  const put = (data: Float32Array<ArrayBuffer>, count: number) => {
    const piece = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfChannels: 2, numberOfFrames: count, timestamp: Math.round((next / RATE) * 1e6), data });
    next += count;
    audio.encode(piece);
    piece.close();
  };
  const silence = (seconds: number) => { for (let left = Math.round(seconds * RATE); left > 0; left -= RATE) { const n = Math.min(RATE, left); put(new Float32Array(n * 2), n); } };
  const ears = sound.getReader();
  void (async () => {
    let ahead = Infinity;
    let was = true;
    for (;;) {
      const { value: data, done } = await ears.read();
      if (done || !data) return;
      if (over) { data.close(); return; }
      // The fastest way from the device to here is the best measure of its clock.
      const now = performance.now();
      ahead = Math.min(ahead, now - data.timestamp / 1000);
      const off = (data.timestamp / 1000 + ahead - zero) / 1000 - next / RATE;
      const n = data.numberOfFrames;
      if (off > (was ? 1 / RATE : RESYNC)) silence(off);
      else if (off < -RESYNC) { data.close(); continue; } // this moment is filled already
      was = false;
      const all = new Float32Array(n * 2);
      for (const ch of [0, 1]) data.copyTo(all.subarray(ch * n, (ch + 1) * n), { planeIndex: Math.min(ch, data.numberOfChannels - 1), format: 'f32-planar' });
      data.close();
      put(all, n);
    }
  })().catch(() => {});

  /* ---------- Pictures ---------- */

  let drawn = -1;
  let left = 0;
  let timer: ReturnType<typeof setTimeout>;
  const beat = () => {
    if (over) return;
    const now = second();
    const n = Math.floor(now * fps);
    if (n > drawn) {
      if (drawn >= 0) left += n - drawn - 1;
      drawn = n;
      for (const line of lines) {
        if (line.video.encodeQueueSize >= BEHIND) { left++; continue; }
        try {
          const canvas = draw(line.view, line.width, line.height);
          const keyFrame = now - line.lastWhole >= WHOLE - 0.5 / fps;
          if (keyFrame) line.lastWhole = now;
          const frame = new VideoFrame(canvas, { timestamp: Math.round((n / fps) * 1e6), duration: Math.round(1e6 / fps) });
          line.video.encode(frame, { keyFrame });
          frame.close();
        } catch { return fail('This computer cannot draw the picture'); }
      }
      if (now - next / RATE > QUIET) silence(now - next / RATE - 0.1);
    }
    timer = setTimeout(beat, Math.max(0, ((drawn + 1) / fps - second()) * 1000));
  };
  beat();
  const count = setInterval(() => { send({ is: 'speed', fps: Math.min(...lines.map((l) => l.out)), left }); for (const l of lines) l.out = 0; left = 0; }, 1000);
  running = {
    // A new amount begins with a whole picture, so the server can go on with it.
    bits(b, id) { const line = lines.find((l) => l.id === id); if (line && !over) { try { line.video.configure({ ...line.config, bitrate: b }); line.lastWhole = -Infinity; } catch { fail('This computer cannot encode the picture'); } } },
    async stop() {
      over = true;
      clearTimeout(timer);
      clearInterval(count);
      void ears.cancel().catch(() => {});
      await Promise.race([Promise.allSettled([...lines.map((l) => l.video.flush()), audio.flush()]), new Promise((done) => setTimeout(done, 3000))]);
      for (const l of lines) if (l.video.state !== 'closed') l.video.close();
      if (audio.state !== 'closed') audio.close();
    },
  };
}

/** How many pictures of 1080p this computer draws and encodes in a second: a screen with a small camera on it, as in most streams. */
async function probe(effects: Layer['effects']) {
  const [W, H, N, fps] = [1920, 1080, 120, 60];
  const config = await wayFor(W, H, fps, 6e6);
  const sources = new Map<string, VideoFrame>();
  const own = painterFor(W, H, { get: (id) => sources.get(id), mask: () => undefined });
  if (!config) return send({ is: 'probed', fps: 0, by: own.kind });
  let bad = false;
  const video = new VideoEncoder({ output: () => {}, error: () => { bad = true; } });
  video.configure(config);
  // Some different pictures that move, made before the clock runs.
  const film = Array.from({ length: 6 }, (_, i) => {
    const c = new OffscreenCanvas(W, H);
    const ctx = c.getContext('2d', { alpha: false })!;
    ctx.fillStyle = `hsl(${i * 40} 60% 40%)`;
    ctx.fillRect(0, 0, W, H);
    for (let j = 0; j < 40; j++) { ctx.fillStyle = `hsl(${j * 17 + i * 9} 70% 60%)`; ctx.fillRect((j * 97 + i * 30) % W, (j * 61 + i * 20) % H, 90, 60); }
    return c;
  });
  const layers: Layer[] = [{ from: 'screen', place: { x: 0.5, y: 0.5, scale: 1 }, fit: 'fill', ...(effects && { effects }) }, { from: 'camera', place: { x: 0.85, y: 0.82, scale: 0.28 }, fit: 'fill' }];
  const paint = (i: number) => {
    for (const [id, step] of [['screen', 0], ['camera', 3]] as const) { sources.get(id)?.close(); sources.set(id, new VideoFrame(film[(i + step) % film.length], { timestamp: i })); }
    own.draw({ color: 'black', layers }, null, i / fps);
    const frame = new VideoFrame(own.canvas, { timestamp: (i * 1e6) / fps });
    video.encode(frame);
    frame.close();
  };
  // The first ones have the start of the encoder in them.
  for (let i = 0; i < 15; i++) paint(i);
  await video.flush().catch(() => { bad = true; });
  const begun = performance.now();
  for (let i = 15; i < 15 + N && !bad; i++) {
    paint(i);
    while (video.encodeQueueSize > BEHIND && !bad) await new Promise((done) => setTimeout(done, 1));
  }
  await video.flush().catch(() => { bad = true; });
  if (video.state !== 'closed') video.close();
  for (const f of sources.values()) f.close();
  send({ is: 'probed', fps: bad ? 0 : Math.round(N / ((performance.now() - begun) / 1000)), by: own.kind });
}

/** Mistakes of plugins that were told to the page. */
const told = new Set<string>();
const plugins = new Set<string>();
onPlugins(() => { for (const p of plugins) for (const { id, text } of troublesOf(p)) if (!told.has(id)) { told.add(id); send({ is: 'trouble', id, text }); } });

self.onmessage = ({ data: m }) => {
  if (m.do === 'start') void start(m).catch(() => send({ is: 'failed', why: 'This computer cannot encode it' }));
  else if (m.do === 'feed') take(m.id, m.turn, m.pictures);
  else if (m.do === 'picture') { const feed = feeds.get(m.id); feed?.frame?.close(); feeds.set(m.id, { frame: m.picture }); }
  else if (m.do === 'still') { stills.get(m.id)?.close(); stills.set(m.id, m.picture); }
  else if (m.do === 'people') { masks.get(m.id)?.close(); masks.set(m.id, m.mask); }
  else if (m.do === 'plugins') for (const [id, things] of m.plugins) { plugins.add(id); plug(id, things); }
  else if (m.do === 'drop') drop(m.id);
  else if (m.do === 'scene') { for (const [id, layers] of Object.entries(m.layers)) { const v = viewOf(id); if (m.move && m.move.kind !== 'cut' && m.move.ms > 0) v.leaving = { scene: v.scene, move: m.move, begun: performance.now() }; v.scene = { color: m.color, layers }; } }
  else if (m.do === 'bits') running?.bits(m.bits, m.out);
  else if (m.do === 'probe') void probe(m.effects).catch(() => send({ is: 'probed', fps: 0, by: 'canvas' }));
  else if (m.do === 'stop') void (running?.stop() ?? Promise.resolve()).then(() => { for (const id of [...feeds.keys(), ...stills.keys()]) drop(id); send({ is: 'stopped' }); });
};
