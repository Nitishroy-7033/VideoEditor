// What helps the preview to play smoothly: which videos need a small copy, and whether a ready-made part still fits the project.
import { tailOf } from './audio.ts';
import { endOf, type Item, type Project, spansOf } from './project.ts';

/** The files of the videos that are on the screen together with another video. Playing several at once is hard work. */
export function stackedVideos(p: Project): Set<string> {
  const shown = new Set(p.tracks.filter((t) => !t.hidden).map((t) => t.id));
  const list = p.items.filter((i) => i.type === 'video' && i.media && shown.has(i.track)).sort((a, b) => a.at - b.at);
  const out = new Set<string>();
  let longest: Item | null = null; // of all before, the one that ends last
  for (const item of list) {
    if (longest && endOf(longest) > item.at + 0.05) { out.add(longest.media!); out.add(item.media!); }
    if (!longest || endOf(item) > endOf(longest)) longest = item;
  }
  return out;
}

/** Everything that is seen or heard between these times. The clip before counts too, because a transition shows it. */
const inPart = (p: Project, from: number, to: number) => {
  const { ends } = spansOf(p.items);
  return p.items.filter((i, n) => i.at < to && ends[n] + Math.max(0.1, tailOf(i)) > from);
};
const around = (p: Project) => JSON.stringify([p.ratio, p.background, p.volume, p.tracks.map((t) => [t.id, t.kind, t.hidden, t.muted, t.solo, t.volume, t.pan])]);

/** Do both states of the project look and sound the same between these times? A clip that was not changed is still the same object, also after undo. */
export function sameLook(a: Project, b: Project, from: number, to: number): boolean {
  if (a === b) return true;
  if (a.id !== b.id || around(a) !== around(b)) return false;
  const [one, two] = [inPart(a, from, to), inPart(b, from, to)];
  return one.length === two.length && one.every((i, n) => i === two[n]);
}
