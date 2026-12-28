// Colors that go over into each other, for the background and for texts. The angle is counted as in CSS: 0 goes up, 90 to the right.
import { fromRgb, toRgb, type Three } from './colors.ts';

export interface GradientStop { at: number; color: string } // at: 0 to 100
export interface Gradient { shape: 'line' | 'circle'; angle: number; stops: GradientStop[] }

export const MOST_COLORS = 6;

/** The first gradient of something that had one color: from this color to a second one. */
export const startGradient = (color: string, second: string): Gradient => ({ shape: 'line', angle: 90, stops: [{ at: 0, color }, { at: 100, color: second }] });

const sorted = (g: Gradient): GradientStop[] => [...g.stops].sort((a, b) => a.at - b.at);

export function colorAt(g: Gradient, at: number): string {
  const all = sorted(g);
  const next = all.findIndex((s) => s.at > at);
  if (next === 0) return all[0].color;
  if (next < 0) return all[all.length - 1].color;
  const [a, b] = [all[next - 1], all[next]];
  const k = (at - a.at) / (b.at - a.at);
  const [from, to] = [toRgb(a.color), toRgb(b.color)];
  return fromRgb(from.map((v, i) => Math.round(v + (to[i] - v) * k)) as Three).toUpperCase();
}

/** Adds a color where there was none yet, so the picture stays the same until it is changed. Null when there are enough. */
export const addStop = (g: Gradient, at: number): Gradient | null =>
  (g.stops.length >= MOST_COLORS ? null : { ...g, stops: [...g.stops, { at: Math.round(at), color: colorAt(g, at) }] });
export const changeStop = (g: Gradient, index: number, change: Partial<GradientStop>): Gradient => ({ ...g, stops: g.stops.map((s, i) => (i === index ? { ...s, ...change } : s)) });
/** Two colors always stay. */
export const removeColor = (g: Gradient, index: number): Gradient => (g.stops.length <= 2 ? g : { ...g, stops: g.stops.filter((_, i) => i !== index) });

const list = (g: Gradient) => sorted(g).map((s) => `${s.color} ${s.at}%`).join(', ');
export const toCss = (g: Gradient) => (g.shape === 'circle' ? `radial-gradient(circle, ${list(g)})` : `linear-gradient(${g.angle}deg, ${list(g)})`);
/** The colors from left to right, whatever the shape: for the strip that shows where they are. */
export const toStrip = (g: Gradient) => `linear-gradient(90deg, ${list(g)})`;

/** The two ends of the line through the middle of a box, so that its corners have the first and the last color. */
export function lineOf(angle: number, w: number, h: number): [x1: number, y1: number, x2: number, y2: number] {
  const a = (angle * Math.PI) / 180;
  const half = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
  const [x, y] = [Math.sin(a) * half, -Math.cos(a) * half];
  return [-x, -y, x, y];
}

/** For a canvas: fills a box around the point `cx`, `cy`. */
export function paint(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, g: Gradient, cx: number, cy: number, w: number, h: number, alpha = 1): CanvasGradient {
  const [x1, y1, x2, y2] = lineOf(g.angle, w, h);
  const fill = g.shape === 'circle' ? ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) / 2) : ctx.createLinearGradient(cx + x1, cy + y1, cx + x2, cy + y2);
  for (const s of sorted(g)) fill.addColorStop(Math.max(0, Math.min(1, s.at / 100)), `rgba(${toRgb(s.color).join(',')},${alpha})`);
  return fill;
}
