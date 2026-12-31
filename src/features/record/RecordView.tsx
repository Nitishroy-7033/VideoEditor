// The record view: sources at the left, the picture, one bar to record, and the timeline on which everything grows. Opened from the home page or the editor.
import { createContext, useContext, useRef } from 'react';
import type { DockviewApi } from 'dockview-react';
import { add, DockArea, LayoutMenu, PLUGIN, useDock, type DockSetup } from '../../editor/Dock';
import { AppLogo } from '../../components/Icon';
import { ProjectName, WindowButtons } from '../../editor/DesktopEditor';
import { Preview } from '../../editor/Preview';
import { SettingsPage, settingsPageNext } from '../../editor/SettingsPage';
import { Timeline } from '../../editor/Timeline';
import { Button, IconButton, Segmented } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { usePlugins } from '../../editor/usePlugins';
import { usePhoneAir } from '../../editor/liveTools';
import { phonesOn } from '../../editor/studioTools';
import { offered } from '../../model/plugins';
import { ratioValue } from '../../model/project';
import { canGoLive, ChatPanel, LiveBar, LivePanel, LiveSettings, StreamPanel } from '../live';
import { MARK_KEY, NEXT_KEY, PAUSE_KEY, RECORD_KEY, SCENE_KEYS, type RecordKey } from './keys';
import { useDeskFeed } from '../desk';
import { copyLayout, FormatTabs, viewIn } from '../formats';
import { BundlePicker } from '../output';
import { PluginPanel, PluginsButton } from '../plugins';
import { MiniControls } from './MiniControls';
import { useOnAir } from './onAir';
import { useOutside } from './outside';
import { usePhonesIn } from './PhoneSource';
import { RecordBar } from './RecordBar';
import { RecordSettings } from './RecordSettings';
import { SceneButtons, ScenesPanel } from './ScenesPanel';
import { SourceSettings, SourcesPanel } from './SourcesPanel';
import { SoundMixerPanel } from './SoundMixerPanel';
import { NextStage, Stage } from './Stage';
import { StatsPanel } from './StatsPanel';
import { Level } from '../../editor/LiveStudio';
import { useRecord } from './useRecord';

const nothing = () => {};

/** Every part of the screen is a panel, as in the editor: to resize, move, stack, float, close and open again with Layout. */
const PANELS: [string, string][] = [['scenes', 'Scenes'], ['sources', 'Sources'], ['picture', 'Picture'], ['properties', 'Properties'], ['timeline', 'Timeline'], ['sounds', 'Sound mixer'], ['stats', 'Stats']];
const LIVE_PANELS: [string, string][] = [...PANELS, ['platforms', 'Where to'], ['stream', 'Stream settings'], ['chat', 'Chat']];
const build = (live: boolean) => (api: DockviewApi) => {
  add(api, 'picture');
  add(api, 'timeline', { referencePanel: 'picture', direction: 'below' }, { initialHeight: api.height * 0.3 });
  add(api, 'sources', { referencePanel: 'picture', direction: 'left' }, { initialWidth: 280 });
  add(api, 'properties', { referencePanel: 'picture', direction: 'right' }, { initialWidth: 300 });
  if (live) add(api, 'platforms', { referencePanel: 'properties', direction: 'above' }, { initialHeight: api.height * 0.45 });
  if (live) add(api, 'stream', { referencePanel: 'platforms', direction: 'within' });
  if (live) add(api, 'chat', { referencePanel: 'platforms', direction: 'within' });
  if (live) api.getPanel('platforms')?.api.setActive();
  add(api, 'scenes', { referencePanel: 'sources', direction: 'above' }, { initialHeight: Math.min(180, api.height * 0.25) });
  add(api, 'sounds', { referencePanel: 'timeline', direction: 'within' });
  api.getPanel('timeline')?.api.setActive();
  api.getPanel('sources')?.group.api.setSize({ width: 280 });
  api.getPanel('properties')?.group.api.setSize({ width: 300 });
};
const SETUPS: Record<string, DockSetup> = {
  record: { key: 'video-editor:layout:record:6', panels: PANELS, build: build(false) },
  live: { key: 'video-editor:layout:live:7', panels: LIVE_PANELS, build: build(true) },
};

/** `view`: the same, as the output format that is shown in the picture. */
interface Shared { view: { ed: Editor; rec: ReturnType<typeof useOnAir>['shown'] }; ed: Editor; rec: ReturnType<typeof useRecord>; air: ReturnType<typeof useOnAir>; show(panel: string): void }
const Here = createContext<Shared | null>(null);
const useHere = () => useContext(Here)!;

