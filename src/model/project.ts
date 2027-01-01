/** The project and every change that can be made to it. Plain functions only: no screen code, no storage. */
import type { SoundFx } from './audio.ts';
import type { DuckBy } from './audio.ts';
import type { Band } from './eq.ts';
import type { Enhanced } from './enhance.ts';
import { isHueCurve, mixCurves, startCurve, type CurveKey, type Point } from './curves.ts';
import type { Gradient } from './gradient.ts';
import type { Shape } from './shapes.ts';
import { FLAT, type Corners } from './corners.ts';
import { trailsTurned, type Trail } from './trails.ts';
import type { Grade } from './grade.ts';
import type { Guides } from './guides.ts';
import { steadyStill, steadyTurned } from './steady.ts';
import { NO_FILM } from './film.ts';
import { NO_TONING } from './toning.ts';

export type TrackKind = 'video' | 'audio' | 'text' | 'effect';
export type ItemType = 'video' | 'image' | 'audio' | 'text' | 'effect';

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  locked: boolean;
  hidden: boolean;
  muted: boolean;
  /** Set in the mixer. Without them: normal volume, in the middle. */
  volume?: number; // 0 to 2
  pan?: number; // -1 is left, 1 is right
  /** While a layer has this, only such layers are heard. */
  solo?: boolean;
  /** Height on the timeline in pixels. Without it: the normal height. */
  height?: number;
  /** The device this layer is recorded from. See studioTools.ts. */
  source?: TrackSource;
  /** The layer that shows one camera at a time. See angles.ts. */
  cut?: boolean;
  /** Of a layer with subtitles: its language, and the layer it is translated from. See subtitles.ts. */
  lang?: string;
  from?: string;
  /** What the sound was when it was listened to, to tell when it has changed since. */
  heard?: string;
  /** Of a camera: the layer with the sound of its person, or 'all' when it shows everyone. See speakers.ts. */
  voice?: string;
}
/** `device`: the id of a source of sources.ts. The name is for when it is not connected. */
/** Where a source is in one output format of a stream, when that is not as in the first one. Null: where it goes by itself, or all of it. See src/features/formats. */
export interface Spot { place?: TrackSource['place'] | null; crop?: TrackSource['crop'] | null; off?: boolean }
export interface TrackSource {
  device: string; name: string; picture: boolean; sound: boolean;
  /** It stays in the list, but is not recorded. */
  off?: boolean;
  /** Only in the stream, or only in the recording. Without it: in both. */
  only?: 'stream' | 'record';
  /** It belongs to another scene of the record view: open and recorded, but not in this scene. */
  kept?: boolean;
  /** Where it is in the picture: its center from 0 to 1, and its size as `scale` of a clip. */
  place?: { x: number; y: number; scale: number; opacity?: number; turn?: number; flipX?: boolean; flipY?: boolean };
  /** Only a part of it, as `crop` of a clip. */
  crop?: { l: number; t: number; r: number; b: number };
  /** Of a camera: the height of its picture and how many a second. */
  want?: { height: number; fps: number };
  /** What the stream and the recording do to its sound and picture. See src/features/filters. */
  filters?: SourceFilters;
  /** Its layout in other output formats, by the id of the format. */
  spots?: Record<string, Spot>;
}
/** The voice of a microphone: a preset and four parts that can be switched. */
/** `denoise`, `gate`, `press`, `limit`: how strong each part is, 0 to 100. Without them: as the preset has it. */
export interface VoiceFilter { preset: string; noise: boolean; low: boolean; even: boolean; clear: boolean; denoise?: number; gate?: number; press?: number; limit?: number }
/** The colors of a camera: a look and four amounts from -100 to 100. */
export interface PictureFilter { look: string; brightness: number; contrast: number; saturation: number; warmth: number }
/** `effects` and `plugs`: as those of a clip. */
export interface SourceFilters { voice?: VoiceFilter; picture?: PictureFilter; effects?: Effect[]; plugs?: Effect[] }

export const LOWEST = 24;
export const HIGHEST = 200;

export const NO_ADJUST = {
  temperature: 0, tint: 0, brightness: 0, contrast: 0, saturation: 0, exposure: 0, hue: 0, sharpness: 0, blur: 0,
};
/** Parts of the picture by how bright they are, and the pale colors. From -100 to 100. Clips from before they were there have none. */
export type ToneKey = 'highlights' | 'shadows' | 'whites' | 'blacks' | 'vibrance';
/** The brightness that contrast turns around. 0 is middle grey. */
export type Adjust = typeof NO_ADJUST & Partial<Record<ToneKey | 'pivot', number>>;

/** One color wheel: where the dot is, and how much lighter. All from -1 to 1. */
export interface Wheel { x: number; y: number; light: number }
/**
 * Color of the dark, middle and light parts of a picture, and of everything.
 * With `log` each of the three parts ends where the next one begins. Without it they reach far into each other.
 */
export interface Wheels { low: Wheel; mid: Wheel; high: Wheel; all?: Wheel; log?: boolean }
export const NO_WHEEL: Wheel = { x: 0, y: 0, light: 0 };
export const NO_WHEELS: Wheels = { low: NO_WHEEL, mid: NO_WHEEL, high: NO_WHEEL };

/** How the word that is said now is shown. It follows the time of every word. */
export interface Spoken {
  /**
   * color, box, grow: only this word. one: nothing but this word. karaoke: everything that was said, the word itself fills up.
   * show: a word comes when it is said. phrase: the words that belong together. keys: the words chosen by hand, all the time.
   */
  kind: 'color' | 'box' | 'grow' | 'one' | 'karaoke' | 'show' | 'phrase' | 'keys';
  color: string;
  /** Color of the other words, and how well they can be seen: 0 to 100. */
  rest?: string;
  dim?: number;
  /** A box behind the word, and a line under it. */
  box?: string;
  line?: boolean;
  /** How much larger the word is, in percent. */
  grow?: number;
  /** Seconds to go from one word to the next. */
  seconds?: number;
  /** How a word comes, for "show". */
  enter?: 'fade' | 'pop' | 'rise';
}

export interface TextStyle {
  content: string;
  font: string;
  size: number; // for a scene whose short side is 1080
  spacing: number;
  height: number;
  weight: number;
  align: 'left' | 'center' | 'right';
  textCase: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  color: string;
  colorAlpha: number; // 0 to 100
  /** Used in place of the color, over the whole text. */
  gradient?: Gradient;
  back: string | null;
  /** Of the box: 0 to 100, its room around the text and its round corners in percent of the letter size. Without them: 100, 30 and 18. */
  backAlpha?: number;
  pad?: number;
  round?: number;
  /** A line gets no more letters than this. Only what is drawn is broken, the text stays as it is. */
  wrap?: number;
  border: string | null;
  borderWidth: number;
  shadow: string;
  shadowAlpha: number; // 0 to 100
  /** How the letters appear at the start. */
  /** A colored line along the left side, for a name on the screen. */
  bar?: string | null;
  /** The look of every line after the first. The size is in percent of the first line. */
  rest?: { size: number; color: string };
  /** Shows the word that is said now. */
  spoken?: Spoken;
  reveal?: { kind: 'letters' | 'words' | 'lines'; seconds: number };
}

/** `delay`: seconds before it starts. `power`: how strong it moves, 100 is normal. Without `ease` it moves in its own way. */
export interface Transition { kind: string; seconds: number; delay?: number; power?: number; ease?: Ease }

