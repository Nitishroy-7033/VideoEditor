// Draws one moment of a project on a canvas. It knows nothing about playback, so an export can use it too.
import type { MediaMeta } from '../model/media';
import { axesOf, PLAIN_SHAPE, toMiddle } from '../model/arrange';
import { timesOf, wordAt } from '../model/captions';
import { wrapped } from '../model/subtitles';
import { paint } from '../model/gradient';
import { clamp, eased, endOf, hasFrame, isVisual, itemBefore, lengthOf, posed, sourceAt, spansOf, valueAt, type Effect, type Frame, type Item, type Mask, type Project, type Spoken, type TextStyle, type Transition } from '../model/project';
import { infoOf, newEffect, shownEffects } from '../model/effects';
import { back, bentGrid, isBent, sized, through, times } from '../model/corners';
import { isFade, isLoose, shapeLine, shownMasks } from '../model/masks';
import { outlineOf } from '../model/shapes';
import { mattesOf } from '../model/matte';
import { roundsAt } from '../model/repeat';
import { steadyAt } from '../model/steady';
import { ungraded } from '../model/grade';
import { isPlugged } from '../model/plugins';
import { isGraded, recolor, type Part } from './chroma';
import { bentPicture, brightness, isOnCard, movedOnCard, onCard } from './fx';
import { hasMove } from './plugged';
import { personMask } from './vision';
import { warp } from './warp';

type Ctx = CanvasRenderingContext2D;
export type Source = CanvasImageSource | null;
export interface Box { x: number; y: number; w: number; h: number; turn: number; skewX?: number; skewY?: number } // middle and size, in canvas pixels

function scratch() {
  const canvas = document.createElement('canvas');
  return canvas.getContext('2d')!;
}
const NO_CROP = { l: 0, t: 0, r: 0, b: 0 };
const kept: Partial<Record<'layer' | 'copy' | 'steady' | 'cut' | 'before' | 'one' | 'sum' | 'small' | 'words' | 'mask' | 'masks' | 'around' | 'ring' | 'fx' | 'adjust' | 'whole' | 'inside' | 'matte' | 'people' | 'part' | 'shape' | 'flat' | 'under' | 'to' | 'ground', Ctx>> = {};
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
  return wrapped(s, t.wrap);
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
  const pad = (size * (t.pad ?? 30)) / 100;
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

/** What is needed to draw each word on its own. */
interface Said { at: number[]; end: number; strong?: Record<number, string> }
/** The first looks draw a whole line at once. Everything newer needs each word alone. */
const wordByWord = (t: TextStyle, said?: Said) => !!said?.strong || (!!t.spoken && (['karaoke', 'show', 'phrase', 'keys'].includes(t.spoken.kind) || (t.spoken.kind !== 'one' && (!!t.spoken.rest || !!t.spoken.box || !!t.spoken.line || !!t.spoken.seconds || !!t.spoken.enter || t.spoken.dim !== undefined || t.spoken.grow !== undefined))));

/** For each word the number of its phrase: up to a comma or a stop, and at most four words. */
function phrases(words: string[]): number[] {
  let n = 0;
  let count = 0;
  return words.map((w) => {
    const own = n;
    if (++count >= 4 || /[,.;:!?।…—]$/.test(w)) { n++; count = 0; }
    return own;
  });
}

