/** A short sign for everything that can be heard, to tell whether the subtitles still fit it. */
import { trackLevel, type Project } from './project.ts';

export function sounding(p: Project): string {
  const all = p.items.filter((i) => i.media && (i.type === 'video' || i.type === 'audio') && i.volume > 0 && trackLevel(p, i.track) > 0)
    .map((i) => [i.media, i.at.toFixed(2), i.start.toFixed(2), i.end.toFixed(2), i.speed].join()).sort().join(';');
  let n = 5381;
  for (let i = 0; i < all.length; i++) n = ((n * 33) ^ all.charCodeAt(i)) >>> 0;
  return `${all.length}-${n.toString(36)}`;
}
