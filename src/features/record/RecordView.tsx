// The record view: sources at the left, the picture, one bar to record, and the timeline on which everything grows. Opened from the home page or the editor.
import { AppLogo } from '../../components/Icon';
import { ProjectName, WindowButtons } from '../../editor/DesktopEditor';
import { Preview } from '../../editor/Preview';
import { SettingsPage } from '../../editor/SettingsPage';
import { Timeline } from '../../editor/Timeline';
import { Button, IconButton, Segmented } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { canGoLive, LiveBar, LivePanel } from '../live';
import { MiniControls } from './MiniControls';
import { useOnAir } from './onAir';
import { RecordBar } from './RecordBar';
import { SourcesPanel } from './SourcesPanel';
import { Stage } from './Stage';
import { useRecord } from './useRecord';

const nothing = () => {};

export default function RecordView({ ed }: { ed: Editor }) {
  const rec = useRecord(ed);
  const air = useOnAir(ed, rec);
  const { live, shown } = air;
  const isLive = air.mode === 'live';
  const busy = rec.busy || air.onAir;
  // The keys that work in every program mean the stream while that is what is open.
  rec.keys.current = !isLive ? null : (what) => { if (what === 'pause') live.setMuted(!live.muted); else if (live.phase === 'live') void air.end(); else if (live.phase === 'off' && air.ready) void air.start(live.settings.keep === 'ask' ? live.settings.last : live.settings.keep === 'always'); };
  return (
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
          <IconButton icon="settings" label="Settings" size={15} disabled={busy} onClick={() => ed.setAdjusting(true)} />
          <WindowButtons />
        </div>
      </header>
      <div className={`recview__body ${isLive ? 'is-live' : ''}`}>
        <SourcesPanel ed={ed} rec={shown} live={isLive} />
        <section className="recview__main" aria-label="Picture">
          <div className="recview__stage">{rec.playing && rec.has && !isLive ? <Preview ed={ed} onOpen={nothing} onEditText={nothing} /> : <Stage ed={ed} rec={shown} live={isLive ? { shape: live.settings.shape, since: live.phase === 'live' ? live.since : 0 } : undefined} />}</div>
          {isLive ? <LiveBar live={live} ready={air.ready} onStart={(keep) => void air.start(keep)} onEnd={() => void air.end()} /> : <RecordBar ed={ed} rec={rec} />}
        </section>
        {isLive ? <LivePanel live={live} onCopy={air.copy} onGive={air.give} /> : <section className="recview__time tlcard" aria-label="Recorded"><Timeline ed={ed} variant="desktop" /></section>}
      </div>
      <MiniControls ed={ed} rec={rec} air={air} />
      {ed.adjusting && <SettingsPage ed={ed} />}
    </div>
  );
}