/** Draws the lines word by word, by the time each word is said. It depends on nothing but `into`, so it is right after a jump as well. */
function drawWords(ctx: Ctx, t: TextStyle, l: ReturnType<typeof layoutText>, scale: number, into: number, { at, end, strong = {} }: Said, startOf: (line: string) => number, shadow: () => void) {
  const spoken: Spoken = t.spoken ?? { kind: 'keys', color: t.color };
  const { kind, color, seconds = 0 } = spoken;
  const lines = l.lines.map((line) => [...line.matchAll(/\S+/g)]);
  const words = lines.flat().map((m) => m[0]);
  const now = at.filter((s) => s <= into + 1e-3).length - 1;
  const phrase = kind === 'phrase' ? phrases(words) : [];
  const since = (n: number) => clamp(seconds ? (into - (at[n] ?? end)) / seconds : into + 1e-3 >= (at[n] ?? end) ? 1 : 0, 0, 1);
  const soft = (k: number) => 1 - (1 - k) ** 3;
  /** 0: like the others, 1: the word that is said. */
  const level = (n: number): number => {
    if (kind === 'karaoke') return n < now ? 1 : 0; // the word itself is filled below
    if (kind === 'keys') return 0;
    if (kind === 'phrase') {
      const first = phrase.indexOf(phrase[n]);
      const next = phrase.lastIndexOf(phrase[n]) + 1;
      return soft(since(first)) * (next < at.length ? 1 - soft(since(next)) : 1);
    }
    return soft(since(n)) * (n + 1 < at.length ? 1 - soft(since(n + 1)) : 1);
  };
  const base = ctx.globalAlpha;
  const dim = (spoken.dim ?? 100) / 100;
  const grow = (spoken.grow ?? (kind === 'grow' || kind === 'keys' ? 16 : 0)) / 100;
  const behind = spoken.box ?? (kind === 'box' || kind === 'phrase' ? color : undefined);
  const lit = kind === 'box' || (kind === 'phrase' && !spoken.box) ? t.color : color; // on its own color a word could not be read

  let n = 0;
  lines.forEach((line, i) => {
    const { size, y: top } = l.rows[i];
    ctx.font = font(t, size);
    const text = l.lines[i];
    const x = startOf(text);
    const y = top - l.h / 2;
    const first = n;
    const spots = line.map((m) => ({ word: m[0], n: n++, x: x + ctx.measureText(text.slice(0, m.index)).width, w: ctx.measureText(m[0]).width }));
    // The box first, so it is behind the words beside it too. One box for the part of a phrase in this line.
    if (behind) {
      const box = (from: number, to: number, k: number) => {
        if (k <= 0.01) return;
        ctx.globalAlpha = base * k;
        ctx.fillStyle = behind;
        ctx.beginPath();
        ctx.roundRect(from - size * 0.14, y - size * 0.56, to - from + size * 0.28, size * 1.12, size * 0.16);
        ctx.fill();
      };
      if (kind === 'phrase') for (const id of new Set(spots.map((s) => phrase[s.n]))) { const own = spots.filter((s) => phrase[s.n] === id); box(own[0].x, own.at(-1)!.x + own.at(-1)!.w, level(own[0].n)); }
      else for (const s of spots) box(s.x, s.x + s.w, kind === 'karaoke' ? (s.n === now ? 1 : 0) : kind === 'keys' ? (s.n in strong ? 1 : 0) : level(s.n));
      ctx.globalAlpha = base;
    }
    const plain = i && t.rest ? t.rest.color : spoken.rest ?? t.color;
    for (const s of spots) {
      const own = strong[s.n];
      const k = level(s.n);
      let seen = own === undefined ? dim + (1 - dim) * k : 1;
      let size1 = 1 + grow * (kind === 'keys' ? (own === undefined ? 0 : 1) : own === undefined ? k : Math.max(k, 0.7));
      let lift = 0;
      if (kind === 'karaoke' && s.n === now) seen = 1;
      if (kind === 'show') {
        if (s.n > now) continue;
        const come = clamp((into - at[s.n]) / (seconds || 0.18), 0, 1);
        if (spoken.enter) seen *= Math.min(1, come * 2);
        if (spoken.enter === 'pop') size1 *= Math.max(0.01, 1 + 2.7 * (come - 1) ** 3 + 1.7 * (come - 1) ** 2);
        if (spoken.enter === 'rise') lift = (1 - soft(come)) * size * 0.5;
      }
      const mine = own || color; // of a marked word
      ctx.save();
      ctx.translate(s.x + s.w / 2, y + lift);
      ctx.scale(size1, size1);
      ctx.globalAlpha = base * seen;
      if (t.shadowAlpha > 0) shadow();
      if (t.border && t.borderWidth > 0) {
        ctx.strokeStyle = t.border;
        ctx.lineWidth = t.borderWidth * scale * 2;
        ctx.strokeText(s.word, -s.w / 2, 0);
        ctx.shadowColor = 'transparent';
      }
      const fill = (c: string, alpha: number) => { if (alpha > 0) { ctx.globalAlpha = base * seen * alpha; ctx.fillStyle = c; ctx.fillText(s.word, -s.w / 2, 0); } ctx.shadowColor = 'transparent'; };
      const under = t.gradient && !spoken.rest && !(i && t.rest) ? paint(ctx, t.gradient, -s.x - s.w / 2, -y, l.w, l.h, t.colorAlpha / 100) : rgba(plain, t.colorAlpha / 100);
      if (own !== undefined) fill(mine, 1);
      else {
        // The color of the others stays below while the new one comes, so nothing shines through.
        if (k < 1) { ctx.fillStyle = under; ctx.fillText(s.word, -s.w / 2, 0); ctx.shadowColor = 'transparent'; }
        fill(lit, k);
        if (kind === 'karaoke' && s.n === now) {
          const long = Math.max(0.05, Math.min((at[s.n + 1] ?? end) - at[s.n], 1.2));
          ctx.beginPath();
          ctx.rect(-s.w / 2 - size, -size, size + s.w * clamp((into - at[s.n]) / long, 0, 1), size * 2);
          ctx.clip();
          fill(color, 1);
        }
      }
      ctx.restore();
      const line = spoken.line ? (kind === 'karaoke' ? (s.n === now ? 1 : 0) : kind === 'keys' ? (own === undefined ? 0 : 1) : k) : 0;
      if (line > 0.01) {
        ctx.globalAlpha = base * line;
        ctx.fillStyle = own || lit;
        ctx.fillRect(s.x, y + size * 0.5, s.w * line, size * 0.08);
        ctx.globalAlpha = base;
      }
    }
    n = first + line.length;
  });
  ctx.globalAlpha = base;
}

/** `word` is the number of the word that is said now. */
function drawText(ctx: Ctx, t: TextStyle, scale: number, into = Infinity, word = -1, words?: Said) {
  const l = layoutText(t, scale);
  if (t.back) {
    ctx.fillStyle = t.backAlpha === undefined ? t.back : rgba(t.back, t.backAlpha / 100);
    ctx.beginPath();
    ctx.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, t.bar ? 0 : (l.size * (t.round ?? 18)) / 100);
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
  if (words && wordByWord(t, words)) return drawWords(ctx, t, l, scale, into, words, startOf, shadow);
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
  if (item.shape) return [item.shape.w * unit(W, H), item.shape.h * unit(W, H)];
  if (item.fit === 'stretch') return [W, H];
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
  else if (item.shape || media) [w, h] = baseSize(item, media?.width ?? 1, media?.height ?? 1, W, H);
  w *= item.scale * (item.scaleX ?? 1);
  h *= item.scale * (item.scaleY ?? 1);
  const [dx, dy] = toMiddle(item, w, h, item.turn);
  return { x: item.x * W + dx, y: item.y * H + dy, w, h, turn: item.turn, skewX: item.skewX, skewY: item.skewY };
}
/** A point of the scene as a place in the picture of a clip. Both are 0 to 1. A clip without a picture, like an effect, has the scene. */
export function inPicture(item: Item, media: MediaMeta | undefined, W: number, H: number, x: number, y: number): [number, number] {
  const b = boxOf(item, media, W, H);
  if (!b) return [x, y];
  const [ax, ay, bx, by] = axesOf(b);
  const all = ax * by - ay * bx;
  if (Math.abs(all) < 1e-3) return [9, 9]; // slanted until it is only a line: nothing is in it
  const [dx, dy] = [x * W - b.x, y * H - b.y];
  const [px, py] = [(by * dx - bx * dy) / all / b.w, (ax * dy - ay * dx) / all / b.h];
  return [0.5 + (item.flipX ? -px : px), 0.5 + (item.flipY ? -py : py)];
}
/** The other way round. */
export function onScene(item: Item, media: MediaMeta | undefined, W: number, H: number, x: number, y: number): [number, number] {
  const b = boxOf(item, media, W, H);
  if (!b) return [x, y];
  const [ax, ay, bx, by] = axesOf(b);
  const [px, py] = [(item.flipX ? 0.5 - x : x - 0.5) * b.w, (item.flipY ? 0.5 - y : y - 0.5) * b.h];
  return [(b.x + ax * px + bx * py) / W, (b.y + ay * px + by * py) / H];
}

/* ---------- Color ---------- */

