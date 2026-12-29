// What the website tells about: its parts in the order of the page, and the features of the menu panel.
// A feature names the part that shows it, so the menu and the timeline at the bottom come from the same list.

export type Kind = 'video' | 'audio' | 'text' | 'effect' | 'chapter';
export interface Part { id: string; name: string; kind: Kind }

/** The parts of the page, from the top. Each one is a clip on the timeline at the bottom. */
export const PARTS: Part[] = [
  { id: 'hero', name: 'Start', kind: 'chapter' },
  { id: 'cut', name: 'Cut', kind: 'video' },
  { id: 'color', name: 'Color', kind: 'effect' },
  { id: 'cutout', name: 'Cutout', kind: 'effect' },
  { id: 'animate', name: 'Animate', kind: 'text' },
  { id: 'sound', name: 'Sound', kind: 'audio' },
  { id: 'captions', name: 'Captions', kind: 'text' },
  { id: 'screens', name: 'Screens', kind: 'video' },
  { id: 'private', name: 'Private', kind: 'chapter' },
  { id: 'devices', name: 'Devices', kind: 'video' },
  { id: 'export', name: 'Export', kind: 'audio' },
];

export interface Feature { name: string; icon: string; part: string; line: string }

const f = (name: string, icon: string, part: string, line: string): Feature => ({ name, icon, part, line });

export const FEATURES: { group: string; list: Feature[] }[] = [
  { group: 'Edit', list: [
    f('Timeline and trim', 'film', 'cut', 'Any number of layers. Move, trim, split, copy and snap.'),
    f('Ripple, roll, slip, slide', 'ripple', 'cut', 'Four trim tools that keep the rest of the cut in place.'),
    f('Speed and reverse', 'speed', 'cut', 'Speed points on the clip, and a reversed copy that can be undone.'),
    f('Cuts at scene changes', 'scissors', 'cut', 'Finds where the picture changes and cuts there.'),
    f('Steady picture', 'target', 'cut', 'Takes the shake out of a hand-held video.'),
    f('Merge clips', 'merge', 'cut', 'Several clips become one, and can be taken apart again.'),
    f('Layouts', 'layout', 'screens', 'Side by side, picture in picture and more, in one click.'),
    f('Chapters', 'chapter', 'cut', 'Chapters for YouTube on their own lane.'),
  ] },
  { group: 'Picture', list: [
    f('Color wheels and curves', 'wheels', 'color', 'Shadows, midtones and highlights, with curves and scopes.'),
    f('LUTs and presets', 'stills', 'color', 'Ready looks, your own .cube files and saved grades.'),
    f('Auto color and match', 'wand', 'color', 'One click for a balanced picture, or the look of another clip.'),
    f('Background remover', 'person', 'cutout', 'People without a green screen, found on this device.'),
    f('Green screen', 'dropper', 'cutout', 'One color removed, with its edge cut and shadows kept.'),
    f('Masks', 'mask', 'cutout', 'A ready or drawn shape that shows only a part.'),
    f('Follow a face or thing', 'face', 'cutout', 'A clip or a mask moves with what it follows.'),
    f('Crop and shapes', 'crop', 'cut', 'Crop with handles, round corners, border and shadow.'),
  ] },
  { group: 'Animate and text', list: [
    f('Keyframes', 'key', 'animate', 'For almost every value of a clip.'),
    f('Speed curves', 'curve', 'animate', 'How a movement speeds up and slows down.'),
    f('Motion path', 'pen', 'animate', 'Draw the way of a clip in the picture.'),
    f('Motion blur', 'fade', 'animate', 'Fast moves get soft, as in a camera.'),
    f('Text letter by letter', 'text', 'animate', 'Titles that build themselves.'),
    f('Text styles', 'brand', 'animate', 'Font, box, border and shadow, with brand colors.'),
    f('Transitions', 'transitions', 'screens', 'At the start and the end of a clip, or between two.'),
    f('Effects', 'sparkles', 'screens', 'Lens flare, fisheye and more, on everything below them.'),
  ] },
  { group: 'Sound and captions', list: [
    f('Auto captions', 'captions', 'captions', 'Written from the sound on this device.'),
    f('Caption looks', 'text', 'captions', 'Ready looks. Some show the word that is said.'),
    f('SRT and VTT', 'openFile', 'captions', 'Captions come in from a file and are saved as SRT.'),
    f('Noise remover', 'wand', 'sound', 'Noise, hum, wind and sharp S taken away.'),
    f('Voice recording', 'mic', 'sound', 'Record a voice straight to the timeline.'),
    f('Equalizer and compressor', 'sliders', 'sound', 'With a limiter and a mixer for each layer.'),
    f('Reverb, echo, pitch', 'sound', 'sound', 'Also chorus and distortion.'),
    f('Loudness', 'volume', 'sound', 'Measured in LUFS, with a goal for the export.'),
  ] },
  { group: 'Export', list: [
    f('MP4, MOV, MKV, WebM', 'film', 'export', 'With H.264, H.265, VP9 or AV1, as far as the device can write them.'),
    f('Ready-made choices', 'templates', 'export', 'For the usual places, or your own size and quality.'),
    f('Export queue', 'log', 'export', 'Exports run in the background while you edit.'),
    f('Range or single clips', 'rangeIn', 'export', 'Everything, the part between in and out, or each chosen clip.'),
    f('See-through WebM', 'eye', 'export', 'A video without a background.'),
    f('Sound only', 'music', 'export', 'MP3, WAV or M4A.'),
    f('Save one picture', 'camera', 'export', 'The frame at the playhead as a picture.'),
  ] },
];

export const SCREENS = [['film', 'edit', 'Edit'], ['volume', 'audio', 'Audio'], ['wheels', 'color', 'Color'], ['sparkles', 'effects', 'Effects'], ['captions', 'subtitles', 'Subtitles'], ['export', 'export', 'Export']] as const;
