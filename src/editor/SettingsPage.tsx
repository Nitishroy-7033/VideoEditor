// The settings page. Every change works at once, so the editor behind it shows the result.
import { ModelList } from '../features/aimodels';
import { BrainStorage } from '../features/shorts';
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { ACCENTS, FONTS, SAFE_AREAS } from '../data/catalog';
import {
  ACTIONS, CHOICES, cleanSettings, comboOf, DEFAULTS, keyOf, RANGES, setActionKey, type Settings, PREVIEW_SIZES,
} from '../model/settings';
import { fileSizes } from '../model/db';
import { DeskChats, DeskConnect, DeskLayoutEditor, DeskPhones, DeskProblem, DeskSwitch } from '../features/desk';
import { PluginSafe, PluginsOpen } from '../features/plugins';
import { keepSettings, onSettings, readSettings } from '../features/record';
import { RemoteNetwork, RemotePassword, RemotePort, RemoteState, RemoteSwitch } from '../features/remote';
import { UpdateCheckButton, VersionText } from '../features/update';
import type { Dock } from './Dock';
import { QUALITIES, QUALITY_NAME, RATES, SIZES, SIZE_NAME } from './exportPanels';
import { EFFECTS, spaceForHour } from '../features/output';
import { bitsText, CODEC_NAME, KINDS, outputOf, SOUND_BITS, storedOutput, videoBits, type Codec, type Output } from '../model/output';
import { Note, Button, ColorField, IconButton, NumField, Range, Search, Segmented, Select, ShareBar, Switch } from './ui';
import type { Editor } from './useEditor';

const PAGES = [['wand', 'Appearance'], ['layout', 'Layout'], ['height', 'Timeline'], ['play', 'Preview'], ['plus', 'New clips'], ['export', 'Export'], ['keyboard', 'Shortcuts'], ['webcam', 'Recording'], ['live', 'Live'], ['plugin', 'Plugins'], ['remote', 'Remote control'], ['phone', 'Phone desk'], ['folder', 'Storage'], ['update', 'About'], ['shapes', 'Design system']] as const;
type Page = (typeof PAGES)[number][1];
/** Pages that only a workspace fills. */
const EXTRA = new Set<Page>(['Recording', 'Live']);
let lastPage: Page = 'Appearance'; // opens where it was closed
/** Makes the settings open on this page next time. */
export const settingsPageNext = (page: Page) => { lastPage = page; };

/** Every part of the design system. Only in development: the build leaves out this line and the files behind it. */
const DesignParts = import.meta.env.DEV ? lazy(() => import('../design/gallery').then((m) => ({ default: m.DesignParts }))) : null;

interface Setting { page: Page; title: string; hint?: string; words?: string; keys?: (keyof Settings)[]; control: ReactNode; /** Below the row, over its whole width. */ wide?: ReactNode }

const MB = 1e6;
const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= MB / 10 ? `${n < 10 * MB ? (n / MB).toFixed(1) : Math.round(n / MB)} MB` : `${Math.ceil(n / 1000)} KB`);

/** A page that a workspace adds while it is open, as Recording and Live in the record view. */
export interface MorePage { page: Page; body: ReactNode }

