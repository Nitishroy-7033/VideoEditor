/** The edge of a source as numbers: round corners, soft edge, border and shadow. The same rules as `drawFramed` in src/engine/draw.ts, so a recorded clip looks as it did live. */
import { hasFrame, NO_FRAME, type Frame } from '../../model/project.ts';
import type { Place } from './scene.ts';

/** All lengths are parts of the shorter side of the box. */
export interface Edge {
  /** Top left, top right, bottom right, bottom left. */
  corners: [number, number, number, number];
  /** How far the soft edge is blurred, and how much smaller the shape is for it. */
  blur: number; inset: number;
  line: number; lineColor: string;
  /** The shadow: how dark, how far it is blurred, and where it falls. */
  cast: number; spread: number; dx: number; dy: number; castColor: string;
}
const part = (v: number, most = 100) => Math.min(most, Math.max(0, v)) / 100;

/** Null: it changes nothing. */
export function edgeOf(frame?: Frame): Edge | null {
  if (!hasFrame(frame)) return null;
  const f = { ...NO_FRAME, ...frame };
  const blur = part(f.soft) * 0.12;
  return {
    corners: (f.corners ?? [f.round, f.round, f.round, f.round]).map((c) => part(c) / 2) as Edge['corners'],
    blur, inset: blur * 1.5, line: part(f.border) * 0.1, lineColor: f.borderColor,
    // The blur of a shadow on a canvas is two times how far it spreads.
    cast: part(f.shadow), spread: part(f.shadowBlur) * 0.125, dx: (f.shadowX / 100) * 0.2, dy: (f.shadowY / 100) * 0.2, castColor: f.shadowColor,
  };
}

/** The shadow falls the same way however the box is turned or mirrored. This gives its direction as seen from inside the box. */
export function shiftIn({ turn = 0, flipX, flipY }: Pick<Place, 'turn' | 'flipX' | 'flipY'>, dx: number, dy: number): [number, number] {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return [(flipX ? -1 : 1) * (dx * c + dy * s), (flipY ? -1 : 1) * (dy * c - dx * s)];
}
