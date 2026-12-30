// Desktop layout: a top bar above a work area of panels. See Dock.tsx for moving the panels.
import { createContext, Fragment, useContext, useEffect, useRef, useState } from 'react';
import { AppLogo, Icon } from '../components/Icon';
import type { UpdateState } from '../platform/desktop';
import { noEffects } from '../model/effects';
import { clipBeside, endOf, isVisual, totalLength, type ItemType } from '../model/project';
import { keyOf, type Settings } from '../model/settings';
import { DockArea, LayoutMenu, PAGE, useDock, type Dock } from './Dock';
import {
  BrandPanel, CaptionPanel, EffectLibrary, HelpPanel, MediaPanel, ProjectsPanel, ShapePanel, TemplatePanel, TextLibrary, TransitionLibrary,
} from './library';
import { SoundLibrary } from './soundLibrary';
import { PresetLibrary } from './presetPanels';
import { Inspector, tabsFor } from './panels';
import { Preview, QualityMenu, ZoomMenu } from './Preview';
import { SettingsPage, settingsPageNext } from './SettingsPage';
import { PluginsButton } from '../features/plugins';
import { MAX_ZOOM, MIN_ZOOM, Timeline } from './Timeline';
import { COLOR_TOOLS, ColorBar, ColorTool, ColorWheels, CurvesPanel, MatchMenu, type AdjustTool } from './colorPanels';
import { ExportChip, ExportPanel, QueuePanel } from './exportPanels';
import { ChaptersPanel } from './chapters';
import { KeysPanel } from './keysPanel';
import { Overview } from './Overview';
import { StepsPanel } from './stepsPanel';
import { Scopes } from './scopes';
import { Mixer } from './screens';
import { Meters } from './meters';
import { PhonePanel } from './PhonePanel';
import { SubtitlesPanel } from './subtitlePanels';
import { TranscriptPanel } from './transcript';
import { Button, IconButton, MenuItem, Pop, Range, ScrubTime, Tabs, ToolRail } from './ui';
import { tc, usePlaying, useTime, VIEWS, type Editor, type Tab, type View } from './useEditor';

const LIBRARY = [['image', 'Media'], ['text', 'Text'], ['sparkles', 'Effects'], ['transitions', 'Transitions'], ['music', 'Audio'], ['captions', 'Captions'], ['shapes', 'Assets'], ['templates', 'Templates'], ['bookmark', 'Presets'], ['brand', 'Brand Kit'], ['phone', 'Phone'], ['folder', 'Projects']] as const;
/** The library pages each screen shows as tabs. The first one is open at the start. All others are under "More". */
const FIRST: Record<View, readonly string[]> = {
  edit: ['Media', 'Text', 'Transitions', 'Captions'], audio: ['Audio', 'Media'], color: ['Presets', 'Media'], effects: ['Effects', 'Presets', 'Media', 'Assets'], subtitles: ['Media', 'Text'], export: ['Media'],
};

interface Shared {
  ed: Editor;
  onOpen(): void;
  left: string;
  setLeft(tab: string): void;
  tab: Tab | undefined;
  /** Opens the properties of this kind of clip on this tab. */
  show(type: ItemType, tab: Tab): void;
  dock: Dock;
}
// Panels are drawn by the dock, so they get their data from here and not from props.
const Context = createContext<Shared | null>(null);
const useShared = () => useContext(Context)!;

/** Audio, Color and Effects need something to work on: the clip at the playhead, when nothing fitting is selected. */
export function useSubject(ed: Editor) {
  const { view, item } = ed;
  useEffect(() => {
    const wanted: ItemType[] = view === 'audio' ? ['audio', 'video'] : view === 'color' || view === 'effects' ? ['video', 'image'] : [];
    if (!wanted.length || (item && (wanted.includes(item.type) || view === 'effects'))) return;
    const { project, engine } = ed;
    const time = Math.min(engine.time, totalLength(project) - 1e-3);
    const here = project.tracks.flatMap((t) => (view !== 'audio' && t.hidden ? [] : project.items.filter((i) => i.track === t.id && i.at <= time && endOf(i) > time)));
    const found = wanted.map((type) => here.find((i) => i.type === type)).find(Boolean);
    if (found) ed.setSelected(found.id);
  }, [view]);
}