export type Ease = 'smooth' | 'linear' | 'hold' | 'in' | 'out' | 'curve';
/** The two handles of a Bezier curve, like cubic-bezier() in CSS. */
export type Curve = [x1: number, y1: number, x2: number, y2: number];
export const CURVE: Curve = [0.25, 0.1, 0.25, 1];
/** A keyframe: one value at one moment. `at` is in timeline seconds from the start of the clip. The value has the type of what it belongs to: a number, a color, a choice. */
export interface Stop { at: number; value: any; ease: Ease; curve?: Curve }
export interface Loop { kind: string; amount: number; seconds: number } // amount 0 to 100, seconds for one round
/** The numbers go from 0 to 100. `trim` moves the edge in, `shadow` keeps shadows that fall on the color. */
export interface Chroma { color: string; amount: number; soft: number; spill: number; trim?: number; shadow?: number;
  /** 0 to 100: what is weaker than `low` is gone, what is stronger than `high` is kept whole. Without them: 0 and 100. */
  low?: number; high?: number;
  /** 0 to 100: how soft the edge of what is kept gets, and how much small holes in it are closed. */
  blur?: number; fill?: number;
}
/** A corner of a drawn mask. With the last two the line is curved here: they are the way from the point to its handle. */
export type MaskPoint = [x: number, y: number, hx?: number, hy?: number];
/** Place and size are parts of the picture: 0.5, 0.5, 1, 1 covers all of it. */
export interface Mask {
  id: string;
  name: string;
  /** What it does with the masks before it in the list: adds its shape, takes it away, or keeps only what lies in both. */
  how: 'add' | 'sub' | 'both';
  /** Switched off. It stays in the list. */
  off?: boolean;
  /** 0 to 100. Without it: 100. */
  opacity?: number;
  shape: string; x: number; y: number; w: number; h: number; turn: number; feather: number; invert: boolean;
  /** For the shape `path`: a drawn line, inside the box from -1 to 1. */
  points?: MaskPoint[];
  /** Moves the edge out or in, -100 to 100. */
  grow?: number;
  /** For the shape `polygon`: how many corners, 3 to 12. */
  sides?: number;
  /** For the shape `brush`: the painted lines, inside the box, and how wide they are: 0 to 100 of the shorter side. */
  lines?: [number, number][][];
  wide?: number;
}
/** A change of the picture, as a blur or a twirl. The catalog says which numbers a kind has besides its strength. */
export interface Effect {
  id: string;
  kind: string;
  /** Switched off. It stays in the list. */
  off?: boolean;
  /** 0 to 100, for some kinds from -100. */
  amount: number;
  /** Its place, 0 to 1. */
  x?: number;
  y?: number;
  size?: number;
  angle?: number;
  /** Bloom: how bright a part has to be. */
  from?: number;
  /** Lens fix: straight lines, colored edges, dark corners. */
  bend?: number;
  fringe?: number;
  dark?: number;
}
/**
 * The edge of a picture: round corners, a soft edge, a border and a shadow.
 * The amounts go from 0 to 100 and are parts of the shorter side of the picture, so they look the same at every size.
 */
export interface Frame {
  round: number; // 100: half the shorter side, a full circle at the ends
  /** Own roundness of each corner: top left, top right, bottom right, bottom left. Without it all have `round`. */
  corners?: [number, number, number, number];
  soft: number; // soft edge
  border: number; // width
  borderColor: string;
  /** The border lies around the picture instead of on its edge. */
  outside?: boolean;
  shadow: number; // how dark
  shadowColor: string;
  shadowBlur: number;
  shadowX: number; // -100 to 100
  shadowY: number;
}
export const NO_FRAME: Frame = { round: 0, soft: 0, border: 0, borderColor: '#FFFFFF', shadow: 0, shadowColor: '#000000', shadowBlur: 30, shadowX: 0, shadowY: 15 };
/** Does the frame change how the picture looks? */
export const hasFrame = (f?: Frame): f is Frame => !!f && (f.round > 0 || !!f.corners?.some((c) => c > 0) || f.soft > 0 || f.border > 0 || f.shadow > 0);
/** From one point to the next the speed changes evenly. `at` is a place in the file in seconds, so a trim or a cut does not change it. */
export interface RampPoint { at: number; speed: number }
/** Decibel, -12 to 12. `bands`: the equalizer with points, see eq.ts. */
export interface Eq { low: number; mid: number; high: number; bands?: Band[] }
/** What makes a shaky picture steady: for each looked at picture of the file how far it has to move, in parts of its size, and turn. See steady.ts. */
export interface Steady {
  strength: number; // 0 to 100
  off?: boolean;
  from: number; // the part of the file that was looked at, in seconds
  to: number;
  /** How much larger the picture has to be, so the moved edges stay outside. */
  zoom: number;
  /** Pictures of the file from one of the list to the next. More than 1 for files with many pictures a second. */
  split: number;
  at: number[]; // seconds in the file, so a cut or another speed does not change them
  x: number[];
  y: number[];
  turn: number[]; // degrees
}

/** A part of the grade of a clip: all color tools again, for the place that its masks leave. Without masks: everywhere. */
export interface GradePart extends Pick<Item, 'adjust' | 'wheels' | 'grade' | 'filter' | 'filterAmount' | 'masks' | 'opacity'> { id: string; name: string; off?: boolean }
export interface Lens { id: string; own: Partial<Item>; parts: GradePart[]; auto?: Record<string, Stop[]> }

export interface Item {
  id: string;
  track: string;
  type: ItemType;
  name: string;
  media?: string;
  at: number; // seconds on the timeline
  /** The used part of the file, in seconds. */
  start: number;
  end: number;
  /** Length of the whole file. Images, texts and effects have none, so they get MAX_STILL. */
  source: number;
  speed: number;
  /** Speed that changes inside the clip. `speed` multiplies all of it. */
  ramp?: RampPoint[];
  volume: number; // 0 to 2
  fadeIn: number;
  fadeOut: number;
  x: number; // middle of the picture in the scene, 0 to 1
  y: number;
  scale: number;
  /** Width and height on their own. Both multiply `scale`. Without them the picture keeps its shape. */
  scaleX?: number;
  scaleY?: number;
  turn: number; // degrees, clockwise
  /** Slanted sideways and upwards, in degrees. */
  skewX?: number;
  skewY?: number;
  /** The point of the picture that is at x, y. Size and turn work around it. Without them: its middle. */
  ax?: number; // 0 to 1
  ay?: number;
  fit: 'fit' | 'fill' | 'stretch';
  flipX: boolean;
  flipY: boolean;
  crop: { l: number; t: number; r: number; b: number }; // parts cut off, 0 to 0.9
  /** The crop keeps this width / height, in pixels of the picture. */
  cropRatio?: number;
  frame?: Frame;
  blend: string;
  opacity: number; // 0 to 1
  adjust: Adjust;
  wheels?: Wheels;
  /** Curves, the change of one color and the LUT. */
  grade?: Grade;
  filter: string;
  filterAmount: number; // 0 to 1
  /** More changes of the colors, one after the other, each only inside its masks. See parts.ts. */
  parts?: GradePart[];
  /** Only while one of its parts is worked on: this item has the values of the part, and here are its own. Never saved. */
  lens?: Lens;
  /** Its colors are switched off, in the preview and in an export. The values stay. */
  gradeOff?: boolean;
  tIn: Transition | null;
  tOut: Transition | null;
  text?: TextStyle;
  /** Worked through from the first to the last. On an effect layer they change everything below it. See effects.ts. */
  effects?: Effect[];
  /** All of them are switched off, in the preview and in an export. */
  effectsOff?: boolean;
  /**
   * Every value that changes with the time. The name is its place in the item, like `x`, `volume`, `adjust.exposure` or `text.color`.
   * Sorted by time. They may lie outside the clip after a trim, so a longer clip has them again.
   */
  auto?: Record<string, Stop[]>;
  loop?: Loop;
  chroma?: Chroma;
  /** Worked through from the first to the last. See masks.ts. */
  masks?: Mask[];
  /** The corners of the picture are pulled to other places, as if it lies on something. See corners.ts. */
  corners?: Corners;
  /** Of a video: the ways of things and faces that were followed in it. */
  trails?: Trail[];
  /** A clip of the type `image` without a file: it is drawn from these values. */
  shape?: Shape;
  /** Only what lies inside the clip on the next layer above or below shows: inside its shape, or where it is bright. That clip is not seen itself. See matte.ts. */
  matte?: { from: 'above' | 'below'; by: 'alpha' | 'light'; invert?: boolean };
  /** Finds the people in the picture and changes what is behind them. `amount` is the blur, 0 to 100, `soft` the edge. */
  /** `by`: 'best' finds the person with the AI model MODNet, else with the fast model of the app. */
  person?: { mode: 'remove' | 'blur'; amount: number; soft: number; by?: 'best' };
  /** 0 to 100: how far a moving clip is smeared. */
  smear?: number;
  eq?: Eq;
  denoise?: number; // 0 to 100
  /** Which AI model takes the noise out. Without it: the filter of the app. */
  denoiseBy?: 'ai' | 'best';
  duck?: number; // 0 to 100: how much quieter it gets while another clip can be heard
  /** How it gives way. Without it: in the normal way, to every clip. */
  duckBy?: DuckBy;
  pitch?: number; // semitones, -12 to 12. The length stays the same
  fx?: SoundFx;
  /** Sound effects of plugins, worked through from the first to the last. See plugs.ts. */
  plugs?: Effect[];
  /** "Enhance voice" is on, and how the sound was before. */
  enhanced?: Enhanced;
  caption?: boolean;
  /** When each word of the text is said, in seconds from the start of the clip. */
  words?: number[];
  /** Of a subtitle. How sure the model was of each word, 0 to 1. */
  sure?: number[];
  /** Words with a look of their own: the number of the word and its color, '' for the color of the style. */
  strong?: Record<number, string>;
  /** Changed by hand. Listening again leaves it alone. */
  edited?: boolean;
  speaker?: string;
  /** Of a translation: the subtitle it belongs to, and what that said when it was translated. */
  twin?: string;
  was?: string;
  /** Clips with the same value are moved, trimmed, cut and deleted together. */
  link?: string;
  /** The file before "Reverse", so it can be taken back. */
  forward?: { media: string; start: number; end: number; source: number };
  steady?: Steady;
  /** The clips before "Merge into one clip", so it can be taken apart. `at` counts from the start of the merged file. */
  merged?: Item[];
  /** A silent part that "Cut by silence" kept in place. The timeline marks it in gold, so it can be deleted by hand. See features/silencecut. */
  silent?: boolean;
}

