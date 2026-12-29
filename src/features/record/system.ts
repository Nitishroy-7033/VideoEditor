// Finds out what this computer can do: what it is, and how fast it really writes a video.
import type { SystemFacts } from './recommend';

const LONG = 1200; // ms that the encoder is tried
const FIRST = 5; // pictures before the time is taken, because an encoder needs a moment to begin
const WAITING = 6; // pictures that may wait for the encoder
const [WIDTH, HEIGHT] = [1920, 1080];

/** Writes a moving picture as fast as it can. Null: it cannot do it at all. */
async function tryEncoder(hardwareAcceleration: 'prefer-hardware' | 'prefer-software'): Promise<number | null> {
  const config: VideoEncoderConfig = { codec: 'avc1.64002a', width: WIDTH, height: HEIGHT, framerate: 60, bitrate: 25e6, hardwareAcceleration, latencyMode: 'quality' };
  if (!(await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return null;
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d')!;
  let [done, begun, last] = [0, 0, 0];
  let broken = false;
  const encoder = new VideoEncoder({ output: () => { last = performance.now(); if (++done === FIRST) begun = last; }, error: () => { broken = true; } });
  try {
    encoder.configure(config);
    const end = performance.now() + LONG;
    for (let n = 0; performance.now() < end && !broken; n++) {
      ctx.fillStyle = `hsl(${(n * 7) % 360} 60% 50%)`;
      ctx.fillRect((n * 31) % WIDTH, (n * 17) % HEIGHT, 400, 300);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / 60) });
      encoder.encode(frame, { keyFrame: n % 120 === 0 });
      frame.close();
      while (encoder.encodeQueueSize > WAITING && performance.now() < end && !broken) await new Promise((next) => setTimeout(next, 1));
    }
    await encoder.flush();
  } catch { broken = true; } finally { if (encoder.state !== 'closed') encoder.close(); }
  return broken || done <= FIRST || last <= begun ? null : ((done - FIRST) / ((last - begun) / 1000)) * WIDTH * HEIGHT;
}

/** The name of the graphics card, without what the browser writes around it. */
function graphicsName(): string {
  const gl = document.createElement('canvas').getContext('webgl');
  const about = gl?.getExtension('WEBGL_debug_renderer_info');
  const text = String((about && gl!.getParameter(about.UNMASKED_RENDERER_WEBGL)) || '');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return (/^ANGLE \([^,]+, (.+?)(?: \(0x|,| Direct3D| OpenGL)/.exec(text)?.[1] ?? text).trim();
}

export async function checkSystem(): Promise<SystemFacts> {
  const bridge = window.desktop;
  // First how busy it is, then the test. Together they would measure each other.
  const own = await bridge?.systemFacts?.().catch(() => undefined);
  const free = await bridge?.recFree?.().catch(() => undefined);
  let encoder: SystemFacts['encoder'] = null;
  if (typeof VideoEncoder === 'function') {
    const card = own?.card ?? await tryEncoder('prefer-hardware'); // the helper asks the card directly, also when the browser does not use it
    const pixels = card ?? await tryEncoder('prefer-software');
    if (pixels) encoder = { card: card !== null, pixels };
  }
  return {
    processor: own?.processor ?? '', graphics: graphicsName(), cores: own?.cores ?? navigator.hardwareConcurrency, memory: own?.memory ?? 0,
    busy: own?.busy ?? null, battery: own?.battery ?? false, free: free ?? null, encoder,
    screens: own?.screens ?? [{ width: Math.round(screen.width * devicePixelRatio), height: Math.round(screen.height * devicePixelRatio) }],
  };
}
