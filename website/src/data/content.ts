// What the website tells about: the parts of the page, every feature of the app, the plugins, the platforms and what comes next.
// The words follow the app and its plans in ../../../docs. A feature that is not built is only in ROADMAP.
import {
  Activity, AudioLines, Blend, Brush, Camera, Captions, Clapperboard, Clock, Coffee, Crop, Crosshair, Diamond, Disc, Download, Eye, FastForward, FileText, Film, FolderOpen, Gauge, Globe, Group,
  Image, Keyboard, Languages, Layers, LayoutGrid, ListVideo, Lock, Merge, MessageSquare, Mic, Monitor, Music, Palette, Pen, Pipette, Plug, QrCode, Radio, Rocket, Scissors, Server, Shapes,
  Share2, Signal, SlidersHorizontal, Smartphone, Sparkles, Spline, Split, Target, Text, Timer, Type, User, Users, Video, Volume2, WandSparkles, Waves, Wind, Zap, Bot, Tablet, type LucideIcon,
} from 'lucide-react';

export const VERSION = '1.0.0';

/** Always the newest installer. The release workflow puts it there under this name. */
export const GET_WINDOWS = 'https://github.com/Nitishroy-7033/VideoEditor/releases/latest/download/OneClick-Setup.exe';

/** The parts of the page that the bar at the top names. */
export const NAV = [['record', 'Record'], ['live', 'Go live'], ['phones', 'Phones'], ['edit', 'Edit'], ['plugins', 'Plugins'], ['features', 'Features'], ['roadmap', 'Coming up']] as const;

/* ---------- Platforms ---------- */

export interface Platform { id: string; name: string; color: string; tall?: boolean }
/** The platforms of the app (src/features/live/platforms.ts). The colors are content: they tell the platforms apart. */
export const PLATFORMS: Platform[] = [
  { id: 'youtube', name: 'YouTube', color: '#ff4e45' },
  { id: 'twitch', name: 'Twitch', color: '#a970ff' },
  { id: 'facebook', name: 'Facebook', color: '#4c8dff' },
  { id: 'instagram', name: 'Instagram', color: '#ff5fa2', tall: true },
];

/** The qualities of a stream (src/features/live/advice.ts). */
export const QUALITIES = [
  { id: 'easy', name: 'Easy', hint: 'For slow internet. 720p', mbit: 3, fps: 30 },
  { id: 'good', name: 'Good', hint: 'Sharp, for nearly everything. 1080p', mbit: 5, fps: 30 },
  { id: 'smooth', name: 'Smooth', hint: 'For games and fast movement. 1080p with 60 frames', mbit: 6, fps: 60 },
] as const;

/** One choice sets the recording and the stream together (src/features/output/bundles.ts). */
export const BUNDLES = [
  { id: 'light', name: 'Light', hint: 'For a slow computer or slow internet.', size: '720p', fps: 30 },
  { id: 'balanced', name: 'Balanced', hint: 'Sharp and safe for most streams.', size: '1080p', fps: 30 },
  { id: 'smooth', name: 'Smooth', hint: 'For games and fast moves.', size: '1080p', fps: 60 },
  { id: 'studio', name: 'Studio', hint: 'The best picture. As large as the source.', size: 'Source', fps: 60 },
] as const;

/* ---------- Plugins ---------- */

export interface PluginOf { id: string; name: string; icon: LucideIcon; about: string; on: boolean }
/** The nine plugins of the app (electron/plugins), with the state they begin in. */
export const PLUGINS: PluginOf[] = [
  { id: 'blur', name: 'Background blur', icon: User, about: 'Keeps the people sharp and blurs what is behind them. No green wall is needed.', on: true },
  { id: 'clock', name: 'Clock', icon: Clock, about: 'The time over the picture.', on: true },
  { id: 'countdown', name: 'Countdown', icon: Timer, about: 'A break timer over the picture, with your words above it.', on: true },
  { id: 'ticker', name: 'Moving text', icon: Text, about: 'A line of text that moves along the bottom of the picture, as in the news.', on: true },
  { id: 'looks', name: 'Look pack', icon: Palette, about: 'Four looks for the colors, for recording and for editing.', on: true },
  { id: 'green', name: 'Green screen', icon: Pipette, about: 'Makes one color see-through, for a camera in front of a green wall.', on: false },
  { id: 'deck', name: 'Scene deck', icon: LayoutGrid, about: 'Large buttons for every scene and every sound.', on: false },
  { id: 'server', name: 'Own server', icon: Server, about: 'Streams to your own RTMP server, such as MediaMTX or nginx.', on: false },
  { id: 'formats', name: 'Output formats', icon: Smartphone, about: 'Streams horizontal and vertical at the same time, each with its own layout.', on: false },
];
/** The looks of the Look pack. Here they are filters of the browser, in the app they are LUT files. */
export const LOOKS = [
  ['none', 'None', ''],
  ['warm', 'Warm film', 'sepia(.35) saturate(1.25) contrast(1.05)'],
  ['cold', 'Cold night', 'hue-rotate(-18deg) saturate(.85) brightness(.9) contrast(1.1)'],
  ['faded', 'Faded print', 'contrast(.82) saturate(.7) brightness(1.1)'],
  ['bw', 'Strong black and white', 'grayscale(1) contrast(1.35)'],
] as const;