export interface Project {
  id: string;
  name: string;
  created: number;
  changed: number;
  ratio: string;
  /** `color` stays while there is a gradient, for places that can show only one color. */
  background: { kind: 'color' | 'blur' | 'gradient'; color: string; gradient?: Gradient };
  /** From the top layer to the lowest one. */
  tracks: Track[];
  items: Item[];
  markers: number[];
  /** Named parts of the video, for the chapters of YouTube. Not drawn in the video. Sorted by time. */
  chapters?: Chapter[];
  /** What is spoken in the videos, for a rough cut. */
  script?: string;
  /** Videos that are still missing. The phone asks for them. See shots.ts. */
  shots?: Shot[];
  volume?: number; // of everything, 0 to 2
  /** Own lines over the preview, to place clips. Not drawn in the video. */
  guides?: Guides;
  /** Where the people or the moving things are, for a video in another shape. See reframe.ts. */
  looks?: { t: number; x: number; y: number }[];
  /** The part between the in and the out point, for an export. */
  range?: { from: number; to: number };
}

/** A part of the video that starts at `at` and lasts until the next chapter or the end. */
export interface Chapter { id: string; at: number; title: string }

/** A video that is still missing. It goes behind the clip `after`, or at `at` when there is none. `seconds`: the empty space it fills. `line`: it is spoken, a line of the script. */
export interface Shot { id: string; text: string; at: number; after?: string; seconds?: number; line?: boolean }

export const RATIOS = ['16:9', '9:16', '1:1', '4:5', '4:3', '3:2', '21:9'];
export const SHORTEST = 0.1;
export const MAX_STILL = 3600;
export const STILL_LENGTH = 4;
const MOST_STEPS = 50;