/** A way to look at one clip instead of its picture: only the colors that are chosen, the same in black and white, or what the green screen leaves. */
type Show = boolean | 'matte' | 'key';
/** The last picture with colors. Motion blur draws the same one many times, so it is not made again. Only within one scene, because a video goes on. */
let held: { key: string; from: Source; made: HTMLCanvasElement } | null = null;
/** The same for a clip with effects: it is on the canvas "layer", ready to be put in its place. */
let ready: { key: string; from: Source } | null = null;
/** What masks leave of a picture that is not cropped yet. They are placed in what the crop leaves. */
function placeOf(masks: Mask[], w: number, h: number, { l, t, r, b }: Item['crop'], people?: Finder): HTMLCanvasElement {
  // A soft edge needs no more than this, and it is much less work.
  const s = Math.min(1, 1920 / Math.max(w, h));
  const [pw, ph] = [Math.max(0.05, 1 - l - r) * w * s, Math.max(0.05, 1 - t - b) * h * s];
  const inner = masksTogether(masks, pw, ph, people);
  const out = blank('part', w * s, h * s);
  out.drawImage(inner, l * w * s, t * h * s, pw, ph);
  return out.canvas;
}
/** The picture of a clip with its colors. `px`: pixels of it for one pixel of the 1080 design size. */
function colored(item: Item, source: Source, w: number, h: number, px: number, show: Show, into: number, people?: Finder, crop = NO_CROP): HTMLCanvasElement | null {
  const { chroma, wheels, adjust, grade, filter, filterAmount, parts: all } = item;
  const looking = show === true || show === 'matte';
  // To look at the choice of one part, the others after it only disturb.
  const on = show === 'key' ? [] : (all ?? []).filter((p) => !p.off && p.opacity > 0 && isGraded(p));
  const parts = looking && on.length ? on.slice(0, 1 + on.findIndex((p) => p.id === item.lens?.id)) : on;
  // Grain is another one in every picture of a film.
  const seed = grade?.film?.grain && Number.isFinite(into) ? Math.floor(into * 24 + 1e-3) + 1 : 0;
  const key = JSON.stringify([item.id, w, h, px, show, seed, chroma, wheels, adjust, grade, filter, filterAmount, parts, parts.length && crop]);
  if (held?.key === key && held.from === source) return held.made;
  const more = parts.map((p, i): Part => {
    const masks = shownMasks(p);
    const looked = looking && i === parts.length - 1;
    return {
      wheels: p.wheels, much: looked ? 1 : p.opacity, cut: masks.length && !looked ? () => placeOf(masks, w, h, crop, people) : undefined,
      extra: { adjust: p.adjust, grade: p.grade, filter: p.filter, filterAmount: p.filterAmount, show: looked ? show : undefined, unit: px, seed: p.grade?.film?.grain ? seed || Math.floor(into * 24 + 1e-3) + 1 : 0 },
    };
  });
  const made = recolor(source as TexImageSource, w, h, chroma, wheels, { adjust, grade, filter, filterAmount, show: show === 'key' || parts.length ? undefined : show, key: show === 'key', unit: px, seed, parts: more });
  held = made && { key, from: source, made };
  return made;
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
  if (hasMove(kind)) return STILL; // it is made of the two whole pictures, in drawScene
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
  /** `from`: time since its first moment, or until its last one. */
  const move = ({ kind, seconds, delay = 0, power = 100, ease }: Transition, from: number): Motion | null => {
    const long = Math.min(seconds, length);
    if (from >= long + delay) return null;
    const k = clamp((from - delay) / long, 0, 1);
    const m = motion(kind, ease ? eased({ ease }, k) : k);
    if (power === 100) return m;
    // A small move from the side would be seen as a jump, so it fades as well.
    const p = power / 100;
    return { ...m, alpha: p < 1 && (m.dx || m.dy) ? m.alpha * Math.min(1, k * 2) : m.alpha, dx: m.dx * p, dy: m.dy * p, turn: m.turn * p, blur: m.blur * p, scale: Math.max(0.01, 1 + (m.scale - 1) * p) };
  };
  const into = time - item.at;
  return (tIn && move(tIn, into)) || (tOut && move(tOut, length - into)) || STILL;
}

/** The move of a plugin that this clip is in: how far, 0 to 1. `out`: from the scene with the clip to the one without it. */
function plugMove(item: Item, time: number): { kind: string; k: number; out: boolean } | null {
  const length = lengthOf(item);
  const at = (move: Transition | null | undefined, from: number, out: boolean) => {
    if (!move || !hasMove(move.kind)) return null;
    const long = Math.min(move.seconds, length);
    const { delay = 0, ease } = move;
    if (from >= long + delay) return null;
    const k = clamp((from - delay) / long, 0, 1);
    return { kind: move.kind, k: out ? 1 - (ease ? eased({ ease }, k) : k) : ease ? eased({ ease }, k) : k, out };
  };
  const into = time - item.at;
  return at(item.tIn, into, false) ?? at(item.tOut, length - into, true);
}

/* ---------- Masks ---------- */

const maskBox = (m: Mask, w: number, h: number, x: number, y: number) => new DOMMatrix().translate(x + m.x * w, y + m.y * h).rotate(m.turn).scale((m.w * w) / 2, (m.h * h) / 2);
/** A mask in a picture of w by h whose left upper corner is at x, y. */
function maskPath(m: Mask, w: number, h: number, x = 0, y = 0): Path2D {
  const path = new Path2D();
  path.addPath(new Path2D(shapeLine(m)), maskBox(m, w, h, x, y));
  return path;
}

/** Where the people are in the picture that a mask lies on, over its whole size. Null while it is not known. */
type Finder = (layer: Ctx, w: number, h: number) => void;
/** For a picture of which `crop` is cut off. */
const findPeople = (source: Source, { l, t, r, b }: Item['crop']): Finder => (layer, w, h) => {
  const found = source && personMask(source as HTMLCanvasElement, 0.2);
  if (found) layer.drawImage(found, l * found.width, t * found.height, Math.max(0.05, 1 - l - r) * found.width, Math.max(0.05, 1 - t - b) * found.height, 0, 0, w, h);
};

