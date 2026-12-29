// The own guide lines of a project: lines over the preview that clips snap to. They are never drawn in the video.
import { axesOf } from './arrange.ts';
import type { Project } from './project.ts';

/** `x` are standing lines, `y` are lying ones. Places are parts of the picture, 0 to 1. */
export interface Guides { x: number[]; y: number[] }
export type Way = keyof Guides;

export const guidesOf = (p: Project): Guides => p.guides ?? { x: [], y: [] };

/** Puts a line at a new place. Without an index it is a new line. Outside of the picture it is gone. */
export function setGuide(p: Project, way: Way, index: number | null, at: number): Project {
  const all = guidesOf(p);
  if (index === null && (at < 0 || at > 1)) return p;
  const list = index === null ? [...all[way], at] : all[way].flatMap((v, i) => (i !== index ? [v] : at < 0 || at > 1 ? [] : [at]));
  return { ...p, guides: { ...all, [way]: list } };
}
export const clearGuides = (p: Project): Project => (p.guides && (p.guides.x.length || p.guides.y.length) ? { ...p, guides: undefined } : p);

/** The two sides of a turned box, as the half of its whole width and height. */
export function halfOf(w: number, h: number, turn: number, skewX = 0, skewY = 0): [number, number] {
  const [a, b, c, d] = axesOf({ turn, skewX, skewY }).map(Math.abs);
  return [(w * a + h * c) / 2, (w * b + h * d) / 2];
}

/**
 * How far a clip has to go so that its middle or one of its sides lies on a line, and that line. Null when none is near.
 * The middle of the picture catches only the middle of the clip.
 */
export function snapBy(middle: number, half: number, lines: readonly number[], near: number): { by: number; line: number } | null {
  let best: { by: number; line: number } | null = null;
  const look = (by: number, line: number) => { if (Math.abs(by) < Math.min(near, Math.abs(best?.by ?? Infinity))) best = { by, line }; };
  look(0.5 - middle, 0.5);
  for (const line of lines) for (const side of [0, -half, half]) look(line - middle - side, line);
  return best;
}
