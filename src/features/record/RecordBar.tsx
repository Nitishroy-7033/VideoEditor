// Record, pause and stop, with the quality. While it records, only what is needed then is here.
import { Icon } from '../../components/Icon';
import { PauseButton, Since, TimeLeft } from '../../editor/LiveStudio';
import { PlayButton } from '../../editor/DesktopEditor';
import { Button, IconButton, NumField, Pop, Row, Segmented } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { settingsPageNext } from '../../editor/SettingsPage';
import { MARK_KEY, RECORD_KEY } from './keys';
import { FRAMES, LEAST, MOST, QUALITIES } from './quality';
import type { Record_ } from './useRecord';

export function RecordBar({ ed, rec }: { ed: Editor; rec: Record_ }) {
  const { studio } = ed;
  const { running, saving, starting, room, lost, sources } = studio;
  const ready = rec.tracks.some((t) => !t.source!.off && !t.locked && sources.find((s) => s.id === t.source!.device)?.state === 'on');
  if (running || saving) {
    return (
      <div className="recbar" role="group" aria-label="Recording">
        <span className={`recbar__time ${rec.paused ? 'is-paused' : ''}`}><i />{running && <Since clock={running.clock} />}{rec.paused && <span className="caption">Paused</span>}</span>
        <PauseButton ed={ed} />
        <IconButton icon="bookmark" label={`Mark this moment for the editor (${MARK_KEY})`} onClick={rec.mark} />
        <Button variant="danger" icon="stop" disabled={saving} onClick={() => void rec.stop()}>{saving ? 'Adding the recording…' : 'Stop'}</Button>
        <span className="grow" />
        {lost > 0 && <span className="studio__warn" title="Close other programs, choose 30 frames, or record fewer sources">Too slow: {lost} pictures left out</span>}
        {room && <TimeLeft room={room} />}
      </div>
    );
  }
  return (
    <div className="recbar" role="group" aria-label="Recording">
      {rec.counting > 0 ? <Button onClick={() => void rec.start()}>Cancel</Button>
        : <Button variant={rec.has && rec.playing ? 'soft' : 'primary'} icon="live" title={window.desktop ? `Works in every program: ${RECORD_KEY}` : undefined} disabled={starting || !ready} onClick={() => void rec.start()}>{starting ? 'Starting…' : rec.has ? 'Record more' : 'Record'}</Button>}
      {rec.has && (
        <>
          <Segmented label="Show" options={['live', 'done']} value={rec.playing ? 'done' : 'live'} render={(v) => (v === 'live' ? 'Live' : 'Recorded')} onChange={(v) => { ed.engine.pause(); rec.setPlaying(v === 'done'); }} />
          {rec.playing && <PlayButton ed={ed} variant="soft" />}
        </>
      )}
      <span className="grow" />
      <QualityChoice ed={ed} rec={rec} />
    </div>
  );
}

function QualityChoice({ ed, rec }: { ed: Editor; rec: Record_ }) {
  const { settings, setSettings, advised, looking } = rec;
  const [, name, about] = QUALITIES.find(([id]) => id === settings.quality)!;
  return (
    <>
      <Pop label="Quality" button={<><Icon name="sliders" size={14} />{name}, {settings.fps} fps</>} keepOpen>
        <div className="recbar__set">
          <Button icon={advised ? 'check' : 'wand'} disabled={advised || looking} title="Looks at this computer and uses the settings that fit it" onClick={() => void rec.useAdvice()}>{looking ? 'Looking at your computer…' : advised ? 'Recommended settings are in use' : 'Use recommended settings'}</Button>
          <Segmented label="Quality" options={QUALITIES.map(([id]) => id)} value={settings.quality} render={(v) => QUALITIES.find(([id]) => id === v)![1]} onChange={(quality) => setSettings({ quality })} />
          <p className="hint">{about}.</p>
          {settings.quality === 'custom' && <Row label="Amount"><NumField label="Megabits a second" unit="Mbit/s" min={LEAST} max={MOST} value={settings.mbit} onChange={(mbit) => setSettings({ mbit })} /></Row>}
          <Row label="Frames"><Segmented label="Most frames a second" options={FRAMES.map(String)} value={String(settings.fps)} onChange={(v) => setSettings({ fps: FRAMES.find((x) => String(x) === v) })} /></Row>
        </div>
      </Pop>
      <Button icon="settings" disabled={rec.busy} onClick={() => { settingsPageNext('Recording'); ed.setAdjusting(true); }}>Recording settings</Button>
    </>
  );
}