/** Puts the shape of one mask, with its edge, on a layer. `how` is what it does there. */
function stamp(layer: Ctx, m: Mask, how: GlobalCompositeOperation, w: number, h: number, alpha = 1, people?: Finder) {
  const least = Math.min(w, h);
  const blur = (m.feather / 100) * least * 0.2;
  const room = Math.ceil(blur * 3); // so a soft edge is not cut where the picture ends
  const shape = blank('copy', w + room * 2, h + room * 2);
  const path = maskPath(m, w, h, room, room);
  if (m.shape === 'person') {
    shape.translate(room, room);
    people?.(shape, w, h);
    shape.setTransform(1, 0, 0, 1, 0, 0);
  } else if (m.shape === 'brush') {
    shape.lineJoin = shape.lineCap = 'round';
    shape.lineWidth = Math.max(0.5, (((m.wide ?? 10) + (m.grow ?? 0) * 0.4) / 100) * least);
    shape.stroke(path);
  } else if (isFade(m)) {
    const { canvas } = shape;
    const fade = m.shape === 'linear' ? shape.createLinearGradient(0, -1, 0, 1) : shape.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (let i = 0; i <= 8; i++) { const k = i / 8; fade.addColorStop(k, `rgba(0,0,0,${1 - k * k * (3 - 2 * k)})`); } // begins and ends softly
    const box = maskBox(m, w, h, room, room);
    // The whole canvas, seen from inside the box.
    const [xs, ys] = [[0, canvas.width], [0, canvas.height]];
    const ends = xs.flatMap((x) => ys.map((y) => box.inverse().transformPoint({ x, y })));
    const most = Math.max(...ends.flatMap((p) => [Math.abs(p.x), Math.abs(p.y)])) + 1;
    shape.setTransform(box);
    shape.fillStyle = fade;
    shape.fillRect(-most, -most, most * 2, most * 2);
    shape.setTransform(1, 0, 0, 1, 0, 0);
  } else shape.fill(path);
  if (m.grow && !isLoose(m)) { // a line on the edge makes the shape larger, or takes a part away
    shape.globalCompositeOperation = m.grow > 0 ? 'source-over' : 'destination-out';
    shape.lineJoin = 'round';
    shape.lineWidth = (Math.abs(m.grow) / 100) * least * 0.4;
    shape.stroke(path);
  }
  layer.globalCompositeOperation = how;
  layer.globalAlpha = alpha;
  layer.filter = blur ? `blur(${blur}px)` : 'none';
  layer.drawImage(shape.canvas, -room, -room);
  layer.filter = 'none';
  layer.globalAlpha = 1;
}

const strengthOf = (m: Mask) => clamp(m.opacity ?? 100, 0, 100) / 100;
/** One mask that only cuts. It needs no picture of its own, and its line is known, so a border and a soft edge can follow it. */
const isPlain = (all: Mask[]) => all.length === 1 && !isLoose(all[0]) && all[0].how !== 'sub' && strengthOf(all[0]) === 1;

/** What all masks together leave, as a see-through picture. `all` are those that are switched on. */
function masksTogether(all: Mask[], w: number, h: number, people?: Finder): HTMLCanvasElement {
  const sum = blank('masks', w, h);
  all.forEach((m, i) => {
    if (!i && m.how === 'sub') sum.fillRect(0, 0, w, h); // the first one is taken away from the whole picture
    const one = blank('mask', w, h);
    if (m.invert) { one.fillRect(0, 0, w, h); stamp(one, m, 'destination-out', w, h, 1, people); } else stamp(one, m, 'source-over', w, h, 1, people);
    sum.globalCompositeOperation = m.how === 'sub' ? 'destination-out' : m.how === 'both' && i ? 'destination-in' : 'source-over';
    sum.globalAlpha = strengthOf(m);
    sum.drawImage(one.canvas, 0, 0);
  });
  return sum.canvas;
}

/** Cuts a layer with the masks. `outside`: what they would leave goes away instead. */
function applyMasks(layer: Ctx, all: Mask[], w: number, h: number, outside = false, people?: Finder) {
  if (isPlain(all)) return stamp(layer, all[0], all[0].invert !== outside ? 'destination-out' : 'destination-in', w, h);
  const sum = masksTogether(all, w, h, people);
  layer.globalCompositeOperation = outside ? 'destination-out' : 'destination-in';
  layer.globalAlpha = 1;
  layer.filter = 'none';
  layer.drawImage(sum, 0, 0);
}

/** The see-through picture turned around: full where it was empty. */
function turnedAround(of: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = of;
  const ctx = blank('around', w, h);
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(of, 0, 0);
  return ctx.canvas;
}

