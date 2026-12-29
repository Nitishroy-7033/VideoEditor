// The record view: sources at the left, the picture, one bar to record, and the timeline on which everything grows. Opened from the home page or the editor.
import { createContext, useContext } from 'react';
import type { DockviewApi } from 'dockview-react';
import { add, DockArea, LayoutMenu, useDock, type DockSetup } from '../../editor/Dock';
import { AppLogo } from '../../components/Icon';
import { ProjectName, WindowButtons } from '../../editor/DesktopEditor';
import { Preview } from '../../editor/Preview';
import { SettingsPage, settingsPageNext } from '../../editor/SettingsPage';
import { Timeline } from '../../editor/Timeline';
import { Button, IconButton, Segmented } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { canGoLive, LiveBar, LivePanel, LiveSettings } from '../live';
import { MiniControls } from './MiniControls';
import { useOnAir } from './onAir';
import { RecordBar } from './RecordBar';
import { RecordSettings } from './RecordSettings';
import { ScenesPanel } from './ScenesPanel';
import { SourcesPanel } from './SourcesPanel';
import { Stage } from './Stage';
import { useRecord } from './useRecord';

const nothing = () => {};

/** Every part of the screen is a panel, as in the editor: to resize, move, stack, float, close and open again with Layout. */
const PANELS: [string, string][] = [['scenes', 'Scenes'], ['sources', 'Sources'], ['picture', 'Picture'], ['timeline', 'Timeline']];
const LIVE_PANELS: [string, string][] = [...PANELS, ['platforms', 'Where to']];
const build = (live: boolean) => (api: DockviewApi) => {
  add(api, 'picture');
  add(api, 'timeline', { referencePanel: 'picture', direction: 'below' }, { initialHeight: api.height * 0.3 });
  add(api, 'sources', { referencePanel: 'picture', direction: 'left' }, { initialWidth: 280 });
  if (live) add(api, 'platforms', { referencePanel: 'picture', direction: 'right' }, { initialWidth: 320 });
  add(api, 'scenes', { referencePanel: 'sources', direction: 'above' }, { initialHeight: api.height * 0.3 });
  api.getPanel('sources')?.group.api.setSize({ width: 280 });
  if (live) api.getPanel('platforms')?.group.api.setSize({ width: 320 });
};
const SETUPS: Record<string, DockSetup> = {
  record: { key: 'video-editor:layout:record:2', panels: PANELS, build: build(false) },
  live: { key: 'video-editor:layout:live:2', panels: LIVE_PANELS, build: build(true) },
};

interface Shared { ed: Editor; rec: ReturnType<typeof useRecord>; air: ReturnType<typeof useOnAir> }
const Here = createContext<Shared | null>(null);
const useHere = () => useContext(Here)!;

function SourcesPart() {
  const { ed, air } = useHere();
  return <SourcesPanel ed={ed} rec={air.shown} live={air.mode === 'live'} />;
}
function PicturePart() {
  const { ed, rec, air } = useHere();
  const { live, shown } = air;
  const isLive = air.mode === 'live';
  return (
    <section className="recview__main" aria-label="Picture">
      <div className="recview__stage">{rec.playing && rec.has && !isLive ? <Preview ed={ed} onOpen={nothing} onEditText={nothing} /> : <Stage ed={ed} rec={shown} live={isLive ? { shape: live.settings.shape, since: live.phase === 'live' ? live.since : 0 } : undefined} />}</div>
      {isLive ? <LiveBar live={live} ready={air.ready} onStart={(keep) => void air.start(keep)} onEnd={() => void air.end()} /> : <RecordBar ed={ed} rec={rec} />}
    </section>
  );
}
function PlatformsPart() {
  const { ed, air } = useHere();
  return <LivePanel live={air.live} onMore={() => { settingsPageNext('Live'); ed.setAdjusting(true); }} />;
}
function TimelinePart() {
  const { ed } = useHere();
  return <section className="recview__time tlcard" aria-label="Recorded"><Timeline ed={ed} variant="desktop" /></section>;
}
function ScenesPart() {
  const { ed, rec } = useHere();
  return <ScenesPanel scenes={rec.scenes} busy={rec.counting > 0 || ed.studio.saving} />;
}
const PARTS = { scenes: ScenesPart, sources: SourcesPart, picture: PicturePart, platforms: PlatformsPart, timeline: TimelinePart };

export default function RecordView({ ed }: { ed: Editor }) {
  const rec = useRecord(ed);
  const air = useOnAir(ed, rec);
  const { live, shown } = air;
  const isLive = air.mode === 'live';
  const busy = rec.busy || air.onAir;
  // The keys that work in every program mean the stream while that is what is open.
  rec.keys.current = !isLive ? null : (what) => { if (what === 'pause') live.setMuted(!live.muted); else if (live.phase === 'live') void air.end(); else if (live.phase === 'off' && air.ready) void air.start(live.settings.keep === 'ask' ? live.settings.last : live.settings.keep === 'always'); };
  const dock = useDock(ed.say, isLive ? 'live' : 'record', SETUPS);
  return (
    <Here.Provider value={{ ed, rec, air }}>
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
          <LayoutMenu dock={dock} panels={isLive ? LIVE_PANELS : PANELS} />
          <IconButton icon="settings" label="Settings" size={15} disabled={busy} onClick={() => ed.setAdjusting(true)} />
          <WindowButtons />
        </div>
      </header>
      <div className="recview__body"><DockArea dock={dock} components={PARTS} gap={ed.settings.gap} /></div>
      <MiniControls ed={ed} rec={rec} air={air} />
      {ed.adjusting && <SettingsPage ed={ed} more={[
        { page: 'Recording', body: <RecordSettings ed={ed} rec={rec} /> },
        ...(canGoLive() ? [{ page: 'Live' as const, body: <LiveSettings live={live} onCopy={air.copy} onGive={air.give} /> }] : []),
      ]} />}
    </div>
    </Here.Provider>
  );
}
