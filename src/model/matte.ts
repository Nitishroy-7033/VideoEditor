// A clip that is cut out by the shape or the brightness of the clip on the next layer.
import { isVisual, type Item, type Project } from './project.ts';

/** For each clip with a matte the clip that gives it, out of those that can be seen now. That one is not drawn itself, so its own matte does nothing. */
export function mattesOf(p: Project, now: readonly Item[]): Map<string, Item> {
  const found = new Map<string, Item>();
  const used = new Set<string>();
  if (!now.some((i) => i.matte)) return found;
  const level = (i: Item) => p.tracks.findIndex((t) => t.id === i.track);
  for (const item of now) {
    if (!item.matte || used.has(item.id) || !isVisual(item)) continue;
    const own = level(item);
    const up = item.matte.from === 'above';
    const near = now.filter((o) => isVisual(o) && !found.has(o.id) && (up ? level(o) < own : level(o) > own)).sort((a, b) => (up ? level(b) - level(a) : level(a) - level(b)))[0];
    if (!near) continue;
    found.set(item.id, near);
    used.add(near.id);
  }
  return found;
}
