// Draws one moment of a project on a canvas. It knows nothing about playback, so an export can use it too.
import { lookCss } from '../data/catalog';
import type { MediaMeta } from '../model/media';
import { toMiddle } from '../model/arrange';
import { wordAt } from '../model/captions';
import { paint } from '../model/gradient';
import { clamp, endOf, hasFrame, isVisual, itemBefore, lengthOf, posed, sourceAt, spansOf, valueAt, type Frame, type Item, type Mask, type Project, type TextStyle } from '../model/project';
import { roundsAt } from '../model/repeat';
import { steadyAt } from '../model/steady';
import { isGraded, recolor } from './chroma';
import { personMask } from './vision';
import { warp } from './warp';

type Ctx = CanvasRenderingContext2D;
export type Source = CanvasImageSource | null;
export interface Box { x: number; y: number; w: number; h: number; turn: number } // middle and size, in canvas pixels

function scratch() {
  const canvas = document.createElement('canvas');
  return canvas.getContext('2d')!;
}
const kept: Partial<Record<'layer' | 'copy' | 'steady' | 'cut' | 'before' | 'one' | 'sum' | 'small', Ctx>> = {};
let measureCtx: Ctx | null = null;

/** An empty canvas of this size, used again for every frame. */
function blank(which: keyof typeof kept, w: number, h: number): Ctx {
  const ctx = (kept[which] ??= scratch());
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

/** The weight can be any number between two keyframes. A font without it takes its nearest one. */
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
  let lines = textLines(t);
  if (t.spoken?.kind === 'one') { // room for the widest word, so the box does not jump
    const words = lines.flatMap((l) => l.split(/\s+/).filter(Boolean));
    lines = [words.reduce((a, b) => (ctx.measureText(b).width > ctx.measureText(a).width ? b : a), '')];
  }
  const pad = size * 0.3;
  const bar = t.bar ? size * 0.12 : 0;
  let y = pad / 2;
  const rows = lines.map((_, i) => {
    const own = i && t.rest ? (size * t.rest.size) / 100 : size;
    const row = { size: own, y: y + (own * t.height) / 2 };
    y += own * t.height;
    return row;
  });
  const widths = lines.map((l, i) => { ctx.font = font(t, rows[i].size); return ctx.measureText(l).width; });
  return { lines, rows, size, pad, bar, w: Math.max(size * 0.5, ...widths) + pad * 2 + bar, h: y + pad / 2 };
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

/** `word` is the number of the word that is said now. */
function drawText(ctx: Ctx, t: TextStyle, scale: number, into = Infinity, word = -1) {
  const l = layoutText(t, scale);
  if (t.back) {
    ctx.fillStyle = t.back;
    ctx.beginPath();
    ctx.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, t.bar ? 0 : l.size * 0.18);
    ctx.fill();
  }
  if (t.bar) {
    ctx.fillStyle = t.bar;
    ctx.fillRect(-l.w / 2, -l.h / 2, l.bar, l.h);
  }
  ctx.letterSpacing = `${t.spacing * scale}px`;
  // Always from the left, so letters that appear one by one do not push the others away.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const startOf = (line: string) => {
    if (t.align === 'left') return -l.w / 2 + l.bar + l.pad;
    const w = ctx.measureText(line).width;
    return t.align === 'right' ? l.w / 2 - l.pad - w : (l.bar - w) / 2;
  };
  const { spoken } = t;
  const all = textLines(t);
  const shown = spoken?.kind === 'one' ? [all.join(' ').split(/\s+/).filter(Boolean)[word] ?? ''] : revealed(l.lines, t, into);
  let count = 0; // words before this line
  const shadow = () => {
    ctx.shadowColor = rgba(t.shadow, t.shadowAlpha / 100);
    ctx.shadowBlur = l.size * 0.12;
    ctx.shadowOffsetY = l.size * 0.05;
  };
  l.lines.forEach((whole, i) => {
    const text = shown[i];
    const first = count;
    count += whole.split(/\s+/).filter(Boolean).length;
    if (!text) return;
    ctx.font = font(t, l.rows[i].size);
    const x = startOf(spoken?.kind === 'one' ? text : whole);
    const y = l.rows[i].y - l.h / 2;
    // Where the word is that is said now.
    const said = spoken && spoken.kind !== 'one' ? [...text.matchAll(/\S+/g)][word - first] : undefined;
    const from = said ? x + ctx.measureText(text.slice(0, said.index)).width : 0;
    const wide = said ? ctx.measureText(said[0]).width : 0;
    if (said && spoken!.kind === 'box') {
      const { size } = l.rows[i];
      ctx.fillStyle = spoken!.color;
      ctx.beginPath();
      ctx.roundRect(from - size * 0.14, y - size * 0.56, wide + size * 0.28, size * 1.12, size * 0.16);
      ctx.fill();
    }
    if (t.shadowAlpha > 0) shadow();
    if (t.border && t.borderWidth > 0) {
      ctx.strokeStyle = t.border;
      ctx.lineWidth = t.borderWidth * scale * 2;
      ctx.strokeText(text, x, y);
      ctx.shadowColor = 'transparent';
    }
    const plain = t.gradient && !(i && t.rest) ? paint(ctx, t.gradient, 0, 0, l.w, l.h, t.colorAlpha / 100) : rgba(i && t.rest ? t.rest.color : t.color, t.colorAlpha / 100);
    ctx.fillStyle = plain;
    if (!said || spoken!.kind === 'box') ctx.fillText(text, x, y);
    else { // the others first, then this word in its own color
      const end = said.index + said[0].length;
      ctx.fillText(text.slice(0, said.index), x, y);
      ctx.fillText(text.slice(end), x + ctx.measureText(text.slice(0, end)).width, y);
      ctx.fillStyle = spoken!.color;
      ctx.save();
      ctx.translate(from + wide / 2, y);
      if (spoken!.kind === 'grow') ctx.scale(1.16, 1.16);
      if (spoken!.kind === 'grow' && t.border && t.borderWidth > 0) ctx.strokeText(said[0], -wide / 2, 0);
      ctx.fillText(said[0], -wide / 2, 0);
      ctx.restore();
    }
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
/** A point of the scene as a place in the picture of a clip. Both are 0 to 1. A clip without a picture, like an effect, has the scene. */
export function inPicture(item: Item, media: MediaMeta | undefined, W: number, H: number, x: number, y: number): [number, number] {
  const b = boxOf(item, media, W, H);
  if (!b) return [x, y];
  const a = (-b.turn * Math.PI) / 180;
  const [dx, dy] = [x * W - b.x, y * H - b.y];
  const [px, py] = [(dx * Math.cos(a) - dy * Math.sin(a)) / b.w, (dx * Math.sin(a) + dy * Math.cos(a)) / b.h];
  return [0.5 + (item.flipX ? -px : px), 0.5 + (item.flipY ? -py : py)];
}
/** The other way round. */
export function onScene(item: Item, media: MediaMeta | undefined, W: number, H: number, x: number, y: number): [number, number] {
  const b = boxOf(item, media, W, H);
  if (!b) return [x, y];
  const a = (b.turn * Math.PI) / 180;
  const [px, py] = [(item.flipX ? 0.5 - x : x - 0.5) * b.w, (item.flipY ? 0.5 - y : y - 0.5) * b.h];
  return [(b.x + px * Math.cos(a) - py * Math.sin(a)) / W, (b.y + px * Math.sin(a) + py * Math.cos(a)) / H];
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
  smear?: number; // how far it is smeared to the side, 1 is the width of the scene
  light?: number; // white over the whole scene, 0 to 1
  break?: { kind: string; amount: number }; // an effect over the whole scene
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

/** A fast camera turn: slow, very fast, slow. */
const whip = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - 8 * (1 - k) ** 4);
const speedOf = (k: number) => 0.3 * (k < 0.5 ? 2 * k : 2 * (1 - k)) ** 3;

/** The clip before a transition stays where it is, but a camera turn takes it away. */
const leaving = (kind: string, k: number): Motion => (kind === 'whip' ? { ...STILL, dx: -whip(k), smear: speedOf(k) } : STILL);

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
    case 'whip': { const w = whip(k); return { ...STILL, dx: 1 - w, smear: speedOf(k) }; }
    case 'flash': return { ...STILL, alpha: k < 0.4 ? 0 : 1, light: k < 0.4 ? k / 0.4 : ((1 - k) / 0.6) ** 1.5 };
    case 'glitch': return { ...STILL, alpha: random(Math.floor(k * 9)) < k * 1.2 ? 1 : 0, break: { kind: 'glitch', amount: 100 * Math.sin(k * Math.PI) } };
    case 'pixels': return { ...STILL, alpha: k < 0.5 ? 0 : 1, break: { kind: 'pixel', amount: 100 * Math.sin(k * Math.PI) } };
    default: return { ...STILL, alpha: k };
  }
}