let count = 0;
export const newId = () => `${Date.now().toString(36)}${(count++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(Math.max(low, high), v));

export const ratioValue = (ratio: string) => {
  const [w, h] = ratio.split(':').map(Number);
  return w / h;
};

/** Size of the scene in pixels. The short side is always `short`. */
export function sceneSize(ratio: string | number, short = 720): [number, number] {
  const r = typeof ratio === 'number' ? ratio : ratioValue(ratio);
  const even = (n: number) => Math.round(n / 2) * 2;
  return r >= 1 ? [even(short * r), short] : [short, even(short / r)];
}

export function ratioFor(width: number, height: number): string {
  if (!width || !height) return '16:9';
  const far = (r: string) => Math.abs(Math.log(ratioValue(r)) - Math.log(width / height));
  return RATIOS.reduce((best, r) => (far(r) < far(best) ? r : best));
}

const KIND_NAME: Record<TrackKind, string> = { video: 'Video', audio: 'Audio', text: 'Text', effect: 'Effects' };

export function newTrack(kind: TrackKind, tracks: Track[] = []): Track {
  const used = new Set(tracks.map((t) => t.name));
  let n = 1;
  while (used.has(`${KIND_NAME[kind]} ${n}`)) n++;
  return { id: newId(), kind, name: `${KIND_NAME[kind]} ${n}`, locked: false, hidden: false, muted: false };
}

export function newProject(name = 'Untitled project', ratio = '16:9'): Project {
  const now = Date.now();
  const tracks: Track[] = [];
  for (const kind of ['audio', 'video', 'video', 'text', 'effect'] as TrackKind[]) tracks.unshift(newTrack(kind, tracks));
  return { id: newId(), name, created: now, changed: now, ratio, background: { kind: 'color', color: '#000000' }, tracks, items: [], markers: [] };
}

export const kindFor = (type: ItemType): TrackKind => (type === 'image' ? 'video' : type);
/* ---------- Speed: from the time in the file to the time on the timeline and back ---------- */

/** The speed of the ramp at this place of the file, without the speed of the whole clip. */
export function rampAt(ramp: RampPoint[], source: number): number {
  const next = ramp.findIndex((r) => r.at > source);
  if (next === 0) return ramp[0].speed;
  if (next < 0) return ramp[ramp.length - 1].speed;
  const [a, b] = [ramp[next - 1], ramp[next]];
  return a.speed + ((b.speed - a.speed) * (source - a.at)) / (b.at - a.at);
}

/** How long it takes to play from one place of the file to another. */
function travel(ramp: RampPoint[], from: number, to: number): number {
  if (to < from) return -travel(ramp, to, from);
  const stops = [from, ...ramp.map((r) => r.at).filter((at) => at > from && at < to), to];
  let time = 0;
  for (let i = 1; i < stops.length; i++) {
    const [a, b] = [rampAt(ramp, stops[i - 1]), rampAt(ramp, stops[i])];
    const way = stops[i] - stops[i - 1];
    time += Math.abs(b - a) < 1e-6 ? way / a : (way * Math.log(b / a)) / (b - a);
  }
  return time;
}

/** The place in the file after this time. The opposite of `travel`. */
function advance(ramp: RampPoint[], from: number, time: number): number {
  if (time < 0) return -advance(ramp.map((r) => ({ at: -r.at, speed: r.speed })).reverse(), -from, -time);
  let place = from;
  for (const { at } of ramp) {
    if (at <= place) continue;
    const need = travel(ramp, place, at);
    if (need >= time) {
      const a = rampAt(ramp, place);
      const grow = (rampAt(ramp, at) - a) / (at - place);
      return place + (Math.abs(grow) < 1e-6 ? a * time : (a * (Math.exp(grow * time) - 1)) / grow);
    }
    time -= need;
    place = at;
  }
  return place + time * rampAt(ramp, place);
}

export const lengthOf = (i: Item) => (i.ramp?.length ? travel(i.ramp, i.start, i.end) : i.end - i.start) / i.speed;
/** The place in the file that is played this long after the start of the clip. Also before the start and behind the end. */
export const sourceAt = (i: Item, into: number) => (i.ramp?.length ? advance(i.ramp, i.start, into * i.speed) : i.start + into * i.speed);
/** The opposite: how long after the start of the clip this place of the file is played. */
export const intoAt = (i: Item, source: number) => (i.ramp?.length ? travel(i.ramp, i.start, source) : source - i.start) / i.speed;
export const speedAt = (i: Item, into: number) => i.speed * (i.ramp?.length ? rampAt(i.ramp, sourceAt(i, into)) : 1);

export const endOf = (i: Item) => i.at + lengthOf(i);
/** The end of every clip, in the order of the clips, and the end of the last one. */
const spans = new WeakMap<Item[], { ends: number[]; total: number }>();
/** A list of clips never changes, so its ends are worked out once. Playback asks for them several times in every picture. */
export function spansOf(items: Item[]) {
  let known = spans.get(items);
  if (known?.ends.length !== items.length) {
    const ends = items.map(endOf);
    known = { ends, total: ends.reduce((m, e) => Math.max(m, e), 0) };
    spans.set(items, known);
  }
  return known!;
}
export const totalLength = (p: Project) => spansOf(p.items).total;
export const itemById = (p: Project, id: string | null) => p.items.find((i) => i.id === id);
/** Can its colors be changed? Those of an effect layer are for everything below it. */
export const hasColors = (i: Item) => isVisual(i) || i.type === 'effect';
export const isVisual = (i: Item) => i.type === 'video' || i.type === 'image' || i.type === 'text';

export function newItem(from: Partial<Item> & { type: ItemType; name: string }): Item {
  const still = from.type !== 'video' && from.type !== 'audio';
  return {
    id: newId(), track: '', at: 0, start: 0, end: still ? STILL_LENGTH : 1, source: still ? MAX_STILL : 1,
    speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, x: 0.5, y: 0.5, scale: 1, turn: 0, fit: 'fit', flipX: false, flipY: false,
    crop: { l: 0, t: 0, r: 0, b: 0 }, blend: 'source-over', opacity: 1, adjust: NO_ADJUST, filter: 'none', filterAmount: 1,
    tIn: null, tOut: null, ...from,
  };
}

const overlaps = (a: Item, b: Item) => a.at < endOf(b) - 1e-4 && b.at < endOf(a) - 1e-4;
export const isFree = (p: Project, track: string, item: Item) => p.items.every((o) => o.id === item.id || o.track !== track || !overlaps(o, item));

/**
 * Puts a new or changed item on its layer. When that place is taken it goes to the nearest free layer
 * of the same kind above it, then below it, or to a new layer.
 */
export function placeItem(p: Project, item: Item): Project {
  const kind = kindFor(item.type);
  const same = p.tracks.filter((t) => t.kind === kind);
  // Without a wish: the lowest video layer, else the top one.
  const own = same.find((t) => t.id === item.track) ?? (kind === 'video' ? same[same.length - 1] : same[0]);
  const from = own ? same.indexOf(own) : -1;
  const order = own ? [own, ...same.slice(0, from).reverse(), ...same.slice(from + 1)] : [];
  let track = order.find((t) => !t.locked && isFree(p, t.id, item));
  let tracks = p.tracks;
  if (!track) {
    track = newTrack(kind, p.tracks);
    const index = own ? p.tracks.indexOf(own) : kind === 'audio' ? p.tracks.length : 0;
    // A new sound layer goes below, every other kind above, so it is not hidden.
    const place = own && kind === 'audio' ? index + 1 : index;
    tracks = [...p.tracks.slice(0, place), track, ...p.tracks.slice(place)];
  }
  const put = { ...item, track: track.id };
  const known = p.items.some((i) => i.id === item.id);
  return { ...p, tracks, items: known ? p.items.map((i) => (i.id === item.id ? put : i)) : [...p.items, put] };
}

export const isLocked = (p: Project, item: Item) => !!p.tracks.find((t) => t.id === item.track)?.locked;

/** Changes that do not move the item in time. */
export function updateItem(p: Project, id: string, change: Partial<Item>): Project {
  return { ...p, items: p.items.map((i) => (i.id === id && !isLocked(p, i) ? { ...i, ...change } : i)) };
}

/* ---------- Keyframes ---------- */

/** Where a picture is and how it looks there. "Add keyframe" sets all of them. */
export const POSE = ['x', 'y', 'scale', 'turn', 'opacity'] as const;
/** What belongs to the sound of a clip. */
export const SOUND = ['volume', 'eq', 'denoise', 'duck', 'pitch', 'fx', 'plugs'] as const;
export const KEY_NEAR = 0.04; // seconds; closer than this is the same keyframe
const EASE: Record<Exclude<Ease, 'curve'>, (k: number) => number> = {
  smooth: (k) => k * k * (3 - 2 * k), linear: (k) => k, hold: () => 0, in: (k) => k ** 3, out: (k) => 1 - (1 - k) ** 3,
};

/** How far the way to the next keyframe is done, when `k` of the time is over. */
export function eased(from: { ease: Ease; curve?: Curve }, k: number): number {
  if (from.ease !== 'curve') return EASE[from.ease](k);
  const [x1, y1, x2, y2] = from.curve ?? CURVE;
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i++) { const mid = (low + high) / 2; if (at(x1, x2, mid) < k) low = mid; else high = mid; }
  return k <= 0 ? 0 : k >= 1 ? 1 : at(y1, y2, low);
}

/** The keyframe before and after this moment, and how far it is between them. */
function between<T extends { at: number; ease: Ease; curve?: Curve }>(list: T[], t: number): [T, T, number] {
  const next = list.findIndex((k) => k.at > t);
  const a = list[next < 0 ? list.length - 1 : Math.max(0, next - 1)];
  const b = next < 0 ? a : list[next];
  return [a, b, b.at > a.at ? eased(a, clamp((t - a.at) / (b.at - a.at), 0, 1)) : 0];
}

/* ---------- Values that change with the time ---------- */

/** What a value is while the clip does not have it. Without a line here: 0. */
const REST: Record<string, unknown> = {
  corners: FLAT, ax: 0.5, ay: 0.5, scaleX: 1, scaleY: 1, 'masks.opacity': 100, 'chroma.high': 100, 'fx.gap': 0.3 /* ECHO_GAP */, 'fx.back': 40, 'fx.roomFor': 0.6, 'fx.hissHz': 5000, 'fx.limitTop': -1, 'fx.pressAt': -24, 'fx.pressRatio': 4, 'fx.pressKnee': 6, 'fx.pressIn': 5, 'fx.pressOut': 150, 'fx.gateAt': -45, 'fx.gateIn': 2, 'fx.gateHold': 100, 'fx.gateOut': 150, 'eq.bands': [], 'effects.x': 0.5, 'effects.y': 0.5, 'text.bar': null, 'wheels.low': NO_WHEEL, 'wheels.mid': NO_WHEEL, 'wheels.high': NO_WHEEL, 'wheels.all': NO_WHEEL, ...Object.fromEntries(Object.entries(NO_TONING).map(([k, v]) => [`grade.toning.${k}`, v])), 'grade.film.grainSize': NO_FILM.grainSize,
};
const CURVES = 'grade.curves.';
/** Masks and effects are lists, so their values have the id of the entry in their name: `masks.ab12.x`. This is the name for every mask. */
const plainPath = (path: string) => inPart(path).replace(/^(masks|effects|plugs)\.[^.]+\./, '$1.');
/** The values of a part of the grade are named like those of a clip, with `parts.` and its id in front. */
const inPart = (path: string) => path.replace(/^parts\.[^.]+\./, '');
const restOf = (path: string): unknown => restAt(plainPath(path));
const restAt = (path: string): unknown => (path in REST ? REST[path] : path.startsWith(CURVES) ? startCurve(path.slice(CURVES.length) as CurveKey) : 0);
/** Parts of a clip that are only there while something in them is used. Their values can have keyframes before that. */
const EMPTY: Record<string, object> = { frame: NO_FRAME, eq: { low: 0, mid: 0, high: 0 }, fx: {}, wheels: NO_WHEELS, grade: {}, 'grade.curves': {}, 'grade.toning': NO_TONING, 'grade.film': NO_FILM };

type Bag = Record<string, unknown>;
const readPath = (item: Item, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (Array.isArray(o) ? o.find((v) => v?.id === k) : (o as Bag | null | undefined)?.[k]), item);
const plainOf = (item: Item, path: string): unknown => { const value = readPath(item, path); return value === undefined ? restOf(path) : value; };
/** Is the part of the clip gone that this value belongs to, for example after its mask was taken away? */
const isGone = (item: Item, path: string) => path.split('.').some((_, i, all) => { const part = all.slice(0, i).join('.'); return i > 0 && !(inPart(part) in EMPTY) && !readPath(item, part); });
/** Nothing happens when that part of the clip is gone. */
function writePath<T extends object>(of: T, path: string, value: unknown, above = ''): T {
  const [first, ...rest] = path.split('.');
  if (Array.isArray(of)) return of.map((v) => (v?.id === first ? writePath(v, rest.join('.'), value, `${above}${first}.`) : v)) as T;
  if (!rest.length) return { ...of, [first]: value };
  const inner = (of as Bag)[first] ?? EMPTY[inPart(above + first)];
  return inner && typeof inner === 'object' ? { ...of, [first]: writePath(inner, rest.join('.'), value, `${above}${first}.`) } : of;
}
const same = (a: unknown, b: unknown) => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

const HEX = /^#[0-9a-f]{6}$/i;
/** Between two values. Numbers and colors blend, also inside a list. A choice stays until the next keyframe. */
function mix(a: unknown, b: unknown, k: number): unknown {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * k;
  if (typeof a === 'string' && typeof b === 'string' && HEX.test(a) && HEX.test(b)) {
    const part = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
    return `#${[1, 3, 5].map((i) => Math.round(clamp(mix(part(a, i), part(b, i), k) as number, 0, 255)).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((v, i) => mix(v, b[i], k));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) return Object.fromEntries(Object.entries(a).map(([key, v]) => [key, mix(v, (b as Bag)[key] ?? v, k)]));
  return a;
}
/** Only a movement may go past its keyframes, like a swing. An amount would leave its range there: a picture with an opacity below zero is drawn as a whole. */
const SWINGS = new Set(['x', 'y', 'ax', 'ay', 'scale', 'scaleX', 'scaleY', 'turn', 'skewX', 'skewY', 'effects.x', 'effects.y', 'effects.angle', 'masks.x', 'masks.y', 'masks.w', 'masks.h', 'masks.turn']);
function mixAt(path: string, a: unknown, b: unknown, k: number): unknown {
  if (!SWINGS.has(plainPath(path))) k = clamp(k, 0, 1);
  path = inPart(path);
  if (path.startsWith(CURVES)) return mixCurves(a as Point[], b as Point[], k, isHueCurve(path.slice(CURVES.length) as CurveKey));
  // The colors are a circle, so the short way from red to pink does not go through green.
  if (path === 'grade.only.hue' || /^grade\.toning\..*Hue$/.test(path)) return ((a as number) + ((((b as number) - (a as number) + 540) % 360) - 180) * k + 360) % 360;
  if (path.endsWith('.points')) { // a corner without a handle becomes one with, and the other way around
    const full = (list: unknown) => (list as MaskPoint[]).map(([x, y, hx = 0, hy = 0]) => [x, y, hx, hy]);
    return mix(full(a), full(b), k);
  }
  const value = mix(a, b, k);
  // An own curve can go past its keyframes. Below zero there is no size and no opacity, only a place or a turn.
  return typeof value === 'number' && value < 0 && (a as number) >= 0 && (b as number) >= 0 && !/(^|\.)([xy]|turn|angle|skew[XY])$/.test(path) ? 0 : value;
}

