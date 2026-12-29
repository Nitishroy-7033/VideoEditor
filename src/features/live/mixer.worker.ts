// Draws everything into one picture and encodes it, away from the page. So it goes on evenly, also when the page is busy or behind another program.
import { boxFor, type Layer, type SceneMove } from './scene';

declare const self: { postMessage(message: unknown, move?: Transferable[]): void; onmessage: ((e: MessageEvent<ToMixer>) => void) | null };

export type ToMixer =
  | { do: 'start'; width: number; height: number; fps: number; bits: number; sound: ReadableStream<AudioData>; soundBits: number }
  | { do: 'feed'; id: string; pictures: ReadableStream<VideoFrame> }
  | { do: 'still'; id: string; picture: ImageBitmap }
  | { do: 'drop'; id: string }
  | { do: 'scene'; color: string; layers: Layer[]; /** A change of scene: the one before goes away with this movement. */ move?: SceneMove }
  | { do: 'bits'; bits: number }
  | { do: 'stop' }
  | { do: 'probe' };
export type FromMixer =
  | { is: 'head'; of: 'video' | 'audio'; config: { codec: string; description: Uint8Array; codedWidth?: number; codedHeight?: number; sampleRate?: number; numberOfChannels?: number } }
  | { is: 'piece'; of: 'video' | 'audio'; whole: boolean; /** Seconds. */ time: number; long: number; data: Uint8Array }
  | { is: 'speed'; fps: number; left: number }
  | { is: 'failed'; why: string }
  | { is: 'stopped' }
  | { is: 'probed'; fps: number };

const RATE = 48000;
const WHOLE = 2; // seconds between two whole pictures. The platforms ask for it
const BEHIND = 3; // pictures that may wait for the encoder
const RESYNC = 0.06; // seconds that the sound may be off
const QUIET = 0.5; // seconds without any sound, before silence is sent
const send = (m: FromMixer, move?: Transferable[]) => self.postMessage(m, move);

const feeds = new Map<string, { frame: VideoFrame | null; reader: ReadableStreamDefaultReader<VideoFrame> }>();
const stills = new Map<string, ImageBitmap>();
let scene: { color: string; layers: Layer[] } = { color: 'black', layers: [] };
/** The scene before, while the new one comes in. */
let leaving: { scene: typeof scene; move: SceneMove; begun: number } | null = null;