/** A movement that repeats for as long as the clip lasts. `rounds`: how many are over. */
function loopMotion(kind: string, amount: number, rounds: number): Motion {
  const a = amount / 100;
  const round = rounds * Math.PI * 2;
  const wave = Math.sin(round);
  const swell = 0.5 - 0.5 * Math.cos(round);
  switch (kind) {
    case 'pulse': return { ...STILL, scale: 1 + 0.3 * a * swell };
    case 'beat': return { ...STILL, scale: 1 + 0.3 * a * Math.max(0, wave) ** 6 + 0.2 * a * Math.max(0, Math.sin(round - 0.9)) ** 6 };
    case 'float': return { ...STILL, dy: 0.08 * a * wave };
    case 'sway': return { ...STILL, dx: 0.12 * a * wave };
    case 'swing': return { ...STILL, turn: 25 * a * wave };
    case 'spin': return { ...STILL, turn: rounds * 360 };
    case 'blink': return { ...STILL, alpha: 1 - a * swell };
    case 'shake': return { ...STILL, dx: 0.02 * a * Math.sin(round * 7), dy: 0.02 * a * Math.cos(round * 9), turn: 3 * a * Math.sin(round * 8) };
    default: return STILL;
  }
}

function motionAt(item: Item, time: number): Motion {
  const m = edgeMotion(item, time);
  if (!item.loop) return m;
  const l = loopMotion(item.loop.kind, valueAt(item, 'loop.amount', time), roundsAt(item, time));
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
function maskPath({ shape, points: line, sides }: Mask): Path2D {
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
    case 'polygon': {
      const n = Math.round(clamp(sides ?? 6, 3, 12));
      for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n - Math.PI / 2; path.lineTo(Math.cos(a), Math.sin(a)); }
      path.closePath();
      break;
    }
    case 'diamond': path.moveTo(0, -1); path.lineTo(1, 0); path.lineTo(0, 1); path.lineTo(-1, 0); path.closePath(); break;
    case 'half': path.rect(-20, -20, 40, 20); break; // everything above a line
    case 'path': for (const [x, y] of line ?? []) path.lineTo(x, y); path.closePath(); break;
    default: path.rect(-1, -1, 2, 2);
  }
  return path;
}

