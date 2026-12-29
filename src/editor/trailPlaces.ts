// Where a followed thing is: in the file, in the picture of its clip, and in the scene.
import { onScene } from '../engine/draw';
import type { Spot } from '../model/follow';
import type { Media } from '../model/media';
import { intoAt, posed, type Item } from '../model/project';
import { steadyPoint } from '../model/steady';
import type { TrailSpot } from '../model/trails';

/** The left upper corner and the size of what is left after the crop. */
export const cropped = ({ crop: { l, t, r, b } }: Item) => [l, t, Math.max(0.05, 1 - l - r), Math.max(0.05, 1 - t - b)];
/** A place of the picture as it is seen, as a place in the file. `then`: the clip at that time. It is looked for in the shaky file. */
export function inFile(then: Item, file: Media, source: number, x: number, y: number): [number, number] {
  const [l, t, w, h] = cropped(then);
  return steadyPoint(then.steady, source, l + x * w, t + y * h, file.width / file.height, true);
}
export function inPictureOf(then: Item, file: Media, source: number, x: number, y: number): [number, number] {
  const [l, t, w, h] = cropped(then);
  const [fx, fy] = steadyPoint(then.steady, source, x, y, file.width / file.height);
  return [(fx - l) / w, (fy - t) / h];
}
/** The way as places over the time of the project: in the picture of this clip (`own`), or in the scene. */
export const placesOf = (video: Item, file: Media, spots: readonly TrailSpot[], own: boolean, W: number, H: number): Spot[] => spots.map(([source, fx, fy, fw]) => {
  const time = video.at + intoAt(video, source);
  const then = posed(video, time);
  const [x, y] = inPictureOf(then, file, source, fx, fy);
  const [sx, sy] = own ? [x, y] : onScene(then, file, W, H, x, y);
  return { time, x: sx, y: sy, size: own ? fw : fw * then.scale };
});