/* ---------- Every feature ---------- */

export interface Feature { name: string; icon: LucideIcon; line: string }
const f = (name: string, icon: LucideIcon, line: string): Feature => ({ name, icon, line });

export const FEATURES: { group: string; list: Feature[] }[] = [
  { group: 'Record', list: [
    f('Screen, window and game', Monitor, 'Any number of screens and windows, each chosen by a small picture.'),
    f('Cameras', Camera, 'Every camera of the computer, at its place in the picture.'),
    f('Sound of one program', AudioLines, 'Record the game without the music player. On Windows.'),
    f('Sound of the computer', Volume2, 'All that plays on the speakers, as its own track.'),
    f('Scenes', Layers, 'A set of sources with their places under one name. Change it with a movement.'),
    f('Web page as a source', Globe, 'A page of the web becomes a source in the picture.'),
    f('One clock for all sources', Timer, 'A pause is cut out of every file at the same moment and leaves a marker.'),
    f('Keys in every program', Keyboard, 'Ctrl+Shift+F9 records and stops, Ctrl+Shift+F10 pauses.'),
    f('Small window', Image, 'The time of the recording stays in view while a game is in front.'),
    f('Recommended settings', Gauge, 'The app measures the computer and picks encoder, size and frames.'),
    f('Voice filters', WandSparkles, 'Clean, Warm, Radio and Loud room for a microphone.'),
    f('Straight to the timeline', ListVideo, 'Every source lands as its own clip, in step and ready to edit.'),
  ] },
  { group: 'Live', list: [
    f('Several platforms at once', Radio, 'YouTube, Twitch, Facebook, Instagram, or any server that takes RTMP.'),
    f('A format for each platform', LayoutGrid, 'Horizontal for one, vertical for another, each with its own layout.'),
    f('Quality by advice', Signal, 'Easy, Good or Smooth. The app chooses and says why.'),
    f('Slow internet', Activity, 'The app lowers the amount by itself and raises it again later.'),
    f('Chat in the app', MessageSquare, 'The chat of Twitch and YouTube in a panel, to read and to write.'),
    f('Break', Coffee, 'One button shows your break scene until you come back.'),
    f('Scenes while live', Layers, 'Change the scene, the layout and the sources during the stream.'),
    f('Stream and record', Disc, 'The stream is also a recording, ready for the editor.'),
    f('Markers', Target, 'Mark a moment while live and find it on the timeline later.'),
    f('Remote control', Zap, 'Other programs switch scenes, mute sound and start the stream.'),
  ] },
  { group: 'Phones', list: [
    f('Phones as cameras', Smartphone, 'Up to 6 phones with the CreatorCam app are live cameras over Wi-Fi.'),
    f('Linked by a QR code', QrCode, 'Scan once. The line is encrypted and the key is only in the code.'),
    f('In step by their sound', Waves, 'All recordings are put in step when you press Stop.'),
    f('Camera cut', Video, 'Keys 1 to 9 choose the camera. Every cut can be changed later.'),
    f('Cut by who speaks', Users, 'The app hears who speaks and shows that camera.'),
    f('Originals in full quality', Download, 'After Stop each phone sends its own sharp recording.'),
    f('Script to rough cut', FileText, 'The app puts the last good take of each line in the order of the script.'),
    f('Shoot list', Clapperboard, 'Ask the phone for a shot. The new clip lands at its place.'),
  ] },
  { group: 'Edit', list: [
    f('Timeline and trim', Film, 'Any number of layers. Move, trim, split, copy and snap.'),
    f('Ripple, roll, slip, slide', Scissors, 'Four trim tools that keep the rest of the cut in place.'),
    f('Speed and reverse', FastForward, 'Speed points on the clip, and a reversed copy.'),
    f('Cuts at scene changes', Split, 'Finds where the picture changes and cuts there.'),
    f('Steady picture', Crosshair, 'Takes the shake out of a hand-held video.'),
    f('Merge clips', Merge, 'Several clips become one, and can be taken apart again.'),
    f('Make a Short', Smartphone, 'From one long video: upright, pauses cut out, the face kept in the picture, captions.'),
    f('Chapters', ListVideo, 'Chapters for YouTube on their own lane.'),
    f('Projects that are safe', FolderOpen, 'Saved by themselves, with older versions and a backup file.'),
  ] },
  { group: 'Picture', list: [
    f('Color wheels and curves', Palette, 'Shadows, midtones and highlights, with curves and scopes.'),
    f('LUTs and presets', Blend, 'Ready looks, your own .cube files and saved grades.'),
    f('Auto color and match', WandSparkles, 'One click for a balanced picture, or the look of another clip.'),
    f('Background remover', User, 'People without a green screen, found on this device.'),
    f('Green screen', Pipette, 'One color removed, with its edge cut and shadows kept.'),
    f('Masks', Shapes, 'A ready or drawn shape that shows only a part.'),
    f('Follow a face or thing', Target, 'A clip or a mask moves with what it follows.'),
    f('Crop and shapes', Crop, 'Crop with handles, round corners, border and shadow.'),
  ] },
  { group: 'Animate and text', list: [
    f('Keyframes', Diamond, 'For almost every value of a clip.'),
    f('Speed curves', Spline, 'How a movement speeds up and slows down.'),
    f('Motion path', Pen, 'Draw the way of a clip in the picture.'),
    f('Text letter by letter', Type, 'Titles that build themselves.'),
    f('Text styles', Text, 'Font, box, border and shadow, with brand colors.'),
    f('Transitions', Layers, 'At the start and the end of a clip, or between two.'),
    f('Effects', Sparkles, 'Lens flare, fisheye and more, on everything below them.'),
  ] },
  { group: 'Sound and captions', list: [
    f('Auto captions', Captions, 'Written from the sound on this device.'),
    f('Caption looks', Text, 'Ready looks. Some show the word that is said.'),
    f('Translations', Languages, 'Captions in other languages, made on this device.'),
    f('Noise remover', Wind, 'Noise, room echo, hum, wind and sharp S taken away.'),
    f('Voice recording', Mic, 'Record a voice straight to the timeline.'),
    f('Equalizer and compressor', SlidersHorizontal, 'With a limiter and a mixer for each layer.'),
    f('Reverb, echo, pitch', Music, 'Also chorus and distortion.'),
    f('Loudness', Volume2, 'Measured in LUFS, with a goal for the export.'),
  ] },
  { group: 'Export', list: [
    f('MP4, MOV, MKV, WebM', Film, 'With H.264, H.265, VP9 or AV1, as far as the device can write them.'),
    f('Export queue', ListVideo, 'Exports run in the background while you edit.'),
    f('Range or single clips', Scissors, 'Everything, the part between in and out, or each chosen clip.'),
    f('See-through WebM', Eye, 'A video without a background.'),
    f('Sound only', Music, 'MP3, WAV, M4A or FLAC.'),
    f('No upload', Lock, 'Every file is written on your own device.'),
  ] },
];