/** A border for several masks. They have no common line, so it is found by moving their picture around in a circle. */
function drawRing(ctx: Ctx, all: Mask[], f: Frame, w: number, h: number, people?: Finder) {
  const most = Math.min(1, 1600 / Math.max(w, h));
  const [lw, lh] = [Math.max(1, Math.round(w * most)), Math.max(1, Math.round(h * most))];
  const wide = (f.border / 100) * Math.min(lw, lh) * 0.1;
  const room = f.outside ? Math.ceil(wide) + 1 : 0;
  const shape = masksTogether(all, lw, lh, people);
  const from = f.outside ? shape : turnedAround(shape);
  const ring = blank('ring', lw + room * 2, lh + room * 2);
  for (let i = 0; i < 32; i++) ring.drawImage(from, room + Math.cos((i * Math.PI) / 16) * wide, room + Math.sin((i * Math.PI) / 16) * wide);
  ring.globalCompositeOperation = f.outside ? 'destination-out' : 'destination-in';
  ring.drawImage(shape, room, room);
  ring.globalCompositeOperation = 'source-in';
  ring.fillStyle = f.borderColor;
  ring.fillRect(0, 0, ring.canvas.width, ring.canvas.height);
  ctx.drawImage(ring.canvas, -w / 2 - room / most, -h / 2 - room / most, w + (room * 2) / most, h + (room * 2) / most);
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
function cutFrame(layer: Ctx, f: Frame, w: number, h: number, all: Mask[], people?: Finder) {
  if (all.length && !isPlain(all)) {
    if (!f.soft) return;
    // Several masks: what lies around them is blurred and taken away, so it fades towards their edge.
    const blur = (f.soft / 100) * Math.min(w, h) * 0.06;
    const around = turnedAround(masksTogether(all, w, h, people));
    layer.globalCompositeOperation = 'destination-out';
    layer.globalAlpha = 1;
    layer.filter = `blur(${blur}px)`;
    for (let i = 0; i < 3; i++) layer.drawImage(around, 0, 0);
    layer.filter = 'none';
    return;
  }
  const m = all[0] as Mask | undefined;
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
    const path = maskPath(m!, w, h);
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
function outline(m: Mask | undefined, f: Frame, w: number, h: number): Path2D {
  if (m && !m.invert && m.shape !== 'half') return maskPath(m, w, h, -w / 2, -h / 2);
  const path = new Path2D();
  path.roundRect(-w / 2, -h / 2, w, h, radii(f, w, h));
  return path;
}

function castShadow(ctx: Ctx, f: Frame, least: number) {
  ctx.shadowColor = rgba(f.shadowColor, clamp(f.shadow, 0, 100) / 100);
  ctx.shadowBlur = (f.shadowBlur / 100) * least * 0.25;
  ctx.shadowOffsetX = (f.shadowX / 100) * least * 0.2;
  ctx.shadowOffsetY = (f.shadowY / 100) * least * 0.2;
}

/** The same with the corners pulled to other places. The border goes with the picture, the shadow falls from what is made of it. */
function drawBent(ctx: Ctx, picture: HTMLCanvasElement, item: Item, w: number, h: number) {
  const grid = bentGrid(item.corners!);
  if (!grid) return drawFramed(ctx, picture, item, w, h);
  const f = item.frame;
  const least = Math.min(w, h);
  const fine = picture.width / w;
  const border = !!f && f.border > 0;
  const room = border && f.outside ? (f.border / 100) * least * 0.1 + 1 : 0; // around the picture
  let from = picture;
  if (border) {
    const flat = blank('flat', (w + room * 2) * fine, (h + room * 2) * fine);
    flat.translate(flat.canvas.width / 2, flat.canvas.height / 2);
    flat.scale(fine, fine);
    drawFramed(flat, picture, { ...item, frame: { ...f, shadow: 0 } }, w, h);
    from = flat.canvas;
  }
  const [rx, ry] = [room / w, room / h];
  const ends = [[-rx, -ry], [1 + rx, -ry], [1 + rx, 1 + ry], [-rx, 1 + ry]].map(([x, y]) => through(grid, x, y));
  // Never more than a part of this around it: a corner that is nearly in one line with others would be endlessly far away.
  const side = (all: number[]) => [clamp(Math.min(...all), -4, 5), clamp(Math.max(...all), -4, 5)];
  const [[l, r], [t, b]] = [side(ends.map((p) => p[0])), side(ends.map((p) => p[1]))];
  const [bw, bh] = [(r - l) * w, (b - t) * h];
  const size = Math.min(fine, 4096 / Math.max(bw, bh));
  const inverse = back(grid);
  const made = inverse && bentPicture(from, Math.max(1, Math.round(bw * size)), Math.max(1, Math.round(bh * size)), times(sized(1 / (1 + rx * 2), 1 / (1 + ry * 2), rx / (1 + rx * 2), ry / (1 + ry * 2)), times(inverse, sized(r - l, b - t, l, t))));
  held = null; // the colors are made on the same canvas
  if (!made) return drawFramed(ctx, picture, item, w, h); // no graphics card: better flat than not there
  ctx.save();
  if (f && f.shadow > 0) castShadow(ctx, f, least);
  ctx.drawImage(made, (l - 0.5) * w, (t - 0.5) * h, bw, bh);
  ctx.restore();
}

/** Puts the finished picture on the scene with its shadow and border. */
function drawFramed(ctx: Ctx, picture: CanvasImageSource, item: Item, w: number, h: number) {
  const f = item.frame;
  if (!hasFrame(f)) { ctx.drawImage(picture, -w / 2, -h / 2, w, h); return; }
  const least = Math.min(w, h);
  if (f.shadow > 0) {
    ctx.save();
    castShadow(ctx, f, least);
    ctx.drawImage(picture, -w / 2, -h / 2, w, h);
    ctx.restore();
  } else ctx.drawImage(picture, -w / 2, -h / 2, w, h);
  const masks = shownMasks(item);
  if (f.border > 0 && masks.length && !isPlain(masks)) {
    ctx.save();
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-over';
    drawRing(ctx, masks, f, w, h);
    ctx.restore();
  } else if (f.border > 0) {
    const path = outline(masks[0], f, w, h);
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

/** The picture of a shape, as sharp as it is shown. The next one uses the same canvas. */
function drawShape(item: Item, W: number, H: number): HTMLCanvasElement {
  const s = item.shape!;
  const [w, h] = baseSize(item, 1, 1, W, H);
  const most = Math.min(Math.max(item.scale * Math.max(item.scaleX ?? 1, item.scaleY ?? 1), 0.1), (W * 3) / w, (H * 3) / h);
  const [cw, ch] = [Math.max(1, Math.round(w * most)), Math.max(1, Math.round(h * most))];
  const ctx = blank('shape', cw, ch);
  const outline = new Path2D(outlineOf(s, cw, ch));
  if (s.fill) { ctx.fillStyle = s.gradient ? paint(ctx, s.gradient, cw / 2, ch / 2, cw, ch) : s.color; ctx.fill(outline); }
  if (s.line > 0) { // twice as wide and cut at the edge, so all of it lies inside
    ctx.clip(outline);
    ctx.strokeStyle = s.lineColor;
    ctx.lineWidth = s.line * 2 * unit(W, H) * most;
    ctx.stroke(outline);
  }
  held = null;
  ready = null;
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

function drawItem(ctx: Ctx, item: Item, media: MediaMeta | undefined, source: Source, m: Motion, W: number, H: number, into = Infinity, person: HTMLCanvasElement | null = null, show: Show = false, small = false) {
  if (!item.text && !source) return;
  if (item.gradeOff && !show) item = ungraded(item);
  if (m.alpha <= 0 || m.scale <= 0) return;
  const u = unit(W, H);
  ctx.save();
  if (m.shape && m.shape.k < 1) ctx.clip(shapePath(m.shape.kind, m.shape.k, W, H));
  ctx.globalAlpha = item.opacity * m.alpha;
  ctx.globalCompositeOperation = item.blend as GlobalCompositeOperation;
  ctx.translate((item.x + m.dx) * W, (item.y + m.dy) * H);
  ctx.rotate(((item.turn + m.turn) * Math.PI) / 180);
  if (m.flat !== 1) ctx.scale(m.flat, 1);
  if (item.skewX || item.skewY) ctx.transform(...axesOf({ turn: 0, skewX: item.skewX, skewY: item.skewY }), 0, 0);
  const [scaleX, scaleY] = [item.scale * m.scale * (item.scaleX ?? 1), item.scale * m.scale * (item.scaleY ?? 1)];
  if (scaleX <= 0 || scaleY <= 0) { ctx.restore(); return; }
  const css = m.blur ? `blur(${m.blur * u}px)` : 'none'; // of a transition, not of the clip

  /** From the anchor point, around which it is turned and sized, to its middle. */
  const middle = (w: number, h: number) => ctx.translate(...toMiddle({ ax: item.ax, ay: item.ay }, w, h, 0));

  if (item.text) {
    if (item.ax !== undefined) { const l = layoutText(item.text, u); middle(l.w * scaleX, l.h * scaleY); }
    ctx.scale(item.flipX ? -scaleX : scaleX, item.flipY ? -scaleY : scaleY);
    ctx.filter = css;
    const word = item.text.spoken ? wordAt(item, into) : -1;
    const words = item.text.spoken || item.strong ? { at: timesOf(item), end: lengthOf(item), strong: item.strong } : undefined;
    const effects = shownEffects(item);
    if (isGraded(item) || effects.length) {
      // The words alone on a picture as large as the scene, so its colors can be changed. Effects are drawn on it too.
      const layer = blank('words', W, H);
      layer.setTransform(ctx.getTransform());
      drawText(layer, item.text, u, into, word, words);
      layer.resetTransform(); // the effects work on the whole canvas
      ctx.resetTransform();
      const made = isGraded(item) && colored(item, layer.canvas, W, H, u, false, into);
      if (made && effects.length) { layer.reset(); layer.drawImage(made, 0, 0); }
      runEffects(layer, effects, into, W, H, true, true);
      ctx.drawImage((!effects.length && made) || layer.canvas, 0, 0);
      held = null; // the next text uses the same canvas
    } else drawText(ctx, item.text, u, into, word, words);
    ctx.restore();
    return;
  }

  let [sw, sh] = sizeOf(source, media);
  const [bw, bh] = baseSize(item, sw, sh, W, H);
  const w = bw * scaleX;
  const h = bh * scaleY;
  const effects = shownEffects(item);
  const bent = isBent(item.corners);
  const put = bent ? drawBent : drawFramed;
  const people = findPeople(source, item.crop);
  // Effects are much work, and a clip that is smeared is drawn many times in one scene.
  const key = effects.length ? JSON.stringify([item.id, w, h, show, css, into, item.crop, item.chroma, item.wheels, item.adjust, item.grade, item.filter, item.filterAmount, item.parts, effects, item.masks, item.frame, item.person]) : '';
  if (key && ready?.key === key && ready.from === source) {
    middle(w, h);
    ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);
    put(ctx, kept.layer!.canvas, item, w, h);
    ctx.restore();
    return;
  }
  ready = null;
  const from = source;
  if (item.chroma || isGraded(item)) {
    if (small) [source, sw, sh] = shrunk(source, sw, sh, Math.max(w / (Math.max(0.05, 1 - item.crop.l - item.crop.r) * sw), h / (Math.max(0.05, 1 - item.crop.t - item.crop.b) * sh)));
    const keyed = colored(item, source, sw, sh, (u * Math.max(0.05, 1 - item.crop.l - item.crop.r) * sw) / w, show, into, findPeople(from, NO_CROP), item.crop);
    if (keyed) { source = keyed; sw = keyed.width; sh = keyed.height; }
  }
  const { l, t, r, b } = item.crop;
  const part = [l * sw, t * sh, Math.max(0.05, 1 - l - r) * sw, Math.max(0.05, 1 - t - b) * sh] as const;
  middle(w, h);
  ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);

  const masks = shownMasks(item);
  if (!masks.length && !person && !effects.length && !hasFrame(item.frame) && !bent) {
    ctx.filter = css;
    ctx.drawImage(source!, ...part, -w / 2, -h / 2, w, h);
  } else {
    // A mask cuts the picture, so it is first drawn alone.
    const most = Math.min(1, (W * 2) / w, (H * 2) / h); // the same shape, so round corners stay round
    const lw = Math.max(1, Math.round(w * most));
    const lh = Math.max(1, Math.round(h * most));
    const layer = blank('layer', lw, lh);
    layer.filter = css;
    layer.drawImage(source!, ...part, 0, 0, lw, lh);
    layer.filter = 'none';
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
    // A picture without holes stays without them: a blur has no soft edge then.
    runEffects(layer, effects, into, lw, lh, !!item.chroma || !!person || (item.type === 'image' && !/\.(jpe?g|bmp)$/i.test(media?.name ?? '')), true);
    if (masks.length) applyMasks(layer, masks, layer.canvas.width, layer.canvas.height, false, people);
    if (item.frame) cutFrame(layer, item.frame, layer.canvas.width, layer.canvas.height, masks, people);
    put(ctx, layer.canvas, item, w, h);
    if (key) ready = { key, from };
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
    data.data[i] = data.data[i + 1] = data.data[i + 2] = random(i) * 255;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return (noise = ctx.canvas);
}
/** The same time always gives the same number, so a paused frame does not change. */
const random = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** These only paint over the picture. On a clip with holes they must not fill them. */
const PAINTS = new Set(['flare', 'vignette', 'grain', 'bars', 'flash', 'scan', 'vhs', 'old', 'strobe', 'spot', 'leak', 'snow', 'rain', 'confetti']);
/** These can cut holes in the picture. */
const cutsHoles = ({ kind }: Effect) => kind === 'key' || isPlugged(kind);
/** One after the other. `cut`: the picture of one clip, which keeps its shape. `ground`: what is seen through a hole in the whole scene. */
function runEffects(ctx: Ctx, effects: Effect[], t: number, w: number, h: number, open: boolean, cut = false, ground?: HTMLCanvasElement) {
  for (const e of effects) {
    const shape = open && cut && PAINTS.has(e.kind) ? blank('whole', w, h) : null;
    shape?.drawImage(ctx.canvas, 0, 0);
    applyEffect(ctx, e, t, w, h, open);
    if (ground && cutsHoles(e)) { // at once, so the next effect has a whole picture again
      ctx.globalCompositeOperation = 'destination-over';
      ctx.drawImage(ground, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (!shape) continue;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(shape.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** `open`: the scene is see-through. There a changed picture takes the place of the old one, which would show beside it. */
function applyEffect(ctx: Ctx, effect: Omit<Effect, 'id'>, t: number, W: number, H: number, open: boolean) {
  const { kind, x = 0.5, y = 0.5 } = effect;
  const a = effect.amount / 100;
  if (!a || (a < 0 && !infoOf(kind)?.both)) return;
  if (isOnCard(kind)) {
    const made = onCard(ctx.canvas, effect, t);
    held = null; // the colors are made on the same canvas
    if (!made) return;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(made, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    return;
  }
  const u = unit(W, H);
  // A little more, so a time that is one step in the preview is not the step before it in the file.
  const step = (each: number) => Math.floor(t * each + 1e-3);
  const tick = step(12);
  const copy = () => { const c = blank('copy', W, H); c.drawImage(ctx.canvas, 0, 0); return c.canvas; };
  const clear = () => { if (open) ctx.clearRect(0, 0, W, H); };
  /** Takes away as much of the old picture as the new one covers. */
  const fade = (left: number, wide: number) => { if (!open) return; ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = a; ctx.fillRect(left, 0, wide, H); ctx.restore(); };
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
        const one = blank('fx', W, H);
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
      for (let i = 0; i < 3; i++) if (random(tick + i * 17) > 0.45) ctx.fillRect(random(step(3) + i * 31) * W, 0, 1.5 * u, H);
      ctx.fillStyle = `rgba(20,10,0,${0.7 * a})`;
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(random(tick + i * 5) * W, random(tick + i * 11) * H, (1 + random(tick + i) * 5) * u, 0, 7); ctx.fill(); }
      break;
    }
    case 'strobe': if (step(8) % 2) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(0, 0, W, H); } break;
    case 'rush': {
      const c = copy();
      for (let i = 1; i <= 8; i++) {
        const s = 1 + 0.035 * a * i;
        ctx.globalAlpha = 1 / (i + 1);
        ctx.drawImage(c, (W - W * s) * x, (H - H * s) * y, W * s, H * s);
      }
      break;
    }
    case 'kaleido': {
      const c = copy();
      fade(0, W);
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
      const soft = blank('fx', W, H);
      soft.filter = `blur(${22 * a * u}px)`;
      soft.drawImage(c, 0, 0);
      soft.filter = 'none';
      soft.globalCompositeOperation = 'destination-in';
      const g = soft.createRadialGradient(W * x, H * y, Math.min(W, H) * 0.25, W * x, H * y, Math.min(W, H) * 0.55);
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
      fade(W / 2, W / 2);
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
/** What the preview may do with less care than an export. `small`: colors are made at the shown size. `blurs`: pictures for each motion blur. `matte`: what `show` has chosen is white and everything else black. `key`: of this clip only what its green screen leaves, white on black. */
export interface Fast { small?: boolean; blurs?: number; matte?: boolean; key?: string }
/** Where a clip is while the shutter is open. Null when it stands still, so there is nothing to smear. */
function smeared(item: Item, time: number, smear: number, blurs: number): { own: Item; m: Motion }[] | null {
  const open = (smear / 100) / 10; // seconds
  const last = endOf(item) - 1e-4;
  const poses = Array.from({ length: blurs }, (_, i) => {
    const at = Math.min(last, Math.max(item.at, time + open * (i / (blurs - 1) - 0.5)));
    return { own: posed(item, at), m: motionAt(item, at) };
  });
  const place = ({ own, m }: (typeof poses)[number]) => [own.x + m.dx, own.y + m.dy, own.scale * m.scale * (own.scaleX ?? 1), own.scale * m.scale * (own.scaleY ?? 1), (own.turn + m.turn) / 90, (own.skewX ?? 0) / 90, (own.skewY ?? 0) / 90];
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
      if (item.tIn && !item.caption && time - item.at < item.tIn.seconds) {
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
  held = null;
  const all: Item = { ...item, ...PLAIN_SHAPE, gradeOff: undefined, x: 0.5, y: 0.5, ax: undefined, ay: undefined, scale: 1, turn: 0, fit: 'fill', crop: { l: 0, t: 0, r: 0, b: 0 }, blend: 'source-over', opacity: 1, masks: undefined, effects: undefined, chroma: undefined, frame: undefined };
  drawItem(ctx, all, undefined, source, STILL, ctx.canvas.width, ctx.canvas.height);
}

/** Everything on an effect layer: its colors, its effects, how strong it is, how it blends and where. */
function adjustScene(ctx: Ctx, item: Item, t: number, W: number, H: number, open: boolean, show: Show, ground?: HTMLCanvasElement) {
  const effects = shownEffects(item);
  const graded = isGraded(item) && (!item.gradeOff || !!show);
  const masks = shownMasks(item);
  // People are looked for in the scene as it was before this layer changed it.
  const seen = masks.some((m) => m.shape === 'person') || item.parts?.some((p) => shownMasks(p).some((m) => m.shape === 'person')) ? blank('people', W, H) : null;
  seen?.drawImage(ctx.canvas, 0, 0);
  const people = seen ? findPeople(seen.canvas, NO_CROP) : undefined;
  if ((!effects.length && !graded) || item.opacity <= 0) return;
  const normal = item.blend === 'source-over';
  if (!graded && normal && item.opacity >= 1) {
    const before = masks.length ? blank('before', W, H) : null;
    before?.drawImage(ctx.canvas, 0, 0);
    runEffects(ctx, effects, t, W, H, open, false, ground);
    if (before) { // outside of the shape the picture stays as it was
      applyMasks(before, masks, W, H, true, people);
      if (open) { applyMasks(ctx, masks, W, H, false, people); ctx.globalCompositeOperation = 'lighter'; }
      ctx.drawImage(before.canvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    return;
  }
  // The scene once more, changed, and then as strong as wanted over the old one.
  const layer = blank('adjust', W, H);
  held = null;
  layer.drawImage((graded && colored(item, ctx.canvas, W, H, unit(W, H), show, t, people)) || ctx.canvas, 0, 0);
  held = null;
  runEffects(layer, effects, t, W, H, open, false, ground);
  if (masks.length) applyMasks(layer, masks, W, H, false, people);
  ctx.save();
  ctx.globalAlpha = Math.min(1, item.opacity);
  if (open && normal) { // where the scene is see-through, both together must not be more than one of them
    const hole = blank('before', W, H);
    hole.fillRect(0, 0, W, H);
    if (masks.length) applyMasks(hole, masks, W, H, false, people);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(hole.canvas, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
  } else ctx.globalCompositeOperation = item.blend as GlobalCompositeOperation;
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.restore();
}

/** `show`: of this clip only the colors that "one color only" has chosen keep their color. */
export function drawScene(ctx: Ctx, p: Project, time: number, mediaOf: (id?: string) => MediaMeta | undefined, sourceOf: (item: Item) => Source, show?: string, { small = false, blurs = BLURS, matte, key }: Fast = {}) {
  const shown = (item: Item): Show => (item.id === key ? 'key' : item.id === show && (!matte || 'matte'));
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.reset();
  held = ready = null;
  ctx.fillStyle = p.background.kind === 'gradient' && p.background.gradient ? paint(ctx, p.background.gradient, W / 2, H / 2, W, H) : p.background.color;
  ctx.fillRect(0, 0, W, H);
  const list = itemsAt(p, time);

  if (p.background.kind === 'blur') {
    const lowest = list.find((d) => (d.item.type === 'video' || d.item.type === 'image') && d.time === time);
    const source = lowest && sourceOf(lowest.item);
    if (lowest && source) {
      const own = posed(lowest.item, time);
      const back: Item = { ...own, ...PLAIN_SHAPE, auto: undefined, masks: undefined, effects: undefined, frame: undefined, chroma: undefined, person: undefined, fit: 'fill', x: 0.5, y: 0.5, ax: undefined, ay: undefined, scale: 1.15, turn: 0, opacity: 1, blend: 'source-over', adjust: { ...own.adjust, blur: 100, sharpness: 0 } };
      drawItem(ctx, back, mediaOf(back.media), steadied(own, source, time - own.at), STILL, W, H, Infinity, null, false, small);
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.fillRect(0, 0, W, H);
    }
  }

  const open = p.background.color === 'transparent';
  // The background alone. An effect layer that takes a color out of the whole scene shows it there, not nothing.
  const ground = !open && list.some(({ item }) => item.type === 'effect' && shownEffects(item).some(cutsHoles)) ? blank('ground', W, H) : null;
  ground?.drawImage(ctx.canvas, 0, 0);
  let light = 0;
  const broken: { kind: string; amount: number }[] = [];
  /** `alone`: on an empty canvas, so its blend mode is for later. */
  const drawClip = (ctx: Ctx, { item, time: at, next }: Drawn, alone = false) => {
    const m = next ? leaving(next.tIn!.kind, (time - next.at) / next.tIn!.seconds) : motionAt(item, time);
    const [now, media] = [posed(item, at), mediaOf(item.media)];
    const own = alone ? { ...now, blend: 'source-over' } : now;
    const source = item.text ? null : own.shape ? drawShape(own, W, H) : steadied(own, sourceOf(item), at - item.at);
    const person = own.person && source ? personMask(source as HTMLCanvasElement, own.person.soft / 100, own.person.by === 'best') : null;
    const way = own.smear && !next ? smeared(item, time, own.smear, blurs) : null;
    if (way) {
      const sum = blank('sum', W, H);
      sum.globalCompositeOperation = 'lighter'; // adds up, so the parts together are the average
      sum.globalAlpha = 1 / way.length;
      for (const p of way) {
        const one = blank('one', W, H);
        drawItem(one, { ...p.own, blend: 'source-over' }, media, source, p.m, W, H, at - item.at, person, shown(item), small);
        sum.drawImage(one.canvas, 0, 0);
      }
      ctx.globalCompositeOperation = own.blend as GlobalCompositeOperation;
      ctx.drawImage(sum.canvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      return;
    }
    // Each copy is a little weaker, so together they are the average of all.
    const copies = m.smear ? 12 : 1;
    for (let i = 0; i < copies; i++) {
      const dx = copies > 1 ? m.dx + m.smear! * (i / (copies - 1) - 0.5) : m.dx;
      drawItem(ctx, own, media, source, { ...m, dx, alpha: m.alpha / (i + 1) }, W, H, at - item.at, person, shown(item), small);
    }
    light = Math.max(light, m.light ?? 0);
    if (m.break && m.break.amount > 1) broken.push(m.break);
  };
  const mattes = mattesOf(p, list.filter((d) => !d.next).map((d) => d.item));
  const hidden = new Set([...mattes.values()].map((i) => i.id));
  /** The scene below a clip that comes in with a move of a plugin. The clip before it is not in it. */
  let under: Ctx | null = null;
  const keepUnder = () => { under = blank('under', W, H); under.drawImage(ctx.canvas, 0, 0); };
  for (const d of list) {
    const { item } = d;
    if (hidden.has(item.id)) continue;
    if (d.next && hasMove(d.next.tIn!.kind)) keepUnder();
    const move = !d.next && item.type !== 'effect' && !mattes.has(item.id) ? plugMove(item, time) : null;
    if (move) {
      if (!under || move.out) keepUnder();
      const to = blank('to', W, H);
      to.drawImage(under!.canvas, 0, 0);
      drawClip(move.out ? ctx : to, d);
      held = null;
      const made = movedOnCard(ctx.canvas, to.canvas, move.kind, move.k, time - item.at);
      held = null;
      if (made) { ctx.globalCompositeOperation = 'copy'; ctx.drawImage(made, 0, 0); ctx.globalCompositeOperation = 'source-over'; } else { ctx.globalAlpha = move.k; ctx.drawImage(to.canvas, 0, 0); ctx.globalAlpha = 1; }
      under = null;
      continue;
    }
    const from = mattes.get(item.id);
    if (item.type === 'effect') adjustScene(ctx, posed(item, time), time - item.at, W, H, open, shown(item), ground?.canvas);
    else if (!from) drawClip(ctx, d);
    else {
      const [layer, matte] = [blank('inside', W, H), blank('matte', W, H)];
      drawClip(layer, d, true);
      drawClip(matte, { item: from, time }, true);
      const { by, invert } = item.matte!;
      layer.globalCompositeOperation = invert ? 'destination-out' : 'destination-in';
      layer.drawImage((by === 'light' && brightness(matte.canvas)) || matte.canvas, 0, 0);
      held = null; // the brightness is made on the same canvas as the colors
      ctx.globalCompositeOperation = valueAt<string>(item, 'blend', d.time) as GlobalCompositeOperation;
      ctx.drawImage(layer.canvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  for (const { kind, amount } of broken) applyEffect(ctx, { ...newEffect(kind), amount }, time, W, H, open);
  if (light) { ctx.globalCompositeOperation = open ? 'source-atop' : 'source-over'; ctx.fillStyle = `rgba(255,255,255,${light})`; ctx.fillRect(0, 0, W, H); }
}
