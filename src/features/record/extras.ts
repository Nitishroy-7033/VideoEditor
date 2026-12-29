/** What lies over the recording but is not recorded: pictures, slides, a video or a sound from a file, and text. Each becomes a normal clip, so it stays sharp and can be changed later. */
import { MAX_STILL, newId, newItem, placeItem, type Item, type Project, type TextStyle, type Track } from '../../model/project.ts';
import type { Place } from './places.ts';

export type ExtraKind = 'image' | 'slides' | 'media' | 'text';
export interface Extra {
  id: string; kind: ExtraKind; name: string; place: Place; off?: boolean;
  text?: string;
  /** The files in the library. Slides have more than one. */
  media?: string[];
  /** Of slides: how long each one is seen. */
  seconds?: number;
}
export const SLIDE = 5;
export interface FileOf { id: string; kind: string; duration: number }

/** Which slide is seen after this many seconds. They begin again after the last one. */
export const slideAt = (x: Extra, second: number) => x.media![Math.floor(Math.max(0, second) / (x.seconds ?? SLIDE)) % x.media!.length];

/** Puts them on the timeline, each on a layer of its own over everything, from `from` to `to`. */
export function layExtras(p: Project, extras: Extra[], files: FileOf[], from: number, to: number, style: TextStyle): Project {
  return extras.filter((x) => !x.off).reduce((q, x) => {
    const file = files.find((f) => f.id === x.media?.[0]);
    if (x.kind !== 'text' && !file) return q;
    const sound = x.kind === 'media' && file!.kind === 'audio';
    const track: Track = { id: newId(), kind: sound ? 'audio' : x.kind === 'text' ? 'text' : 'video', name: x.name.slice(0, 24), locked: false, hidden: false, muted: false };
    const more: Partial<Item> & { name: string } = { name: x.name, track: track.id, ...(!sound && x.place) };
    const items: Item[] = [];
    if (x.kind === 'text') items.push(newItem({ type: 'text', ...more, at: from, end: to - from, text: { ...style, content: x.text ?? '' } }));
    else if (x.kind === 'media') items.push(newItem({ type: sound ? 'audio' : 'video', ...more, at: from, media: file!.id, source: file!.duration, end: Math.min(file!.duration, to - from) }));
    else {
      const each = x.kind === 'slides' ? x.seconds ?? SLIDE : to - from;
      for (let at = from; at < to - 0.05; at += each) items.push(newItem({ type: 'image', ...more, at, end: Math.min(each, to - at), source: MAX_STILL, media: slideAt({ ...x, seconds: each }, at - from + 0.001) }));
    }
    return items.reduce(placeItem, { ...q, tracks: sound ? [...q.tracks, track] : [track, ...q.tracks] });
  }, p);
}
