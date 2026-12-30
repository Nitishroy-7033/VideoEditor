/** Output formats of a stream: a name and a size. Each platform is sent one of them, and platforms with the same one share the picture. */
export interface Format { id: string; name: string; width: number; height: number }
/** `of`: the format of each platform, by the id of the platform. The first format uses the places that sources have anyway. */
export interface Formats { list: Format[]; of: Record<string, string> }
/** What has to be known of a platform. `tallest`: the largest shorter side that it takes. */
export interface Taker { id: string; name: string; shape: 'wide' | 'tall'; tallest: number }

/** The usual sizes: the shorter side, the longer one, and how people call it. */
export const SIZES = [[720, 1280, '720p'], [1080, 1920, '1080p'], [1440, 2560, '2K'], [2160, 3840, '4K']] as const;
export const LEAST_SIDE = 240;
export const MOST_SIDE = 3840;
export const MOST_FORMATS = 6;
export const LONGEST_FORMAT = 24;
/** Pictures of 1080p that have to be possible for each one that is sent, so there is some room for other work. */
const ROOM = 1.2;

export const isTall = (f: Pick<Format, 'width' | 'height'>) => f.height > f.width;
export const sizeText = (f: Pick<Format, 'width' | 'height'>) => `${f.width} × ${f.height}`;
/** An encoder needs even numbers. */
export const cleanSide = (v: unknown) => Math.round(Math.min(MOST_SIDE, Math.max(LEAST_SIDE, typeof v === 'number' && Number.isFinite(v) ? v : 1080)) / 2) * 2;

/** `tall`: what the stream was before, so the places of its sources go on in the format that fits them. */
export function firstFormats(tall = false): Format[] {
  const both: Format[] = [{ id: 'horizontal', name: 'Horizontal', width: 1920, height: 1080 }, { id: 'vertical', name: 'Vertical', width: 1080, height: 1920 }];
  return tall ? both.reverse() : both;
}
/** Makes stored formats safe to use. There is always at least one. */
export function cleanFormats(raw: unknown, tall = false): Formats {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Formats, unknown>>;
  const seen = new Set<string>();
  const list = (Array.isArray(r.list) ? r.list as Partial<Format>[] : []).flatMap((f): Format[] => {
    if (typeof f?.id !== 'string' || !f.id || seen.has(f.id)) return [];
    seen.add(f.id);
    return [{ id: f.id, name: (typeof f.name === 'string' && f.name.trim().slice(0, LONGEST_FORMAT)) || 'Format', width: cleanSide(f.width), height: cleanSide(f.height) }];
  }).slice(0, MOST_FORMATS);
  if (!list.length) list.push(...firstFormats(tall));
  const of = r.of && typeof r.of === 'object' ? r.of as Record<string, unknown> : {};
  return { list, of: Object.fromEntries(Object.entries(of).filter((x): x is [string, string] => list.some((f) => f.id === x[1]))) };
}

/** The format of a platform: the chosen one, else the first one with the shape that it wants. */
export const formatOf = (all: Formats, p: Pick<Taker, 'id' | 'shape'>): Format =>
  all.list.find((f) => f.id === all.of[p.id]) ?? all.list.find((f) => isTall(f) === (p.shape === 'tall')) ?? all.list[0];
/** Too large for this platform? */
export const tooLarge = (f: Format, p: Pick<Taker, 'tallest'>) => Math.min(f.width, f.height) > p.tallest || Math.max(f.width, f.height) > Math.ceil((p.tallest * 16) / 9);

export interface Group<T> { format: Format; takers: T[] }
/** The formats that are sent, in the order of the list, each with its platforms. */
export const grouped = <T extends Pick<Taker, 'id' | 'shape'>>(all: Formats, takers: readonly T[]): Group<T>[] =>
  all.list.flatMap((format) => { const own = takers.filter((p) => formatOf(all, p).id === format.id); return own.length ? [{ format, takers: own }] : []; });
/** The one with the most pixels. Of two that are equally large, the one that is higher in the list. */
export const largest = (list: readonly Format[]): Format => list.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));

/** Pictures of 1080p a second that these formats need from the computer. */
export const workOf = (list: readonly Format[], fps: number) => Math.round(list.reduce((sum, f) => sum + (f.width * f.height) / (1920 * 1080), 0) * fps * ROOM);
