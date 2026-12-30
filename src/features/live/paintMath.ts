// The numbers for paint.ts, apart from the graphics card so they can be tested: the filters of CSS as matrices, and where a layer lies.

export const MOST_STEPS = 8; // changes of color for one layer. A filter of the record view has 4 at most

type Step = [matrix: number[], add: number[]];
const known = new Map<string, Step[]>();
const same = (v: number): Step => [[1 - v, 0, 0, 0, 1 - v, 0, 0, 0, 1 - v], [0, 0, 0]];
/** The filters of CSS as numbers, after the rules of the W3C (Filter Effects). */
export function stepsOf(css: string): Step[] {
  let all = known.get(css);
  if (all) return all;
  if (known.size > 200) known.clear(); // a slider that is dragged makes many
  const blend = (to: number[], k: number): Step => [to.map((x, i) => x * k + (i % 4 ? 0 : 1 - k)), [0, 0, 0]];
  const LIGHT = [0.2126, 0.7152, 0.0722];
  all = [...css.matchAll(/([a-z-]+)\(([-\d.]+)(?:deg)?\)/g)].flatMap(([, name, text]): Step[] => {
    const k = Number(text);
    if (name === 'brightness') return [same(1 - k)];
    if (name === 'contrast') return [[same(1 - k)[0], [0, 1, 2].map(() => 0.5 - 0.5 * k)]];
    if (name === 'saturate') return [[[0.213 + 0.787 * k, 0.715 - 0.715 * k, 0.072 - 0.072 * k, 0.213 - 0.213 * k, 0.715 + 0.285 * k, 0.072 - 0.072 * k, 0.213 - 0.213 * k, 0.715 - 0.715 * k, 0.072 + 0.928 * k], [0, 0, 0]]];
    if (name === 'grayscale') return [blend([...LIGHT, ...LIGHT, ...LIGHT], Math.min(1, k))];
    if (name === 'sepia') return [blend([0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131], Math.min(1, k))];
    if (name === 'hue-rotate') {
      const [c, s] = [Math.cos((k * Math.PI) / 180), Math.sin((k * Math.PI) / 180)];
      return [[[0.213 + 0.787 * c - 0.213 * s, 0.715 - 0.715 * c - 0.715 * s, 0.072 - 0.072 * c + 0.928 * s, 0.213 - 0.213 * c + 0.143 * s, 0.715 + 0.285 * c + 0.14 * s, 0.072 - 0.072 * c - 0.283 * s, 0.213 - 0.213 * c - 0.787 * s, 0.715 - 0.715 * c + 0.715 * s, 0.072 + 0.928 * c + 0.072 * s], [0, 0, 0]]];
    }
    return [];
  }).slice(0, MOST_STEPS);
  known.set(css, all);
  return all;
}

/** From a place of the whole picture to a place in this box: turned and mirrored around the center of the layer. */
export function backOf([x, y, w, h]: readonly number[], { cx, cy, turn = 0, flipX, flipY }: { cx: number; cy: number; turn?: number; flipX?: boolean; flipY?: boolean }): number[] {
  const [c, s] = [Math.cos((-turn * Math.PI) / 180), Math.sin((-turn * Math.PI) / 180)];
  const [fx, fy] = [flipX ? -1 : 1, flipY ? -1 : 1];
  // Around the center: turned back, then mirrored. After that from the corner of the box, in parts of its size.
  return [(fx * c) / w, (-fx * s) / w, (cx - x - fx * (c * cx - s * cy)) / w, (fy * s) / h, (fy * c) / h, (cy - y - fy * (s * cx + c * cy)) / h, 0, 0, 1];
}