/** What the panels show and change: the layout of one output format, or without formats the only one. */
function viewOf(ed: Editor, air: ReturnType<typeof useOnAir>, id?: string) {
  const list = air.live.formats?.list;
  const format = list?.find((f) => f.id === id) ?? air.format;
  if (!list || !air.format || !format) return { ed, rec: air.shown };
  return viewIn(ed, air.shown, format, format.id === list[0].id ? null : format.id, list.slice(1).map((f) => f.id));
}

/** Width by height of the picture that viewers get, or that a recording has. */
function shapeOf(ed: Editor, air: ReturnType<typeof useOnAir>) {
  if (air.mode !== 'live') return ratioValue(ed.project.ratio);
  return air.format ? air.format.width / air.format.height : air.live.settings.shape === 'tall' ? 9 / 16 : 16 / 9;
}

function SourcesPart() {
  const { view, air } = useHere();
  return <SourcesPanel ed={view.ed} rec={view.rec} live={air.mode === 'live'} />;
}
function PropertiesPart() {
  const { view, air } = useHere();
  return <SourceSettings ed={view.ed} rec={view.rec} live={air.mode === 'live'} />;
}
function PicturePart() {
  const { ed, rec, air, show, view } = useHere();
  const { live, format } = air;
  const micTrack = rec.tracks.find((t) => !t.source!.off && t.source!.sound && ed.studio.sources.find((s) => s.id === t.source!.device)?.kind === 'mic');
  const mic = micTrack && ed.studio.sources.find((s) => s.id === micTrack.source!.device);
  const isLive = air.mode === 'live';
  const studio = isLive && rec.scenes.studioMode;
  const ratio = format ? format.width / format.height : live.settings.shape === 'tall' ? 9 / 16 : 16 / 9;
  const stage = <Stage ed={view.ed} rec={view.rec} live={isLive ? { ratio, since: live.phase === 'live' ? live.since : 0 } : undefined} />;
  return (
    <section className="recview__main" aria-label="Picture">
      {format && live.formats && <FormatTabs formats={live.formats} takers={live.takers} value={format} onChange={air.showFormat} onCopy={(from) => copyLayout(viewOf(ed, air, from.id), view)} />}
      <div className={`recview__stage ${studio ? 'studio' : ''}`}>{studio && <NextStage ed={view.ed} rec={view.rec} scene={view.rec.scenes.next} ratio={ratio} onSwitch={rec.scenes.switchNow} />}{rec.playing && rec.has && !isLive ? <Preview ed={ed} onOpen={nothing} onEditText={nothing} /> : studio ? <div className="studio__side"><span className="caption studio__live">Live</span>{stage}</div> : stage}</div>
      {isLive ? <LiveBar live={live} ready={air.ready} mic={!!micTrack} meter={mic?.stream && <Level stream={mic.stream} />} onStatus={() => show('platforms')} onStart={(keep) => void air.start(keep)} onEnd={() => void air.end()}
        onMark={rec.mark} markKey={MARK_KEY} left={air.left} onStartNow={air.startNow} onCheck={() => void live.check()} pause={air.pause} camera={air.camera} scenes={<SceneButtons scenes={rec.scenes} busy={rec.counting > 0 || ed.studio.saving} />} /> : <RecordBar ed={ed} rec={rec} />}
    </section>
  );
}
function PlatformsPart() {
  const { air, show } = useHere();
  return <LivePanel live={air.live} onStream={() => show('stream')} />;
}
function StreamPart() {
  const { ed, air } = useHere();
  return <StreamPanel live={air.live} onMore={() => { settingsPageNext('Live'); ed.setAdjusting(true); }} />;
}
function TimelinePart() {
  const { ed } = useHere();
  return <section className="recview__time tlcard" aria-label="Recorded"><Timeline ed={ed} variant="desktop" /></section>;
}
function ScenesPart() {
  const { ed, rec, air } = useHere();
  return <ScenesPanel scenes={rec.scenes} live={air.mode === 'live'} busy={rec.counting > 0 || ed.studio.saving} />;
}
function SoundsPart() {
  const { ed, rec } = useHere();
  return <SoundMixerPanel ed={ed} rec={rec} />;
}
function StatsPart() {
  const { ed, air } = useHere();
  return <StatsPanel ed={ed} live={air.live} />;
}
const PluginPart = ({ params }: { params: { page?: string } }) => <PluginPanel id={params.page ?? ''} />;
const PARTS = { plugin: PluginPart, chat: ChatPanel, scenes: ScenesPart, sources: SourcesPart, picture: PicturePart, properties: PropertiesPart, platforms: PlatformsPart, stream: StreamPart, timeline: TimelinePart, sounds: SoundsPart, stats: StatsPart };

