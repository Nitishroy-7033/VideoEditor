// Draws one moment of a project on a canvas. It knows nothing about playback, so an export can use it too.
import { lookCss } from '../data/catalog';
import type { MediaMeta } from '../model/media';
import { endOf, isVisual, itemBefore, lengthOf, posed, sourceAt, type Item, type Loop, type Mask, type Project, type TextStyle } from '../model/project';
import { isPlain, recolor } from './chroma';
import { toMiddle } from '../model/arrange';
import { steadyAt } from '../model/steady';

type Ctx = CanvasRenderingContext2D;
export type Source = CanvasImageSource | null;
export interface Box { x: number; y: number; w: number; h: number; turn: number } // middle and size, in canvas pixels

function scratch() {
  const canvas = document.createElement('canvas');
  return canvas.getContext('2d')!;
}
let layerCtx: Ctx | null = null;
let copyCtx: Ctx | null = null;
let steadyCtx: Ctx | null = null;
let measureCtx: Ctx | null = null;

/** An empty canvas of this size, used again for every frame. */
function blank(which: 'layer' | 'copy' | 'steady', w: number, h: number): Ctx {
  const ctx = which === 'layer' ? (layerCtx ??= scratch()) : which === 'copy' ? (copyCtx ??= scratch()) : (steadyCtx ??= scratch());
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx.canvas.width = w;
    ctx.canvas.height = h;
  } else {
    ctx.reset();
  }
  return ctx;
}

/** One pixel of the 1080 design size, in pixels of this canvas. */
const unit = (W: number, H: number) => Math.min(W, H) / 1080;

/* ---------- Text ---------- */

const font = (t: TextStyle, size: number) => `${t.weight} ${size}px "${t.font}", system-ui, sans-serif`;

function textLines(t: TextStyle): string[] {
  let s = t.content;
  if (t.textCase === 'uppercase') s = s.toUpperCase();
  if (t.textCase === 'lowercase') s = s.toLowerCase();
  if (t.textCase === 'capitalize') s = s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return s.split('\n');
}

function layoutText(t: TextStyle, scale: number) {
  const ctx = (measureCtx ??= scratch());
  const size = t.size * scale;
  ctx.font = font(t, size);
  ctx.letterSpacing = `${t.spacing * scale}px`;
  const lines = textLines(t);
  const widths = lines.map((l) => ctx.measureText(l).width);
  const pad = size * 0.3;
  const line = size * t.height;
  return { lines, size, pad, line, w: Math.max(size * 0.5, ...widths) + pad * 2, h: line * lines.length + pad };
}

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

/** The part of the text that can be seen after `into` seconds. Lines keep their place. */
function revealed(lines: string[], t: TextStyle, into: number): string[] {
  if (!t.reveal || into >= t.reveal.seconds) return lines;
  const k = Math.max(0, into / t.reveal.seconds);
  const { kind } = t.reveal;
  if (kind === 'lines') return lines.map((l, i) => (i < Math.ceil(k * lines.length) ? l : ''));
  const cut = (l: string) => (kind === 'words' ? l.split(/(?<=\s)/) : [...l]);
  let left = Math.floor(k * (lines.reduce((n, l) => n + cut(l).length, 0) + 1));
  return lines.map((l) => {
    const parts = cut(l);
    const shown = parts.slice(0, Math.max(0, left)).join('');
    left -= parts.length;
    return shown;
  });
}

