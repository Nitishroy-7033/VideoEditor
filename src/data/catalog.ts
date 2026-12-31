// Everything that can be chosen from a list: looks, effects, transitions, fonts, templates, shapes and sounds.
import type { LookStep } from '../model/light';
import type { Spoken, TextStyle, Transition } from '../model/project';

/** Each step: what it does, the value that changes nothing, the value at full strength. */
export const FILTERS: { id: string; name: string; steps: LookStep[] }[] = [
  { id: 'none', name: 'None', steps: [] },
  { id: 'vivid', name: 'Vivid', steps: [['saturate', 1, 1.6], ['contrast', 1, 1.1]] },
  { id: 'charm', name: 'Charm', steps: [['sepia', 0, 0.25], ['saturate', 1, 1.3], ['hue', 0, -15]] },
  { id: 'sky', name: 'Sky', steps: [['hue', 0, 190], ['saturate', 1, 1.2]] },
  { id: 'beauty', name: 'Beauty', steps: [['brightness', 1, 1.1], ['contrast', 1, 0.9], ['saturate', 1, 1.1]] },
  { id: 'art', name: 'Art', steps: [['sepia', 0, 0.5], ['contrast', 1, 1.2]] },
  { id: 'blue', name: 'Blue', steps: [['hue', 0, 200], ['saturate', 1, 1.4], ['brightness', 1, 0.95]] },
  { id: 'food', name: 'Food', steps: [['saturate', 1, 1.3], ['brightness', 1, 1.05], ['sepia', 0, 0.15]] },
  { id: 'warm', name: 'Warm', steps: [['sepia', 0, 0.35], ['saturate', 1, 1.4], ['hue', 0, -20]] },
  { id: 'mono', name: 'Mono', steps: [['grey', 0, 1], ['contrast', 1, 1.15]] },
  { id: 'fade', name: 'Fade', steps: [['contrast', 1, 0.75], ['brightness', 1, 1.12], ['saturate', 1, 0.75]] },
  { id: 'noir', name: 'Noir', steps: [['grey', 0, 1], ['contrast', 1, 1.6], ['brightness', 1, 0.85]] },
  { id: 'golden', name: 'Golden', steps: [['sepia', 0, 0.45], ['saturate', 1, 1.7], ['brightness', 1, 1.05], ['hue', 0, -8]] },
  { id: 'cold', name: 'Cold', steps: [['sepia', 0, 0.3], ['hue', 0, 175], ['saturate', 1, 0.9], ['contrast', 1, 1.1]] },
  { id: 'retro', name: 'Retro', steps: [['sepia', 0, 0.4], ['contrast', 1, 0.85], ['saturate', 1, 1.25], ['brightness', 1, 1.08]] },
  { id: 'sunset', name: 'Sunset', steps: [['sepia', 0, 0.35], ['hue', 0, -35], ['saturate', 1, 1.8]] },
  { id: 'dream', name: 'Dream', steps: [['brightness', 1, 1.18], ['contrast', 1, 0.82], ['saturate', 1, 1.2], ['blur', 0, 0.8]] },
  { id: 'punch', name: 'Punch', steps: [['contrast', 1, 1.45], ['saturate', 1, 1.35]] },
  { id: 'matte', name: 'Matte', steps: [['contrast', 1, 0.8], ['saturate', 1, 0.6], ['brightness', 1, 1.05]] },
  { id: 'night', name: 'Night', steps: [['brightness', 1, 0.62], ['contrast', 1, 1.2], ['sepia', 0, 0.3], ['hue', 0, 185]] },
];

