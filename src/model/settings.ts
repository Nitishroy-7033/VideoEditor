// What the user can adjust. Stored on this device, not in the project.
import { cleanOutput, type Output } from './output.ts';

/** The sizes of the preview: pixels of the short side, and their names. */
export const PREVIEW_SIZES: Record<number, string> = { 360: 'Draft', 480: 'Fast', 720: 'Normal', 1080: 'Sharp' };

export interface Settings {
  /** 2: gold became the normal main color. */
  version: number;
  /* Look */
  accent: string;
  tone: 'dark' | 'black' | 'grey' | 'blue' | 'light';
  /** Pixels between the windows. */
  gap: number;
  /** Corners, in percent of the normal roundness. */
  round: number;
  size: number; // percent, desktop only
  motion: boolean;
  /* Timeline */
  snap: boolean;
  snapPixels: number;
  edgeSpeed: number; // 1 is normal
  rowHeight: number; // pixels, 0 is automatic
  follow: 'page' | 'center' | 'off';
  wheel: 'scroll' | 'sideways' | 'zoom';
  film: boolean;
  waves: boolean;
  /** Smaller copies of large videos for smooth playback. Export always uses the real files. */
  proxies: boolean;
  closeGap: boolean;
  /** The lane with the chapters, under the layers. */
  chapterLane: boolean;
  /** The whole project as a thin strip under the timeline. Desktop only. */
  overview: boolean;
  /* Preview and playback */
  volume: number;
  loop: boolean;
  previewShort: number;
  /** The picture gets smaller while it plays, when the computer cannot keep up. */
  autoQuality: boolean;
  /** Shows how many pictures a second the preview plays. */
  frameMeter: boolean;
  guides: 'none' | 'thirds' | 'center' | 'safe' | 'shorts' | 'reels' | 'tiktok';
  previewSnap: boolean;
  /** Rulers at the preview, and the own guide lines of the project. */
  rulers: boolean;
  time: 'frames' | 'tenths' | 'seconds';
  frameStep: number;
  secondStep: number;
  /** The sound panel: only what is needed every day, or everything. */
  soundMode: 'basic' | 'advanced';
  /** Built-in sounds by name: marked with a star, and the last ones that were used. */
  starSounds: string[];
  lastSounds: string[];
  /* New clips and projects */
  stillLength: number;
  textLength: number;
  effectLength: number;
  transition: number;
  font: string;
  textColor: string;
  ratio: string;
  fitRatio: boolean;
  /** What the app shows first: the home page with all projects, the last project, or a new one. */
  start: 'home' | 'last' | 'new';
  /* Export */
  exportShort: number;
  exportFps: number;
  exportQuality: 'small' | 'good' | 'best';
  exportName: 'project' | 'date';
  exportShow: boolean;
  /** Also writes the chapters as a text file next to the video. */
  chapterFile: boolean;
  /** The other choices of an export. Only what was chosen, see output.ts. */
  output: Partial<Output>;
  /* Other */
  noteSeconds: number;
  /** Only the keys that differ from the normal ones. An empty text means no key. */
  keys: Record<string, string>;
}

export const DEFAULTS: Settings = {
  version: 3, accent: '#E0B65A', tone: 'dark', gap: 8, round: 100, size: 100, motion: true,
  snap: true, snapPixels: 8, edgeSpeed: 1, rowHeight: 0, follow: 'page', wheel: 'scroll', film: true, waves: true, proxies: true, closeGap: false, chapterLane: false, overview: true,
  volume: 1, loop: false, previewShort: 1080, autoQuality: true, frameMeter: false, guides: 'none', previewSnap: true, rulers: false, time: 'frames', frameStep: 1, secondStep: 1, soundMode: 'basic', starSounds: [], lastSounds: [],
  stillLength: 4, textLength: 4, effectLength: 4, transition: 0.6, font: 'Segoe UI', textColor: '#FFFFFF', ratio: '16:9', fitRatio: true, start: 'home',
  exportShort: 1080, exportFps: 30, exportQuality: 'good', exportName: 'project', exportShow: false, chapterFile: true, output: {},
  noteSeconds: 5, keys: {},
};