/** One of these values at this time. Without keyframes: what the clip has. */
export function valueAt<T = number>(item: Item, path: string, time: number): T {
  const stops = item.auto?.[path];
  if (!stops?.length) return plainOf(item, path) as T;
  const [a, b, k] = between(stops, time - item.at);
  return mixAt(path, a.value, b.value, k) as T;
}
/** Everything this value is at some time: what the clip has, or what its keyframes have. */
export const valuesOf = <T = number>(item: Item, path: string): T[] => (item.auto?.[path]?.length ? item.auto[path].map((s) => s.value) : [plainOf(item, path)]) as T[];
export const stopAt = (item: Item, path: string, time: number) => item.auto?.[path]?.find((s) => Math.abs(s.at - (time - item.at)) < KEY_NEAR);

export function setStop(item: Item, path: string, time: number, value: unknown = valueAt<unknown>(item, path, time)): Item {
  const at = clamp(time - item.at, 0, lengthOf(item)); // beside the clip it is the one at its end
  const old = stopAt(item, path, item.at + at);
  const stop: Stop = { ease: 'smooth', ...old, at: old?.at ?? at, value };
  return { ...item, auto: { ...item.auto, [path]: [...(item.auto?.[path] ?? []).filter((s) => s !== old), stop].sort((a, b) => a.at - b.at) } };
}

/** For a reset: the keyframes of these parts of the clip go away, like all of `adjust`. */
export function noAuto(item: Item, ...parts: string[]): Pick<Item, 'auto'> {
  const left = Object.entries(item.auto ?? {}).filter(([path]) => !parts.some((p) => path === p || path.startsWith(`${p}.`)));
  return { auto: left.length ? Object.fromEntries(left) : undefined };
}

/** Without any keyframe left, the value stays as it is now. Without a time all of them go away. */
export function removeStop(item: Item, path: string, time: number, all = false): Item {
  const left = all ? [] : item.auto?.[path]?.filter((s) => s !== stopAt(item, path, time)) ?? [];
  if (left.length) return { ...item, auto: { ...item.auto, [path]: left } };
  return { ...writePath(item, path, valueAt<unknown>(item, path, time)), ...noAuto(item, path) };
}

/** The item as it is at this time, with every value that has keyframes. */
export function posed(item: Item, time: number): Item {
  let out = item;
  for (const path in item.auto) out = writePath(out, path, valueAt<unknown>(item, path, time));
  return out;
}

/** The moments with a keyframe, in seconds from the start of the clip. Without paths: of all values, and the points of the speed. */
export function keyTimes(item: Item, paths?: readonly string[]): number[] {
  const speed = paths ? [] : item.ramp?.map((r) => intoAt(item, r.at)) ?? [];
  return [...speed, ...(paths ?? Object.keys(item.auto ?? {})).flatMap((path) => item.auto?.[path]?.map((s) => s.at) ?? [])].sort((a, b) => a - b).filter((at, i, all) => !i || at - all[i - 1] > 1e-3);
}
/** The keyframes at this moment, of all values. */
export const stopsAt = (item: Item, time: number): Stop[] => Object.keys(item.auto ?? {}).flatMap((path) => stopAt(item, path, time) ?? []);
/** How every value goes on from its keyframe at this moment. */
export const setEase = (item: Item, time: number, change: Partial<Pick<Stop, 'ease' | 'curve'>>): Pick<Item, 'auto'> => ({
  auto: item.auto && Object.fromEntries(Object.entries(item.auto).map(([path, stops]) => { const here = stopAt(item, path, time); return [path, stops.map((s) => (s === here ? { ...s, ...change } : s))]; })),
});

export const isPosed = (item: Item, time: number) => POSE.every((path) => stopAt(item, path, time));
/** Keeps place, size, turn and opacity as they are at this moment. */
export const setPose = (item: Item, time: number): Item => POSE.reduce((i, path) => setStop(i, path, time), item);
export const removePose = (item: Item, time: number): Item => POSE.reduce((i, path) => (stopAt(i, path, time) ? removeStop(i, path, time) : i), item);

/** A change made in the editor, to the clip as it is seen at this time. A value with keyframes gets one here, when the change is about it. */
export function editItem(p: Project, id: string, change: Partial<Item>, time: number): Project {
  const item = itemById(p, id);
  if (!item?.auto || 'auto' in change) return updateItem(p, id, change);
  const [now, wanted] = [posed(item, time), { ...item, ...change }];
  let next = item;
  for (const path of Object.keys(item.auto)) {
    const [top, ...rest] = path.split('.');
    if (!(top in change)) continue;
    if (isGone(wanted, path) || (rest.length && top !== 'grade' && !wanted[top as keyof Item])) { next = { ...next, ...noAuto(next, path) }; continue; }
    const value = plainOf(wanted, path);
    if (path.endsWith('.points') && !Array.isArray(value)) { next = { ...next, ...noAuto(next, path) }; continue; } // the mask is another shape now
    if (!same(value, plainOf(now, path))) next = setStop(next, path, time, value);
  }
  // Keyframes that were made for the whole pose stay together, so a later size does not begin to change at the first of them.
  if (next !== item && POSE.every((path) => item.auto![path]) && POSE.some((path) => next.auto?.[path] !== item.auto![path])) next = POSE.reduce((i, path) => (stopAt(i, path, time) ? i : setStop(i, path, time)), next);
  return updateItem(p, id, next === item ? change : { ...change, auto: next.auto });
}

/** There was only one mask before, and its keyframes had names like `mask.x`. Also for a part of a clip, as in a preset. */
export function upgradeMask<T extends Partial<Item>>(old: T): T {
  const { mask, ...rest } = old as T & { mask?: Omit<Mask, 'id' | 'name' | 'how'> };
  if (!('mask' in old) && !Object.keys(old.auto ?? {}).some((path) => path.startsWith('mask.'))) return old;
  const id = 'first';
  const auto = old.auto && Object.fromEntries(Object.entries(old.auto).map(([path, stops]) => [path.replace(/^mask\./, `masks.${id}.`), stops]));
  return { ...rest, ...(mask && { masks: [{ ...mask, id, name: 'Mask 1', how: 'add' }] }), ...(auto && { auto }) } as unknown as T;
}

/** Older projects and presets had one effect for each effect layer. */
export function upgradeEffect<T extends Partial<Item>>(old: T): T {
  const { effect, ...rest } = old as T & { effect?: Omit<Effect, 'id'> };
  if (!('effect' in old) && !Object.keys(old.auto ?? {}).some((path) => path.startsWith('effect.'))) return old;
  const id = 'first';
  const auto = old.auto && Object.fromEntries(Object.entries(old.auto).map(([path, stops]) => [path.replace(/^effect\./, `effects.${id}.`), stops]));
  const place = effect?.kind === 'flare' && { x: 0.3, y: 0.25 }; // where it was without a place of its own
  return { ...rest, ...(effect && { effects: [{ ...place, ...effect, id }] }), ...(auto && { auto }) } as unknown as T;
}

/** Clips of older projects had the keyframes for place, size, turn and opacity in a list of their own. */
interface OldKey { at: number; x: number; y: number; scale: number; turn: number; opacity: number; ease: Ease; curve?: Curve }
export function upgradeItem(old: Item & { keys?: OldKey[] }): Item {
  const { keys, ...item } = upgradeEffect(upgradeMask(old));
  if (item.merged) item.merged = item.merged.map(upgradeItem);
  if (!keys?.length) return item;
  const own = POSE.map((path) => [path, keys.map((k): Stop => ({ at: k.at, value: k[path], ease: k.ease, ...(k.curve && { curve: k.curve }) }))]);
  return { ...item, auto: { ...item.auto, ...Object.fromEntries(own) } };
}
export const upgrade = (p: Project): Project => ({ ...p, chapters: p.chapters ?? [], items: p.items.map(upgradeItem) });

/** Every keyframe of a clip at another moment. */
export const keysMoved = (item: Item, to: (at: number) => number): Pick<Item, 'auto' | 'words'> => ({
  words: item.words?.map(to),
  auto: item.auto && Object.fromEntries(Object.entries(item.auto).map(([path, stops]) => [path, stops.map((s) => ({ ...s, at: to(s.at) }))])),
});