const level = (w: number, h: number, fps: number) => { const rate = w * h * fps; return rate <= 28e6 ? '1f' : rate <= 63.9e6 ? '28' : rate <= 134e6 ? '2a' : '33'; };
async function wayFor(width: number, height: number, fps: number, bits: number): Promise<VideoEncoderConfig | null> {
  for (const hardwareAcceleration of ['prefer-hardware', 'prefer-software'] as const) {
    const config: VideoEncoderConfig = { codec: `avc1.6400${level(width, height, fps)}`, width, height, framerate: fps, bitrate: bits, bitrateMode: 'constant', latencyMode: 'realtime', hardwareAcceleration, avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return config;
  }
  return null;
}

function take(id: string, pictures: ReadableStream<VideoFrame>) {
  drop(id);
  const feed = { frame: null as VideoFrame | null, reader: pictures.getReader() };
  feeds.set(id, feed);
  void (async () => {
    for (;;) {
      const { value, done } = await feed.reader.read();
      if (done || !value) return; // the last picture stays
      if (feeds.get(id) !== feed) { value.close(); return; }
      feed.frame?.close();
      feed.frame = value;
    }
  })().catch(() => {});
}
function drop(id: string) {
  const feed = feeds.get(id);
  feeds.delete(id);
  feed?.frame?.close();
  void feed?.reader.cancel().catch(() => {});
  stills.get(id)?.close();
  stills.delete(id);
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
/** Draws a scene, moved by the change of scene. */
function draw(ctx: OffscreenCanvasRenderingContext2D, W: number, H: number) {
  const t = leaving ? (performance.now() - leaving.begun) / leaving.move.ms : 1;
  if (!leaving || t >= 1) { leaving = null; return paint(ctx, W, H, scene); }
  const e = ease(t);
  const { kind } = leaving.move;
  const old = leaving.scene;
  ctx.save();
  if (kind === 'push') ctx.translate(-W * e, 0);
  paint(ctx, W, H, old);
  ctx.restore();
  ctx.save();
  if (kind === 'fade') ctx.globalAlpha = e;
  else if (kind === 'slide' || kind === 'push') ctx.translate(W * (1 - e), 0);
  else if (kind === 'zoom') { ctx.globalAlpha = e; const z = 0.8 + 0.2 * e; ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); }
  else if (kind === 'wipe') { ctx.beginPath(); ctx.rect(0, 0, W * e, H); ctx.clip(); }
  paint(ctx, W, H, scene);
  ctx.restore();
}

function paint(ctx: OffscreenCanvasRenderingContext2D, W: number, H: number, scene: { color: string; layers: Layer[] }) {
  ctx.fillStyle = scene.color;
  ctx.fillRect(0, 0, W, H);
  for (const { from, place, crop, fit, shape } of scene.layers) {
    const picture = feeds.get(from)?.frame ?? stills.get(from);
    if (!picture) continue;
    const [w, h] = 'displayWidth' in picture ? [picture.displayWidth, picture.displayHeight] : [picture.width, picture.height];
    if (fit === 'own') { ctx.drawImage(picture, place.x * W - w / 2, place.y * H - h / 2); continue; }
    const c = crop ?? { l: 0, t: 0, r: 0, b: 0 };
    const [sw, sh] = [w * (1 - c.l - c.r), h * (1 - c.t - c.b)];
    let [x, y, bw, bh] = boxFor(place, shape ?? sw / sh, W, H);
    if (fit === 'whole') { const s = Math.min(bw / w, bh / h); [x, y, bw, bh] = [x + (bw - w * s) / 2, y + (bh - h * s) / 2, w * s, h * s]; }
    ctx.drawImage(picture, w * c.l, h * c.t, sw, sh, x, y, bw, bh);
  }
}

let running: { bits(bits: number): void; stop(): Promise<void> } | null = null;

async function start({ width: W, height: H, fps, bits, sound, soundBits }: Extract<ToMixer, { do: 'start' }>) {
  const config = await wayFor(W, H, fps, bits);
  if (!config) return send({ is: 'failed', why: 'This computer cannot encode the picture' });
  let over = false;
  const fail = (why: string) => { if (over) return; over = true; send({ is: 'failed', why }); };
  const bytes = (b: AllowSharedBufferSource) => (ArrayBuffer.isView(b) ? new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) : new Uint8Array(b.slice(0) as ArrayBuffer));
  const piece = (of: 'video' | 'audio', chunk: EncodedVideoChunk | EncodedAudioChunk) => {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    send({ is: 'piece', of, whole: chunk.type === 'key', time: chunk.timestamp / 1e6, long: (chunk.duration ?? 0) / 1e6, data }, [data.buffer]);
  };
  const video = new VideoEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig;
      if (d?.description) send({ is: 'head', of: 'video', config: { codec: d.codec, codedWidth: d.codedWidth, codedHeight: d.codedHeight, description: bytes(d.description) } });
      piece('video', chunk);
      out++;
    },
    error: () => fail('This computer cannot encode the picture'),
  });
  video.configure(config);
  const audio = new AudioEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig;
      if (d?.description) send({ is: 'head', of: 'audio', config: { codec: d.codec, sampleRate: d.sampleRate, numberOfChannels: d.numberOfChannels, description: bytes(d.description) } });
      piece('audio', chunk);
    },
    error: () => fail('This computer cannot encode the sound'),
  });
  audio.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: soundBits });

  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingQuality = 'medium';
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
  let lastWhole = -Infinity;
  let left = 0;
  let out = 0;
  let timer: ReturnType<typeof setTimeout>;
  const beat = () => {
    if (over) return;
    const now = second();
    const n = Math.floor(now * fps);
    if (n > drawn) {
      if (drawn >= 0) left += n - drawn - 1;
      drawn = n;
      if (video.encodeQueueSize >= BEHIND) left++;
      else {
        try {
          draw(ctx, W, H);
          const keyFrame = now - lastWhole >= WHOLE - 0.5 / fps;
          if (keyFrame) lastWhole = now;
          const frame = new VideoFrame(canvas, { timestamp: Math.round((n / fps) * 1e6), duration: Math.round(1e6 / fps) });
          video.encode(frame, { keyFrame });
          frame.close();
        } catch { return fail('This computer cannot draw the picture'); }
      }
      if (now - next / RATE > QUIET) silence(now - next / RATE - 0.1);
    }
    timer = setTimeout(beat, Math.max(0, ((drawn + 1) / fps - second()) * 1000));
  };
  beat();
  const count = setInterval(() => { send({ is: 'speed', fps: out, left }); out = 0; left = 0; }, 1000);
  running = {
    // A new amount begins with a whole picture, so the server can go on with it.
    bits(b) { if (!over) { try { video.configure({ ...config, bitrate: b }); lastWhole = -Infinity; } catch { fail('This computer cannot encode the picture'); } } },
    async stop() {
      over = true;
      clearTimeout(timer);
      clearInterval(count);
      void ears.cancel().catch(() => {});
      await Promise.race([Promise.allSettled([video.flush(), audio.flush()]), new Promise((done) => setTimeout(done, 3000))]);
      if (video.state !== 'closed') video.close();
      if (audio.state !== 'closed') audio.close();
    },
  };
}

