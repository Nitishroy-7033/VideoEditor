// Crop with a kept shape and with linked sides. Parts of the picture, 0 to 1, like `Item.crop`.
import { clamp, type Item } from './project.ts';

export type Crop = Item['crop'];
export type Side = keyof Crop;
export const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 };
/** At least this much of the picture stays. */
const LEAST = 0.05;
const OTHER: Record<Side, Side> = { l: 'r', r: 'l', t: 'b', b: 't' };

/** The largest crop with this width / height, around the middle of the crop that is there now. `picture` is width / height of the file. */
export function fitRatio(crop: Crop, ratio: number, picture: number): Crop {
  const [w, h] = picture > ratio ? [ratio / picture, 1] : [1, picture / ratio];
  const cx = (crop.l + 1 - crop.r) / 2;
  const cy = (crop.t + 1 - crop.b) / 2;
  const l = clamp(cx - w / 2, 0, 1 - w);
  const t = clamp(cy - h / 2, 0, 1 - h);
  return tidy({ l, r: 1 - w - l, t, b: 1 - h - t });
}

export interface CropRule { ratio?: number; picture?: number; link?: boolean }

/** One side moves. Linked sides move the same. A kept shape changes the other direction around its middle. */
export function setSide(crop: Crop, side: Side, value: number, { ratio, picture = 1, link }: CropRule = {}): Crop {
  const other = OTHER[side];
  const next = { ...crop };
  if (link) next[side] = next[other] = clamp(value, 0, (1 - LEAST) / 2);
  else next[side] = clamp(value, 0, 1 - LEAST - crop[other]);
  if (!ratio) return tidy(next);
  const across = side === 'l' || side === 'r';
  let size = 1 - next[side] - next[other]; // in the direction that moved
  let cross = across ? (size * picture) / ratio : (size * ratio) / picture;
  if (cross > 1) { // the other direction has no more room: this one stops
    cross = 1;
    size = across ? ratio / picture : picture / ratio;
    if (link) next[side] = next[other] = (1 - size) / 2;
    else next[side] = 1 - size - next[other];
  }
  const [a, b] = across ? (['t', 'b'] as const) : (['l', 'r'] as const);
  const middle = (crop[a] + 1 - crop[b]) / 2;
  next[a] = clamp(middle - cross / 2, 0, 1 - cross);
  next[b] = 1 - cross - next[a];
  return tidy(next);
}

/** Width / height of what is left, in pixels of the picture. */
export const cropShape = (crop: Crop, picture: number) => ((1 - crop.l - crop.r) * picture) / (1 - crop.t - crop.b);

const tidy = (c: Crop): Crop => ({ l: round(c.l), t: round(c.t), r: round(c.r), b: round(c.b) });
const round = (v: number) => Math.max(0, Math.round(v * 1e5) / 1e5);
