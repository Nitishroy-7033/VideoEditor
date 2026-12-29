// Keeps what was found in a wide video inside an upright scene, as keyframes of the place of the clip.
import { clamp, lengthOf, type Item } from '../../model/project.ts';
import { lookAt, type Look } from '../../model/reframe.ts';

/** `wider`: how many times wider than the scene the video is drawn when it fills it. `looks`: times on the timeline, places in the video. */
export function faceKeys(item: Item, looks: Look[], wider: number): Item {
  if (wider <= 1.001 || !looks.length) return item;
  const room = (wider - 1) / 2;
  const to = item.at + lengthOf(item);
  const times = [item.at, ...looks.map((l) => l.t).filter((t) => t > item.at && t < to), to];
  const x = times.map((t) => ({ at: t - item.at, value: clamp(0.5 + (0.5 - lookAt(looks, t).x) * wider, 0.5 - room, 0.5 + room), ease: 'linear' as const }));
  return { ...item, auto: { ...item.auto, x } };
}