/** How many pictures of 1080p this computer encodes in a second. Drawing is part of it, as in a stream. */
async function probe() {
  const [W, H, N, fps] = [1920, 1080, 90, 60];
  const config = await wayFor(W, H, fps, 6e6);
  if (!config) return send({ is: 'probed', fps: 0 });
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  let bad = false;
  const video = new VideoEncoder({ output: () => {}, error: () => { bad = true; } });
  video.configure(config);
  const paint = (i: number) => {
    ctx.fillStyle = `hsl(${i * 4} 60% 40%)`;
    ctx.fillRect(0, 0, W, H);
    for (let j = 0; j < 40; j++) { ctx.fillStyle = `hsl(${j * 17 + i} 70% 60%)`; ctx.fillRect((j * 97 + i * 9) % W, (j * 61 + i * 5) % H, 90, 60); }
    const frame = new VideoFrame(canvas, { timestamp: (i * 1e6) / fps });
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
  send({ is: 'probed', fps: bad ? 0 : Math.round(N / ((performance.now() - begun) / 1000)) });
}

self.onmessage = ({ data: m }) => {
  if (m.do === 'start') void start(m).catch(() => send({ is: 'failed', why: 'This computer cannot encode it' }));
  else if (m.do === 'feed') take(m.id, m.pictures);
  else if (m.do === 'still') { stills.get(m.id)?.close(); stills.set(m.id, m.picture); }
  else if (m.do === 'drop') drop(m.id);
  else if (m.do === 'scene') { if (m.move && m.move.kind !== 'cut' && m.move.ms > 0) leaving = { scene, move: m.move, begun: performance.now() }; scene = { color: m.color, layers: m.layers }; }
  else if (m.do === 'bits') running?.bits(m.bits);
  else if (m.do === 'probe') void probe().catch(() => send({ is: 'probed', fps: 0 }));
  else if (m.do === 'stop') void (running?.stop() ?? Promise.resolve()).then(() => { for (const id of [...feeds.keys(), ...stills.keys()]) drop(id); send({ is: 'stopped' }); });
};