/** Moves one side of an item. It stops at the file's own length and at the next item on the layer. */
export function trimItem(p: Project, id: string, side: 'l' | 'r', time: number): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return p;
  const others = p.items.filter((o) => o.track === item.track && o.id !== id);
  const still = item.source === MAX_STILL;
  if (side === 'l') {
    const wall = Math.max(0, ...others.filter((o) => endOf(o) <= item.at + 1e-4).map(endOf));
    const first = still ? 0 : item.at + intoAt(item, 0);
    const end = endOf(item);
    const at = clamp(time, Math.max(wall, first), end - SHORTEST);
    const keys = keysMoved(item, (k) => k + item.at - at); // they stay at the same place of the picture
    if (still) return updateItem(p, id, { at, start: 0, end: (end - at) * item.speed, ...keys });
    return updateItem(p, id, { at, ...keys, start: Math.max(0, sourceAt(item, at - item.at)) });
  }
  const wall = Math.min(Infinity, ...others.filter((o) => o.at >= endOf(item) - 1e-4).map((o) => o.at));
  const last = item.at + intoAt(item, item.source);
  const end = clamp(time, item.at + SHORTEST, Math.min(wall, last));
  return updateItem(p, id, { end: Math.min(item.source, sourceAt(item, end - item.at)) });
}

/** A new speed changes the length, so the item may need another layer. */
export function setSpeed(p: Project, id: string, speed: number): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return p;
  return placeItem(p, retimed(item, { speed: clamp(speed, 0.25, 4) }));
}

/** The keyframes stay at the same place of the picture. */
function retimed(item: Item, change: Pick<Partial<Item>, 'speed' | 'ramp'>): Item {
  const next = { ...item, ...change };
  return { ...next, ...keysMoved(item, (at) => intoAt(next, sourceAt(item, at))) };
}

/** Speeds along the clip: `at` goes from 0 at its start to 1 at its end. Without points the ramp is taken away. */
export function setRamp(p: Project, id: string, points: RampPoint[] | null): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item) || item.source === MAX_STILL) return p;
  const ramp = points?.map((r) => ({ at: item.start + r.at * (item.end - item.start), speed: clamp(r.speed, 0.1, 8) })).sort((a, b) => a.at - b.at);
  return placeItem(p, retimed(item, { ramp: ramp?.length ? ramp : undefined }));
}

/** The point of the speed curve at this time. */
export const rampPointAt = (item: Item, time: number) => item.ramp?.find((r) => Math.abs(intoAt(item, r.at) - (time - item.at)) < KEY_NEAR);
/** A keyframe for the speed is a point of its curve. A new one changes nothing yet, and after the last one the clip has the speed of that point. */
export function toggleRampPoint(p: Project, id: string, time: number): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item) || item.source === MAX_STILL) return p;
  const old = rampPointAt(item, time);
  const at = clamp(sourceAt(item, time - item.at), item.start, item.end);
  // The first point takes the speed of the clip over, so every point can have any speed.
  if (!item.ramp?.length) return placeItem(p, retimed(item, { ramp: [{ at, speed: item.speed }], speed: 1 }));
  const ramp = old ? item.ramp.filter((r) => r !== old) : [...item.ramp, { at, speed: rampAt(item.ramp, at) }].sort((a, b) => a.at - b.at);
  return placeItem(p, retimed(item, ramp.length ? { ramp } : { ramp: undefined, speed: clamp(item.speed * old!.speed, 0.25, 4) }));
}
/**
 * Changes the speed of a clip, and of the linked ones that run with it, like its sound on another layer.
 * They get the same points at the same places, also when they start or end somewhere else.
 */
export function retimeLinked(p: Project, id: string, run: (p: Project, id: string) => Project): Project {
  const was = itemById(p, id);
  const next = run(p, id);
  const now = itemById(next, id);
  if (!was || !now || next === p) return next;
  const pace = (i: Item) => (i.ramp ?? []).map((r) => `${(r.at - i.ramp![0].at).toFixed(3)} ${(r.speed * i.speed).toFixed(3)}`).join() || i.speed.toFixed(3);
  return withLinks(p, [id]).reduce((q, other) => {
    const i = itemById(q, other)!;
    if (other === id || !i.media || i.source === MAX_STILL || isLocked(q, i) || pace(i) !== pace(was)) return q;
    // How much later the same moment is in the other file.
    const time = Math.max(i.at, was.at);
    const later = was.ramp?.length ? i.ramp![0].at - was.ramp[0].at : sourceAt(i, time - i.at) - sourceAt(was, time - was.at);
    return placeItem(q, retimed(i, { speed: now.speed, ramp: now.ramp?.map((r) => ({ ...r, at: r.at + later })) }));
  }, next);
}

/** The speed at this time, for a clip with a speed curve: the point there gets it. Without a point there is a new one, like for other keyframes. */
export function setSpeedAt(p: Project, id: string, time: number, speed: number): Project {
  const made = rampPointAt(itemById(p, id) ?? ({} as Item), time) ? p : toggleRampPoint(p, id, time);
  const item = itemById(made, id);
  const point = item && rampPointAt(item, time);
  if (!item || !point || isLocked(p, item)) return p;
  return placeItem(made, retimed(item, { ramp: item.ramp!.map((r) => (r === point ? { ...r, speed: clamp(speed / item.speed, 0.1, 8) } : r)) }));
}

/** Cuts an item in two. Null when a piece would be too short. */
export function splitItem(p: Project, id: string, time: number): [Project, string] | null {
  const item = itemById(p, id);
  if (!item || isLocked(p, item) || time - item.at < SHORTEST || endOf(item) - time < SHORTEST) return null;
  const cut = sourceAt(item, time - item.at);
  const second: Item = { ...item, id: newId(), at: time, start: cut, tIn: null, fadeIn: 0, ...keysMoved(item, (k) => k + item.at - time) };
  if (second.text?.reveal) second.text = { ...second.text, reveal: undefined };
  if (item.source === MAX_STILL) { second.start = 0; second.end = item.end - cut; }
  const first: Item = { ...item, end: cut, tOut: null, fadeOut: 0 };
  if (item.caption && item.text && item.words) { // each half keeps the words that are said in it
    const n = item.words.filter((at) => at < time - item.at - 1e-3).length;
    const words = item.text.content.split(/\s+/).filter(Boolean);
    if (n > 0 && n < words.length && words.length === item.words.length) {
      const strong = (from: number, to: number) => item.strong && Object.fromEntries(Object.entries(item.strong).flatMap(([k, v]) => (+k >= from && +k < to ? [[+k - from, v]] : [])));
      Object.assign(first, { text: { ...item.text, content: words.slice(0, n).join(' ') }, words: item.words.slice(0, n), sure: item.sure?.slice(0, n), strong: strong(0, n) });
      Object.assign(second, { text: { ...second.text!, content: words.slice(n).join(' ') }, words: second.words!.slice(n), sure: item.sure?.slice(n), strong: strong(n, words.length) });
    }
  }
  return [{ ...p, items: p.items.flatMap((i) => (i.id === id ? [first, second] : [i])) }, second.id];
}

export function removeItem(p: Project, id: string, closeGap = false): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return p;
  const gap = lengthOf(item);
  return {
    ...p,
    items: p.items.filter((i) => i.id !== id)
      .map((i) => (closeGap && i.track === item.track && i.at >= item.at ? { ...i, at: Math.max(0, i.at - gap) } : i)),
  };
}

/* ---------- Linked clips ---------- */

/** These items and everything that is linked to them. */
export function withLinks(p: Project, ids: string[]): string[] {
  const links = new Set(p.items.filter((i) => i.link && ids.includes(i.id)).map((i) => i.link));
  return links.size ? p.items.filter((i) => ids.includes(i.id) || (i.link && links.has(i.link))).map((i) => i.id) : ids;
}

/** Do these items all belong to one link? */
export function isLinked(p: Project, ids: string[]): boolean {
  const link = itemById(p, ids[0] ?? null)?.link;
  return !!link && ids.every((id) => itemById(p, id)?.link === link);
}

export function linkItems(p: Project, ids: string[]): Project {
  const link = newId();
  const all = withLinks(p, ids);
  return { ...p, items: p.items.map((i) => (all.includes(i.id) ? { ...i, link } : i)) };
}

export function unlinkItems(p: Project, ids: string[]): Project {
  const all = withLinks(p, ids);
  return { ...p, items: p.items.map((i) => (all.includes(i.id) ? { ...i, link: undefined } : i)) };
}

/** New links for new clips: they belong together, but not to the clips they were made from. */
function relink(p: Project, made: string[]): Project {
  const fresh = new Map<string, string>();
  const old = p.items.filter((i) => made.includes(i.id) && i.link).map((i) => i.link!);
  for (const l of old) if (old.filter((x) => x === l).length > 1) fresh.set(l, newId());
  return { ...p, items: p.items.map((i) => (made.includes(i.id) && i.link ? { ...i, link: fresh.get(i.link) } : i)) };
}

/** Trims a clip, and the linked ones that start or end at the same time. All stop where the first of them has to stop. */
export function trimLinked(p: Project, id: string, side: 'l' | 'r', time: number): Project {
  const item = itemById(p, id);
  if (!item) return p;
  const edge = (i: Item) => (side === 'l' ? i.at : endOf(i));
  const ids = withLinks(p, [id]).filter((x) => { const i = itemById(p, x)!; return !isLocked(p, i) && Math.abs(edge(i) - edge(item)) < 0.02; });
  if (ids.length < 2) return trimItem(p, id, side, time);
  const run = (to: number) => ids.reduce((q, x) => trimItem(q, x, side, to), p);
  const edges = ids.map((x) => edge(itemById(run(time), x)!));
  return run(side === 'l' ? Math.max(...edges) : Math.min(...edges));
}