/** A number of an effect besides its strength. `part`: it is kept from 0 to 1 (as `normal` is) and shown from 0 to 100. */
/** An effect of a plugin can have other keys. */
export type EffectKey = 'x' | 'y' | 'size' | 'angle' | 'from' | 'bend' | 'fringe' | 'dark';
export interface EffectValue { key: EffectKey | (string & {}); label: string; min: number; max: number; normal: number; part?: true }
export interface EffectInfo {
  id: string; name: string; group: string;
  /** Its strength in the beginning. Without it: 60. */
  amount?: number;
  /** The strength goes both ways, from -100. */
  both?: true;
  values?: EffectValue[];
}
const at = (x: number, y: number): EffectValue[] => [
  { key: 'x', label: 'Left / right', min: 0, max: 100, normal: x, part: true }, { key: 'y', label: 'Up / down', min: 0, max: 100, normal: y, part: true },
];
const angle = (normal: number): EffectValue => ({ key: 'angle', label: 'Angle', min: -180, max: 180, normal });
const size = (normal: number, min = 5, label = 'Size'): EffectValue => ({ key: 'size', label, min, max: 100, normal, part: true });
export const EFFECT_GROUPS = ['Blur', 'Bend', 'Light', 'Style', 'Move', 'Weather', 'Cleanup', 'Background'];
export const EFFECTS: EffectInfo[] = [
  // Green screen. Its values use the names the shaders already get: angle is the color of the wall, size how much, bend the soft edge, dark the clean edges.
  { id: 'key', name: 'Chroma key', group: 'Background', amount: 100, values: [
    { key: 'angle', label: 'Color of the wall', min: 0, max: 360, normal: 135 }, { key: 'size', label: 'How much', min: 0, max: 100, normal: 0.6, part: true },
    { key: 'bend', label: 'Soft edge', min: 0, max: 100, normal: 25 }, { key: 'dark', label: 'Clean the edges', min: 0, max: 100, normal: 70 }] },
  { id: 'blur', name: 'Blur', group: 'Blur' }, { id: 'dirblur', name: 'Direction blur', group: 'Blur', values: [angle(0)] },
  { id: 'spinblur', name: 'Round blur', group: 'Blur', values: at(0.5, 0.5) }, { id: 'rush', name: 'Zoom blur', group: 'Blur', values: at(0.5, 0.5) },
  { id: 'focus', name: 'Soft edges', group: 'Blur', values: at(0.5, 0.5) },
  { id: 'twirl', name: 'Twirl', group: 'Bend', both: true, values: [...at(0.5, 0.5), size(0.5)] }, { id: 'bulge', name: 'Bulge', group: 'Bend', values: [...at(0.5, 0.5), size(0.4)] },
  { id: 'pinch', name: 'Pinch', group: 'Bend', values: [...at(0.5, 0.5), size(0.4)] }, { id: 'ripple', name: 'Ripple', group: 'Bend', values: [...at(0.5, 0.5), size(0.12, 2, 'Wave width')] },
  { id: 'wave', name: 'Waves', group: 'Bend' }, { id: 'fisheye', name: 'Fisheye', group: 'Bend' }, { id: 'mirror', name: 'Mirror', group: 'Bend' }, { id: 'kaleido', name: 'Kaleidoscope', group: 'Bend' },
  { id: 'glow', name: 'Glow', group: 'Light' }, { id: 'bloom', name: 'Bloom', group: 'Light', values: [{ key: 'from', label: 'Brighter than', min: 0, max: 100, normal: 60 }, size(0.4, 1)] },
  { id: 'flare', name: 'Lens flare', group: 'Light', values: at(0.3, 0.25) }, { id: 'leak', name: 'Light leak', group: 'Light' }, { id: 'spot', name: 'Spotlight', group: 'Light' },
  { id: 'vignette', name: 'Vignette', group: 'Light' }, { id: 'flash', name: 'Flash', group: 'Light' }, { id: 'strobe', name: 'Strobe', group: 'Light' },
  { id: 'mono', name: 'Black & white', group: 'Style' }, { id: 'invert', name: 'Negative', group: 'Style' }, { id: 'posterize', name: 'Posterize', group: 'Style' },
  { id: 'edges', name: 'Edges', group: 'Style' }, { id: 'emboss', name: 'Emboss', group: 'Style', values: [angle(45)] },
  { id: 'halftone', name: 'Halftone', group: 'Style', values: [{ key: 'size', label: 'Dot size', min: 4, max: 60, normal: 14 }, angle(45)] },
  { id: 'pixel', name: 'Pixelate', group: 'Style' }, { id: 'rgb', name: 'Color split', group: 'Style' }, { id: 'lens', name: 'Color fringe', group: 'Style' },
  { id: 'glitch', name: 'Glitch', group: 'Style' }, { id: 'vhs', name: 'VHS tape', group: 'Style' }, { id: 'old', name: 'Old film', group: 'Style' },
  { id: 'grain', name: 'Film grain', group: 'Style' }, { id: 'scan', name: 'Screen lines', group: 'Style' }, { id: 'bars', name: 'Cinema bars', group: 'Style' },
  { id: 'shake', name: 'Shake', group: 'Move' }, { id: 'pulse', name: 'Zoom pulse', group: 'Move' },
  { id: 'snow', name: 'Snow', group: 'Weather' }, { id: 'rain', name: 'Rain', group: 'Weather' }, { id: 'confetti', name: 'Confetti', group: 'Weather' },
  {
    id: 'lensfix', name: 'Lens fix', group: 'Cleanup', amount: 100, values: [
      { key: 'bend', label: 'Straight lines', min: -100, max: 100, normal: 0 }, { key: 'fringe', label: 'Color edges', min: -100, max: 100, normal: 0 }, { key: 'dark', label: 'Brighter corners', min: 0, max: 100, normal: 0 },
    ],
  },
];

export const TRANSITIONS = [
  { id: 'fade', name: 'Fade' }, { id: 'left', name: 'Slide left' }, { id: 'right', name: 'Slide right' }, { id: 'up', name: 'Slide up' },
  { id: 'down', name: 'Slide down' }, { id: 'zoom', name: 'Zoom' }, { id: 'spin', name: 'Spin' }, { id: 'wipe', name: 'Wipe' },
  { id: 'circle', name: 'Circle' }, { id: 'blur', name: 'Blur' },
  { id: 'pop', name: 'Pop' }, { id: 'bounce', name: 'Bounce' }, { id: 'flip', name: 'Flip' }, { id: 'wipeUp', name: 'Wipe up' },
  { id: 'doors', name: 'Doors' }, { id: 'blinds', name: 'Blinds' }, { id: 'clock', name: 'Clock' }, { id: 'diamond', name: 'Diamond' },
  { id: 'whip', name: 'Whip pan' }, { id: 'flash', name: 'Flash' }, { id: 'glitch', name: 'Glitch' }, { id: 'pixels', name: 'Pixels' },
];

/** Movements that repeat. `seconds` is a good length for one round. */
export const LOOPS = [
  { id: 'pulse', name: 'Pulse', seconds: 1.5 }, { id: 'beat', name: 'Heartbeat', seconds: 1 }, { id: 'float', name: 'Float', seconds: 3 },
  { id: 'sway', name: 'Sway', seconds: 3 }, { id: 'swing', name: 'Swing', seconds: 2 }, { id: 'shake', name: 'Shake', seconds: 1 },
  { id: 'spin', name: 'Spin', seconds: 3 }, { id: 'blink', name: 'Blink', seconds: 1 },
];

/** Speeds along a clip, from 0 at its start to 1 at its end. */
export const RAMPS: { id: string; name: string; points: { at: number; speed: number }[] }[] = [
  { id: 'up', name: 'Faster and faster', points: [{ at: 0, speed: 0.6 }, { at: 1, speed: 3 }] },
  { id: 'down', name: 'Slower and slower', points: [{ at: 0, speed: 3 }, { at: 1, speed: 0.6 }] },
  { id: 'hero', name: 'Slow in the middle', points: [{ at: 0, speed: 2 }, { at: 0.35, speed: 2 }, { at: 0.45, speed: 0.4 }, { at: 0.55, speed: 0.4 }, { at: 0.65, speed: 2 }, { at: 1, speed: 2 }] },
  { id: 'rush', name: 'Fast in the middle', points: [{ at: 0, speed: 0.7 }, { at: 0.3, speed: 0.7 }, { at: 0.5, speed: 5 }, { at: 0.7, speed: 0.7 }, { at: 1, speed: 0.7 }] },
  { id: 'jump', name: 'Slow, then fast', points: [{ at: 0, speed: 0.5 }, { at: 0.48, speed: 0.5 }, { at: 0.52, speed: 3 }, { at: 1, speed: 3 }] },
];

