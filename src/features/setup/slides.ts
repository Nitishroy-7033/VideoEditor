// The features that the installer shows while it works. Each slide has a moving picture with the same name in pictures.tsx.
// Only what the app really does belongs here: docs/editor-plan.md has the list.

export type Kind = 'video' | 'audio' | 'text' | 'effect' | 'chapter';
export interface Slide { id: string; kind: Kind; title: string; line: string; more: readonly (readonly [icon: string, text: string])[]; seconds: number }

export const SLIDES = [
  { id: 'cut', kind: 'video', seconds: 7, title: 'Cut without fear', line: 'Split, drop the bad part, and the rest closes the gap.',
    more: [['scissors', 'Split and trim'], ['ripple', 'Ripple and roll'], ['speed', 'Speed and reverse'], ['proxy', 'Any number of layers']] },
  { id: 'color', kind: 'effect', seconds: 8, title: 'Color like a film', line: 'Move the mouse over the picture to compare before and after.',
    more: [['wheels', 'Color wheels'], ['curve', 'Curves and scopes'], ['stills', 'LUTs and looks'], ['wand', 'Automatic color']] },
  { id: 'cutout', kind: 'effect', seconds: 7, title: 'Take the background away', line: 'With a green screen or without one. A label can follow the person.',
    more: [['person', 'Find the person'], ['dropper', 'Green screen'], ['mask', 'Masks'], ['target', 'Follow a thing']] },
  { id: 'captions', kind: 'text', seconds: 8, title: 'Captions that write themselves', line: 'OneClick listens on your computer, writes the words and translates them.',
    more: [['captions', 'Automatic captions'], ['language', 'Translation'], ['text', 'Word by word looks'], ['openFile', 'SRT and VTT']] },
  { id: 'sound', kind: 'audio', seconds: 7, title: 'Clean sound', line: 'Noise, hum and wind go away. The voice stays.',
    more: [['wand', 'Noise remover'], ['sliders', 'Equalizer'], ['volume', 'Loudness'], ['mic', 'Voice recording']] },
  { id: 'animate', kind: 'text', seconds: 7, title: 'Make it move', line: 'Keyframes for almost every value, each with its own speed curve.',
    more: [['key', 'Keyframes'], ['pen', 'Motion path'], ['transitions', 'Transitions'], ['sparkles', 'Effects']] },
  { id: 'record', kind: 'video', seconds: 8, title: 'Record screen, camera and voice', line: 'Build scenes and change between them while you record.',
    more: [['screen', 'Screen or window'], ['webcam', 'Cameras'], ['hear', 'Sound mixer'], ['phone', 'Phone as a camera']] },
  { id: 'live', kind: 'audio', seconds: 7, title: 'Go live everywhere', line: 'One picture, several platforms at the same time.',
    more: [['live', 'Several platforms'], ['chat', 'Chat in the window'], ['text', 'Overlays'], ['remote', 'Remote control']] },
  { id: 'export', kind: 'video', seconds: 7, title: 'One video, every shape', line: 'Wide, tall or square. Exports run in the background.',
    more: [['film', 'MP4, MOV, MKV, WebM'], ['crop', 'Another shape'], ['log', 'Export queue'], ['music', 'Sound only']] },
  { id: 'private', kind: 'chapter', seconds: 7, title: 'Your videos stay with you', line: 'No account and no upload. The work is done on your computer.',
    more: [['lock', 'No account'], ['cloud', 'No upload'], ['link', 'Phone link'], ['plugin', 'Plugins']] },
] as const satisfies readonly Slide[];

export type SlideId = (typeof SLIDES)[number]['id'];

/** The slide `by` steps away. After the last one comes the first. */
export const stepTo = (now: number, by: number) => (((now + by) % SLIDES.length) + SLIDES.length) % SLIDES.length;