function applyMask(layer: Ctx, m: Mask, w: number, h: number) {
  const least = Math.min(w, h);
  const blur = (m.feather / 100) * least * 0.2;
  const room = Math.ceil(blur * 3); // so a soft edge is not cut where the picture ends
  const shape = blank('copy', w + room * 2, h + room * 2);
  const place = new DOMMatrix().translate(room + m.x * w, room + m.y * h).rotate(m.turn).scale((m.w * w) / 2, (m.h * h) / 2);
  const path = new Path2D();
  path.addPath(maskPath(m), place);
  shape.fill(path);
  if (m.grow) { // a line on the edge makes the shape larger, or takes a part away
    shape.globalCompositeOperation = m.grow > 0 ? 'source-over' : 'destination-out';
    shape.lineJoin = 'round';
    shape.lineWidth = (Math.abs(m.grow) / 100) * least * 0.4;
    shape.stroke(path);
  }
  layer.globalCompositeOperation = m.invert ? 'destination-out' : 'destination-in';
  layer.globalAlpha = 1;
  layer.filter = blur ? `blur(${blur}px)` : 'none';
  layer.drawImage(shape.canvas, -room, -room);
  layer.filter = 'none';
}

/* ---------- Frame: corners, soft edge, border, shadow ---------- */

/** The radius of each corner in pixels: top left, top right, bottom right, bottom left. */
function radii(f: Frame, w: number, h: number): number[] {
  const most = Math.min(w, h) / 2;
  return (f.corners ?? [f.round, f.round, f.round, f.round]).map((c) => (clamp(c, 0, 100) / 100) * most);
}