/** Slow camera moves over the whole clip. The numbers are added to its own size and place. */
export const MOVES: { name: string; from: { scale: number; x: number; y: number }; to: { scale: number; x: number; y: number } }[] = [
  { name: 'Zoom in', from: { scale: 1, x: 0, y: 0 }, to: { scale: 1.3, x: 0, y: 0 } },
  { name: 'Zoom out', from: { scale: 1.3, x: 0, y: 0 }, to: { scale: 1, x: 0, y: 0 } },
  { name: 'Move left', from: { scale: 1.2, x: 0.08, y: 0 }, to: { scale: 1.2, x: -0.08, y: 0 } },
  { name: 'Move right', from: { scale: 1.2, x: -0.08, y: 0 }, to: { scale: 1.2, x: 0.08, y: 0 } },
  { name: 'Move up', from: { scale: 1.2, x: 0, y: 0.08 }, to: { scale: 1.2, x: 0, y: -0.08 } },
  { name: 'Move down', from: { scale: 1.2, x: 0, y: -0.08 }, to: { scale: 1.2, x: 0, y: 0.08 } },
];

export const MASKS = [
  ['circle', 'Circle'], ['rect', 'Rectangle'], ['round', 'Rounded'], ['heart', 'Heart'], ['star', 'Star'], ['diamond', 'Diamond'], ['polygon', 'Polygon'], ['half', 'Half'], ['linear', 'Fade'], ['radial', 'Round fade'], ['person', 'Person'],
] as const;

/** Shapes that a crop can keep: width / height. 0 is free. */
export const CROP_RATIOS = [['0', 'Free'], ['1.7778', '16:9'], ['0.5625', '9:16'], ['1', '1:1'], ['0.8', '4:5'], ['1.3333', '4:3']] as const;

/**
 * Ready looks for the edge of a picture. `circle` makes the shape round, `ratio` crops to that shape, the rest is set as it is.
 * Colors here are content, so they are written directly.
 */
export const FRAME_LOOKS = [
  { name: 'PiP circle', icon: 'float', circle: true, place: { scale: 0.35, x: 0.8, y: 0.75 }, frame: { border: 30, borderColor: '#FFFFFF', shadow: 60 } },
  { name: 'Soft vignette', icon: 'square', frame: { soft: 70 } },
  { name: 'Card', icon: 'layout', place: { scale: 0.8, x: 0.5, y: 0.5 }, frame: { round: 14, shadow: 50, shadowBlur: 45 } },
  { name: 'Phone frame', icon: 'ratio', ratio: 0.5625, place: { scale: 0.85, x: 0.5, y: 0.5 }, frame: { round: 18, border: 45, borderColor: '#111111', outside: true, shadow: 45 } },
] as const;

export const EQ_PRESETS = [
  { name: 'Clear voice', eq: { low: -5, mid: 3, high: 4 } }, { name: 'More bass', eq: { low: 7, mid: 0, high: 0 } },
  { name: 'Brighter', eq: { low: 0, mid: 0, high: 6 } }, { name: 'Phone call', eq: { low: -12, mid: 8, high: -12 } },
];

export const BLENDS = [
  ['source-over', 'Normal'], ['darken', 'Darken'], ['multiply', 'Multiply'], ['color-burn', 'Color burn'], ['lighten', 'Lighten'], ['screen', 'Screen'], ['color-dodge', 'Color dodge'], ['lighter', 'Add'],
  ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'],
] as const;