export function DesktopEditor({ ed, onOpen }: { ed: Editor; onOpen(): void }) {
  const [lefts, setLefts] = useState<Partial<Record<View, string>>>({});
  const left = lefts[ed.view] ?? FIRST[ed.view][0];
  const setLeft = (tab: string) => setLefts((all) => ({ ...all, [ed.view]: tab }));
  // Each kind of clip remembers its own tab, so a new text opens with Typography.
  const [chosen, setChosen] = useState<Record<string, Tab>>({});
  const dock = useDock(ed.say, ed.view);
  const { view, item } = ed;
  const tabs = tabsFor(item, view);
  const wish = item && chosen[`${view}:${item.type}`];
  const tab = (tabs.find(([, t]) => t === wish) ?? tabs[0])?.[1];
  useSubject(ed);
  // A new chapter opens the list of chapters, where it is named.
  useEffect(() => { if (ed.chapterNew) dock.show('chapters'); }, [ed.chapterNew]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = (type: ItemType, t: Tab) => {
    setChosen((c) => ({ ...c, [`${view}:${type}`]: t }));
    dock.show('inspector');
  };
  const go = (name: string) => {
    if (dock.open.includes(PAGE + name)) return dock.show(PAGE + name);
    setLeft(name);
    dock.show('library');
  };
  // A preset that was just kept opens its page, with its name ready to change.
  useEffect(() => { if (ed.presets.fresh) go('Presets'); }, [ed.presets.fresh]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Context.Provider value={{ ed, onOpen, left, setLeft, tab, show, dock }}>
      <div className="dk">
        <TopBar ed={ed} dock={dock} onOpen={onOpen} go={go} />
        <div className="dk__body">
          <div className="dk__main"><DockArea dock={dock} components={PANELS} gap={ed.settings.gap} /></div>
        </div>
      </div>
      {ed.adjusting && <SettingsPage ed={ed} dock={dock} />}
    </Context.Provider>
  );
}

/* ---------- Panels ---------- */

function Page({ name }: { name: string }) {
  const { ed, onOpen } = useShared();
  switch (name) {
    case 'Text': return <TextLibrary ed={ed} />;
    case 'Effects': return <EffectLibrary ed={ed} />;
    case 'Transitions': return <TransitionLibrary ed={ed} />;
    case 'Projects': return <ProjectsPanel ed={ed} />;
    case 'Templates': return <TemplatePanel ed={ed} />;
    case 'Phone': return <PhonePanel ed={ed} />;
    case 'Brand Kit': return <BrandPanel ed={ed} />;
    case 'Assets': return <ShapePanel ed={ed} />;
    case 'Presets': return <PresetLibrary ed={ed} />;
    case 'Audio': return <SoundLibrary ed={ed} onOpen={onOpen} />;
    case 'Captions': return <CaptionPanel ed={ed} onOpen={onOpen} />;
    case 'Help': return <HelpPanel ed={ed} />;
    case 'Settings': return <div className="pad stack"><Button icon="settings" onClick={() => ed.setAdjusting(true)}>Open settings</Button></div>; // in layouts saved before there was a page
    default: return <MediaPanel ed={ed} onOpen={onOpen} />;
  }
}

function PagePanel({ params }: { params: { page?: string } }) {
  return <div className="media"><h2 className="media__title">{params.page}</h2><div className="media__scroll"><Page name={params.page ?? 'Media'} /></div></div>;
}

function LibraryPanel() {
  const { ed, left, setLeft } = useShared();
  const tabs = FIRST[ed.view].map((name) => LIBRARY.find(([, n]) => n === name)!);
  const others = LIBRARY.filter((l) => !tabs.includes(l));
  const more = others.find(([, name]) => name === left);
  return (
    <div className="media">
      <div className="tabs" role="tablist">
        {tabs.map(([icon, name]) => (
          <button key={name} type="button" role="tab" aria-selected={left === name} className={`tabs__tab ${left === name ? 'is-active' : ''}`} onClick={() => setLeft(name)}><Icon name={icon} size={14} /> <span>{name}</span></button>
        ))}
        <Pop label="More of the library" className={`tabs__tab tabs__more ${more ? 'is-active' : ''}`} button={<><Icon name={more ? more[0] : 'more'} size={14} /> <span>{more ? more[1] : 'More'}</span></>}>
          {others.map(([icon, name]) => <MenuItem key={name} icon={icon} active={left === name} onClick={() => setLeft(name)}>{name}</MenuItem>)}
        </Pop>
      </div>
      <div className="media__scroll"><Page name={left} /></div>
    </div>
  );
}

function InspectorPanel() {
  const { ed, tab, show } = useShared();
  return (
    <div className="inspector">
      {ed.item && tab && ed.selection.length < 2 && <Tabs tabs={tabsFor(ed.item, ed.view)} value={tab} onChange={(t) => show(ed.item!.type, t as Tab)} />}
      <div className="inspector__scroll"><Inspector ed={ed} tab={tab ?? 'clip'} /></div>
    </div>
  );
}

function PreviewPanel() {
  const { ed, onOpen, show } = useShared();
  const stage = useRef<HTMLDivElement>(null);
  return (
    <div className="stagecard" ref={stage}>
      {ed.view === 'color' && <ColorBar ed={ed} />}
      <Preview ed={ed} onOpen={onOpen} onEditText={() => show('text', 'text')} />
      <div className="transport">
        <div className="transport__side"><Timecode ed={ed} /></div>
        <IconButton icon="skipBack" label="Go to start" size={15} onClick={() => ed.engine.seek(0)} />
        <PlayButton ed={ed} variant="soft" />
        <IconButton icon="skipFwd" label="Go to end" size={15} onClick={() => ed.engine.seek(totalLength(ed.project))} />
        <div className="transport__side transport__side--end">
          <ZoomMenu ed={ed} />
          <QualityMenu ed={ed} />
          <IconButton icon="rotate" label={ed.loop ? 'Loop is on' : 'Loop'} active={ed.loop} onClick={() => ed.setLoop(!ed.loop)} />
          <IconButton icon="crop" label="Crop and place the clip" onClick={() => {
            if (ed.item?.type === 'video' || ed.item?.type === 'image') show(ed.item.type, 'clip');
            else ed.say('Select a video or picture first');
          }} />
          <IconButton icon="camera" label="Save this picture" disabled={!ed.total} onClick={() => void ed.snapshot()} />
          <IconButton icon="expand" label="Full screen" onClick={() => toggleFullscreen(stage.current)} />
        </div>
      </div>
    </div>
  );
}

/** The part may be in another window, so its own document is asked. */
export function toggleFullscreen(el: HTMLElement | null) {
  if (!el) return;
  void (el.ownerDocument.fullscreenElement ? el.ownerDocument.exitFullscreen() : el.requestFullscreen());
}

type Tool = 'split' | 'copy' | 'delete' | 'marker' | 'chapter' | 'key' | 'link' | 'mute' | 'detach' | 'clips' | 'record' | 'studio' | 'copyGrade' | 'pasteGrade' | 'copyEffects' | 'pasteEffects' | 'offEffects' | 'noEffects' | 'in' | 'out';
/** The buttons over the timeline of each screen, in this order. Everything else is under "More tools". */
const TOOLS: Record<View, readonly Tool[]> = {
  edit: ['split', 'copy', 'delete', 'marker', 'chapter', 'key', 'record', 'studio'], audio: ['split', 'copy', 'delete', 'marker', 'chapter', 'mute', 'detach', 'record', 'studio'],
  color: ['copyGrade', 'pasteGrade', 'clips', 'split', 'marker'], effects: ['copyEffects', 'pasteEffects', 'offEffects', 'noEffects', 'key', 'clips', 'split', 'copy', 'delete'], subtitles: ['split', 'copy', 'delete', 'link', 'in', 'out', 'marker'], export: ['in', 'out', 'marker', 'chapter', 'clips'],
};

function TimelineTool({ ed, tool }: { ed: Editor; tool: Tool }) {
  const { item } = ed;
  const sound = item?.type === 'video' || item?.type === 'audio';
  const beside = (way: 1 | -1) => {
    const next = clipBeside(ed.project, ed.engine.time, way);
    if (next) { ed.engine.seek(next.at); ed.setSelected(next.id); }
  };
  switch (tool) {
    case 'split': return <IconButton icon="split" label="Split" variant="soft" size={15} onClick={ed.split} />;
    case 'copy': return <IconButton icon="copy" label="Duplicate" variant="soft" size={15} disabled={!item} onClick={ed.duplicate} />;
    case 'delete': return <IconButton icon="trash" label="Delete" variant="soft" size={15} disabled={!item} onClick={() => ed.remove()} />;
    case 'marker': return <IconButton icon="bookmark" label="Marker" variant="soft" size={15} onClick={ed.marker} />;
    case 'chapter': return <IconButton icon="chapter" label="Mark a chapter here (Shift + M)" variant="soft" size={15} onClick={ed.chapter} />;
    case 'key': return <IconButton icon="key" label="Keyframe" variant="soft" size={15} disabled={!item || !isVisual(item)} onClick={ed.toggleKey} />;
    case 'link': return <IconButton icon={ed.linked ? 'unlink' : 'link'} label={ed.linked ? 'Unlink clips' : 'Link clips'} variant="soft" size={15} disabled={!ed.linked && ed.selection.length < 2} onClick={ed.link} />;
    case 'mute': return <IconButton icon={item?.volume === 0 ? 'volume' : 'mute'} label={item?.volume === 0 ? 'Unmute clip' : 'Mute clip'} variant="soft" size={15} disabled={!sound} onClick={() => ed.edit({ volume: item!.volume ? 0 : 1 })} />;
    case 'detach': return <IconButton icon="detach" label="Put sound on its own layer" variant="soft" size={15} disabled={item?.type !== 'video'} onClick={ed.detach} />;
    case 'clips': return (
      <>
        <IconButton icon="skipBack" label="Clip before" variant="soft" size={13} disabled={!ed.total} onClick={() => beside(-1)} />
        <IconButton icon="skipFwd" label="Clip after" variant="soft" size={13} disabled={!ed.total} onClick={() => beside(1)} />
      </>
    );
    case 'copyGrade': return <IconButton icon="copyGrade" label="Copy the colors (Ctrl + Alt + C)" variant="soft" size={15} disabled={!item} onClick={ed.color.copyGrade} />;
    case 'pasteGrade': return <IconButton icon="pasteGrade" label="Paste the colors (Ctrl + Alt + V)" variant="soft" size={15} disabled={!item || !ed.color.hasCopy} onClick={ed.color.pasteGrade} />;
    case 'copyEffects': return <IconButton icon="copyGrade" label="Copy the effects" variant="soft" size={15} disabled={!item?.effects} onClick={ed.copyEffects} />;
    case 'pasteEffects': return <IconButton icon="pasteGrade" label="Paste the effects" variant="soft" size={15} disabled={!item || item.type === 'audio' || !ed.hasEffects} onClick={ed.pasteEffects} />;
    case 'offEffects': return <IconButton icon={item?.effectsOff ? 'eyeOff' : 'eye'} label={item?.effectsOff ? 'Switch the effects on' : 'Switch the effects off'} variant="soft" size={15} active={!!item?.effectsOff} disabled={!item?.effects} onClick={ed.switchEffects} />;
    case 'noEffects': return <IconButton icon="reset" label="Take all effects away" variant="soft" size={15} disabled={!item?.effects} onClick={() => ed.edit(noEffects(item!))} />;
    case 'in': return <IconButton icon="rangeIn" label="Export from here (I)" variant="soft" size={15} disabled={!ed.total} onClick={() => ed.markRange('from')} />;
    case 'out': return <IconButton icon="rangeOut" label="Export up to here (O)" variant="soft" size={15} disabled={!ed.total} onClick={() => ed.markRange('to')} />;
    case 'studio': return <IconButton icon="live" label="Live studio: record cameras and microphones (Shift + C)" variant="soft" size={15} active={ed.studio.open} className={ed.studio.running ? 'is-recording' : ''} disabled={!!ed.studio.running} onClick={() => ed.studio.setOpen(!ed.studio.open)} />;
    case 'record': return (
      <>
        <IconButton icon="mic" label={ed.recording ? 'Stop recording' : 'Record voice'} variant="soft" className={ed.recording ? 'is-recording' : ''} size={15} onClick={ed.recording ? ed.stopVoice : ed.record} />
        {ed.recording && <span className="rec">Recording</span>}
      </>
    );
  }
}

/** The tools of the timeline. The trim tools work on the sides of a clip (ripple, roll) or on the clip itself (slip, slide). */
const EDIT_TOOLS = [
  ['select', 'cursor', 'Select'], ['cut', 'scissors', 'Cut'],
  ['ripple', 'ripple', 'Ripple: trim and move what follows'], ['roll', 'roll', 'Roll: move the cut between two clips'],
  ['slip', 'slip', 'Slip: show another part of the file'], ['slide', 'slide', 'Slide: move between the neighbours'],
] as const;

function TimelinePanel() {
  const { ed, dock } = useShared();
  return (
    <div className="tlcard">
      <div className="tlbar">
        <span className="tlbar__group" role="radiogroup" aria-label="Tool">
          {EDIT_TOOLS.map(([id, icon, name], n) => {
            const key = keyOf(ed.settings.keys, id);
            return (
              <Fragment key={id}>
                {n === 2 && <span className="tlbar__sep" />}
                <IconButton icon={icon} label={key ? `${name} (${key})` : name} size={15} active={ed.tool === id} onClick={() => ed.setTool(id)} />
              </Fragment>
            );
          })}
        </span>
        <span className="tlbar__sep" />
        <IconButton icon="undo" label="Undo" variant="soft" size={15} disabled={!ed.canUndo} onClick={ed.undo} />
        <IconButton icon="redo" label="Redo" variant="soft" size={15} disabled={!ed.canRedo} onClick={ed.redo} />
        <span className="tlbar__sep" />
        {TOOLS[ed.view].map((tool) => <TimelineTool key={tool} ed={ed} tool={tool} />)}
        <Pop label="More tools" className="ibtn ibtn--soft" arrow={false} button={<Icon name="more" size={15} />}>
          <MenuItem icon="freeze" disabled={ed.item?.type !== 'video'} onClick={() => void ed.freeze()}>Freeze frame (F)</MenuItem>
          <MenuItem icon="reverse" disabled={!!ed.working || (ed.item?.type !== 'video' && ed.item?.type !== 'audio')} onClick={() => void ed.reverse()}>{ed.item?.forward ? 'Play forward' : 'Reverse'}</MenuItem>
          <MenuItem icon="detach" disabled={ed.item?.type !== 'video'} onClick={ed.detach}>Put sound on its own layer</MenuItem>
          {ed.item?.merged && ed.selection.length < 2 ? <MenuItem icon="unmerge" onClick={ed.takeApart}>Take apart</MenuItem>
            : <MenuItem icon="merge" disabled={!!ed.working || ed.selection.length < 2} onClick={() => void ed.merge()}>Merge into one clip</MenuItem>}
          <MenuItem icon="key" onClick={() => dock.show('keys')}>Edit keyframes</MenuItem>
          <MenuItem icon="speed" disabled={!!ed.working || !ed.total} onClick={() => void ed.makeSmooth()}>Render for smooth playback</MenuItem>
          <hr />
          <MenuItem icon="copy" disabled={!ed.item} onClick={ed.copy}>Copy (Ctrl + C)</MenuItem>
          <MenuItem icon="plus" onClick={ed.paste}>Paste (Ctrl + V)</MenuItem>
          <MenuItem icon="cursor" disabled={!ed.total} onClick={() => ed.select(ed.project.items.map((i) => i.id))}>Select all (Ctrl + A)</MenuItem>
        </Pop>
        <span className="grow" />
        <TimelineTool ed={ed} tool="link" />
        <IconButton icon="magnet" label={ed.settings.snap ? 'Snapping is on' : 'Snapping is off'} variant="soft" active={ed.settings.snap} size={15} onClick={() => ed.setSettings({ snap: !ed.settings.snap })} />
        <span className="tlbar__sep" />
        <ZoomControl ed={ed} />
      </div>
      <Timeline ed={ed} variant="desktop" />
      {ed.settings.overview && <Overview ed={ed} />}
    </div>
  );
}

const MixerPanel = () => <Mixer ed={useShared().ed} />;
const MetersPanel = () => <Meters ed={useShared().ed} />;
const colorTool = (tool: AdjustTool) => function ColorToolPanel() {
  const { ed } = useShared();
  const many = tool === 'basic' && ed.selection.length > 1;
  return <div className="inspector"><div className="inspector__scroll">{many ? <><div className="pad"><MatchMenu ed={ed} /></div><Inspector ed={ed} tab="adjust" /></> : <ColorTool ed={ed} tool={tool} />}</div></div>;
};
function ToolsPanel() {
  const { dock } = useShared();
  return <ToolRail label="Color tools" tools={COLOR_TOOLS} open={dock.inFront} onChoose={dock.show} />;
}
const WheelsPanel = () => <ColorWheels ed={useShared().ed} />;
const Curves = () => <CurvesPanel ed={useShared().ed} />;
const ScopesPanel = () => <Scopes ed={useShared().ed} />;
const TranscriptScreen = () => <TranscriptPanel ed={useShared().ed} />;
const SubtitlesScreen = () => <SubtitlesPanel ed={useShared().ed} />;
const ExportScreen = () => <ExportPanel ed={useShared().ed} />;
const QueueScreen = () => <QueuePanel />;
const ChaptersScreen = () => <ChaptersPanel ed={useShared().ed} />;

const KeysScreen = () => <KeysPanel ed={useShared().ed} />;
const HistoryScreen = () => <StepsPanel ed={useShared().ed} />;

const PANELS = { library: LibraryPanel, preview: PreviewPanel, inspector: InspectorPanel, timeline: TimelinePanel, page: PagePanel, mixer: MixerPanel, meters: MetersPanel, tools: ToolsPanel, basic: colorTool('basic'), hsl: colorTool('hsl'), toning: colorTool('toning'), luts: colorTool('luts'), film: colorTool('film'), parts: colorTool('parts'), wheels: WheelsPanel, curves: Curves, scopes: ScopesPanel, transcript: TranscriptScreen, subtitles: SubtitlesScreen, export: ExportScreen, queue: QueueScreen, chapters: ChaptersScreen, keys: KeysScreen, history: HistoryScreen };

/** Changes the whole work area for one kind of work. */
function ViewSwitch({ ed }: { ed: Editor }) {
  return (
    <div className="views" role="radiogroup" aria-label="Screen">
      {VIEWS.map(([id, name, icon], i) => (
        <button key={id} type="button" role="radio" aria-checked={ed.view === id} aria-label={name} title={`${name} (Alt + ${i + 1})`} onClick={() => ed.setView(id)}>
          <Icon name={icon} size={14} /> <span>{name}</span>
        </button>
      ))}
    </div>
  );
}

/** One slim bar in place of the title bar and the menu of the window. Its empty parts move the window. */
function TopBar({ ed, dock, onOpen, go }: { ed: Editor; dock: Dock; onOpen(): void; go(page: string): void }) {
  return (
    <header className="topbar">
      <div className="topbar__side">
      <span className="topbar__logo"><AppLogo size={22} /></span>
      <IconButton icon="home" label="Home: all projects" size={15} onClick={() => void ed.goHome()} />
      <Pop label="Menu" className="topbar__btn" button="Menu">
        <MenuItem icon="plus" onClick={() => void ed.newProject()}>New project</MenuItem>
        <MenuItem icon="home" onClick={() => void ed.goHome()}>All projects</MenuItem>
        <MenuItem icon="image" onClick={onOpen}>Import files</MenuItem>
        <MenuItem icon="export" disabled={!ed.total} onClick={() => ed.setExporting(true)}>Export video</MenuItem>
        <hr />
        <MenuItem icon="undo" disabled={!ed.canUndo} onClick={ed.undo}>Undo</MenuItem>
        <MenuItem icon="redo" disabled={!ed.canRedo} onClick={ed.redo}>Redo</MenuItem>
        <MenuItem icon="history" onClick={() => dock.show('history')}>History</MenuItem>
        <hr />
        <MenuItem icon="search" onClick={() => ed.setFinding(true)}>Find an action{keyOf(ed.settings.keys, 'find') ? ` (${keyOf(ed.settings.keys, 'find')})` : ''}</MenuItem>
        <MenuItem icon="help" onClick={() => go('Help')}>Help and shortcuts</MenuItem>
        <MenuItem icon="settings" onClick={() => ed.setAdjusting(true)}>Settings</MenuItem>
        {window.desktop && <MenuItem icon="x" onClick={() => window.desktop!.windowDo('close')}>Close</MenuItem>}
      </Pop>
      <div className="topbar__name"><ProjectName ed={ed} /></div>
      <SavedNote ed={ed} />
      </div>
      <ViewSwitch ed={ed} />
      <div className="topbar__side topbar__side--end">
      <button type="button" className="topbar__btn topbar__btn--line" title="Record your screen, cameras and microphones into this project" disabled={!!ed.studio.running || ed.studio.saving} onClick={() => { ed.engine.pause(); ed.setRecordView(true); }}><Icon name="live" size={14} /> <span>Record</span></button>
      <LayoutMenu dock={dock} />
      <button type="button" className="topbar__btn topbar__btn--line" title="Shortcuts" onClick={() => { settingsPageNext('Shortcuts'); ed.setAdjusting(true); }}><Icon name="keyboard" size={14} /> <span>Shortcut</span></button>
      <PluginsButton bar />
      <IconButton icon="settings" label="Settings" size={15} onClick={() => ed.setAdjusting(true)} />
      <UpdateButton />
      {ed.view !== 'export' && <ExportChip onOpen={() => ed.setView('export')} />}
      <WindowButtons />
      </div>
    </header>
  );
}

/** A newer version on GitHub: download it, then restart into it. Only in the installed app. */
function UpdateButton() {
  const [up, setUp] = useState<UpdateState>({ state: 'none' });
  useEffect(() => window.desktop?.onUpdate?.(setUp), []);
  const bridge = window.desktop;
  if (!bridge || up.state === 'none') return null;
  const [text, title, act] =
    up.state === 'available' ? [`Update to ${up.version}`, 'A new version is ready to download', () => bridge.updateDo('download')]
    : up.state === 'downloading' ? [`Downloading ${up.percent ?? 0}%`, 'The app keeps working while it downloads', undefined]
    : up.state === 'ready' ? ['Restart to update', `Version ${up.version} is downloaded. The app closes and opens again`, () => bridge.updateDo('install')]
    : ['Update failed. Try again', 'Check the internet connection', () => bridge.updateDo('download')];
  return (
    <button type="button" className={`topbar__btn ${up.state === 'ready' ? 'topbar__btn--main' : 'topbar__btn--line'}`} title={title} disabled={!act} onClick={act}>
      <Icon name="update" size={14} /> <span>{text}</span>
    </button>
  );
}

/** The window has no title bar, so its buttons are part of the page. A browser has its own. */
export function WindowButtons() {
  const [large, setLarge] = useState(false);
  const app = window.desktop;
  useEffect(() => app?.onLarge(setLarge), [app]);
  if (!app) return null;
  return (
    <div className="winbtns">
      <button type="button" aria-label="Minimize" title="Minimize" onClick={() => app.windowDo('minimize')}><Icon name="minus" size={12} /></button>
      <button type="button" aria-label={large ? 'Restore' : 'Maximize'} title={large ? 'Restore' : 'Maximize'} onClick={() => app.windowDo('large')}><Icon name={large ? 'restore' : 'square'} size={12} /></button>
      <button type="button" className="winbtns__close" aria-label="Close" title="Close" onClick={() => app.windowDo('close')}><Icon name="x" size={12} /></button>
    </div>
  );
}

export function ProjectName({ ed }: { ed: Editor }) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const { name } = ed.project;
  const done = () => {
    const next = draft?.trim();
    if (next && next !== name) ed.change((p) => ({ ...p, name: next }));
    setDraft(null);
  };
  return (
    <span className="pname">
      <input ref={input} className="pname__input" aria-label="Project name" value={draft ?? name} size={Math.max(6, (draft ?? name).length)} spellCheck={false}
        onChange={(e) => setDraft(e.target.value)} onBlur={done}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); } }} />
      <IconButton icon="pencil" label="Rename" size={14} onClick={() => { input.current?.focus(); input.current?.select(); }} />
    </span>
  );
}