/**
 * Cuts round corners and a soft edge into a picture that fills the layer.
 * With a shape, as a circle, the soft edge follows that shape and not the rectangle of the picture.
 */
function cutFrame(layer: Ctx, f: Frame, w: number, h: number, m?: Mask) {
  const shaped = !!m && !m.invert && m.shape !== 'half';
  const r = radii(f, w, h);
  if (!f.soft && (shaped || !r.some((v) => v > 0))) return;
  // The soft edge is measured on the shape, so a small circle gets a soft edge as wide as a large one would.
  const least = shaped ? Math.min(m!.w * w, m!.h * h) : Math.min(w, h);
  const blur = (f.soft / 100) * least * 0.12;
  const shape = blank('copy', w, h);
  // A soft edge fades in from the border, so the shape is a little smaller than the picture.
  const inset = blur * 1.5;
  if (shaped) {
    const path = new Path2D();
    path.addPath(maskPath(m!), new DOMMatrix().translate(m!.x * w, m!.y * h).rotate(m!.turn).scale((m!.w * w) / 2, (m!.h * h) / 2));
    shape.fill(path);
    if (inset) { // a line on the edge takes the outer part away, so the fade ends at the edge of the shape
      shape.globalCompositeOperation = 'destination-out';
      shape.lineJoin = 'round';
      shape.lineWidth = inset * 2;
      shape.stroke(path);
      shape.globalCompositeOperation = 'source-over';
    }
  } else {
    shape.beginPath();
    shape.roundRect(inset, inset, Math.max(1, w - inset * 2), Math.max(1, h - inset * 2), r.map((v) => Math.max(0, v - inset)));
    shape.fill();
  }
  layer.globalCompositeOperation = 'destination-in';
  layer.globalAlpha = 1;
  layer.filter = blur ? `blur(${blur}px)` : 'none';
  layer.drawImage(shape.canvas, 0, 0);
  layer.filter = 'none';
}

/** The outline of a picture of w by h around 0, 0: its mask shape, or its rectangle with round corners. */
function outline(item: Item, f: Frame, w: number, h: number): Path2D {
  const m = item.mask;
  const path = new Path2D();
  if (m && !m.invert && m.shape !== 'half') {
    path.addPath(maskPath(m), new DOMMatrix().translate((m.x - 0.5) * w, (m.y - 0.5) * h).rotate(m.turn).scale((m.w * w) / 2, (m.h * h) / 2));
  } else path.roundRect(-w / 2, -h / 2, w, h, radii(f, w, h));
  return path;
}

/** Puts the finished picture on the scene with its shadow and border. */
function drawFramed(ctx: Ctx, picture: CanvasImageSource, item: Item, w: number, h: number) {
  const f = item.frame;
  if (!hasFrame(f)) { ctx.drawImage(picture, -w / 2, -h / 2, w, h); return; }
  const least = Math.min(w, h);
  if (f.shadow > 0) {
    ctx.save();
    ctx.shadowColor = rgba(f.shadowColor, clamp(f.shadow, 0, 100) / 100);
    ctx.shadowBlur = (f.shadowBlur / 100) * least * 0.25;
    ctx.shadowOffsetX = (f.shadowX / 100) * least * 0.2;
    ctx.shadowOffsetY = (f.shadowY / 100) * least * 0.2;
    ctx.drawImage(picture, -w / 2, -h / 2, w, h);
    ctx.restore();
  } else ctx.drawImage(picture, -w / 2, -h / 2, w, h);
  if (f.border > 0) {
    const path = outline(item, f, w, h);
    ctx.save();
    if (f.outside) {
      const around = new Path2D();
      around.rect(-w * 2, -h * 2, w * 4, h * 4);
      around.addPath(path);
      ctx.clip(around, 'evenodd');
    } else ctx.clip(path);
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = f.borderColor;
    ctx.lineJoin = 'round';
    ctx.lineWidth = (f.border / 100) * least * 0.2; // half of it is cut away
    ctx.stroke(path);
    ctx.restore();
  }
}

/* ---------- One picture ---------- */