export const FONTS = ['Segoe UI', 'Arial', 'Arial Black', 'Verdana', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Impact', 'Courier New', 'Comic Sans MS'];

/** The first color of a box behind a text, and of its outline, when they are switched on in the record view. */
export const TEXT_BOX = '#000000';
export const TEXT_OUTLINE = '#000000';

export const TEXT: TextStyle = {
  content: 'Your text', font: 'Segoe UI', size: 72, spacing: 0, height: 1.2, weight: 700, align: 'center', textCase: 'none',
  color: '#FFFFFF', colorAlpha: 100, back: null, border: null, borderWidth: 4, shadow: '#000000', shadowAlpha: 40,
};

const NAME: Partial<TextStyle> = { content: 'Your name\nWhat you do', size: 56, weight: 700, align: 'left', shadowAlpha: 0 };
/** `low` ones are for the lower left corner: who is speaking. */
export const TEXTS: { name: string; y: number; style: Partial<TextStyle>; low?: boolean }[] = [
  { name: 'Title', y: 0.5, style: { content: 'Your title', size: 120, weight: 800 } },
  { name: 'Subtitle', y: 0.62, style: { content: 'Your subtitle', size: 60, weight: 500 } },
  { name: 'Caption', y: 0.86, style: { content: 'Your caption', size: 48, weight: 600, back: '#000000' } },
  { name: 'Outline', y: 0.5, style: { content: 'OUTLINE', size: 130, weight: 800, font: 'Impact', border: '#000000', borderWidth: 8 } },
  { name: 'Quote', y: 0.5, style: { content: '“Your quote”', size: 80, weight: 400, font: 'Georgia' } },
  { name: 'Highlight', y: 0.5, style: { content: 'HIGHLIGHT', size: 90, weight: 800, color: '#111111', back: '#FFC23D', shadowAlpha: 0 } },
  { name: 'Neon', y: 0.5, style: { content: 'NEON', size: 130, weight: 700, color: '#FFF0FB', border: '#FF2FD0', borderWidth: 3, shadow: '#FF2FD0', shadowAlpha: 100 } },
  { name: 'Comic', y: 0.5, style: { content: 'POW!', size: 150, weight: 700, font: 'Comic Sans MS', color: '#FFE14D', border: '#D11A2A', borderWidth: 8 } },
  { name: 'Typewriter', y: 0.5, style: { content: 'Once upon a time…', size: 64, weight: 400, font: 'Courier New', reveal: { kind: 'letters', seconds: 1.5 } } },
  { name: 'Breaking news', y: 0.82, style: { content: 'BREAKING NEWS', size: 72, weight: 800, font: 'Arial Black', back: '#C8102E', shadowAlpha: 0 } },
  { name: 'Wide', y: 0.5, style: { content: 'WIDE', size: 80, weight: 300, spacing: 30 } },
  { name: 'Yellow caption', y: 0.84, style: { content: 'Your caption', size: 64, weight: 800, color: '#FFE14D', border: '#000000', borderWidth: 6 } },
  { name: 'Word by word', y: 0.5, style: { content: 'One word at a time', size: 84, weight: 800, reveal: { kind: 'words', seconds: 1.5 } } },
  { name: 'Dark', low: true, y: 0.82, style: { ...NAME, back: '#1F2937', bar: '#FFC23D', rest: { size: 62, color: '#C9D1DC' } } },
  { name: 'Light', low: true, y: 0.82, style: { ...NAME, color: '#111827', back: '#FFFFFF', bar: '#2F6BFF', rest: { size: 62, color: '#4B5563' } } },
  { name: 'News', low: true, y: 0.84, style: { ...NAME, weight: 800, back: '#C8102E', bar: '#FFFFFF', rest: { size: 58, color: '#FFFFFF' } } },
  { name: 'Clean', low: true, y: 0.82, style: { ...NAME, bar: '#FFFFFF', shadowAlpha: 60, rest: { size: 58, color: '#E5E7EB' } } },
];

/** How captions look. The colored ones show the word that is said now. */
export const CAPTION_LOOKS: { name: string; y: number; style: Partial<TextStyle> }[] = [
  { name: 'Box', y: 0.86, style: { size: 48, weight: 600, back: '#000000' } },
  { name: 'Outline', y: 0.84, style: { size: 60, weight: 800, border: '#000000', borderWidth: 6 } },
  { name: 'Sing along', y: 0.84, style: { size: 60, weight: 800, border: '#000000', borderWidth: 6, spoken: { kind: 'color', color: '#FFE14D' } } },
  { name: 'Highlight', y: 0.82, style: { size: 60, weight: 800, shadowAlpha: 60, spoken: { kind: 'box', color: '#7C3AED' } } },
  { name: 'Grow', y: 0.8, style: { size: 66, weight: 800, textCase: 'uppercase', border: '#000000', borderWidth: 7, spoken: { kind: 'grow', color: '#4ADE80' } } },
  { name: 'One word', y: 0.7, style: { size: 130, weight: 800, textCase: 'uppercase', border: '#000000', borderWidth: 9, spoken: { kind: 'one', color: '#FFFFFF' } } },
];

/** Ready-made styles of the Subtitles screen. */
export interface SubtitleLook { name: string; x?: number; y: number; style: Partial<TextStyle>; tIn?: Transition; tOut?: Transition }
const EDGED: Partial<TextStyle> = { border: '#000000', borderWidth: 6 };
export const SUBTITLE_LOOKS: SubtitleLook[] = [
  { name: 'Minimal', y: 0.88, style: { size: 46, weight: 500, shadowAlpha: 60, wrap: 42 } },
  { name: 'Creator Bold', y: 0.74, style: { ...EDGED, size: 92, weight: 800, font: 'Arial Black', textCase: 'uppercase', borderWidth: 9, wrap: 16, spoken: { kind: 'grow', color: '#FFE14D', grow: 12, seconds: 0.1 } }, tIn: { kind: 'pop', seconds: 0.2 } },
  { name: 'Podcast', y: 0.82, style: { size: 58, weight: 700, back: '#111114', backAlpha: 75, pad: 45, round: 35, shadowAlpha: 0, wrap: 32, spoken: { kind: 'color', color: '#FFB84D', dim: 60, seconds: 0.12 } } },
  { name: 'Karaoke', y: 0.82, style: { ...EDGED, size: 66, weight: 800, wrap: 28, spoken: { kind: 'karaoke', color: '#FFE14D', dim: 55, line: true } } },
  { name: 'Cinematic', y: 0.9, style: { size: 44, weight: 400, font: 'Georgia', spacing: 1, color: '#F4EBD8', shadowAlpha: 70, wrap: 46 }, tIn: { kind: 'fade', seconds: 0.35 }, tOut: { kind: 'fade', seconds: 0.35 } },
  { name: 'News', y: 0.88, style: { size: 50, weight: 700, back: '#B3121D', pad: 35, round: 0, shadowAlpha: 0, wrap: 40 } },
  { name: 'Documentary', y: 0.88, style: { size: 46, weight: 500, back: '#000000', backAlpha: 55, pad: 35, round: 8, shadowAlpha: 0, wrap: 42 }, tIn: { kind: 'fade', seconds: 0.2 }, tOut: { kind: 'fade', seconds: 0.2 } },
  { name: 'Social Pop', y: 0.7, style: { ...EDGED, size: 80, weight: 800, borderWidth: 7, wrap: 18, spoken: { kind: 'box', color: '#7C3AED', seconds: 0.08 } }, tIn: { kind: 'bounce', seconds: 0.35, power: 12 } },
  { name: 'Lower Third', x: 0.28, y: 0.84, style: { size: 48, weight: 600, align: 'left', back: '#14161A', backAlpha: 85, bar: '#38BDF8', pad: 45, shadowAlpha: 0, wrap: 30 }, tIn: { kind: 'left', seconds: 0.35, power: 15 } },
];
/** Ways to move. Each one sets the said word, the start and the end, and leaves the rest of the look. */
export interface SubtitleMove { name: string; note: string; spoken?: Spoken; reveal?: TextStyle['reveal']; tIn?: Transition; tOut?: Transition; keywords?: boolean }
export const SUBTITLE_MOVES: SubtitleMove[] = [
  { name: 'None', note: 'Stands still' },
  { name: 'Word by word', note: 'The said word has a color', spoken: { kind: 'color', color: '#FFB84D', seconds: 0.1 } },
  { name: 'Karaoke', note: 'Fills up, the others are dim', spoken: { kind: 'karaoke', color: '#FFE14D', dim: 50, line: true } },
  { name: 'Pop in', note: 'Each word pops up when said', spoken: { kind: 'show', color: '#FFFFFF', enter: 'pop', seconds: 0.22 } },
  { name: 'Emphasis', note: 'Large, colored keywords', spoken: { kind: 'keys', color: '#4ADE80', grow: 25 }, keywords: true },
  { name: 'Word reveal', note: 'Each word rises when said', spoken: { kind: 'show', color: '#FFFFFF', enter: 'rise', seconds: 0.25 } },
  { name: 'Phrase', note: 'A box follows the phrase', spoken: { kind: 'phrase', color: '#7C3AED', seconds: 0.12 } },
  { name: 'Fade', note: 'Comes and goes softly', tIn: { kind: 'fade', seconds: 0.25 }, tOut: { kind: 'fade', seconds: 0.25 } },
  { name: 'Bounce', note: 'Drops in and bounces', tIn: { kind: 'bounce', seconds: 0.5, power: 15 } },
  { name: 'Slide', note: 'Slides in from below', tIn: { kind: 'up', seconds: 0.3, power: 10 }, tOut: { kind: 'fade', seconds: 0.15 } },
  { name: 'Typewriter', note: 'Letter by letter', reveal: { kind: 'letters', seconds: 1 } },
];
/** What the buttons of each app cover, as parts of a vertical picture. They change with the app and the phone, so these are careful values. */
export const SAFE_AREAS = {
  shorts: { name: 'YouTube Shorts', l: 0.06, t: 0.15, r: 0.13, b: 0.2 },
  reels: { name: 'Instagram Reels', l: 0.06, t: 0.12, r: 0.12, b: 0.22 },
  tiktok: { name: 'TikTok', l: 0.06, t: 0.08, r: 0.14, b: 0.2 },
};

/** Languages for automatic captions. The first one lets the model find out. */
export const LANGUAGES = [
  ['', 'Find out'], ['en', 'English'], ['hi', 'Hindi'], ['gu', 'Gujarati'], ['mr', 'Marathi'], ['ta', 'Tamil'], ['te', 'Telugu'], ['bn', 'Bengali'], ['ur', 'Urdu'],
  ['ar', 'Arabic'], ['zh', 'Chinese'], ['nl', 'Dutch'], ['fr', 'French'], ['de', 'German'], ['id', 'Indonesian'], ['it', 'Italian'], ['ja', 'Japanese'],
  ['ko', 'Korean'], ['pl', 'Polish'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['es', 'Spanish'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['vi', 'Vietnamese'],
] as const;

/** A template sets the ratio and adds these texts and effects. */
export interface Template {
  name: string;
  note: string;
  ratio: string;
  texts: { at: number; length: number; y: number; style: Partial<TextStyle>; tIn?: string }[];
  effects: { at: number; length: number; kind: string; amount: number }[];
}
export const TEMPLATES: Template[] = [
  { name: 'YouTube intro', note: '16:9, title and subtitle', ratio: '16:9',
    texts: [
      { at: 0, length: 4, y: 0.45, tIn: 'zoom', style: { content: 'CHANNEL NAME', size: 130, weight: 800 } },
      { at: 0.6, length: 3.4, y: 0.6, tIn: 'up', style: { content: 'New video every week', size: 52, weight: 500 } },
    ],
    effects: [{ at: 0, length: 4, kind: 'vignette', amount: 60 }] },
  { name: 'Reel hook', note: '9:16, big hook and caption', ratio: '9:16',
    texts: [
      { at: 0, length: 3, y: 0.2, tIn: 'down', style: { content: 'WAIT FOR IT', size: 120, weight: 800, font: 'Impact', border: '#000000', borderWidth: 8 } },
      { at: 0, length: 5, y: 0.82, style: { content: 'Follow for more', size: 54, back: '#000000' } },
    ],
    effects: [{ at: 0, length: 1, kind: 'pulse', amount: 50 }] },
  { name: 'Square quote', note: '1:1, quote with a name', ratio: '1:1',
    texts: [
      { at: 0, length: 5, y: 0.45, tIn: 'fade', style: { content: '“Make it simple.”', size: 96, font: 'Georgia', weight: 400 } },
      { at: 0.8, length: 4.2, y: 0.62, tIn: 'fade', style: { content: '— Your name', size: 44, weight: 500 } },
    ],
    effects: [] },
  { name: 'Cinematic', note: '21:9, film look', ratio: '21:9',
    texts: [{ at: 0.5, length: 4, y: 0.5, tIn: 'blur', style: { content: 'A SHORT FILM', size: 90, spacing: 16, weight: 300 } }],
    effects: [{ at: 0, length: 5, kind: 'grain', amount: 35 }, { at: 0, length: 5, kind: 'vignette', amount: 55 }] },
  { name: 'Birthday', note: '9:16, wishes with confetti', ratio: '9:16',
    texts: [
      { at: 0, length: 6, y: 0.4, tIn: 'bounce', style: { content: 'HAPPY\nBIRTHDAY', size: 150, weight: 800, font: 'Impact', color: '#FFE14D', border: '#D11A2A', borderWidth: 8 } },
      { at: 1, length: 5, y: 0.62, tIn: 'pop', style: { content: 'to the best one', size: 60 } },
    ],
    effects: [{ at: 0, length: 6, kind: 'confetti', amount: 80 }] },
  { name: 'News', note: '16:9, headline at the bottom', ratio: '16:9',
    texts: [
      { at: 0.3, length: 6, y: 0.78, tIn: 'left', style: { content: 'BREAKING NEWS', size: 64, weight: 800, font: 'Arial Black', back: '#C8102E', shadowAlpha: 0 } },
      { at: 0.8, length: 5.5, y: 0.89, tIn: 'left', style: { content: 'Write your headline here', size: 46, back: '#111827', shadowAlpha: 0 } },
    ],
    effects: [] },
  { name: 'Old memories', note: '4:3, old film with a date', ratio: '4:3',
    texts: [{ at: 0.5, length: 4.5, y: 0.85, style: { content: 'Summer 1986', size: 60, font: 'Courier New', weight: 400, reveal: { kind: 'letters', seconds: 1.2 } } }],
    effects: [{ at: 0, length: 5, kind: 'old', amount: 80 }] },
  { name: 'Sale', note: '1:1, offer for a shop', ratio: '1:1',
    texts: [
      { at: 0, length: 5, y: 0.35, tIn: 'pop', style: { content: 'SALE', size: 240, weight: 800, font: 'Impact' } },
      { at: 0.5, length: 4.5, y: 0.6, tIn: 'flip', style: { content: '50% OFF', size: 120, weight: 800, color: '#111111', back: '#FFC23D', shadowAlpha: 0 } },
      { at: 1, length: 4, y: 0.8, tIn: 'fade', style: { content: 'Only this week', size: 54 } },
    ],
    effects: [{ at: 0, length: 0.6, kind: 'flash', amount: 60 }] },
];

const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
/** Shapes become a picture in the library, so every tool for pictures works on them. */
export const SHAPES: { name: string; draw: (c: string) => string }[] = [
  { name: 'Background', draw: (c) => svg(1920, 1920, `<rect width="1920" height="1920" fill="${c}"/>`) },
  { name: 'Rectangle', draw: (c) => svg(800, 450, `<rect width="800" height="450" fill="${c}"/>`) },
  { name: 'Rounded', draw: (c) => svg(800, 450, `<rect width="800" height="450" rx="70" fill="${c}"/>`) },
  { name: 'Circle', draw: (c) => svg(600, 600, `<circle cx="300" cy="300" r="300" fill="${c}"/>`) },
  { name: 'Ring', draw: (c) => svg(600, 600, `<circle cx="300" cy="300" r="270" fill="none" stroke="${c}" stroke-width="50"/>`) },
  { name: 'Triangle', draw: (c) => svg(600, 540, `<path d="M300 0 600 540H0z" fill="${c}"/>`) },
  { name: 'Star', draw: (c) => svg(600, 570, `<path d="M300 0l71 217h229L415 351l70 219-185-135-185 135 70-219L0 217h229z" fill="${c}"/>`) },
  { name: 'Heart', draw: (c) => svg(600, 540, `<path d="M300 540C-150 230 60-90 300 110 540-90 750 230 300 540z" fill="${c}"/>`) },
  { name: 'Arrow', draw: (c) => svg(800, 400, `<path d="M0 130h500V0l300 200-300 200V270H0z" fill="${c}"/>`) },
  { name: 'Bubble', draw: (c) => svg(800, 600, `<path d="M80 0h640a80 80 0 0 1 80 80v320a80 80 0 0 1-80 80H330L180 600V480H80a80 80 0 0 1-80-80V80A80 80 0 0 1 80 0z" fill="${c}"/>`) },
  { name: 'Line', draw: (c) => svg(1000, 24, `<rect width="1000" height="24" rx="12" fill="${c}"/>`) },
  { name: 'Frame', draw: (c) => svg(1920, 1080, `<rect x="20" y="20" width="1880" height="1040" fill="none" stroke="${c}" stroke-width="40"/>`) },
];

/** Plain color backgrounds for the timeline. Each one is the shape Background in that color. */
export const BACKGROUNDS: { name: string; color: string }[] = [
  { name: 'Black', color: '#000000' }, { name: 'White', color: '#FFFFFF' }, { name: 'Red', color: '#E11D2E' },
  { name: 'Orange', color: '#F97316' }, { name: 'Yellow', color: '#FACC15' }, { name: 'Green', color: '#16A34A' },
  { name: 'Teal', color: '#0D9488' }, { name: 'Blue', color: '#2563EB' }, { name: 'Navy', color: '#1E293B' },
  { name: 'Purple', color: '#7C3AED' }, { name: 'Pink', color: '#EC4899' }, { name: 'Grey', color: '#6B7280' },
];

const label = (w: number, text: string, back: string, color: string, turn = 0) => svg(w, 220, `<g transform="rotate(${turn} ${w / 2} 110)"><rect x="14" y="40" width="${w - 28}" height="140" rx="28" fill="${back}"/><text x="${w / 2}" y="139" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="80" fill="${color}">${text}</text></g>`);
const burst = (text: string, back: string, color: string, size: number) => {
  const points = Array.from({ length: 32 }, (_, i) => { const r = i % 2 ? 235 : 295; const a = (i * Math.PI) / 16; return `${(300 + r * Math.cos(a)).toFixed(1)},${(300 + r * Math.sin(a)).toFixed(1)}`; });
  return svg(600, 600, `<polygon points="${points.join(' ')}" fill="${back}"/><text x="300" y="${300 + size * 0.36}" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="${size}" fill="${color}">${text}</text>`);
};
const round = (back: string, body: string) => svg(400, 400, `<circle cx="200" cy="200" r="190" fill="${back}"/><g fill="none" stroke="#fff" stroke-width="44" stroke-linecap="round" stroke-linejoin="round">${body}</g>`);
/** Ready-made pictures. Each comes with a movement of LOOPS. */
export const STICKERS: { name: string; loop: string; file: string }[] = [
  { name: 'Subscribe', loop: 'pulse', file: label(640, 'SUBSCRIBE', '#E11D2E', '#FFFFFF') },
  { name: 'Follow', loop: 'pulse', file: label(500, 'FOLLOW', '#2F6BFF', '#FFFFFF') },
  { name: 'Like', loop: 'beat', file: svg(600, 540, '<path d="M300 540C-150 230 60-90 300 110 540-90 750 230 300 540z" fill="#F43F5E"/>') },
  { name: 'New', loop: 'swing', file: burst('NEW', '#F43F5E', '#FFFFFF', 150) },
  { name: 'Sale', loop: 'swing', file: burst('SALE', '#FFC23D', '#111111', 140) },
  { name: 'Wow', loop: 'beat', file: burst('WOW!', '#7C3AED', '#FFFFFF', 125) },
  { name: 'Live', loop: 'blink', file: svg(420, 180, '<rect width="420" height="180" rx="36" fill="#E11D2E"/><circle cx="80" cy="90" r="28" fill="#fff"/><text x="250" y="122" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="92" fill="#fff">LIVE</text>') },
  { name: 'Yes', loop: 'pulse', file: round('#16A34A', '<path d="M112 206l62 62 118-128"/>') },
  { name: 'No', loop: 'shake', file: round('#E11D2E', '<path d="M130 130l140 140M270 130L130 270"/>') },
  { name: 'Look here', loop: 'float', file: svg(300, 420, '<path d="M95 0h110v220h95L150 420 0 220h95z" fill="#FFC23D"/>') },
  { name: 'Place', loop: 'float', file: svg(320, 440, '<path d="M160 0a160 160 0 0 1 160 160c0 110-160 280-160 280S0 270 0 160A160 160 0 0 1 160 0z" fill="#E11D2E"/><circle cx="160" cy="158" r="62" fill="#fff"/>') },
  { name: 'Swipe up', loop: 'float', file: svg(360, 360, '<g fill="none" stroke="#fff" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"><path d="M50 180L180 50l130 130"/><path d="M50 310l130-130 130 130" opacity=".55"/></g>') },
];
export const EMOJI = [...'😀😂😍😎🤔😱😭🥳👍👏🙏💪🔥💖⭐✨🎉🎁💯🚀💡📌✅❌'];

type Synth = (t: number, noise: number) => number;
const tone = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);
const RATE = 44100;
/** A tone that falls to `low`. `more` hertz higher at the start, and so fast. */
const sweep = (t: number, low: number, more: number, fast: number) => Math.sin(2 * Math.PI * (low * t + (more * (1 - Math.exp(-t * fast))) / fast));
/** Takes high tones away. The smaller `k`, the more of them. */
const soft = () => { let v = 0; return (x: number, k: number) => (v += (x - v) * k); };
const ends = (t: number, seconds: number) => Math.min(1, t / 0.5, (seconds - t) / 0.5);
/** Small sounds made by the app itself, so there is something to use without any file. */
export const SOUND_GROUPS = ['Hits', 'Moves', 'Signals', 'Rooms', 'Music'] as const;
/** `start` is for a sound that remembers what came before, as a filter does. */
export const SOUNDS: { name: string; group: (typeof SOUND_GROUPS)[number]; seconds: number; synth?: Synth; start?(): Synth }[] = [
  { name: 'Pop', group: 'Hits', seconds: 0.25, synth: (t) => tone(700 - 1600 * t, t) * Math.exp(-t * 22) },
  { name: 'Click', group: 'Hits', seconds: 0.12, synth: (t, n) => n * Math.exp(-t * 90) },
  { name: 'Ding', group: 'Signals', seconds: 1.6, synth: (t) => (tone(1175, t) + 0.5 * tone(2350, t) + 0.25 * tone(3525, t)) * 0.5 * Math.exp(-t * 3.2) },
  { name: 'Whoosh', group: 'Moves', seconds: 0.9, synth: (t, n) => n * 0.6 * Math.sin(Math.PI * Math.min(1, t / 0.9)) ** 3 },
  { name: 'Boom', group: 'Hits', seconds: 1.8, synth: (t) => tone(38 + 60 * Math.exp(-t * 9), t) * Math.exp(-t * 2.4) },
  { name: 'Beat (8 s)', group: 'Music', seconds: 8, synth: (t, n) => {
    const kick = t % 0.5;
    const hat = (t + 0.25) % 0.5;
    const snare = (t + 0.5) % 1;
    return 0.8 * tone(45 + 90 * Math.exp(-kick * 30), kick) * Math.exp(-kick * 9) + 0.16 * n * Math.exp(-hat * 60) + 0.3 * n * Math.exp(-snare * 18);
  } },
  { name: 'Calm pad (12 s)', group: 'Music', seconds: 12, synth: (t) => {
    const chord = [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6]][Math.floor(t / 4) % 3];
    const local = t % 4;
    return chord.reduce((sum, hz) => sum + tone(hz, t) + 0.3 * tone(hz * 2.003, t), 0) * 0.14 * Math.min(1, local / 0.8, (4 - local) / 0.8);
  } },
  { name: 'Impact', group: 'Hits', seconds: 2.5, start: () => { const low = soft(); return (t, n) => 0.75 * sweep(t, 34, 110, 7) * Math.exp(-t * 1.8) + 0.5 * low(n, 0.25) * Math.exp(-t * 12); } },
  { name: 'Deep hit', group: 'Hits', seconds: 3.5, synth: (t) => 0.9 * sweep(t, 28, 50, 4) * Math.exp(-t * 1.1) + 0.2 * tone(56, t) * Math.exp(-t * 2) },
  { name: 'Knock', group: 'Hits', seconds: 0.7, synth: (t) => [0, 0.22].reduce((sum, at) => sum + (t < at ? 0 : 0.8 * tone(190, t - at) * Math.exp(-(t - at) * 38)), 0) },
  { name: 'Riser', group: 'Moves', seconds: 4, start: () => { const low = soft(); let turn = 0; return (t, n) => { const k = t / 4; turn += (2 * Math.PI * 110 * 8 ** k) / RATE; return k * k * (0.3 * Math.sin(turn) + 0.7 * low(n, 0.03 + 0.4 * k)) * Math.min(1, (4 - t) / 0.03); }; } },
  { name: 'Short riser', group: 'Moves', seconds: 1.5, start: () => { const low = soft(); return (t, n) => { const k = t / 1.5; return 1.0 * k ** 3 * low(n, 0.04 + 0.5 * k) * Math.min(1, (1.5 - t) / 0.02); }; } },
  { name: 'Fall', group: 'Moves', seconds: 2.5, start: () => { let turn = 0; return (t) => { turn += (2 * Math.PI * 900 * 0.06 ** (t / 2.5)) / RATE; return 0.5 * Math.sin(turn) * Math.min(1, t / 0.02, (2.5 - t) / 0.6); }; } },
  { name: 'Fast whoosh', group: 'Moves', seconds: 0.45, start: () => { const low = soft(); return (t, n) => { const k = Math.sin((Math.PI * t) / 0.45); return 1.1 * k ** 2 * low(n, 0.05 + 0.5 * k); }; } },
  { name: 'Slow whoosh', group: 'Moves', seconds: 2, start: () => { const low = soft(); return (t, n) => { const k = Math.sin((Math.PI * t) / 2); return 1.7 * k ** 2 * low(n, 0.02 + 0.15 * k); }; } },
  { name: 'Success', group: 'Signals', seconds: 1.4, synth: (t) => [523.3, 659.3, 784].reduce((sum, hz, i) => sum + (t < i * 0.11 ? 0 : 0.3 * tone(hz, t) * Math.exp(-(t - i * 0.11) * 4) * Math.min(1, (t - i * 0.11) / 0.005)), 0) },
  { name: 'Error', group: 'Signals', seconds: 0.6, synth: (t) => 0.35 * (tone(196, t) + 0.5 * tone(392, t)) * (t % 0.3 < 0.2 ? Math.min(1, (t % 0.3) / 0.005, (0.2 - (t % 0.3)) / 0.02) : 0) },
  { name: 'Beep', group: 'Signals', seconds: 0.4, synth: (t) => 0.5 * tone(1000, t) * Math.min(1, t / 0.005, (0.4 - t) / 0.01) },
  { name: 'Clock (10 s)', group: 'Signals', seconds: 10, synth: (t, n) => { const k = t % 1; return (0.5 * n + 0.4 * tone(t % 2 < 1 ? 2100 : 1700, k)) * Math.exp(-k * 130); } },
  { name: 'Quiet room (20 s)', group: 'Rooms', seconds: 20, start: () => { const [one, two] = [soft(), soft()]; return (_t, n) => 0.12 * two(one(n, 0.05), 0.05); } },
  { name: 'Wind (15 s)', group: 'Rooms', seconds: 15, start: () => { const [one, two] = [soft(), soft()]; return (t, n) => { const k = 0.55 + 0.3 * tone(1 / 7.5, t) + 0.15 * tone(0.4, t); return 3 * k * two(one(n, 0.01 + 0.03 * k), 0.06) * ends(t, 15); }; } },
  { name: 'Rain (15 s)', group: 'Rooms', seconds: 15, start: () => { const low = soft(); let drop = 0; return (t, n) => { drop = Math.abs(n) > 0.9995 ? 1 : drop * 0.994; return (0.16 * (n - low(n, 0.12)) + 0.35 * drop * n) * ends(t, 15); }; } },
  { name: 'Slow beat (8 s)', group: 'Music', seconds: 8, synth: (t, n) => {
    const [kick, snare, hat] = [t % 2 < 1.5 ? (t % 2) % 0.75 : 9, (t + 1) % 2, t % 0.25];
    return 0.85 * sweep(kick, 42, 80, 28) * Math.exp(-kick * 7) + 0.32 * n * Math.exp(-snare * 14) + 0.1 * n * Math.exp(-hat * 70);
  } },
  { name: 'Dark drone (15 s)', group: 'Music', seconds: 15, synth: (t) => 0.22 * [55, 55.3, 82.4, 110.4].reduce((sum, hz, i) => sum + tone(hz, t) * (0.7 + 0.3 * tone(0.07 + i * 0.03, t)), 0) * ends(t, 15) },
];

export function makeSound(index: number): File {
  const { name, seconds, start } = SOUNDS[index];
  const synth = start?.() ?? SOUNDS[index].synth!;
  const rate = RATE;
  const n = Math.floor(seconds * rate);
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const word = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); word(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); word(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const v = synth(i / rate, Math.random() * 2 - 1);
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v * 0.8)) * 32767, true);
  }
  return new File([view.buffer as ArrayBuffer], `${name}.wav`, { type: 'audio/wav' });
}