/** Cuts these items and the linked ones at this time. Gives the ids of the second parts. */
export function splitItems(p: Project, ids: string[], time: number): [Project, string[]] {
  const made: string[] = [];
  for (const id of withLinks(p, ids)) {
    const cut = splitItem(p, id, time);
    if (cut) { p = cut[0]; made.push(cut[1]); }
  }
  return [relink(p, made), made];
}

/** Moves the clips of a layer together, so there is no empty space between them. */
export function closeGaps(p: Project, track: string): Project {
  if (p.tracks.find((t) => t.id === track)?.locked) return p;
  let end = 0;
  const to = new Map<string, number>();
  for (const i of p.items.filter((x) => x.track === track).sort((a, b) => a.at - b.at)) { to.set(i.id, end); end += lengthOf(i); }
  return { ...p, items: p.items.map((i) => (to.has(i.id) ? { ...i, at: to.get(i.id)! } : i)) };
}

/** Takes away the empty space at this time. What follows on the layer moves forward. */
export function closeGapAt(p: Project, track: string, time: number): Project {
  if (p.tracks.find((t) => t.id === track)?.locked) return p;
  const own = p.items.filter((i) => i.track === track);
  const next = Math.min(...own.filter((i) => i.at > time).map((i) => i.at));
  const before = Math.max(0, ...own.filter((i) => endOf(i) <= time + 1e-4).map(endOf));
  if (!Number.isFinite(next) || own.some((i) => i.at <= time && endOf(i) > time)) return p;
  return { ...p, items: p.items.map((i) => (i.track === track && i.at >= next ? { ...i, at: i.at - (next - before) } : i)) };
}

/** Moves several items by the same time. One that does not fit any more goes to another layer. */
export function moveItems(p: Project, ids: string[], by: number, to?: { id: string; track: string }): Project {
  const moving = p.items.filter((i) => ids.includes(i.id) && !isLocked(p, i));
  if (!moving.length) return p;
  const dt = Math.max(by, -Math.min(...moving.map((i) => i.at)));
  let next: Project = { ...p, items: p.items.filter((i) => !moving.includes(i)) };
  for (const i of moving) next = placeItem(next, { ...i, at: i.at + dt, track: to?.id === i.id ? to.track : i.track });
  return next;
}

/**
 * Puts items exactly at their time and layer. Clips of those layers that are in the way move to the right to make room,
 * as little as needed. A clip under the start is cut in two first. Linked clips on other layers move along, so they stay in step.
 * When a layer can not take them (missing, locked or of another kind) the items are placed as `placeItem` does.
 */
export function insertItems(p: Project, items: Item[]): Project {
  const ids = new Set(items.map((i) => i.id));
  let q: Project = { ...p, items: p.items.filter((i) => !ids.has(i.id)) };
  const fits = items.every((i) => { const t = p.tracks.find((x) => x.id === i.track); return t && !t.locked && t.kind === kindFor(i.type); });
  if (!items.length || !fits) return items.reduce(placeItem, q);
  const tracks = new Set(items.map((i) => i.track));
  const mine = (i: Item) => tracks.has(i.track);
  let group = items;
  let start = Math.min(...group.map((i) => i.at));
  // A clip that ends just after the start is too short to cut: the new ones start behind it.
  const late = Math.max(0, ...q.items.filter((i) => mine(i) && i.at <= start - SHORTEST && endOf(i) > start && endOf(i) - start < SHORTEST).map((i) => endOf(i) - start));
  if (late) { group = group.map((i) => ({ ...i, at: i.at + late })); start += late; }
  const under = q.items.filter((i) => mine(i) && start - i.at >= SHORTEST && endOf(i) - start >= SHORTEST).map((i) => i.id);
  if (under.length) q = splitItems(q, under, start)[0];

  // Each layer moves its later clips just enough to clear the new ones. The push only grows, so they keep their order.
  const shift = new Map<string, number>();
  for (const track of tracks) {
    const taken = group.filter((i) => i.track === track);
    let by = 0;
    for (const c of q.items.filter((i) => i.track === track && endOf(i) > start + 1e-4).sort((a, b) => a.at - b.at)) {
      const len = lengthOf(c);
      let at = c.at + by;
      for (let hit = taken.find((g) => at < endOf(g) - 1e-4 && g.at < at + len - 1e-4); hit; hit = taken.find((g) => at < endOf(g) - 1e-4 && g.at < at + len - 1e-4)) at = endOf(hit);
      by = at - c.at;
      if (by > 1e-6) shift.set(c.id, by);
    }
  }
  // Linked clips on other layers follow the clip they belong to.
  const follow = new Map<string, number>();
  for (const i of q.items) {
    const by = shift.get(i.id);
    if (!by || !i.link) continue;
    for (const o of q.items) if (o.link === i.link && !mine(o) && !isLocked(q, o)) follow.set(o.id, Math.max(follow.get(o.id) ?? 0, by));
  }
  q = { ...q, items: q.items.map((i) => { const by = shift.get(i.id) ?? follow.get(i.id); return by ? { ...i, at: i.at + by } : i; }) };
  for (const id of follow.keys()) { const o = itemById(q, id)!; if (!isFree(q, o.track, o)) q = placeItem(q, o); }
  return { ...q, items: [...q.items, ...group] };
}

/** Copies of several items, with the first one at this time. */
export function copyItems(p: Project, items: Item[], at: number): [Project, string[]] {
  const first = Math.min(...items.map((i) => i.at));
  const ids: string[] = [];
  for (const i of items) {
    const [next, id] = copyItem(p, i, at + i.at - first);
    p = next;
    ids.push(id);
  }
  return [relink(p, ids), ids];
}

/** Cuts a video at this time and puts a still picture of it in between. What follows on the layer moves back. */
export function freezeItem(p: Project, id: string, time: number, media: string, seconds: number): [Project, string] | null {
  const item = itemById(p, id);
  if (!item || item.type !== 'video' || isLocked(p, item) || time < item.at - 1e-6 || time > endOf(item) + 1e-6) return null;
  const still: Item = {
    ...posed(item, time), id: newId(), type: 'image', name: `Freeze of ${item.name}`, media, at: time, start: 0, end: seconds, source: MAX_STILL,
    speed: 1, ramp: undefined, tIn: null, tOut: null, auto: undefined, forward: undefined, merged: undefined,
    steady: steadyStill(item.steady, sourceAt(item, time - item.at)),
  };
  const cut = splitItem(p, id, time);
  // Too close to an end for a cut: the still picture goes to that end.
  if (!cut) still.at = time - item.at < SHORTEST ? item.at : endOf(item);
  const after = (cut?.[0] ?? p).items.map((i) => (i.track === item.track && i.at >= still.at - 1e-4 ? { ...i, at: i.at + seconds } : i));
  return [{ ...(cut?.[0] ?? p), items: [...after, still] }, still.id];
}

/** Another file in the same place, with the same look. */
export function replaceMedia(p: Project, id: string, file: { id: string; name: string; kind: 'video' | 'image' | 'audio'; duration: number }): Project {
  const item = itemById(p, id);
  if (!item || isLocked(p, item)) return p;
  const still = file.kind === 'image';
  const seconds = lengthOf(item);
  const speed = still ? 1 : item.speed;
  const source = still ? MAX_STILL : file.duration;
  return updateItem(p, id, {
    type: file.kind, name: file.name, media: file.id, source, speed, ramp: undefined, start: 0, end: Math.min(source, seconds * speed),
    crop: { l: 0, t: 0, r: 0, b: 0 }, forward: undefined, merged: undefined, steady: undefined, trails: undefined, ...noAuto(item, 'crop', 'steady'),
  });
}

/** The ramp of a file that is turned around: what was at `end` is at 0. */
const turned = (ramp: RampPoint[] | undefined, end: number) => ramp?.map((r) => ({ ...r, at: end - r.at })).reverse();

/** Swaps the file for one that plays backwards. `media` is the used part of the old file, turned around. */
export function reverseItem(p: Project, id: string, media: string): Project {
  const item = itemById(p, id);
  if (!item?.media) return p;
  const seconds = item.end - item.start;
  return updateItem(p, id, { media, start: 0, end: seconds, source: seconds, ramp: turned(item.ramp, item.end), steady: steadyTurned(item.steady, item.end), trails: trailsTurned(item.trails, item.end), forward: { media: item.media, start: item.start, end: item.end, source: item.source } });
}