function SavedNote({ ed }: { ed: Editor }) {
  if (!ed.saved) return null;
  if (ed.saved.failed) return <button type="button" className="savednote is-bad" title="Try to save again" onClick={() => void ed.save()}><Icon name="cloud" size={13} /> Not saved. Try again</button>;
  return <span className="savednote"><i /> <span>Auto saved: {new Date(ed.saved.at).toLocaleTimeString('en-GB')}</span></span>;
}

const clockText = (s: number, kind: Settings['time']) =>
  (kind === 'frames' ? tc(s) : kind === 'seconds' ? tc(s, false) : `${tc(s, false)}.${Math.floor((s + 1e-6) * 10) % 10}`);

function Timecode({ ed }: { ed: Editor }) {
  const time = useTime(ed.engine);
  const show = (s: number) => clockText(s, ed.settings.time);
  return <span className="timecode"><ScrubTime time={time} total={ed.total} onSeek={(s) => ed.engine.seek(s)} onStart={() => ed.engine.pause()}>{show(time)}</ScrubTime> <i>/</i> <span className="timecode__dur">{show(ed.total)}</span></span>;
}

export function PlayButton({ ed, variant, size = 18, className }: { ed: Editor; variant: 'soft' | 'round'; size?: number; className?: string }) {
  const playing = usePlaying(ed.engine);
  return <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} variant={variant} size={size} className={className} disabled={!ed.total} onClick={() => ed.engine.toggle()} />;
}

function ZoomControl({ ed }: { ed: Editor }) {
  const own = useRef<HTMLSpanElement>(null);
  const span = Math.log(MAX_ZOOM / MIN_ZOOM);
  const value = (Math.log(ed.zoom / MIN_ZOOM) / span) * 100;
  const to = (v: number) => ed.setZoom(MIN_ZOOM * Math.exp((Math.max(0, Math.min(100, v)) / 100) * span));
  return (
    <span className="tlbar__zoom" ref={own}>
      <IconButton icon="zoomOut" label="Zoom out" size={15} onClick={() => to(value - 8)} />
      <Range look="mini" label="Timeline zoom" step={0.5} value={value} onChange={to} />
      <IconButton icon="zoomIn" label="Zoom in" size={15} onClick={() => to(value + 8)} />
      <IconButton icon="fitWidth" label="Show the whole project" size={15} onClick={() => {
        const tl = own.current?.closest('.tlcard')?.querySelector('.tl');
        ed.setZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, ((tl?.clientWidth ?? 1000) - 160) / Math.max(1, ed.total))));
        requestAnimationFrame(() => { if (tl) tl.scrollLeft = 0; });
      }} />
    </span>
  );
}