/* ---------- What comes next ---------- */

export interface Coming { name: string; line: string; area: 'Sound' | 'Live' | 'Record' | 'Edit'; icon: LucideIcon; when: 'Next' | 'Later' }
/** From the plan files of the app. Nothing here is built yet, and the order can change. */
export const ROADMAP: Coming[] = [
  { name: 'Effect rack for sound', line: 'Sound effects in the order you choose, with bypass, copy and your own presets.', area: 'Sound', icon: SlidersHorizontal, when: 'Next' },
  { name: 'Noise print', line: 'Show the app a piece of the noise, and it takes exactly that away.', area: 'Sound', icon: Wind, when: 'Next' },
  { name: 'Spectrogram', line: 'See the sound as a picture and choose a part in time and frequency.', area: 'Sound', icon: Waves, when: 'Later' },
  { name: 'Sign in to platforms', line: 'Go live on YouTube or Meta without a stream key to copy.', area: 'Live', icon: Radio, when: 'Next' },
  { name: 'Guests over the internet', line: 'Bring a guest into the stream from another place.', area: 'Live', icon: Users, when: 'Later' },
  { name: 'Live from Android', line: 'Start a stream from the phone app.', area: 'Live', icon: Smartphone, when: 'Later' },
  { name: 'Groups of sources', line: 'Move, hide and size several sources as one.', area: 'Record', icon: Group, when: 'Next' },
  { name: 'Screen recording on Android', line: 'Record the screen of the phone into a project.', area: 'Record', icon: Tablet, when: 'Later' },
  { name: 'Brush masks', line: 'Paint the part of the picture that a color or an effect changes.', area: 'Edit', icon: Brush, when: 'Next' },
  { name: 'Different looks inside one text', line: 'One word bold, one word in another color, in the same title.', area: 'Edit', icon: Type, when: 'Next' },
  { name: 'Share', line: 'Send a finished video to its place from the app.', area: 'Edit', icon: Share2, when: 'Later' },
  { name: 'AI text to video', line: 'A first cut from a text that you write.', area: 'Edit', icon: Bot, when: 'Later' },
];
/** What the last version brought (the last commits of the app). */
export const SHIPPED = ['Plugins that you switch on and off', 'Chat of the stream in the app', 'A format for each platform', 'The phone as a source', 'A smooth sound mixer', 'Scenes with movements'];

export const ROCKET = Rocket;