export default function RecordView({ ed }: { ed: Editor }) {
  const rec = useRecord(ed);
  const air = useOnAir(ed, rec);
  useOutside(ed, rec, air);
  useDeskFeed(air.scene, shapeOf(ed, air));
  usePlugins();
  const { live, shown } = air;
  const isLive = air.mode === 'live';
  const busy = rec.busy || air.onAir;
  usePhonesIn(ed, rec, busy);
  usePhoneAir(ed.live, phonesOn(ed.project, ed.studio.sources), busy);
  // The keys that work in every program: marks and scenes always, and record and pause mean the stream while that is what is open.
  const endAsked = useRef(0);
  rec.keys.current = (what: RecordKey) => {
    const { scenes } = rec;
    const still = rec.counting > 0 || ed.studio.saving;
    if (what === 'mark') rec.mark();
    else if (what === 'next') {
      if (still) return true;
      if (isLive && scenes.studioMode && scenes.next) scenes.switchNow();
      else { const i = scenes.list.findIndex((x) => x.id === scenes.on); const n = scenes.list[(i + 1) % scenes.list.length]; if (n && n.id !== scenes.on) scenes.choose(n.id); }
    } else if (what.startsWith('scene')) {
      const n = scenes.list[Number(what.slice(5)) - 1];
      if (n && !still) (isLive ? scenes.pick : scenes.choose)(n.id);
    } else if (!isLive) return false;
    else if (what === 'pause') live.setMuted(!live.muted);
    else if (live.phase === 'live') {
      // Ending is for everybody, so one press by mistake is not enough.
      if (Date.now() - endAsked.current < 3000) void air.end();
      else { endAsked.current = Date.now(); ed.say(`Press ${RECORD_KEY} again to end the stream`); }
    } else if (live.phase === 'off' && air.ready) void air.start(live.settings.keep === 'ask' ? live.settings.last : live.settings.keep === 'always');
    return true;
  };
  const dock = useDock(ed.say, isLive ? 'live' : 'record', SETUPS);
  const bundle = <BundlePicker record={rec.settings} live={live.settings} onPick={air.pick} onAuto={() => void air.auto()} />;
  return (
    <Here.Provider value={{ ed, rec, air, view: viewOf(ed, air), show: dock.show }}>
    <div className="recview">
      <header className="topbar">
        <div className="topbar__side">
          <span className="topbar__logo"><AppLogo size={22} /></span>
          <IconButton icon="home" label="Home: all projects" size={15} disabled={busy} onClick={() => void rec.leave()} />
          <div className="topbar__name"><ProjectName ed={ed} /></div>
        </div>
        {canGoLive() && !busy && <div className="recview__mode"><Segmented label="What to do" options={['record', 'live']} value={air.mode} render={(v) => (v === 'record' ? 'Record' : 'Go live')} onChange={(v) => { ed.engine.pause(); rec.setCutting(null); rec.setPlaying(false); air.setMode(v); }} /></div>}
        <div className="topbar__side topbar__side--end">
          {rec.has && !busy && <Button variant={rec.playing ? 'primary' : 'soft'} icon="scissors" title="Opens the same project in the editor, with every source on its own layer" onClick={rec.edit}>Edit this recording</Button>}
          <LayoutMenu dock={dock} panels={[...(isLive ? LIVE_PANELS : PANELS), ...offered('panels').map((p): [string, string] => [PLUGIN + p.id, p.name])]} />
          <PluginsButton disabled={busy} />
          <IconButton icon="settings" label="Settings" size={15} disabled={busy} onClick={() => ed.setAdjusting(true)} />
          <WindowButtons />
        </div>
      </header>
      <div className="recview__body"><DockArea dock={dock} components={PARTS} gap={ed.settings.gap} /></div>
      <MiniControls ed={ed} rec={rec} air={air} />
      {ed.adjusting && <SettingsPage ed={ed} more={[
        { page: 'Recording', body: <RecordSettings ed={ed} rec={rec} bundle={bundle} /> },
        ...(canGoLive() ? [{ page: 'Live' as const, body: <LiveSettings live={live} onCopy={air.copy} onGive={air.give} bundle={bundle} scenes={rec.scenes.list.map(({ id, name }) => ({ id, name }))}
          keys={<p className="hint">{RECORD_KEY} goes live, and ends it when pressed twice. {PAUSE_KEY} mutes. {MARK_KEY} marks a moment for the editor. {NEXT_KEY} shows the next scene, {SCENE_KEYS} one of the first nine.</p>} /> }] : []),
      ]} />}
    </div>
    </Here.Provider>
  );
}