/* ---------- Colors to start with. They are content that people choose, not the look of the app (that is design/tokens.css). ---------- */
export const ACCENTS = [['#E0B65A', 'Gold'], ['#FF7A3D', 'Orange'], ['#FF4D6D', 'Red'], ['#F062C0', 'Pink'], ['#A78BFA', 'Purple'], ['#4D9FFF', 'Blue'], ['#22C7C7', 'Turquoise'], ['#3FDC8F', 'Green'], ['#F3F3F5', 'White']] as const;
export const NEW_COLORS = { brand: ['#FF7A3D', '#FFC23D', '#FFFFFF', '#111111'], brandMore: '#3D8BFF', shape: '#FF7A3D', edge: '#000000', screen: '#00B140' };

/** Shapes a finished video can get. */
export const RATIO_SHAPES: readonly string[] = ['16:9', '9:16', '1:1', '4:5', '4:3', '3:2', '21:9'];

/** The tile of each ready-made export: an icon on a color of that place. Plain icons, not the logos of the brands. */
export const PRESET_TILES: Record<string, { icon: string; color: string }> = {
  youtube: { icon: 'play', color: '#e5383b' },
  shorts: { icon: 'film', color: '#d62f5a' },
  reel: { icon: 'camera', color: '#c13584' },
  story: { icon: 'image', color: '#8a3ab9' },
  tiktok: { icon: 'music', color: '#25c2c8' },
  youtube4k: { icon: 'play', color: '#a4161a' },
  text: { icon: 'screen', color: '#2f855a' },
  feed: { icon: 'image', color: '#e1306c' },
  x: { icon: 'x', color: '#3a3d45' },
  facebook: { icon: 'share', color: '#1877f2' },
  linkedin: { icon: 'person', color: '#0a66c2' },
  custom: { icon: 'sliders', color: '#5b5e66' },
};

/** A small picture with sky, skin, leaves and grey, to show what a LUT does while no clip gives a picture. */
export const SAMPLE_PICTURE = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3B82C4"/><stop offset="1" stop-color="#F2C9A0"/></linearGradient>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#111111"/><stop offset="1" stop-color="#F5F5F5"/></linearGradient></defs>
<rect width="160" height="110" fill="url(#s)"/><circle cx="118" cy="40" r="16" fill="#FFE7A8"/>
<path d="M0 110 L40 70 L75 100 L110 62 L160 108 V130 H0 Z" fill="#2F6B3A"/>
<circle cx="52" cy="96" r="18" fill="#D9A07A"/><rect y="130" width="160" height="30" fill="url(#g)"/></svg>`)}`;

/** The colors of the app logo (public/logo.svg): its tile, its four clips and its screen. */
export const LOGO = { tile: '#16171A', clips: ['#EA4335', '#FBBC04', '#34A853', '#4285F4'], screen: '#FFFFFF' } as const;
