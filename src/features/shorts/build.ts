// Makes the project of one Short: the parts of the long video one after the other, upright, with the words that are said in them. Plain functions only.
import { addCaptions, cuesOf } from '../../model/captions.ts';
import { intoAt, lengthOf, newItem, newProject, type Item, type Project, type TextStyle } from '../../model/project.ts';
import type { Said } from './lines.ts';

export const SHAPE = '9:16';
const SHORTEST_WORD = 0.1; // seconds

/** `times`: the parts as seconds in the file, in the order in which they are played. */
export function shortProject(media: { id: string; name: string; duration: number }, times: [number, number][], name: string): Project {
  const p = newProject(name, SHAPE);
  const track = p.tracks.filter((t) => t.kind === 'video').pop()!.id;
  let at = 0;
  const items = times.map(([start, end]): Item => {
    const item = newItem({ type: 'video', name: media.name, media: media.id, track, at, start, end, source: media.duration, fit: 'fill' });
    at += lengthOf(item);
    return item;
  });
  return { ...p, items };
}

/** Slides, a screen or drawings: words at the sides would be cut off. So the whole picture is shown, and the same picture is soft behind it. */
export const wholePicture = (p: Project): Project => ({ ...p, background: { ...p.background, kind: 'blur' }, items: p.items.map((i) => (i.type === 'video' ? { ...i, fit: 'fit' } : i)) });

const middleOf = (w: Said) => (w.at + w.end) / 2;
/**
 * The words of each part (`times`) at their new times. Words of two parts never share a caption.
 * Pauses are cut out of the parts already. Speech recognition often lets the first word of a sentence begin in the pause before it,
 * so a word that is in no clip any more belongs to the next one.
 */
export function captionsIn(p: Project, media: string, times: [number, number][], said: Said[], text: TextStyle, y: number, most = 24): Project {
  const clips = p.items.filter((i) => i.type === 'video' && i.media === media).sort((a, b) => a.at - b.at);
  const groups = times.map(([from, to]) => {
    const own = clips.filter((c) => c.start >= from - 0.01 && c.end <= to + 0.01);
    return said.filter((w) => middleOf(w) >= from && middleOf(w) < to).flatMap((w) => {
      const clip = own.find((c) => middleOf(w) < c.end) ?? own[own.length - 1];
      if (!clip) return [];
      const at = clip.at + intoAt(clip, Math.min(clip.end - SHORTEST_WORD, Math.max(clip.start, w.at)));
      return [{ text: w.text, at, end: Math.max(at + SHORTEST_WORD, clip.at + intoAt(clip, Math.min(clip.end, Math.max(clip.start, w.end)))) }];
    });
  });
  // Two words that were moved to the start of a clip follow each other.
  for (const g of groups) for (let i = 1; i < g.length; i++) { g[i].at = Math.max(g[i].at, g[i - 1].at + SHORTEST_WORD / 2); g[i - 1].end = Math.min(g[i - 1].end, g[i].at); g[i].end = Math.max(g[i].end, g[i].at + SHORTEST_WORD / 2); }
  return addCaptions(p, groups.flatMap((g) => cuesOf(g, most)), text, y);
}
