// Shapes that stay shapes: their size, colors and form can be changed on the timeline, and get keyframes.
import type { Gradient } from './gradient.ts';
import { shapeLine } from './masks.ts';

export type ShapeKind = 'rect' | 'circle' | 'polygon' | 'star' | 'heart' | 'arrow' | 'bubble';
/** Lengths are in pixels of the 1080 design size, like the size of a text. */
export interface Shape {
  kind: ShapeKind;
  w: number;
  h: number;
  fill: boolean;
  /** Stays while there is a gradient. */
  color: string;
  gradient?: Gradient;
  lineColor: string;
  /** How wide the line is. It lies inside the shape. 0: no line. */
  line: number;
  /** Of a box and a bubble: 0 to 100, as part of half the shorter side. */
  round: number;
  /** Of a polygon and a star. */
  sides: number;
  /** Of a star: how far its inner corners are from the middle, 5 to 95. */
  inner: number;
}

export const SHAPE_KINDS: Record<ShapeKind, string> = { rect: 'Rectangle', circle: 'Circle', polygon: 'Polygon', star: 'Star', heart: 'Heart', arrow: 'Arrow', bubble: 'Speech bubble' };

const START = { fill: true, lineColor: '#FFFFFF', line: 0, round: 0, sides: 5, inner: 42 };
/** The shapes of the library by name. */
const READY: Record<string, Partial<Shape> & Pick<Shape, 'kind' | 'w' | 'h'>> = {
  Rectangle: { kind: 'rect', w: 800, h: 450 },
  Rounded: { kind: 'rect', w: 800, h: 450, round: 30 },
  Circle: { kind: 'circle', w: 600, h: 600 },
  Ring: { kind: 'circle', w: 600, h: 600, fill: false, line: 50 },
  Triangle: { kind: 'polygon', w: 600, h: 540, sides: 3 },
  Star: { kind: 'star', w: 600, h: 570 },
  Heart: { kind: 'heart', w: 600, h: 540 },
  Arrow: { kind: 'arrow', w: 800, h: 400 },
  Bubble: { kind: 'bubble', w: 800, h: 600, round: 35 },
  Line: { kind: 'rect', w: 1000, h: 24, round: 100 },
  Frame: { kind: 'rect', w: 1600, h: 900, fill: false, line: 40 },
};
/** A shape of the library in this color. Undefined for one that is a picture. */
export function readyShape(name: string, color: string): Shape | undefined {
  const own = READY[name];
  return own && { ...START, color, ...own, lineColor: own.line ? color : START.lineColor };
}

const n = (v: number) => Number(v.toFixed(3));
const box = (w: number, h: number, r: number) => (r <= 0 ? `M0 0H${n(w)}V${n(h)}H0Z`
  : `M${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(h)}H${n(r)}A${n(r)} ${n(r)} 0 0 1 0 ${n(h - r)}V${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z`);
/** Points that fill a box of this size, whatever they span themselves. */
function filled(points: [number, number][], w: number, h: number): string {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [l, t] = [Math.min(...xs), Math.min(...ys)];
  const [sx, sy] = [w / (Math.max(...xs) - l), h / (Math.max(...ys) - t)];
  return `M${points.map(([x, y]) => `${n((x - l) * sx)} ${n((y - t) * sy)}`).join('L')}Z`;
}

/** The outline as an SVG path in a box from 0 to `w` and `h`. */
export function outlineOf(s: Shape, w: number, h: number): string {
  const r = (Math.min(w, h) / 2) * (Math.max(0, Math.min(100, s.round)) / 100);
  const sides = Math.round(Math.max(3, Math.min(24, s.sides)));
  switch (s.kind) {
    case 'circle': return `M${n(w)} ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 1 0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 1 ${n(w)} ${n(h / 2)}Z`;
    case 'polygon': case 'star': {
      const star = s.kind === 'star';
      const inner = Math.max(5, Math.min(95, s.inner)) / 100;
      const count = star ? sides * 2 : sides;
      return filled(Array.from({ length: count }, (_, i) => {
        const a = (i * 2 * Math.PI) / count - Math.PI / 2;
        const far = star && i % 2 ? inner : 1;
        return [Math.cos(a) * far, Math.sin(a) * far];
      }), w, h);
    }
    // Half of the head of the arrow is as long as it is high, so it keeps its form when the arrow gets longer.
    case 'arrow': { const head = Math.min(w, h * 0.75); return `M0 ${n(h * 0.325)}H${n(w - head)}V0L${n(w)} ${n(h / 2)}L${n(w - head)} ${n(h)}V${n(h * 0.675)}H0Z`; }
    case 'bubble': {
      const body = h * 0.8;
      const c = Math.min(r, body / 2, w / 4);
      const [a, b] = [w * 0.23, w * 0.42];
      return `M${n(c)} 0H${n(w - c)}Q${n(w)} 0 ${n(w)} ${n(c)}V${n(body - c)}Q${n(w)} ${n(body)} ${n(w - c)} ${n(body)}H${n(b)}L${n(a)} ${n(h)}V${n(body)}H${n(c)}Q0 ${n(body)} 0 ${n(body - c)}V${n(c)}Q0 0 ${n(c)} 0Z`;
    }
    case 'heart': return heart(w, h);
    default: return box(w, h, r);
  }
}
/** The heart of the masks, moved and sized until it fills the box. */
function heart(w: number, h: number): string {
  const [half, top] = [1.08161, 0.93479]; // how far its curves reach to the side and up
  let i = 0;
  return shapeLine({ shape: 'heart' }).replace(/-?\d*\.?\d+/g, (v) => { const p = Number(v); return String(n(i++ % 2 ? ((p + top) / (1 + top)) * h : ((p + half) / (2 * half)) * w)); });
}