export function SettingsPage({ ed, dock, more = [] }: { ed: Editor; dock?: Dock; more?: MorePage[] }) {
  const { settings: s, setSettings: set } = ed;
  const [page, setPageState] = useState<Page>(PAGES.some(([, p]) => p === lastPage && (dock || p !== 'Layout') && (DesignParts || p !== 'Design system') && (window.desktop || p !== 'About') && (!EXTRA.has(p) || more.some((m) => m.page === p))) ? lastPage : 'Appearance');
  const [find, setFind] = useState('');
  const [sure, setSure] = useState(false); // the first of two clicks that reset everything
  const box = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const setPage = (p: Page) => { lastPage = p; setPageState(p); setFind(''); setSure(false); body.current?.scrollTo(0, 0); };
  const close = () => ed.setAdjusting(false);

  useEffect(() => {
    const el = box.current!;
    el.showModal();
    el.focus(); // not the search field, which would open the keyboard of a phone
    return () => el.close();
  }, []);

  /* Small makers, so that the list below stays readable. */
  const on = (key: { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings], label: string) => (
    <Switch label={label} on={s[key]} onChange={(v) => set({ [key]: v })} />
  );
  const pick = <K extends keyof typeof CHOICES>(key: K, label: string, names: Record<string, string>) => (
    <Segmented label={label} options={CHOICES[key].map(String)} value={String(s[key])} render={(v) => names[v] ?? v}
      onChange={(v) => set({ [key]: CHOICES[key].find((c) => String(c) === v) })} />
  );
  const slide = (key: keyof typeof RANGES, label: string, show: (v: number) => string, step = 1) => {
    const [min, max] = RANGES[key];
    return (
      <span className="setnum">
        <Range label={label} min={min} max={max} step={step} value={s[key]} onChange={(v) => set({ [key]: v })} />
        <output>{show(s[key])}</output>
      </span>
    );
  };
  const seconds = (v: number) => `${Math.round(v * 10) / 10} s`;

  // How an export is written. The export screen changes the same choices.
  const out = outputOf(s);
  const setOut = (patch: Partial<Output>) => set(storedOutput(s, patch));
  const mbit = Math.round(videoBits(s.ratio, out) / 1e5) / 10;

  const list: Setting[] = [
    { page: 'Appearance', title: 'Main color', hint: 'For the playhead, the selection and highlights.', words: 'accent theme', keys: ['accent'], control: (
      <div className="dots">
        {ACCENTS.map(([color, name]) => <button key={color} type="button" title={name} aria-label={name} aria-pressed={s.accent.toUpperCase() === color} style={{ background: color }} onClick={() => set({ accent: color })} />)}
      </div>
    ) },
    { page: 'Appearance', title: 'Own color', words: 'accent theme hex', control: <ColorField label="Own color" value={s.accent.toUpperCase()} onChange={(accent) => set({ accent })} /> },
    { page: 'Appearance', title: 'Mode', hint: 'The colors of the panels. Light is for bright rooms.', words: 'theme dark black light dim background', keys: ['tone'], control: pick('tone', 'Mode', { dark: 'Dark', grey: 'Dim', black: 'Black', blue: 'Blue', light: 'Light' }) },
    { page: 'Appearance', title: 'Gap between windows', words: 'space margin panels', keys: ['gap'], control: slide('gap', 'Gap between windows', (v) => `${v} px`) },
    { page: 'Appearance', title: 'Roundness', hint: 'Corners of windows, buttons and fields. 0 is square.', words: 'corners radius round', keys: ['round'], control: slide('round', 'Roundness', (v) => `${v} %`, 10) },
    ...(window.desktop ? [{ page: 'Appearance', title: 'Size of everything', hint: 'Makes text and buttons smaller or larger. In a small window a large size shows the phone layout.', words: 'zoom scale text font', keys: ['size'],
      control: <Select label="Size of everything" value={String(s.size)} options={CHOICES.size.map((v) => [String(v), `${v}%`] as const)} onChange={(v) => set({ size: Number(v) })} /> } satisfies Setting] : []),
    { page: 'Appearance', title: 'Animations', hint: 'For example the moving frame when the ratio changes.', words: 'motion', keys: ['motion'], control: on('motion', 'Animations') },
    ...(window.desktop ? [{ page: 'Appearance', title: 'Show OneClick in recordings and screenshots', hint: 'Off: the windows of the record view are not seen by other recording programs. On: for a demo of the app.', words: 'capture hide screenshot obs demo', control: <ShowInCapture /> } satisfies Setting] : []),
    { page: 'Appearance', title: 'Messages stay for', words: 'toast note', keys: ['noteSeconds'], control: slide('noteSeconds', 'Messages stay for', seconds) },

    ...(dock ? [
      { page: 'Layout', title: 'Ready-made layout', hint: 'Puts the panels of this screen back in this order.', words: 'panels reset', control: (
        <Select label="Ready-made layout" value="" options={[['', 'Choose…'], ...dock.presets.map((p) => [p, p] as const)]} onChange={(v) => { if (v) dock.preset(v); }} />
      ) },
      { page: 'Layout', title: 'Lock the layout', hint: 'Panels can then not be moved by accident.', control: (
        <Switch label="Lock the layout" on={dock.prefs.locked} onChange={(locked) => dock.setPrefs({ locked })} />
      ) },
    ] satisfies Setting[] : []),

    { page: 'Timeline', title: 'Snapping', hint: 'Clips jump to edges, markers and the playhead.', words: 'magnet', keys: ['snap'], control: on('snap', 'Snapping') },
    { page: 'Timeline', title: 'Snapping distance', words: 'magnet strength', keys: ['snapPixels'], control: slide('snapPixels', 'Snapping distance', (v) => `${v} px`) },
    { page: 'Timeline', title: 'Layer height', hint: 'For layers that have no height of their own.', words: 'track row', keys: ['rowHeight'], control: pick('rowHeight', 'Layer height', { 26: 'Small', 0: 'Normal', 52: 'Large' }) },
    { page: 'Timeline', title: 'While playing', hint: 'How the timeline follows the playhead.', words: 'scroll follow', keys: ['follow'], control: pick('follow', 'While playing', { page: 'Page by page', center: 'Keep in the middle', off: 'Stay' }) },
    { page: 'Timeline', title: 'Speed at the edge', hint: 'How fast it scrolls when you drag to the side.', words: 'scroll drag', keys: ['edgeSpeed'], control: slide('edgeSpeed', 'Speed at the edge', (v) => `${v}×`, 0.25) },
    { page: 'Timeline', title: 'Mouse wheel', hint: 'Ctrl and wheel always zooms.', words: 'scroll zoom', keys: ['wheel'], control: pick('wheel', 'Mouse wheel', { scroll: 'Up and down', sideways: 'Sideways', zoom: 'Zoom' }) },
    { page: 'Timeline', title: 'Pictures on video clips', words: 'thumbnails film', keys: ['film'], control: on('film', 'Pictures on video clips') },
    { page: 'Timeline', title: 'Sound waves on clips', words: 'audio waveform', keys: ['waves'], control: on('waves', 'Sound waves on clips') },
    { page: 'Timeline', title: 'Close the gap when deleting', hint: 'The clips behind a deleted clip move up.', words: 'ripple', keys: ['closeGap'], control: on('closeGap', 'Close the gap when deleting') },
    { page: 'Timeline', title: 'Overview', hint: 'The whole project as a thin strip under the layers. Drag in it to go somewhere else. Not on phones.', words: 'map minimap navigator', keys: ['overview'], control: on('overview', 'Overview') },
    { page: 'Timeline', title: 'Chapter lane', hint: 'Named parts for YouTube, under the layers. Not shown in the video.', words: 'youtube timestamps markers', keys: ['chapterLane'], control: on('chapterLane', 'Chapter lane') },

    { page: 'Preview', title: 'Rulers and guide lines', hint: 'Pull a line out of a ruler. Clips snap to it. The lines are not in the video.', words: 'grid align place', keys: ['rulers'], control: on('rulers', 'Rulers and guide lines') },
    { page: 'Preview', title: 'Preview quality', hint: 'Higher: small text is sharp while you edit, but the computer works more. Lower: plays smoother on a slow computer. The exported video does not change.', words: 'resolution performance', keys: ['previewShort'], control: pick('previewShort', 'Preview quality', PREVIEW_SIZES) },
    { page: 'Preview', title: 'Automatic quality', hint: 'Makes the picture smaller while it plays, when this computer cannot keep up. It is sharp again when you pause.', words: 'performance smooth lag', keys: ['autoQuality'], control: on('autoQuality', 'Automatic quality') },
    { page: 'Preview', title: 'Frame meter', hint: 'Shows how smooth the preview plays.', words: 'fps performance dropped', keys: ['frameMeter'], control: on('frameMeter', 'Frame meter') },
    { page: 'Preview', title: 'Proxies for large videos', hint: 'Plays videos larger than Full HD, and HD videos that lie over each other, from a small copy. The export always uses the real file.', words: 'proxy 4k performance smooth', keys: ['proxies'], control: on('proxies', 'Proxies for large videos') },
    { page: 'Preview', title: 'Help lines', hint: 'Only on your screen, never in the video.', words: 'guides grid safe', keys: ['guides'], control: pick('guides', 'Help lines', { none: 'None', thirds: 'Thirds', center: 'Middle', safe: 'Safe area', shorts: SAFE_AREAS.shorts.name, reels: SAFE_AREAS.reels.name, tiktok: SAFE_AREAS.tiktok.name }) },
    { page: 'Preview', title: 'Snap to the middle', hint: 'When you drag a clip in the picture.', keys: ['previewSnap'], control: on('previewSnap', 'Snap to the middle') },
    { page: 'Preview', title: 'Listening volume', hint: 'Only how loud you hear it here.', words: 'sound audio', keys: ['volume'], control: slide('volume', 'Listening volume', (v) => `${Math.round(v * 100)}%`, 0.01) },
    { page: 'Preview', title: 'Loop', hint: 'Start again at the end.', words: 'repeat', keys: ['loop'], control: on('loop', 'Loop') },
    { page: 'Preview', title: 'Time display', keys: ['time'], words: 'clock timecode', control: pick('time', 'Time display', { frames: 'Frames', tenths: 'Tenths', seconds: 'Seconds' }) },
    { page: 'Preview', title: 'Small step', hint: 'For the step keys, normally ← and →.', words: 'arrow frame', keys: ['frameStep'], control: slide('frameStep', 'Small step', (v) => `${v} ${v === 1 ? 'frame' : 'frames'}`) },
    { page: 'Preview', title: 'Large step', hint: 'For the jump keys, normally Shift and ← or →.', words: 'arrow second', keys: ['secondStep'], control: slide('secondStep', 'Large step', seconds, 0.5) },

    { page: 'New clips', title: 'When the app starts', words: 'open last project home page', keys: ['start'], control: pick('start', 'When the app starts', { home: 'Home page', last: 'Last project', new: 'New project' }) },
    { page: 'New clips', title: 'Ratio of a new project', words: 'size format', keys: ['ratio'], control: <Select label="Ratio of a new project" value={s.ratio} options={CHOICES.ratio.map((r) => [r, r] as const)} onChange={(ratio) => set({ ratio })} /> },
    { page: 'New clips', title: 'Take the ratio of the first video', keys: ['fitRatio'], control: on('fitRatio', 'Take the ratio of the first video') },
    { page: 'New clips', title: 'Length of a picture', words: 'image photo', keys: ['stillLength'], control: slide('stillLength', 'Length of a picture', seconds, 0.5) },
    { page: 'New clips', title: 'Length of a text', words: 'title', keys: ['textLength'], control: slide('textLength', 'Length of a text', seconds, 0.5) },
    { page: 'New clips', title: 'Length of an effect', keys: ['effectLength'], control: slide('effectLength', 'Length of an effect', seconds, 0.5) },
    { page: 'New clips', title: 'Length of a transition', keys: ['transition'], control: slide('transition', 'Length of a transition', seconds, 0.1) },
    { page: 'New clips', title: 'Text font', hint: 'Text styles with their own font keep it.', keys: ['font'], control: <Select label="Text font" value={s.font} fonts options={FONTS.map((f) => [f, f] as const)} onChange={(font) => set({ font })} /> },
    { page: 'New clips', title: 'Text color', keys: ['textColor'], control: <ColorField label="Text color" value={s.textColor.toUpperCase()} onChange={(textColor) => set({ textColor })} /> },

    { page: 'Export', title: 'Size', hint: EFFECTS.size, words: 'resolution 4k', keys: ['exportShort'], control: <Segmented label="Size" options={SIZES} value={String(s.exportShort) as (typeof SIZES)[number]} onChange={(v) => set({ exportShort: Number(v) })} render={(v) => SIZE_NAME[v]} /> },
    { page: 'Export', title: 'Frames a second', hint: EFFECTS.fps, words: 'fps', keys: ['exportFps'], control: <Segmented label="Frames a second" options={RATES} value={String(s.exportFps) as (typeof RATES)[number]} onChange={(v) => set({ exportFps: Number(v) })} /> },
    { page: 'Export', title: 'Quality', hint: EFFECTS.quality, words: 'bitrate file', keys: ['exportQuality'], control: <Segmented label="Quality" options={QUALITIES} value={s.exportQuality} onChange={(v) => setOut({ quality: v, bits: 0 })} render={(v) => QUALITY_NAME[v]} /> },
    { page: 'Export', title: 'Bitrate', hint: `${out.bits ? 'Your own number' : `Automatic, from the size and quality: ${bitsText(videoBits(s.ratio, out))}`}. About ${spaceForHour(mbit)} for an hour at most. ${EFFECTS.bits}`, words: 'megabits bits sharp text', control: (
      <>
        <NumField label="Bitrate of an export" unit="Mbit/s" min={0.1} max={400} step={0.5} value={mbit} onChange={(bits) => setOut({ bits })} />
        <Button disabled={!out.bits} onClick={() => setOut({ bits: 0 })}>Automatic</Button>
      </>
    ) },
    { page: 'Export', title: 'Bits over time', hint: EFFECTS.steady, words: 'constant variable bitrate cbr vbr', control: <Segmented label="Bits over time" options={['variable', 'constant']} value={out.constant ? 'constant' : 'variable'} render={(v) => (v === 'constant' ? 'Always the same' : 'As needed')} onChange={(v) => setOut({ constant: v === 'constant' })} /> },
    { page: 'Export', title: 'Codec', hint: EFFECTS.codec, words: 'h264 h265 hevc av1 vp9', control: <Select label="Codec" value={out.codec} options={KINDS[out.kind].codecs.map((c) => [c, CODEC_NAME[c]] as const)} onChange={(v) => setOut({ codec: v as Codec })} /> },
    { page: 'Export', title: 'Whole picture every', hint: EFFECTS.whole, words: 'key frame keyframe gop', control: <NumField label="Whole picture every" unit="s" min={0.5} max={10} step={0.5} value={out.keySeconds} onChange={(keySeconds) => setOut({ keySeconds })} /> },
    ...(SOUND_BITS[out.sound].length ? [{ page: 'Export', title: 'Sound quality', hint: EFFECTS.sound, words: 'audio bitrate', control: <Select label="Sound quality" value={String(out.soundBits)} options={SOUND_BITS[out.sound].map((b) => [String(b), `${b} kbit/s`] as const)} onChange={(v) => setOut({ soundBits: Number(v) })} /> } satisfies Setting] : []),
    { page: 'Export', title: 'File name', keys: ['exportName'], control: pick('exportName', 'File name', { project: 'Project', date: 'Project and date' }) },
    ...(window.desktop ? [{ page: 'Export', title: 'Save the chapters', hint: 'A text file with the chapters for YouTube, next to the video.', words: 'youtube timestamps', keys: ['chapterFile'], control: on('chapterFile', 'Save the chapters') } satisfies Setting] : []),
    ...(window.desktop ? [{ page: 'Export', title: 'Show the file when it is ready', hint: 'Opens the folder with the new video.', keys: ['exportShow'], control: on('exportShow', 'Show the file when it is ready') } satisfies Setting] : []),

    ...ACTIONS.map((a): Setting => ({ page: 'Shortcuts', title: a.name, words: `key ${a.group} ${keyOf(s.keys, a.id)}`, control: (
      <KeyButton name={a.name} value={keyOf(s.keys, a.id)} normal={a.key} onChange={(combo) => {
        const [keys, lost] = setActionKey(s.keys, a.id, combo);
        set({ keys });
        if (lost) ed.say(`${combo} was used for "${lost}", which has no key now`);
      }} />
    ) })),
    { page: 'Shortcuts', title: 'All shortcuts', hint: 'Gives every action its normal key again.', words: 'reset keys', control: <Button disabled={!Object.keys(s.keys).length} onClick={() => set({ keys: {} })}>Normal keys</Button> },

    ...(window.desktop?.pluginsList ? [
      { page: 'Plugins' as const, title: 'Plugins', hint: 'Extra effects, looks, sources, panels and platforms of OneClick. Switch on the ones that you want, and choose whether you use them while you record, while you edit, or both.', words: 'addon extension manager enable disable switch', control: <PluginsOpen /> },
      { page: 'Plugins' as const, title: 'Start without plugins once', hint: 'For when a plugin makes problems. Only the next start of OneClick.', words: 'safe mode crash', control: <PluginSafe /> },
    ] : []),
    ...(window.desktop?.remoteState ? [
      { page: 'Remote control' as const, title: 'Remote control', hint: 'A Stream Deck, a phone or another tool for obs-websocket 5 can change scenes, mute, go live and record. It works while Record or Go live is open.', words: 'obs websocket stream deck companion', control: <RemoteSwitch />, wide: <RemoteState /> },
      { page: 'Remote control' as const, title: 'Password', hint: 'Every tool needs it.', words: 'obs websocket', control: <RemotePassword ed={ed} /> },
      { page: 'Remote control' as const, title: 'Port', hint: 'Normally 4455. OBS uses the same one, so only one of them can have it.', words: 'obs websocket', control: <RemotePort /> },
      { page: 'Remote control' as const, title: 'Other devices in your network', hint: 'Off: only tools on this computer. On: also a phone or a tablet in your network that knows the password. Leave it off in a network that you do not know.', words: 'lan wifi phone', control: <RemoteNetwork /> },
    ] : []),
    ...(window.desktop?.deskState ? [
      { page: 'Phone desk' as const, title: 'Phone desk', hint: 'Control scenes, sound, the recording and the stream from the browser of a phone in your Wi-Fi. The phone needs no app. It works while Record or Go live is open. Use it in your own Wi-Fi, not in a public one.', words: 'stream deck remote wifi', control: <DeskSwitch />, wide: <DeskProblem /> },
      { page: 'Phone desk' as const, title: 'Connect a phone', hint: 'Put the phone in the same Wi-Fi as this computer. OneClick asks you before the phone can do anything.', words: 'qr code pair stream deck', control: null, wide: <DeskConnect /> },
      { page: 'Phone desk' as const, title: 'Allowed phones', hint: 'A phone that you remove is cut off at once.', words: 'stream deck', control: null, wide: <DeskPhones /> },
      { page: 'Phone desk' as const, title: 'Chat', hint: 'The chat that the Chat part of the phone shows. It is the same as in the Chat panel of Record and Go live.', words: 'twitch youtube chat link stream deck', control: null, wide: <DeskChats /> },
      { page: 'Phone desk' as const, title: 'Layout', hint: 'One for a phone that stands upright, one for a phone on its side. All phones use them. You can also edit them on the phone.', words: 'stream deck buttons edit', control: null, wide: <DeskLayoutEditor /> },
    ] : []),
    ...(window.desktop?.foldersList ? [
      { page: 'Storage' as const, title: 'Folder for recordings', hint: 'Every finished recording and kept live stream is saved here as a video file, by itself. Without a folder they are only in the project.', words: 'save output directory record live', control: <FolderButtons kind="recordings" />, wide: <FolderPath kind="recordings" /> },
      { page: 'Storage' as const, title: 'Folder for exports', hint: 'Exports are saved here at once, without asking where. Without a folder the app asks each time.', words: 'save output directory export render', control: <FolderButtons kind="exports" />, wide: <FolderPath kind="exports" /> },
    ] : []),
    { page: 'Storage', title: 'Used on this device', hint: `${ed.projects.length} project${ed.projects.length === 1 ? '' : 's'} with their files.`, words: 'space disk', control: <Used again={ed.toast} />, wide: <Shares again={ed.toast} /> },
    { page: 'Storage', title: 'AI models', hint: 'Each one is downloaded once, the first time you use it, and then works without internet. Remove one to get its space back.', words: 'kokoro voice deepfilter noise modnet person gemma shorts download', control: null, wide: <><ModelList /><BrainStorage /></> },
    { page: 'Storage', title: 'Unused files', hint: 'Removes files that no project uses any more.', words: 'clean space', control: <Button icon="trash" disabled={ed.busy > 0} onClick={() => void ed.cleanStorage()}>Clean up</Button> },
    { page: 'Storage', title: 'Copy of the settings', hint: 'To use the same settings on another device.', words: 'backup import export file', control: (
      <>
        <Button onClick={() => void ed.saveAs('video-editor-settings.json', new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' }))}>Save</Button>
        <Button onClick={() => file.current?.click()}>Load</Button>
      </>
    ) },
    { page: 'Storage', title: 'Reset all settings', hint: 'Your projects and panels stay as they are.', words: 'normal default', control: (
      <Button variant={sure ? 'danger' : 'soft'} onClick={() => { if (sure) { set(DEFAULTS); ed.say('All settings are normal again', true); } setSure(!sure); }}>{sure ? 'Click again to reset' : 'Reset'}</Button>
    ) },

    ...(window.desktop ? [
      { page: 'About' as const, title: 'OneClick', hint: 'The version that is open now.', words: 'version number about', control: <VersionText /> },
      { page: 'About' as const, title: 'Updates', hint: 'The app also looks by itself at every start and every four hours. Nothing is downloaded before you agree.', words: 'update new version check', control: <UpdateCheckButton /> },
    ] : []),

    ...(DesignParts ? [{ page: 'Design system', title: 'All colors and controls', hint: 'In your own look. Only in development, not in the finished app.', words: 'tokens gallery buttons', control: find.trim() ? <Button onClick={() => setPage('Design system')}>Show</Button> : null } satisfies Setting] : []),
  ];

  async function load(chosen: File | undefined) {
    if (!chosen) return;
    try {
      const raw = JSON.parse(await chosen.text());
      if (!raw || typeof raw !== 'object' || !Object.keys(DEFAULTS).some((k) => k in raw)) throw new Error();
      set(cleanSettings(raw));
      ed.say('Settings loaded', true);
    } catch {
      ed.say('This file has no settings of this app');
    }
  }

  const wanted = find.trim().toLowerCase();
  const shown = list.filter((x) => (wanted ? wanted.split(/\s+/).every((w) => `${x.page} ${x.title} ${x.hint ?? ''} ${x.words ?? ''}`.toLowerCase().includes(w)) : x.page === page));
  const pages = PAGES.filter(([, p]) => list.some((x) => x.page === p) || (!wanted && more.some((m) => m.page === p)));

  return (
    <dialog ref={box} className="dialog setpage" tabIndex={-1} aria-label="Settings" onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="setpage__box">
        <header className="setpage__head">
          <h2>Settings</h2>
          <Search label="Find a setting" value={find} onChange={setFind} />
          <IconButton icon="x" label="Close" size={16} onClick={close} />
        </header>
        <nav className="setpage__nav" aria-label="Settings pages">
          {pages.map(([icon, name]) => <button key={name} type="button" aria-current={!wanted && name === page} onClick={() => setPage(name)}><Icon name={icon} size={16} /> {name}</button>)}
        </nav>
        <div className="setpage__body" ref={body}>
          {pages.map(([, name]) => {
            const rows = shown.filter((x) => x.page === name);
            const extra = !wanted && name === page && more.some((m) => m.page === name);
            return (rows.length > 0 || extra) && (
              <section key={name}>
                {wanted && <h3>{name}</h3>}
                {rows.map((x) => (
                  <div key={x.title} className="setrow">
                    <div className="setrow__text">
                      <b>{x.title} {x.keys?.some((k) => s[k] !== DEFAULTS[k]) && (
                        <button type="button" className="setrow__reset" aria-label={`Reset ${x.title}`} onClick={() => set(Object.fromEntries(x.keys!.map((k) => [k, DEFAULTS[k]])))}>Reset</button>
                      )}</b>
                      {x.hint && <p>{x.hint}</p>}
                    </div>
                    <div className="setrow__ctl">{x.control}</div>
                    {x.wide && <div className="setrow__wide">{x.wide}</div>}
                  </div>
                ))}
                {!wanted && more.filter((m) => m.page === name).map((m) => <div key={m.page} className="setpage__more">{m.body}</div>)}
                {DesignParts && !wanted && name === 'Design system' && <div className="gal"><Suspense fallback={<p className="hint">Loading…</p>}><DesignParts accent={s.accent} /></Suspense></div>}
              </section>
            );
          })}
          {!shown.length && (wanted || !more.some((m) => m.page === page)) && <p className="setpage__none">No setting found for "{find}"</p>}
        </div>
        {ed.toast && <div className="setpage__note" role="status">{ed.toast.text}</div>}
      </div>
      <input ref={file} type="file" accept=".json,application/json" aria-label="Settings file" hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />
    </dialog>
  );
}

const SHOWN: Record<string, string> = { Left: '←', Right: '→', Up: '↑', Down: '↓' };
export const keyText = (combo: string) => combo.replace(/(Left|Right|Up|Down)$/, (k) => SHOWN[k]).replace(/\+(?=.)/g, ' + ');

/** Click it, then press the new keys. */
function KeyButton({ name, value, normal, onChange }: { name: string; value: string; normal: string; onChange(combo: string): void }) {
  const [waiting, setWaiting] = useState(false);
  return (
    <>
      {value && !waiting && <IconButton icon="x" label={`No key for ${name}`} size={12} onClick={() => onChange('')} />}
      {value !== normal && !waiting && <IconButton icon="undo" label={`Normal key for ${name}`} size={12} onClick={() => onChange(normal)} />}
      <button type="button" className={`combo ${waiting ? 'is-waiting' : ''} ${value ? '' : 'is-empty'}`} aria-label={`Key for ${name}: ${value || 'none'}`}
        onClick={() => setWaiting(true)} onBlur={() => setWaiting(false)}
        onKeyDown={(e) => {
          if (!waiting || e.key === 'Tab') return;
          e.preventDefault(); // Escape would close the page
          e.stopPropagation();
          const combo = comboOf(e);
          if (!combo) return;
          setWaiting(false);
          // These two are needed for buttons and for leaving.
          if (combo !== 'Escape' && combo !== 'Enter') onChange(combo);
        }}
        onKeyUp={(e) => { if (e.key === ' ') e.preventDefault(); /* else Space clicks the button again */ }}>
        {waiting ? 'Press keys…' : value ? keyText(value) : 'None'}
      </button>
    </>
  );
}

type Folders = Awaited<ReturnType<NonNullable<typeof window.desktop>['foldersList']>>;
let folders: Folders | null = null;
const folderWatchers = new Set<() => void>();
const reloadFolders = async () => { folders = await window.desktop!.foldersList(); folderWatchers.forEach((f) => f()); };
function useFolders() {
  const now = useSyncExternalStore((f) => { folderWatchers.add(f); if (!folders) void reloadFolders(); return () => { folderWatchers.delete(f); }; }, () => folders);
  return now;
}

/** Choose, open or forget a folder that the app saves into by itself. */
export function FolderButtons({ kind }: { kind: 'recordings' | 'exports' }) {
  const now = useFolders()?.[kind];
  const bridge = window.desktop!;
  return (
    <>
      {now?.there && <IconButton icon="popout" label="Open the folder" size={14} onClick={() => void bridge.foldersOpen(kind)} />}
      {now && <IconButton icon="x" label="Stop saving there" size={14} onClick={() => void bridge.foldersForget(kind).then(reloadFolders)} />}
      <Button icon="folder" onClick={() => void bridge.foldersChoose(kind).then(reloadFolders)}>{now ? 'Change' : 'Choose'}</Button>
    </>
  );
}

export function FolderPath({ kind }: { kind: 'recordings' | 'exports' }) {
  const now = useFolders()?.[kind];
  if (!now) return null;
  return now.there ? <p className="folderrow__path">{now.path}</p> : <Note bad>This folder is gone: {now.path}. Choose it again, or another one.</Note>;
}

/** What the files on this device are. */
function Shares({ again }: { again: unknown }) {
  const [sizes, setSizes] = useState<Awaited<ReturnType<typeof fileSizes>> | null>(null);
  useEffect(() => {
    let there = true;
    void fileSizes().then((s) => { if (there) setSizes(s); }).catch(() => {});
    return () => { there = false; };
  }, [again]);
  if (!sizes || !Object.values(sizes).some(Boolean)) return null;
  const part = (tone: keyof typeof sizes, name: string) => ({ name, tone, value: sizes[tone], text: bytes(sizes[tone]) });
  return <ShareBar label="Space of the files" parts={[part('video', 'Videos'), part('audio', 'Sounds'), part('image', 'Pictures'), part('copy', 'Small copies for smooth playback')]} />;
}

function Used({ again }: { again: unknown }) {
  const [text, setText] = useState('…');
  useEffect(() => {
    let there = true;
    void navigator.storage?.estimate?.().then(({ usage = 0 }) => { if (there) setText(bytes(usage)); }).catch(() => { if (there) setText('Unknown'); });
    return () => { there = false; };
  }, [again]);
  return <b>{text}</b>;
}

/** Whether other programs that record the screen see OneClick. It is a setting of recording, kept there. */
function ShowInCapture() {
  const rec = useSyncExternalStore(onSettings, readSettings);
  const label = 'Show OneClick in recordings and screenshots';
  return <Switch label={label} on={!rec.hideApp} onChange={(v) => keepSettings({ ...rec, hideApp: !v })} />;
}