/** The values that can be chosen, or the lowest and the highest number. */
export const CHOICES = {
  tone: ['dark', 'grey', 'black', 'blue', 'light'], size: [80, 90, 100, 110, 125, 150], rowHeight: [26, 0, 52], follow: ['page', 'center', 'off'],
  wheel: ['scroll', 'sideways', 'zoom'], previewShort: [360, 480, 720, 1080], guides: ['none', 'thirds', 'center', 'safe', 'shorts', 'reels', 'tiktok'], time: ['frames', 'tenths', 'seconds'],
  start: ['home', 'last', 'new'], ratio: ['16:9', '9:16', '1:1', '4:5', '4:3', '3:2', '21:9'],
  exportQuality: ['small', 'good', 'best'], exportName: ['project', 'date'], soundMode: ['basic', 'advanced'],
} as const;
export const RANGES = {
  gap: [0, 16], round: [0, 200], snapPixels: [2, 30], edgeSpeed: [0.25, 3], volume: [0, 1], frameStep: [1, 30], secondStep: [0.5, 30],
  stillLength: [1, 20], textLength: [1, 20], effectLength: [1, 20], transition: [0.1, 3], noteSeconds: [2, 20],
  exportShort: [144, 4320], exportFps: [1, 120],
} as const;

/** Takes what is usable from a stored or loaded file. Everything else gets its normal value. */
export function cleanSettings(raw: unknown): Settings {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULTS, keys: {} } as Record<string, unknown>;
  // Before version 2 every setting was stored, also the ones nobody had touched. The orange of that time was the normal color.
  const wasNormal = from.version === undefined && typeof from.accent === 'string' && from.accent.toUpperCase() === '#FF7A3D';
  // Before version 3 the preview was 720 by default, which makes small text of a screen soft.
  const softPreview = !(Number(from.version) >= 3) && from.previewShort === 720;
  for (const [key, normal] of Object.entries(DEFAULTS)) {
    const v = from[key];
    if (key === 'keys' || key === 'output' || key === 'version' || (key === 'accent' && wasNormal) || (key === 'previewShort' && softPreview) || typeof v !== typeof normal) continue;
    const range = (RANGES as unknown as Record<string, [number, number]>)[key];
    const choices = (CHOICES as unknown as Record<string, unknown[]>)[key];
    if (Array.isArray(normal)) { if (Array.isArray(v)) out[key] = v.filter((x) => typeof x === 'string' && x.length < 60).slice(0, 200); }
    else if (range) { if (Number.isFinite(v)) out[key] = Math.max(range[0], Math.min(range[1], v as number)); }
    else if (choices) { if (choices.includes(v)) out[key] = v; }
    else if (key === 'accent' || key === 'textColor') { if (/^#[0-9a-f]{6}$/i.test(v as string)) out[key] = v; }
    else if (key === 'font') { if (/^[\w -]{1,60}$/.test(v as string)) out[key] = v; }
    else out[key] = v;
  }
  out.output = cleanOutput(from.output);
  if (from.keys && typeof from.keys === 'object') {
    out.keys = Object.fromEntries(Object.entries(from.keys).filter(([id, k]) => ACTIONS.some((a) => a.id === id) && typeof k === 'string' && k.length < 40));
  }
  return out as unknown as Settings;
}

/* ---------- Keyboard shortcuts ---------- */

export const ACTIONS = [
  { id: 'play', group: 'Play', name: 'Play or pause', key: 'Space' },
  { id: 'back', group: 'Play', name: 'Step back', key: 'Left' },
  { id: 'on', group: 'Play', name: 'Step on', key: 'Right' },
  { id: 'jumpBack', group: 'Play', name: 'Jump back', key: 'Shift+Left' },
  { id: 'jumpOn', group: 'Play', name: 'Jump on', key: 'Shift+Right' },
  { id: 'shuttleBack', group: 'Play', name: 'Play backwards, again for faster', key: 'J' },
  { id: 'stop', group: 'Play', name: 'Stop', key: 'K' },
  { id: 'shuttleOn', group: 'Play', name: 'Play, again for faster', key: 'L' },
  { id: 'start', group: 'Play', name: 'Go to the start', key: 'Home' },
  { id: 'end', group: 'Play', name: 'Go to the end', key: 'End' },
  { id: 'loop', group: 'Play', name: 'Loop on or off', key: 'Shift+L' },
  { id: 'split', group: 'Edit', name: 'Split at the playhead', key: 'S' },
  { id: 'delete', group: 'Edit', name: 'Delete clip, keep the space', key: 'Delete' },
  { id: 'deleteGap', group: 'Edit', name: 'Delete and move later clips up', key: 'Backspace' },
  { id: 'copy', group: 'Edit', name: 'Copy', key: 'Ctrl+C' },
  { id: 'paste', group: 'Edit', name: 'Paste at the playhead', key: 'Ctrl+V' },
  { id: 'copyGrade', group: 'Edit', name: 'Copy the colors of the clip', key: 'Ctrl+Alt+C' },
  { id: 'pasteGrade', group: 'Edit', name: 'Paste the colors', key: 'Ctrl+Alt+V' },
  { id: 'duplicate', group: 'Edit', name: 'Duplicate', key: 'Ctrl+D' },
  { id: 'undo', group: 'Edit', name: 'Undo', key: 'Ctrl+Z' },
  { id: 'redo', group: 'Edit', name: 'Redo', key: 'Ctrl+Y' },
  { id: 'all', group: 'Edit', name: 'Select all clips', key: 'Ctrl+A' },
  { id: 'link', group: 'Edit', name: 'Link or unlink clips', key: 'Ctrl+L' },
  { id: 'marker', group: 'Edit', name: 'Marker', key: 'M' },
  { id: 'chapter', group: 'Edit', name: 'Chapter at the playhead', key: 'Shift+M' },
  { id: 'keyframe', group: 'Edit', name: 'Keyframe on or off', key: 'Shift+K' },
  { id: 'freeze', group: 'Edit', name: 'Freeze frame', key: 'F' },
  { id: 'rangeIn', group: 'Edit', name: 'Export from here', key: 'I' },
  { id: 'rangeOut', group: 'Edit', name: 'Export up to here', key: 'O' },
  { id: 'insert', group: 'Edit', name: 'Insert the marked part of the source', key: ',' },
  { id: 'overwrite', group: 'Edit', name: 'Overwrite with the marked part of the source', key: '.' },
  { id: 'viewEdit', group: 'View', name: 'Edit screen', key: 'Alt+1' },
  { id: 'viewAudio', group: 'View', name: 'Audio screen', key: 'Alt+2' },
  { id: 'viewColor', group: 'View', name: 'Color screen', key: 'Alt+3' },
  { id: 'viewEffects', group: 'View', name: 'Effects screen', key: 'Alt+4' },
  { id: 'viewSubtitles', group: 'View', name: 'Subtitles screen', key: 'Alt+5' },
  { id: 'viewExport', group: 'View', name: 'Export screen', key: 'Alt+6' },
  { id: 'select', group: 'View', name: 'Select tool', key: 'V' },
  { id: 'cut', group: 'View', name: 'Cut tool', key: 'C' },
  { id: 'ripple', group: 'View', name: 'Ripple trim tool', key: 'B' },
  { id: 'roll', group: 'View', name: 'Roll tool', key: 'R' },
  { id: 'slip', group: 'View', name: 'Slip tool', key: 'Y' },
  { id: 'slide', group: 'View', name: 'Slide tool', key: 'U' },
  { id: 'snap', group: 'View', name: 'Snapping on or off', key: 'N' },
  { id: 'zoomIn', group: 'View', name: 'Zoom in the timeline', key: '+' },
  { id: 'zoomOut', group: 'View', name: 'Zoom out the timeline', key: '-' },
  { id: 'fitPreview', group: 'View', name: 'Show the whole preview again', key: '0' },
  { id: 'rulers', group: 'View', name: 'Rulers and guide lines on or off', key: 'Shift+R' },
  { id: 'studio', group: 'View', name: 'Live studio', key: 'Shift+C' },
  { id: 'camera1', group: 'Cameras', name: 'Show camera 1', key: '1' },
  { id: 'camera2', group: 'Cameras', name: 'Show camera 2', key: '2' },
  { id: 'camera3', group: 'Cameras', name: 'Show camera 3', key: '3' },
  { id: 'camera4', group: 'Cameras', name: 'Show camera 4', key: '4' },
  { id: 'camera5', group: 'Cameras', name: 'Show camera 5', key: '5' },
  { id: 'camera6', group: 'Cameras', name: 'Show camera 6', key: '6' },
  { id: 'camera7', group: 'Cameras', name: 'Show camera 7', key: '7' },
  { id: 'camera8', group: 'Cameras', name: 'Show camera 8', key: '8' },
  { id: 'camera9', group: 'Cameras', name: 'Show camera 9', key: '9' },
  { id: 'save', group: 'Project', name: 'Save now', key: 'Ctrl+S' },
  { id: 'export', group: 'Project', name: 'Export', key: 'Ctrl+E' },
  { id: 'settings', group: 'Project', name: 'Settings', key: 'Ctrl+,' },
  { id: 'find', group: 'Project', name: 'Find an action', key: 'Ctrl+K' },
] as const;
export type ActionId = (typeof ACTIONS)[number]['id'];

export const keyOf = (keys: Record<string, string>, id: string) => keys[id] ?? ACTIONS.find((a) => a.id === id)!.key;

const NAMES: Record<string, string> = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' };
interface Press { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }

/** Other words people use for an action. */
const OTHER_WORDS: Partial<Record<ActionId, string>> = {
  split: 'cut divide razor', delete: 'remove', deleteGap: 'ripple delete remove', duplicate: 'copy again', freeze: 'still picture hold', keyframe: 'animate', rangeIn: 'in point range', rangeOut: 'out point range',
  snap: 'magnet', export: 'render save video', link: 'unlink group', cut: 'razor blade split', all: 'everything', loop: 'repeat', chapter: 'youtube', find: 'search command', rulers: 'grid lines', play: 'start', settings: 'options preferences',
};
export interface Findable { id: string; group: string; name: string; words?: string }
/** The actions that have all of these words. Those whose name begins with them come first. `more`: things without a key. */
export function findActions(text: string, more: readonly Findable[] = []): Findable[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all: Findable[] = [...ACTIONS.filter((a) => a.id !== 'find').map((a) => ({ ...a, words: OTHER_WORDS[a.id] })), ...more];
  const score = (a: Findable) => {
    const name = a.name.toLowerCase();
    if (!words.every((w) => `${name} ${a.group.toLowerCase()} ${a.words ?? ''}`.includes(w))) return -1;
    if (!words.length || name.startsWith(words.join(' '))) return 0;
    return words.every((w) => name.split(/\W+/).some((n) => n.startsWith(w))) ? 1 : words.every((w) => name.includes(w)) ? 2 : 3;
  };
  return all.map((a) => [a, score(a)] as const).filter(([, s]) => s >= 0).sort((a, b) => a[1] - b[1]).map(([a]) => a);
}

/** The pressed keys as a text, like "Ctrl+Shift+Z". Null while only Ctrl, Shift or Alt is down. */
export function comboOf(e: Press): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'Process'].includes(e.key)) return null;
  const key = NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  // For a sign like + the keyboard itself needs Shift, so it is not part of the shortcut.
  const sign = e.key.length === 1 && e.key !== ' ' && e.key.toLowerCase() === e.key.toUpperCase();
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey && !sign ? 'Shift+' : ''}${key}`;
}

/** Second keys that work as long as nothing else uses them. */
const ALSO: Record<string, ActionId> = { 'Shift+Delete': 'deleteGap', 'Shift+Backspace': 'deleteGap', 'Ctrl+Shift+Z': 'redo', '=': 'zoomIn' };

export const actionFor = (keys: Record<string, string>, combo: string): ActionId | undefined =>
  ACTIONS.find((a) => keyOf(keys, a.id) === combo)?.id ?? ALSO[combo];

/** Gives an action a new key. An action that had this key before loses it, and is told in the answer. */
export function setActionKey(keys: Record<string, string>, id: string, combo: string): [keys: Record<string, string>, lost: string | null] {
  const next = { ...keys, [id]: combo };
  const other = combo ? ACTIONS.find((a) => a.id !== id && keyOf(keys, a.id) === combo) : undefined;
  if (other) next[other.id] = '';
  for (const a of ACTIONS) if (next[a.id] === a.key) delete next[a.id];
  return [next, other?.name ?? null];
}
