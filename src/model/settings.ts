// What the user can adjust. Stored on this device, not in the project.
import { cleanOutput, type Output } from './output.ts';

export interface Settings {
  /** 2: gold became the normal main color. */
  version: number;
  /* Look */
  accent: string;
  tone: 'dark' | 'black' | 'grey' | 'blue';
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
  /* Preview and playback */
  volume: number;
  loop: boolean;
  previewShort: number;
  guides: 'none' | 'thirds' | 'center' | 'safe';
  previewSnap: boolean;
  time: 'frames' | 'tenths' | 'seconds';
  frameStep: number;
  secondStep: number;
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
  version: 2, accent: '#E0B65A', tone: 'dark', size: 100, motion: true,
  snap: true, snapPixels: 8, edgeSpeed: 1, rowHeight: 0, follow: 'page', wheel: 'scroll', film: true, waves: true, proxies: true, closeGap: false, chapterLane: false,
  volume: 1, loop: false, previewShort: 720, guides: 'none', previewSnap: true, time: 'frames', frameStep: 1, secondStep: 1,
  stillLength: 4, textLength: 4, effectLength: 4, transition: 0.6, font: 'Segoe UI', textColor: '#FFFFFF', ratio: '16:9', fitRatio: true, start: 'home',
  exportShort: 1080, exportFps: 30, exportQuality: 'good', exportName: 'project', exportShow: false, chapterFile: true, output: {},
  noteSeconds: 5, keys: {},
};

/** The values that can be chosen, or the lowest and the highest number. */
export const CHOICES = {
  tone: ['dark', 'black', 'grey', 'blue'], size: [80, 90, 100, 110, 125, 150], rowHeight: [26, 0, 52], follow: ['page', 'center', 'off'],
  wheel: ['scroll', 'sideways', 'zoom'], previewShort: [480, 720, 1080], guides: ['none', 'thirds', 'center', 'safe'], time: ['frames', 'tenths', 'seconds'],
  start: ['home', 'last', 'new'], ratio: ['16:9', '9:16', '1:1', '4:5', '4:3', '3:2', '21:9'],
  exportQuality: ['small', 'good', 'best'], exportName: ['project', 'date'],
} as const;
export const RANGES = {
  snapPixels: [2, 30], edgeSpeed: [0.25, 3], volume: [0, 1], frameStep: [1, 30], secondStep: [0.5, 30],
  stillLength: [1, 20], textLength: [1, 20], effectLength: [1, 20], transition: [0.1, 3], noteSeconds: [2, 20],
  exportShort: [144, 4320], exportFps: [1, 120],
} as const;

/** Takes what is usable from a stored or loaded file. Everything else gets its normal value. */
export function cleanSettings(raw: unknown): Settings {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULTS, keys: {} } as Record<string, unknown>;
  // Before version 2 every setting was stored, also the ones nobody had touched. The orange of that time was the normal color.
  const wasNormal = from.version === undefined && typeof from.accent === 'string' && from.accent.toUpperCase() === '#FF7A3D';
  for (const [key, normal] of Object.entries(DEFAULTS)) {
    const v = from[key];
    if (key === 'keys' || key === 'output' || key === 'version' || (key === 'accent' && wasNormal) || typeof v !== typeof normal) continue;
    const range = (RANGES as unknown as Record<string, [number, number]>)[key];
    const choices = (CHOICES as unknown as Record<string, unknown[]>)[key];
    if (range) { if (Number.isFinite(v)) out[key] = Math.max(range[0], Math.min(range[1], v as number)); }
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
  { id: 'delete', group: 'Edit', name: 'Delete clip', key: 'Delete' },
  { id: 'deleteGap', group: 'Edit', name: 'Delete and close the gap', key: 'Shift+Delete' },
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
  { id: 'viewExport', group: 'View', name: 'Export screen', key: 'Alt+5' },
  { id: 'select', group: 'View', name: 'Select tool', key: 'V' },
  { id: 'cut', group: 'View', name: 'Cut tool', key: 'C' },
  { id: 'ripple', group: 'View', name: 'Ripple trim tool', key: 'B' },
  { id: 'roll', group: 'View', name: 'Roll tool', key: 'R' },
  { id: 'slip', group: 'View', name: 'Slip tool', key: 'Y' },
  { id: 'slide', group: 'View', name: 'Slide tool', key: 'U' },
  { id: 'snap', group: 'View', name: 'Snapping on or off', key: 'N' },
  { id: 'zoomIn', group: 'View', name: 'Zoom in the timeline', key: '+' },
  { id: 'zoomOut', group: 'View', name: 'Zoom out the timeline', key: '-' },
  { id: 'save', group: 'Project', name: 'Save now', key: 'Ctrl+S' },
  { id: 'export', group: 'Project', name: 'Export', key: 'Ctrl+E' },
  { id: 'settings', group: 'Project', name: 'Settings', key: 'Ctrl+,' },
] as const;
export type ActionId = (typeof ACTIONS)[number]['id'];

export const keyOf = (keys: Record<string, string>, id: string) => keys[id] ?? ACTIONS.find((a) => a.id === id)!.key;

const NAMES: Record<string, string> = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' };
interface Press { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }

/** The pressed keys as a text, like "Ctrl+Shift+Z". Null while only Ctrl, Shift or Alt is down. */
export function comboOf(e: Press): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'Process'].includes(e.key)) return null;
  const key = NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  // For a sign like + the keyboard itself needs Shift, so it is not part of the shortcut.
  const sign = e.key.length === 1 && e.key !== ' ' && e.key.toLowerCase() === e.key.toUpperCase();
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey && !sign ? 'Shift+' : ''}${key}`;
}

/** Second keys that work as long as nothing else uses them. */
const ALSO: Record<string, ActionId> = { Backspace: 'delete', 'Shift+Backspace': 'deleteGap', 'Ctrl+Shift+Z': 'redo', '=': 'zoomIn' };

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