export function forwardItem(p: Project, id: string): Project {
  const item = itemById(p, id);
  const f = item?.forward;
  if (!item || !f) return p;
  // The clip may have been cut since then.
  return updateItem(p, id, { media: f.media, source: f.source, start: Math.max(0, f.end - item.end), end: f.end - item.start, ramp: turned(item.ramp, f.end), steady: steadyTurned(item.steady, f.end), trails: trailsTurned(item.trails, f.end), forward: undefined });
}

/** Puts a copy of an item at this time, by default right behind it. */
export function copyItem(p: Project, item: Item, at = endOf(item)): [Project, string] {
  const id = newId();
  return [placeItem(p, { ...item, id, at }), id];
}

/** Puts the sound of a video on its own layer and mutes the video. */
export function detachAudio(p: Project, id: string): [Project, string] | null {
  const item = itemById(p, id);
  if (!item || item.type !== 'video' || isLocked(p, item)) return null;
  const sound = newItem({
    type: 'audio', name: `Sound of ${item.name}`, media: item.media, at: item.at, start: item.start, end: item.end, source: item.source,
    speed: item.speed, ramp: item.ramp, volume: item.volume || 1, fadeIn: item.fadeIn, fadeOut: item.fadeOut,
    eq: item.eq, denoise: item.denoise, denoiseBy: item.denoiseBy, duck: item.duck, duckBy: item.duckBy, pitch: item.pitch, fx: item.fx, plugs: item.plugs, enhanced: item.enhanced, ...noAuto(item, ...Object.keys(item.auto ?? {}).filter((path) => !(SOUND as readonly string[]).includes(path.split('.')[0]))),
  });
  // The effects go with the sound. Keyframes of the volume would make the video heard again.
  const silent = { volume: 0, eq: undefined, denoise: undefined, denoiseBy: undefined, duck: undefined, duckBy: undefined, pitch: undefined, fx: undefined, plugs: undefined, enhanced: undefined, ...noAuto(item, ...SOUND) };
  return [linkItems(placeItem(updateItem(p, id, silent), sound), [id, sound.id]), sound.id];
}

export function updateTrack(p: Project, id: string, change: Partial<Track>): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, ...change } : t)) };
}

/** How loud this layer is, 0 when it is not heard at all. */
export function trackLevel(p: Project, id: string): number {
  const own = p.tracks.find((t) => t.id === id);
  if (!own || own.muted || (!own.solo && p.tracks.some((t) => t.solo))) return 0;
  return (own.volume ?? 1) * (p.volume ?? 1);
}

export function addTrack(p: Project, kind: TrackKind): Project {
  const track = newTrack(kind, p.tracks);
  const first = p.tracks.findIndex((t) => t.kind === kind);
  const place = kind === 'audio' || first < 0 ? (kind === 'audio' ? p.tracks.length : 0) : first;
  return { ...p, tracks: [...p.tracks.slice(0, place), track, ...p.tracks.slice(place)] };
}

export function removeTrack(p: Project, id: string): Project {
  return { ...p, tracks: p.tracks.filter((t) => t.id !== id), items: p.items.filter((i) => i.track !== id) };
}

/** Hides and mutes every other layer. When that is already so, all are shown and heard again. */
export function onlyTrack(p: Project, id: string): Project {
  const back = isOnly(p, id);
  return { ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, hidden: false, muted: false } : { ...t, hidden: !back, muted: !back })) };
}
export const isOnly = (p: Project, id: string) => p.tracks.length > 1 && p.tracks.every((t) => (t.id === id ? !t.hidden && !t.muted : t.hidden && t.muted));

/** A copy of a layer with its clips, right above it. */
export function copyTrack(p: Project, id: string): Project {
  const from = p.tracks.findIndex((t) => t.id === id);
  if (from < 0) return p;
  const track = { ...p.tracks[from], id: newId(), name: newTrack(p.tracks[from].kind, p.tracks).name, locked: false, source: undefined, cut: undefined, voice: undefined }; // one device records to one layer
  const items = p.items.filter((i) => i.track === id).map((i) => ({ ...i, id: newId(), track: track.id, link: undefined }));
  return { ...p, tracks: [...p.tracks.slice(0, from), track, ...p.tracks.slice(from)], items: [...p.items, ...items] };
}

export function moveTrack(p: Project, id: string, by: 1 | -1): Project {
  const from = p.tracks.findIndex((t) => t.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= p.tracks.length) return p;
  const tracks = [...p.tracks];
  [tracks[from], tracks[to]] = [tracks[to], tracks[from]];
  return { ...p, tracks };
}

export function toggleMarker(p: Project, time: number): Project {
  const near = p.markers.find((m) => Math.abs(m - time) < 0.05);
  return { ...p, markers: near === undefined ? [...p.markers, time].sort((a, b) => a - b) : p.markers.filter((m) => m !== near) };
}

/* ---------- Chapters ---------- */

const byTime = (list: Chapter[]) => [...list].sort((a, b) => a.at - b.at);

/** Adds a chapter. At the time of another one it gives that one, so two never start together. */
export function addChapter(p: Project, at: number, title = 'New chapter', id = newId()): Project {
  const time = Math.max(0, Math.round(at));
  if ((p.chapters ?? []).some((c) => Math.round(c.at) === time)) return p;
  return { ...p, chapters: byTime([...(p.chapters ?? []), { id, at: time, title }]) };
}

export function updateChapter(p: Project, id: string, patch: Partial<Omit<Chapter, 'id'>>): Project {
  const at = patch.at === undefined ? undefined : Math.max(0, Math.round(patch.at));
  if (at !== undefined && (p.chapters ?? []).some((c) => c.id !== id && Math.round(c.at) === at)) return p;
  return { ...p, chapters: byTime((p.chapters ?? []).map((c) => (c.id === id ? { ...c, ...patch, ...(at !== undefined && { at }) } : c))) };
}

export const removeChapter = (p: Project, id: string): Project => ({ ...p, chapters: (p.chapters ?? []).filter((c) => c.id !== id) });

/** A time as YouTube reads it: 00:05:39. */
export function chapterTime(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(t / 3600))}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`;
}

/**
 * The chapters as text to paste under a YouTube video, one per line. Times count from `from`,
 * the start of the exported part. YouTube needs a first chapter at 0, so "Intro" is added when there is none.
 */
export function chaptersText(p: Project, from = 0, to = Infinity): string {
  const list = (p.chapters ?? []).filter((c) => c.at >= from - 0.5 && c.at < to).map((c) => ({ at: Math.max(0, c.at - from), title: c.title.trim() || 'Untitled' }));
  if (!list.length) return '';
  if (Math.floor(list[0].at) > 0) list.unshift({ at: 0, title: 'Intro' });
  return list.map((c) => `${chapterTime(c.at)} ${c.title}`).join('\n');
}

/** The item that ends exactly where this one starts, on the same layer. */
/** The start of the picture clip before or after this moment. Null when there is none on that side. */
export function clipBeside(p: Project, time: number, way: 1 | -1): Item | null {
  const shown = p.items.filter((i) => (i.type === 'video' || i.type === 'image') && !p.tracks.find((t) => t.id === i.track)?.hidden);
  const side = shown.filter((i) => (way > 0 ? i.at > time + 0.01 : i.at < time - 0.01));
  return side.reduce<Item | null>((best, i) => (!best || (i.at - best.at) * way < 0 ? i : best), null);
}

export const itemBefore = (p: Project, item: Item) =>
  p.items.find((o) => o.track === item.track && o.id !== item.id && Math.abs(endOf(o) - item.at) < 0.05);

export interface History { past: Project[]; now: Project; future: Project[]; group: string | null }

export const startHistory = (now: Project): History => ({ past: [], now, future: [], group: null });

/** Adds a step. Steps with the same group directly after each other count as one. */
export function step(h: History, next: Project, group: string | null = null): History {
  if (next === h.now) return h;
  const now = { ...next, changed: Date.now() };
  if (group && group === h.group) return { ...h, now, future: [] };
  return { past: [...h.past, h.now].slice(-MOST_STEPS), now, future: [], group };
}

export function undo(h: History): History {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future], group: null };
}

export function redo(h: History): History {
  if (!h.future.length) return h;
  return { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1), group: null };
}

/** The colors chosen in a project: background, texts and borders. Each one once, the first 16. */
export function colorsOf(p: Project): string[] {
  const all = [p.background.kind === 'color' && p.background.color, ...(p.background.kind === 'gradient' ? p.background.gradient?.stops.map((s) => s.color) ?? [] : []), ...p.items.flatMap(({ text: t, frame: f, shape: s }) => [
    s?.fill && s.color, ...(s?.fill && s.gradient ? s.gradient.stops.map((c) => c.color) : []), s?.line && s.lineColor,
    t?.color, ...(t?.gradient?.stops.map((s) => s.color) ?? []), t?.back, t?.border, t?.bar, t?.rest?.color, t?.spoken?.color, f?.border && f.borderColor,
  ])];
  return [...new Set(all.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).map((c) => c.toUpperCase()))].slice(0, 16);
}
