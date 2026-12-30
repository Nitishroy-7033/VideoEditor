/** What lies over the recording but is not recorded: pictures, slides, a video or a sound from a file, and text. Each becomes a normal clip, so it stays sharp and can be changed later.
 *  A page of the web, as alerts, is only in the stream: it has no file to become a clip. */
import { MAX_STILL, newId, newItem, placeItem, type Item, type Project, type Spot, type TextStyle, type Track } from '../../model/project.ts';
import type { Place } from './places.ts';

/** What of a text can be changed in the record view. */
export type TextLook = Partial<Pick<TextStyle, 'font' | 'weight' | 'color' | 'back' | 'border' | 'borderWidth' | 'align'>>;

export type ExtraKind = 'image' | 'slides' | 'media' | 'text' | 'web';
export interface Extra {
  id: string; kind: ExtraKind; name: string; place: Place; off?: boolean; /** Only in the stream, or only in the recording. */ only?: 'stream' | 'record';
  text?: string;
  /** Of a page of the web: its address. */
  url?: string;
  /** The files in the library. Slides have more than one. */
  media?: string[];
  /** Of slides: how long each one is seen. */
  seconds?: number;
  /** Of a text: how it looks, over the normal text. */
  style?: TextLook;
  /** Of a video or a sound: it begins again at its end, and how loud it is, 0 to 2. */
  loop?: boolean; volume?: number;
  /** Its layout in other output formats of a stream. */
  spots?: Record<string, Spot>;
}
/** The names that texts begin with. */
export const TEXT_NAMES = ['Text', 'Lower third'] as const;
/** What the list shows: a text says its words, until it gets a name of its own. */
export const labelOf = (x: Extra) => (x.kind === 'text' && (TEXT_NAMES as readonly string[]).includes(x.name) ? x.text || x.name : x.name);
export const SLIDE = 5;
export interface FileOf { id: string; kind: string; duration: number }

/** Which slide is seen after this many seconds. They begin again after the last one. */
export const slideAt = (x: Extra, second: number) => x.media![Math.floor(Math.max(0, second) / (x.seconds ?? SLIDE)) % x.media!.length];

/** Puts them on the timeline, each on a layer of its own over everything, from `from` to `to`. */
export function layExtras(p: Project, extras: Extra[], files: FileOf[], from: number, to: number, style: TextStyle): Project {
  return extras.filter((x) => !x.off && x.only !== 'stream').reduce((q, x) => {
    const file = files.find((f) => f.id === x.media?.[0]);
    if (x.kind !== 'text' && !file) return q;
    const sound = x.kind === 'media' && file!.kind === 'audio';
    const track: Track = { id: newId(), kind: sound ? 'audio' : x.kind === 'text' ? 'text' : 'video', name: x.name.slice(0, 24), locked: false, hidden: false, muted: false };
    const more: Partial<Item> & { name: string } = { name: x.name, track: track.id, ...(!sound && x.place) };
    const items: Item[] = [];
    if (x.kind === 'text') items.push(newItem({ type: 'text', ...more, at: from, end: to - from, text: { ...style, ...x.style, content: x.text ?? '' } }));
    else if (x.kind === 'media') {
      // A file that loops is laid again after its end, as long as it was seen.
      const loud = x.volume === undefined ? {} : { volume: x.volume };
      for (let at = from; at < to - 0.05 && file!.duration > 0; at += file!.duration) {
        items.push(newItem({ type: sound ? 'audio' : 'video', ...more, ...loud, at, media: file!.id, source: file!.duration, end: Math.min(file!.duration, to - at) }));
        if (!x.loop) break;
      }
    }
    else {
      const each = x.kind === 'slides' ? x.seconds ?? SLIDE : to - from;
      for (let at = from; at < to - 0.05; at += each) items.push(newItem({ type: 'image', ...more, at, end: Math.min(each, to - at), source: MAX_STILL, media: slideAt({ ...x, seconds: each }, at - from + 0.001) }));
    }
    return items.reduce(placeItem, { ...q, tracks: sound ? [...q.tracks, track] : [track, ...q.tracks] });
  }, p);
}