function drawText(ctx: Ctx, t: TextStyle, scale: number, into = Infinity) {
  const l = layoutText(t, scale);
  if (t.back) {
    ctx.fillStyle = t.back;
    ctx.beginPath();
    ctx.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, l.size * 0.18);
    ctx.fill();
  }
  ctx.font = font(t, l.size);
  ctx.letterSpacing = `${t.spacing * scale}px`;
  // Always from the left, so letters that appear one by one do not push the others away.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const startOf = (line: string) => {
    if (t.align === 'left') return -l.w / 2 + l.pad;
    const w = ctx.measureText(line).width;
    return t.align === 'right' ? l.w / 2 - l.pad - w : -w / 2;
  };
  const shown = revealed(l.lines, t, into);
  const shadow = () => {
    ctx.shadowColor = rgba(t.shadow, t.shadowAlpha / 100);
    ctx.shadowBlur = l.size * 0.12;
    ctx.shadowOffsetY = l.size * 0.05;
  };
  l.lines.forEach((whole, i) => {
    const text = shown[i];
    if (!text) return;
    const x = startOf(whole);
    const y = -l.h / 2 + l.pad / 2 + l.line * (i + 0.5);
    if (t.shadowAlpha > 0) shadow();
    if (t.border && t.borderWidth > 0) {
      ctx.strokeStyle = t.border;
      ctx.lineWidth = t.borderWidth * scale * 2;
      ctx.strokeText(text, x, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = rgba(t.color, t.colorAlpha / 100);
    ctx.fillText(text, x, y);
    ctx.shadowColor = 'transparent';
  });
}

/* ---------- Place and size ---------- */

/** Size of a picture before its own scale. */
function baseSize(item: Item, w: number, h: number, W: number, H: number): [number, number] {
  const cw = w * Math.max(0.05, 1 - item.crop.l - item.crop.r);
  const ch = h * Math.max(0.05, 1 - item.crop.t - item.crop.b);
  const s = item.fit === 'fill' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
  return [cw * s, ch * s];
}

export function boxOf(item: Item, media: MediaMeta | undefined, W: number, H: number): Box | null {
  if (!isVisual(item)) return null;
  let w = W;
  let h = H;
  if (item.text) ({ w, h } = layoutText(item.text, unit(W, H)));
  else if (media) [w, h] = baseSize(item, media.width, media.height, W, H);
  w *= item.scale;
  h *= item.scale;
  const [dx, dy] = toMiddle(item, w, h, item.turn);
  return { x: item.x * W + dx, y: item.y * H + dy, w, h, turn: item.turn };
}

/* ---------- Color ---------- */

function colorCss(item: Item, scale: number): string {
  const a = item.adjust;
  const parts: string[] = [];
  const light = 2 ** ((a.exposure / 100) * 1.5) * (1 + a.brightness / 200);
  if (light !== 1) parts.push(`brightness(${light.toFixed(3)})`);
  if (a.contrast) parts.push(`contrast(${(1 + a.contrast / 125).toFixed(3)})`);
  if (a.saturation) parts.push(`saturate(${(1 + a.saturation / 100).toFixed(3)})`);
  if (a.hue) parts.push(`hue-rotate(${a.hue}deg)`);
  if (a.sharpness) parts.push(`url(#sharp-${Math.ceil(a.sharpness / 10)})`);
  if (a.blur) parts.push(`blur(${(a.blur * 0.4 * scale).toFixed(2)}px)`);
  const look = lookCss(item.filter, item.filterAmount);
  if (look) parts.push(look);
  return parts.join(' ') || 'none';
}

/* ---------- Transitions ---------- */

interface Motion {
  alpha: number; dx: number; dy: number; scale: number; turn: number; blur: number;
  flat: number; // width, 1 is normal
  shape: { kind: string; k: number } | null; // the part of the scene where it can be seen
}
const STILL: Motion = { alpha: 1, dx: 0, dy: 0, scale: 1, turn: 0, blur: 0, flat: 1, shape: null };
const SHAPES = new Set(['wipe', 'wipeUp', 'circle', 'diamond', 'doors', 'blinds', 'clock']);

/** The open part of the scene in a transition with a shape. */
function shapePath(kind: string, k: number, W: number, H: number): Path2D {
  const path = new Path2D();
  const far = Math.hypot(W, H) / 2;
  switch (kind) {
    case 'wipe': path.rect(0, 0, W * k, H); break;
    case 'wipeUp': path.rect(0, H * (1 - k), W, H * k); break;
    case 'circle': path.arc(W / 2, H / 2, far * k, 0, 7); break;
    case 'doors': path.rect((W / 2) * (1 - k), 0, W * k, H); break;
    case 'blinds': for (let i = 0; i < 10; i++) path.rect(0, (H * i) / 10, W, (H * k) / 10); break;
    case 'clock': path.moveTo(W / 2, H / 2); path.arc(W / 2, H / 2, far, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); path.closePath(); break;
    case 'diamond': {
      const r = ((W + H) / 2) * k;
      path.moveTo(W / 2, H / 2 - r); path.lineTo(W / 2 + r, H / 2); path.lineTo(W / 2, H / 2 + r); path.lineTo(W / 2 - r, H / 2); path.closePath();
    }
  }
  return path;
}

function bounce(k: number): number {
  const n = 7.5625;
  if (k < 1 / 2.75) return n * k * k;
  if (k < 2 / 2.75) return n * (k -= 1.5 / 2.75) * k + 0.75;
  if (k < 2.5 / 2.75) return n * (k -= 2.25 / 2.75) * k + 0.9375;
  return n * (k -= 2.625 / 2.75) * k + 0.984375;
}

/** `k` goes from 0 (not there) to 1 (fully there). */
function motion(kind: string, k: number): Motion {
  if (SHAPES.has(kind)) return { ...STILL, alpha: k > 0 ? 1 : 0, shape: { kind, k } };
  const e = 1 - (1 - k) ** 3;
  switch (kind) {
    case 'left': return { ...STILL, dx: 1 - e };
    case 'right': return { ...STILL, dx: e - 1 };
    case 'up': return { ...STILL, dy: 1 - e };
    case 'down': return { ...STILL, dy: e - 1 };
    case 'zoom': return { ...STILL, alpha: Math.min(1, k * 2), scale: 0.3 + 0.7 * e };
    case 'spin': return { ...STILL, alpha: Math.min(1, k * 2), scale: e, turn: (1 - e) * -180 };
    case 'pop': return { ...STILL, alpha: Math.min(1, k * 3), scale: Math.max(0.01, 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2) };
    case 'bounce': return { ...STILL, dy: bounce(k) - 1 };
    case 'flip': return { ...STILL, flat: Math.max(0.01, Math.sin((k * Math.PI) / 2)) };
    case 'blur': return { ...STILL, alpha: k, blur: (1 - k) * 40 };
    default: return { ...STILL, alpha: k };
  }
}

/** A movement that repeats for as long as the clip lasts. */
function loopMotion({ kind, amount, seconds }: Loop, t: number): Motion {
  const a = amount / 100;
  const round = (t / Math.max(0.1, seconds)) * Math.PI * 2;
  const wave = Math.sin(round);
  const swell = 0.5 - 0.5 * Math.cos(round);
  switch (kind) {
    case 'pulse': return { ...STILL, scale: 1 + 0.3 * a * swell };
    case 'beat': return { ...STILL, scale: 1 + 0.3 * a * Math.max(0, wave) ** 6 + 0.2 * a * Math.max(0, Math.sin(round - 0.9)) ** 6 };
    case 'float': return { ...STILL, dy: 0.08 * a * wave };
    case 'sway': return { ...STILL, dx: 0.12 * a * wave };
    case 'swing': return { ...STILL, turn: 25 * a * wave };
    case 'spin': return { ...STILL, turn: (t / Math.max(0.1, seconds)) * 360 };
    case 'blink': return { ...STILL, alpha: 1 - a * swell };
    case 'shake': return { ...STILL, dx: 0.02 * a * Math.sin(round * 7), dy: 0.02 * a * Math.cos(round * 9), turn: 3 * a * Math.sin(round * 8) };
    default: return STILL;
  }
}

function motionAt(item: Item, time: number): Motion {
  const m = edgeMotion(item, time);
  if (!item.loop) return m;
  const l = loopMotion(item.loop, time - item.at);
  return { ...m, alpha: m.alpha * l.alpha, dx: m.dx + l.dx, dy: m.dy + l.dy, scale: m.scale * l.scale, turn: m.turn + l.turn };
}

/** The transition at the start or at the end. */
function edgeMotion(item: Item, time: number): Motion {
  const { tIn, tOut } = item;
  const length = lengthOf(item);
  const into = time - item.at;
  if (tIn && into < Math.min(tIn.seconds, length)) return motion(tIn.kind, Math.max(0, into / Math.min(tIn.seconds, length)));
  const left = length - into;
  if (tOut && left < Math.min(tOut.seconds, length)) return motion(tOut.kind, Math.max(0, left / Math.min(tOut.seconds, length)));
  return STILL;
}

/* ---------- Masks ---------- */

/** A mask shape in a box from -1 to 1. */
function maskPath(shape: string): Path2D {
  const path = new Path2D();
  const points = (n: number, inner: number) => {
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? inner : 1;
      const a = (i * Math.PI) / n - Math.PI / 2;
      path.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    path.closePath();
  };
  switch (shape) {
    case 'circle': path.arc(0, 0, 1, 0, 7); break;
    case 'round': path.roundRect(-1, -1, 2, 2, 0.35); break;
    case 'heart': path.moveTo(0, 1); path.bezierCurveTo(-1.9, -0.15, -0.9, -1.6, 0, -0.6); path.bezierCurveTo(0.9, -1.6, 1.9, -0.15, 0, 1); break;
    case 'star': points(5, 0.42); break;
    case 'diamond': path.moveTo(0, -1); path.lineTo(1, 0); path.lineTo(0, 1); path.lineTo(-1, 0); path.closePath(); break;
    case 'half': path.rect(-20, -20, 40, 20); break; // everything above a line
    default: path.rect(-1, -1, 2, 2);
  }
  return path;
}

function applyMask(layer: Ctx, m: Mask, w: number, h: number) {
  const shape = blank('copy', w, h);
  const place = new DOMMatrix().translate(m.x * w, m.y * h).rotate(m.turn).scale((m.w * w) / 2, (m.h * h) / 2);
  const path = new Path2D();
  path.addPath(maskPath(m.shape), place);
  if (m.feather) shape.filter = `blur(${(m.feather / 100) * Math.min(w, h) * 0.2}px)`;
  shape.fill(path);
  layer.globalCompositeOperation = m.invert ? 'destination-out' : 'destination-in';
  layer.globalAlpha = 1;
  layer.filter = 'none';
  layer.drawImage(shape.canvas, 0, 0, w, h);
}

/* ---------- One picture ---------- */

/** The picture of a shaky video, moved against the shaking. It keeps its size, so everything after this works as always. */
function steadied(item: Item, source: Source, sw: number, sh: number, into: number): Source {
  if (!item.steady || !source) return source;
  let time = sourceAt(item, into);
  // While it plays, the element shows a picture a little before or behind the clock. The correction has to be the one of that picture.
  const own = source instanceof HTMLVideoElement && !source.paused && 'VideoFrame' in window ? new VideoFrame(source) : null;
  if (own) time = own.timestamp / 1e6;
  const fix = steadyAt(item.steady, Math.min(time, item.end - 0.02)); // held on its last picture, like the source
  if (!fix) { own?.close(); return source; }
  const ctx = blank('steady', sw, sh);
  ctx.translate((0.5 + fix.x) * sw, (0.5 + fix.y) * sh);
  ctx.rotate((fix.turn * Math.PI) / 180);
  ctx.scale(fix.zoom, fix.zoom);
  ctx.drawImage(own ?? source, -sw / 2, -sh / 2, sw, sh);
  own?.close();
  return ctx.canvas;
}

function drawItem(ctx: Ctx, item: Item, media: MediaMeta | undefined, source: Source, m: Motion, W: number, H: number, into = Infinity) {
  if (!item.text && !source) return;
  if (m.alpha <= 0 || m.scale <= 0) return;
  const u = unit(W, H);
  ctx.save();
  if (m.shape && m.shape.k < 1) ctx.clip(shapePath(m.shape.kind, m.shape.k, W, H));
  ctx.globalAlpha = item.opacity * m.alpha;
  ctx.globalCompositeOperation = item.blend as GlobalCompositeOperation;
  ctx.translate((item.x + m.dx) * W, (item.y + m.dy) * H);
  ctx.rotate(((item.turn + m.turn) * Math.PI) / 180);
  if (m.flat !== 1) ctx.scale(m.flat, 1);
  const scale = item.scale * m.scale;
  let css = colorCss(item, u);
  if (m.blur) css = `${css === 'none' ? '' : css} blur(${m.blur * u}px)`;

  /** From the anchor point, around which it is turned and sized, to its middle. */
  const middle = (w: number, h: number) => ctx.translate(...toMiddle(item, w, h, 0));

  if (item.text) {
    if (item.ax !== undefined) { const l = layoutText(item.text, u); middle(l.w * scale, l.h * scale); }
    ctx.scale(item.flipX ? -scale : scale, item.flipY ? -scale : scale);
    ctx.filter = css;
    drawText(ctx, item.text, u, into);
    ctx.restore();
    return;
  }

  // An element that is shown may differ a little from what the library knows; the element is right.
  const el = source as HTMLVideoElement & HTMLImageElement;
  const frame = source instanceof HTMLCanvasElement || source instanceof OffscreenCanvas ? source : null; // from an export
  let sw = el.videoWidth || el.naturalWidth || frame?.width || media?.width || 1;
  let sh = el.videoHeight || el.naturalHeight || frame?.height || media?.height || 1;
  const [bw, bh] = baseSize(item, sw, sh, W, H);
  const w = bw * scale;
  const h = bh * scale;
  source = steadied(item, source, sw, sh, into);
  if (item.chroma || !isPlain(item.wheels)) {
    const keyed = recolor(source as TexImageSource, sw, sh, item.chroma, item.wheels);
    if (keyed) { source = keyed; sw = keyed.width; sh = keyed.height; }
  }
  const { l, t, r, b } = item.crop;
  const part = [l * sw, t * sh, Math.max(0.05, 1 - l - r) * sw, Math.max(0.05, 1 - t - b) * sh] as const;
  middle(w, h);
  ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);

  const { temperature, tint } = item.adjust;
  if (!temperature && !tint && !item.mask) {
    ctx.filter = css;
    ctx.drawImage(source!, ...part, -w / 2, -h / 2, w, h);
  } else {
    // White balance lays a color over the picture and a mask cuts it, so the picture is first drawn alone.
    const lw = Math.min(w, W * 2);
    const lh = Math.min(h, H * 2);
    const layer = blank('layer', lw, lh);
    layer.filter = css;
    layer.drawImage(source!, ...part, 0, 0, lw, lh);
    layer.filter = 'none';
    if (temperature || tint) layer.globalCompositeOperation = 'soft-light';
    for (const [value, plus, minus] of [[temperature, '#ff8a00', '#0a6cff'], [tint, '#ff2fd0', '#18d060']] as const) {
      if (!value) continue;
      layer.globalAlpha = (Math.abs(value) / 100) * 0.75;
      layer.fillStyle = value > 0 ? plus : minus;
      layer.fillRect(0, 0, lw, lh);
    }
    layer.globalAlpha = 1;
    if (temperature || tint) {
      layer.globalCompositeOperation = 'destination-in'; // keeps see-through parts of a PNG see-through
      layer.drawImage(source!, ...part, 0, 0, lw, lh);
    }
    if (item.mask) applyMask(layer, item.mask, layer.canvas.width, layer.canvas.height);
    ctx.drawImage(layer.canvas, -w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

/* ---------- Effects: they change what is already drawn ---------- */

let noise: HTMLCanvasElement | null = null;
function noiseTile() {
  if (noise) return noise;
  const ctx = scratch();
  ctx.canvas.width = ctx.canvas.height = 256;
  const data = ctx.createImageData(256, 256);
  for (let i = 0; i < data.data.length; i += 4) {
    data.data[i] = data.data[i + 1] = data.data[i + 2] = Math.random() * 255;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return (noise = ctx.canvas);
}
/** The same time always gives the same number, so a paused frame does not change. */
const random = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** `open`: the scene is see-through. There a changed picture takes the place of the old one, which would show beside it. */
function applyEffect(ctx: Ctx, kind: string, amount: number, t: number, W: number, H: number, open: boolean) {
  const a = amount / 100;
  if (a <= 0) return;
  const u = unit(W, H);
  const tick = Math.floor(t * 12);
  const copy = () => { const c = blank('copy', W, H); c.drawImage(ctx.canvas, 0, 0); return c.canvas; };
  const clear = () => { if (open) ctx.clearRect(0, 0, W, H); };
  const redraw = (filter: string, alpha = 1) => { const c = copy(); if (alpha === 1) clear(); ctx.globalAlpha = alpha; ctx.filter = filter; ctx.drawImage(c, 0, 0); };
  const zoomed = (s: number, dx = 0, dy = 0) => { const c = copy(); clear(); ctx.drawImage(c, (W - W * s) / 2 + dx, (H - H * s) / 2 + dy, W * s, H * s); };
  ctx.save();
  switch (kind) {
    case 'blur': redraw(`blur(${a * 40 * u}px)`); break;
    case 'mono': redraw(`grayscale(${a})`); break;
    case 'invert': redraw('invert(1)', a); break;
    case 'glow': ctx.globalCompositeOperation = 'screen'; redraw(`blur(${24 * u}px) brightness(1.1)`, a * 0.8); break;
    case 'vignette': {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) / 2);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'grain': {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = a * 0.6;
      ctx.translate(-random(tick) * 256, -random(tick + 9) * 256);
      ctx.fillStyle = ctx.createPattern(noiseTile(), 'repeat')!;
      ctx.fillRect(0, 0, W + 256, H + 256);
      break;
    }
    case 'bars': {
      const h = H * 0.22 * a;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, h);
      ctx.fillRect(0, H - h, W, h);
      break;
    }
    case 'shake': zoomed(1 + 0.08 * a, Math.sin(t * 31) * 40 * a * u, Math.cos(t * 27) * 40 * a * u); break;
    case 'pulse': zoomed(1 + 0.2 * a * Math.abs(Math.sin(t * Math.PI))); break;
    case 'flash': ctx.fillStyle = `rgba(255,255,255,${a * Math.max(0, 1 - (t % 1) * 4)})`; ctx.fillRect(0, 0, W, H); break;
    case 'glitch': {
      const c = copy();
      for (let i = 0; i < 8; i++) {
        const y = random(tick + i * 7) * H;
        const h = (0.02 + random(tick + i * 3) * 0.06) * H;
        ctx.drawImage(c, 0, y, W, h, (random(tick + i * 5) - 0.5) * W * 0.2 * a, y, W, h);
      }
      break;
    }
    case 'rgb': {
      const c = copy();
      const d = 24 * a * u;
      ctx.fillStyle = '#000';
      if (open) clear(); else ctx.fillRect(0, 0, W, H);
      for (const [color, dx] of [['#f00', -d], ['#0f0', 0], ['#00f', d]] as const) {
        const one = blank('layer', W, H);
        one.drawImage(c, dx, 0);
        one.globalCompositeOperation = 'multiply';
        one.fillStyle = color;
        one.fillRect(0, 0, W, H);
        if (open) { one.globalCompositeOperation = 'destination-in'; one.drawImage(c, dx, 0); }
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(one.canvas, 0, 0);
      }
      break;
    }
    case 'pixel': {
      const size = Math.max(2, 60 * a * u);
      const small = blank('copy', W / size, H / size);
      small.drawImage(ctx.canvas, 0, 0, small.canvas.width, small.canvas.height);
      ctx.imageSmoothingEnabled = false;
      clear();
      ctx.drawImage(small.canvas, 0, 0, W, H);
      break;
    }
    case 'scan': {
      ctx.fillStyle = `rgba(0,0,0,${0.45 * a})`;
      const gap = Math.max(2, 6 * u);
      for (let y = 0; y < H; y += gap) ctx.fillRect(0, y, W, gap / 2);
      break;
    }
    case 'vhs': {
      const c = copy();
      ctx.globalCompositeOperation = 'lighten';
      ctx.globalAlpha = 0.6 * a;
      ctx.filter = 'hue-rotate(60deg) saturate(1.6)';
      ctx.drawImage(c, 10 * a * u, 0);
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      // A torn band that wanders over the picture.
      const y = ((t * 0.35) % 1.2 - 0.1) * H;
      ctx.drawImage(c, 0, Math.max(0, y), W, H * 0.06, 30 * a * u, Math.max(0, y), W, H * 0.06);
      ctx.fillStyle = `rgba(0,0,0,${0.3 * a})`;
      const gap = Math.max(2, 5 * u);
      for (let line = 0; line < H; line += gap) ctx.fillRect(0, line, W, gap / 2);
      break;
    }
    case 'old': {
      redraw(`sepia(${a}) contrast(${1 + 0.2 * a}) brightness(${1 - 0.18 * a * random(tick)})`);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(255,240,210,${0.5 * a})`;
      for (let i = 0; i < 3; i++) if (random(tick + i * 17) > 0.45) ctx.fillRect(random(Math.floor(t * 3) + i * 31) * W, 0, 1.5 * u, H);
      ctx.fillStyle = `rgba(20,10,0,${0.7 * a})`;
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(random(tick + i * 5) * W, random(tick + i * 11) * H, (1 + random(tick + i) * 5) * u, 0, 7); ctx.fill(); }
      break;
    }
    case 'strobe': if (Math.floor(t * 8) % 2) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(0, 0, W, H); } break;
    case 'rush': {
      const c = copy();
      for (let i = 1; i <= 8; i++) {
        const s = 1 + 0.035 * a * i;
        ctx.globalAlpha = 1 / (i + 1);
        ctx.drawImage(c, (W - W * s) / 2, (H - H * s) / 2, W * s, H * s);
      }
      break;
    }
    case 'kaleido': {
      const c = copy();
      ctx.globalAlpha = a;
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        ctx.setTransform(sx, 0, 0, sy, sx < 0 ? W : 0, sy < 0 ? H : 0);
        ctx.drawImage(c, W * 0.25, H * 0.25, W / 2, H / 2, 0, 0, W / 2 + 0.5, H / 2 + 0.5);
      }
      break;
    }
    case 'wave': {
      const c = copy();
      const slice = Math.max(1, Math.round(4 * u));
      clear();
      for (let y = 0; y < H; y += slice) {
        const dx = Math.sin(y / (60 * u) + t * 5) * 24 * a * u;
        // A little wider, so no empty edge shows.
        ctx.drawImage(c, 0, y, W, slice, dx - 24 * a * u, y, W + 48 * a * u, slice);
      }
      break;
    }
    case 'focus': {
      const c = copy();
      const soft = blank('layer', W, H);
      soft.filter = `blur(${22 * a * u}px)`;
      soft.drawImage(c, 0, 0);
      soft.filter = 'none';
      soft.globalCompositeOperation = 'destination-in';
      const g = soft.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.min(W, H) * 0.55);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, '#000');
      soft.fillStyle = g;
      soft.fillRect(0, 0, W, H);
      ctx.drawImage(soft.canvas, 0, 0);
      break;
    }
    case 'spot': {
      const x = W * (0.5 + 0.28 * Math.sin(t * 0.9));
      const g = ctx.createRadialGradient(x, H / 2, Math.min(W, H) * 0.18, x, H / 2, Math.min(W, H) * 0.42);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${0.9 * a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'leak': {
      ctx.globalCompositeOperation = 'screen';
      for (const [hue, speed, y] of [[18, 0.5, 0.1], [340, 0.33, 0.9], [45, 0.71, 0.4]]) {
        const x = W * (0.5 + 0.6 * Math.sin(t * speed + hue));
        const g = ctx.createRadialGradient(x, H * y, 0, x, H * y, Math.max(W, H) * 0.5);
        g.addColorStop(0, `hsla(${hue},100%,60%,${0.7 * a})`);
        g.addColorStop(1, `hsla(${hue},100%,50%,0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      break;
    }
    case 'snow': case 'rain': case 'confetti': {
      const many = Math.round((kind === 'rain' ? 240 : 140) * a) + 10;
      for (let i = 0; i < many; i++) {
        const near = 0.4 + 0.6 * random(i + 3);
        const fall = kind === 'rain' ? 1.8 : kind === 'snow' ? 0.14 : 0.32;
        const y = ((random(i) + t * fall * near) % 1.1) * H - H * 0.05;
        const x = random(i + 50) * W + (kind === 'rain' ? 0 : Math.sin(t * 1.5 + i) * 25 * u);
        if (kind === 'rain') { ctx.fillStyle = `rgba(200,220,255,${0.45 * near})`; ctx.fillRect(x, y, 2 * u * near, 46 * u * near); continue; }
        ctx.save();
        ctx.translate(x, y);
        if (kind === 'snow') { ctx.fillStyle = `rgba(255,255,255,${0.9 * near})`; ctx.beginPath(); ctx.arc(0, 0, 7 * u * near, 0, 7); ctx.fill(); }
        else { ctx.rotate(t * 3 * near + i); ctx.scale(1, Math.cos(t * 5 + i)); ctx.fillStyle = `hsl(${(i * 47) % 360},90%,60%)`; ctx.fillRect(-8 * u, -5 * u, 16 * u, 10 * u); }
        ctx.restore();
      }
      break;
    }
    case 'mirror': {
      const c = copy();
      ctx.globalAlpha = a;
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(c, 0, 0, W / 2, H, 0, 0, W / 2, H);
      break;
    }
  }
  ctx.restore();
}

/* ---------- The whole scene ---------- */

export interface Drawn { item: Item; time: number }

/** Every item on screen at this time, lowest first. The clip before a transition stays, on its last picture. */
export function itemsAt(p: Project, time: number): Drawn[] {
  const out: Drawn[] = [];
  for (const track of [...p.tracks].reverse()) {
    if (track.hidden || track.kind === 'audio') continue;
    for (const item of p.items) {
      if (item.track !== track.id || time < item.at - 1e-6 || time >= endOf(item) - 1e-6) continue;
      if (item.tIn && time - item.at < item.tIn.seconds) {
        const before = itemBefore(p, item);
        if (before && isVisual(before)) out.push({ item: before, time: endOf(before) });
      }
      out.push({ item, time });
    }
  }
  return out;
}

export function drawScene(ctx: Ctx, p: Project, time: number, mediaOf: (id?: string) => MediaMeta | undefined, sourceOf: (item: Item) => Source) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.reset();
  ctx.fillStyle = p.background.color;
  ctx.fillRect(0, 0, W, H);
  const list = itemsAt(p, time);

  if (p.background.kind === 'blur') {
    const lowest = list.find((d) => (d.item.type === 'video' || d.item.type === 'image') && d.time === time);
    const source = lowest && sourceOf(lowest.item);
    if (lowest && source) {
      const back: Item = { ...lowest.item, keys: undefined, auto: undefined, mask: undefined, chroma: undefined, fit: 'fill', x: 0.5, y: 0.5, ax: undefined, ay: undefined, scale: 1.15, turn: 0, opacity: 1, blend: 'source-over', adjust: { ...lowest.item.adjust, blur: 100, sharpness: 0 } };
      drawItem(ctx, back, mediaOf(back.media), source, STILL, W, H, time - back.at);
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.fillRect(0, 0, W, H);
    }
  }

  for (const { item, time: at } of list) {
    if (item.effect) applyEffect(ctx, item.effect.kind, posed(item, time).effect!.amount, time - item.at, W, H, p.background.color === 'transparent');
    else drawItem(ctx, posed(item, at), mediaOf(item.media), item.text ? null : sourceOf(item), at === time ? motionAt(item, time) : STILL, W, H, at - item.at);
  }
}