/** The own size of a picture, which may differ a little from what the library knows. */
function sizeOf(source: Source, media?: MediaMeta): [number, number] {
  const el = source as HTMLVideoElement & HTMLImageElement;
  const frame = source instanceof HTMLCanvasElement || source instanceof OffscreenCanvas ? source : null; // from an export
  return [el.videoWidth || el.naturalWidth || frame?.width || media?.width || 1, el.videoHeight || el.naturalHeight || frame?.height || media?.height || 1];
}

/** The picture of a shaky video, moved against the shaking. It keeps its size, so everything after this works as always. `item` as it is at this time. */
function steadied(item: Item, source: Source, into: number): Source {
  if (!item.steady || !source) return source;
  const [sw, sh] = sizeOf(source);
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

/** A large picture about as large as it is shown, so the graphics card has less to do. The steps keep a zoom from making a new canvas every time. */
function shrunk(source: Source, w: number, h: number, scale: number): [Source, number, number] {
  const s = Math.ceil(scale * 8) / 8;
  if (s >= 0.95) return [source, w, h];
  const ctx = blank('small', w * s, h * s);
  ctx.drawImage(source!, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return [ctx.canvas, ctx.canvas.width, ctx.canvas.height];
}

function drawItem(ctx: Ctx, item: Item, media: MediaMeta | undefined, source: Source, m: Motion, W: number, H: number, into = Infinity, person: HTMLCanvasElement | null = null, show = false, small = false) {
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
    drawText(ctx, item.text, u, into, item.text.spoken ? wordAt(item, into) : -1);
    ctx.restore();
    return;
  }

  let [sw, sh] = sizeOf(source, media);
  const [bw, bh] = baseSize(item, sw, sh, W, H);
  const w = bw * scale;
  const h = bh * scale;
  if (item.chroma || isGraded(item)) {
    if (small) [source, sw, sh] = shrunk(source, sw, sh, Math.max(bw * scale / (Math.max(0.05, 1 - item.crop.l - item.crop.r) * sw), bh * scale / (Math.max(0.05, 1 - item.crop.t - item.crop.b) * sh)));
    const keyed = recolor(source as TexImageSource, sw, sh, item.chroma, item.wheels, { adjust: item.adjust, grade: item.grade, show });
    if (keyed) { source = keyed; sw = keyed.width; sh = keyed.height; }
  }
  const { l, t, r, b } = item.crop;
  const part = [l * sw, t * sh, Math.max(0.05, 1 - l - r) * sw, Math.max(0.05, 1 - t - b) * sh] as const;
  middle(w, h);
  ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);

  const { temperature, tint } = item.adjust;
  if (!temperature && !tint && !item.mask && !person && !hasFrame(item.frame)) {
    ctx.filter = css;
    ctx.drawImage(source!, ...part, -w / 2, -h / 2, w, h);
  } else {
    // White balance lays a color over the picture and a mask cuts it, so the picture is first drawn alone.
    const most = Math.min(1, (W * 2) / w, (H * 2) / h); // the same shape, so round corners stay round
    const lw = Math.max(1, Math.round(w * most));
    const lh = Math.max(1, Math.round(h * most));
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
    if (person && item.person) {
      const cut = item.person.mode === 'remove' ? layer : blank('cut', lw, lh);
      if (cut !== layer) cut.drawImage(layer.canvas, 0, 0);
      cut.globalCompositeOperation = 'destination-in';
      cut.drawImage(person, l * person.width, t * person.height, Math.max(0.05, 1 - l - r) * person.width, Math.max(0.05, 1 - t - b) * person.height, 0, 0, lw, lh);
      if (cut !== layer) {
        layer.globalCompositeOperation = 'source-over';
        layer.filter = `blur(${(item.person.amount / 100) * Math.min(lw, lh) * 0.06}px)`;
        layer.drawImage(layer.canvas, 0, 0);
        layer.filter = 'none';
        layer.drawImage(cut.canvas, 0, 0);
      }
    }
    if (item.mask) applyMask(layer, item.mask, layer.canvas.width, layer.canvas.height);
    if (item.frame) cutFrame(layer, item.frame, layer.canvas.width, layer.canvas.height, item.mask);
    drawFramed(ctx, layer.canvas, item, w, h);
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

/** `open`: the scene is see-through. There a changed picture takes the place of the old one, which would show beside it. `x` and `y`: for effects that have a place. */
function applyEffect(ctx: Ctx, kind: string, amount: number, t: number, W: number, H: number, open: boolean, x = 0.3, y = 0.25) {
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
    case 'fisheye': case 'lens': { const bent = warp(ctx.canvas, kind, a); if (bent) { ctx.globalCompositeOperation = 'copy'; ctx.drawImage(bent, 0, 0); } break; }
    case 'flare': {
      ctx.globalCompositeOperation = 'screen';
      const spot = (at: number, r: number, color: string, alpha: number, flat = 1, ring = 0) => {
        // Every spot lies on the line from the light through the middle.
        ctx.setTransform(1, 0, 0, flat, (x + (0.5 - x) * at) * W, (y + (0.5 - y) * at) * H);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * u);
        g.addColorStop(0, `rgba(${color},${ring ? alpha * 0.25 : alpha})`);
        if (ring) { g.addColorStop(0.8, `rgba(${color},${alpha * 0.5})`); g.addColorStop(0.92, `rgba(${color},${alpha})`); }
        else g.addColorStop(0.25, `rgba(${color},${alpha * 0.35})`);
        g.addColorStop(1, `rgba(${color},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(-r * u, -r * u, 2 * r * u, 2 * r * u);
      };
      const breath = 0.94 + 0.06 * Math.sin(t * 3);
      spot(0, 620, '255,214,160', 0.75 * a * breath);
      spot(0, 150, '255,255,245', a);
      spot(0, 1500, '150,190,255', 0.8 * a * breath, 0.012);
      for (const [at, r, color, alpha, ring] of [[0.45, 46, '120,200,255', 0.35, 1], [0.8, 26, '255,190,120', 0.5, 0], [1.25, 90, '150,255,190', 0.16, 1], [1.6, 60, '255,140,190', 0.25, 1], [2.05, 170, '130,170,255', 0.2, 1]] as const) spot(at, r, color, alpha * a, 1, ring);
      break;
    }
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

const BLURS = 16;
/** What the preview may do with less care than an export. `small`: colors are made at the shown size. `blurs`: pictures for each motion blur. */
export interface Fast { small?: boolean; blurs?: number }
/** Where a clip is while the shutter is open. Null when it stands still, so there is nothing to smear. */
function smeared(item: Item, time: number, smear: number, blurs: number): { own: Item; m: Motion }[] | null {
  const open = (smear / 100) / 10; // seconds
  const last = endOf(item) - 1e-4;
  const poses = Array.from({ length: blurs }, (_, i) => {
    const at = Math.min(last, Math.max(item.at, time + open * (i / (blurs - 1) - 0.5)));
    return { own: posed(item, at), m: motionAt(item, at) };
  });
  const place = ({ own, m }: (typeof poses)[number]) => [own.x + m.dx, own.y + m.dy, own.scale * m.scale, (own.turn + m.turn) / 90];
  const first = place(poses[0]);
  return poses.some((p) => place(p).some((v, i) => Math.abs(v - first[i]) > 5e-4)) ? poses : null;
}

/** `next` is there for a clip that only stays for the transition of the one behind it. */
export interface Drawn { item: Item; time: number; next?: Item }

/** Every item on screen at this time, lowest first. The clip before a transition stays, on its last picture. */
export function itemsAt(p: Project, time: number): Drawn[] {
  const out: Drawn[] = [];
  const { ends } = spansOf(p.items);
  const now = p.items.filter((item, i) => time >= item.at - 1e-6 && time < ends[i] - 1e-6);
  for (const track of [...p.tracks].reverse()) {
    if (track.hidden || track.kind === 'audio') continue;
    for (const item of now) {
      if (item.track !== track.id) continue;
      if (item.tIn && time - item.at < item.tIn.seconds) {
        const before = itemBefore(p, item);
        if (before && isVisual(before)) out.push({ item: before, time: endOf(before), next: item });
      }
      out.push({ item, time });
    }
  }
  return out;
}

/** Only the picture of a clip with all its colors, over the whole canvas. To measure it. */
export function drawAlone(ctx: Ctx, item: Item, source: Source) {
  ctx.reset();
  const all: Item = { ...item, x: 0.5, y: 0.5, ax: undefined, ay: undefined, scale: 1, turn: 0, fit: 'fill', crop: { l: 0, t: 0, r: 0, b: 0 }, blend: 'source-over', opacity: 1, mask: undefined, chroma: undefined, frame: undefined };
  drawItem(ctx, all, undefined, source, STILL, ctx.canvas.width, ctx.canvas.height);
}

/** `show`: of this clip only the colors that "one color only" has chosen keep their color. */
export function drawScene(ctx: Ctx, p: Project, time: number, mediaOf: (id?: string) => MediaMeta | undefined, sourceOf: (item: Item) => Source, show?: string, { small = false, blurs = BLURS }: Fast = {}) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.reset();
  ctx.fillStyle = p.background.kind === 'gradient' && p.background.gradient ? paint(ctx, p.background.gradient, W / 2, H / 2, W, H) : p.background.color;
  ctx.fillRect(0, 0, W, H);
  const list = itemsAt(p, time);

  if (p.background.kind === 'blur') {
    const lowest = list.find((d) => (d.item.type === 'video' || d.item.type === 'image') && d.time === time);
    const source = lowest && sourceOf(lowest.item);
    if (lowest && source) {
      const own = posed(lowest.item, time);
      const back: Item = { ...own, auto: undefined, mask: undefined, frame: undefined, chroma: undefined, person: undefined, fit: 'fill', x: 0.5, y: 0.5, ax: undefined, ay: undefined, scale: 1.15, turn: 0, opacity: 1, blend: 'source-over', adjust: { ...own.adjust, blur: 100, sharpness: 0 } };
      drawItem(ctx, back, mediaOf(back.media), steadied(own, source, time - own.at), STILL, W, H, Infinity, null, false, small);
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.fillRect(0, 0, W, H);
    }
  }

  const open = p.background.color === 'transparent';
  let light = 0;
  const broken: { kind: string; amount: number }[] = [];
  for (const { item, time: at, next } of list) {
    if (item.effect) {
      const { effect, mask } = posed(item, time);
      const before = mask && blank('before', W, H);
      before?.drawImage(ctx.canvas, 0, 0);
      applyEffect(ctx, effect!.kind, effect!.amount, time - item.at, W, H, open, effect!.x, effect!.y);
      if (before) { // outside of the shape the picture stays as it was
        applyMask(before, { ...mask, invert: !mask.invert }, W, H);
        if (open) { applyMask(ctx, mask, W, H); ctx.globalCompositeOperation = 'lighter'; }
        ctx.drawImage(before.canvas, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    else {
      const m = next ? leaving(next.tIn!.kind, (time - next.at) / next.tIn!.seconds) : motionAt(item, time);
      const [own, media] = [posed(item, at), mediaOf(item.media)];
      const source = item.text ? null : steadied(own, sourceOf(item), at - item.at);
      const person = own.person && source ? personMask(source as HTMLCanvasElement, own.person.soft / 100) : null;
      const way = own.smear && !next ? smeared(item, time, own.smear, blurs) : null;
      if (way) {
        const sum = blank('sum', W, H);
        sum.globalCompositeOperation = 'lighter'; // adds up, so the parts together are the average
        sum.globalAlpha = 1 / way.length;
        for (const p of way) {
          const one = blank('one', W, H);
          drawItem(one, { ...p.own, blend: 'source-over' }, media, source, p.m, W, H, at - item.at, person, item.id === show, small);
          sum.drawImage(one.canvas, 0, 0);
        }
        ctx.globalCompositeOperation = own.blend as GlobalCompositeOperation;
        ctx.drawImage(sum.canvas, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        continue;
      }
      // Each copy is a little weaker, so together they are the average of all.
      const copies = m.smear ? 12 : 1;
      for (let i = 0; i < copies; i++) {
        const dx = copies > 1 ? m.dx + m.smear! * (i / (copies - 1) - 0.5) : m.dx;
        drawItem(ctx, own, media, source, { ...m, dx, alpha: m.alpha / (i + 1) }, W, H, at - item.at, person, item.id === show, small);
      }
      light = Math.max(light, m.light ?? 0);
      if (m.break && m.break.amount > 1) broken.push(m.break);
    }
  }
  for (const { kind, amount } of broken) applyEffect(ctx, kind, amount, time, W, H, open);
  if (light) { ctx.globalCompositeOperation = open ? 'source-atop' : 'source-over'; ctx.fillStyle = `rgba(255,255,255,${light})`; ctx.fillRect(0, 0, W, H); }
}
