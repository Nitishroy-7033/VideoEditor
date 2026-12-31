// The live studio over the preview: all linked cameras at once, the sound that comes in, and the record button. A click on a camera shows it.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../components/Icon';
import { angleTracks } from '../model/angles';
import type { Track } from '../model/project';
import { filmed } from '../model/speakers';
import { isPaused, passed, type Clock } from '../features/record';
import { FLOOR } from './levels';
import { usePhoneAir, type LivePhone } from './liveTools';
import { SOURCE_ICON, type Source, type SourceKind } from './sources';
import { linkedTracks, phonesOn } from './studioTools';
import { Button, IconButton, LevelMeter, Menu, MenuItem, Pop } from './ui';
import { tc, type Editor } from './useEditor';

const GROUPS: [SourceKind, string][] = [['phone', 'Phones'], ['camera', 'Cameras'], ['mic', 'Microphones'], ['sound', 'Computer'], ['screen', 'Screens and windows']];
const FULL = 5e9; // bytes. A phone with less free space is told

export function LiveStudio({ ed }: { ed: Editor }) {
  const { studio, project } = ed;
  const { running, saving, starting, sources, room } = studio;
  const tracks = linkedTracks(project);
  usePhoneAir(ed.live, phonesOn(project, sources), !!running || starting);
  const angles = angleTracks(project);
  const pictures = tracks.filter((t) => t.source!.picture);
  const sounds = tracks.filter((t) => !t.source!.picture);
  const find = (t: Track) => sources.find((s) => s.id === t.source!.device);
  const ready = tracks.filter((t) => !t.locked && find(t)?.state === 'on').length;
  const loose = sources.filter((s) => s.kind === 'phone' && s.state === 'on' && !tracks.some((t) => t.source!.device === s.id));
  const cols = Math.ceil(Math.sqrt(pictures.length));
  return (
    <section className="studio" aria-label="Live studio" onPointerDown={(e) => e.stopPropagation()}>
      <div className="studio__head">
        {running ? <Button variant="danger" icon="stop" disabled={saving} onClick={() => void studio.stop()}>{saving ? 'Adding the recording…' : <>Stop <Since clock={running.clock} /></>}</Button>
          : <Button variant="primary" icon="live" disabled={saving || starting || !(ready + loose.length)} onClick={() => void studio.start(true)}>{saving ? 'Adding the recording…' : starting ? 'Starting…' : 'Record'}</Button>}
        {running && <PauseButton ed={ed} />}
        {running && room && <TimeLeft room={room} />}
        <span className="grow" />
        {!running && filmed(project).length > 1 && <Button icon="split" title="Shows the camera of the person who speaks, in the whole recording" disabled={saving || starting || !!ed.working} onClick={() => studio.setAsking(true)}>Cut by who speaks</Button>}
        <Pop label="Add a camera or microphone" className="chipbtn" button={<><Icon name="plus" size={14} />Add</>}>
          <SourceList ed={ed} fits={(s) => !tracks.some((t) => t.source!.device === s.id)} onPick={studio.addSource} disabled={!!running} />
        </Pop>
        <IconButton icon="x" label="Close the live studio" size={15} disabled={!!running || saving} onClick={() => studio.setOpen(false)} />
      </div>
      {!tracks.length && <p className="studio__none">Add a camera, a microphone or your screen. A phone shows up here when CreatorCam is live in OneClick.</p>}
      {!!pictures.length && (
        <div className="studio__grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {pictures.map((t) => {
            const n = angles.findIndex((a) => a.id === t.id) + 1;
            return <Tile key={t.id} ed={ed} track={t} source={find(t)} n={n} seen={studio.onAir === t.id} recording={studio.parts.some((p) => p.track === t.id && p.long === undefined)} />;
          })}
        </div>
      )}
      {!!sounds.length && (
        <div className="studio__sounds">
          {sounds.map((t) => <Caption key={t.id} ed={ed} track={t} source={find(t)} />)}
        </div>
      )}
    </section>
  );
}

function Tile({ ed, track, source, n, seen, recording }: { ed: Editor; track: Track; source?: Source; n: number; seen: boolean; recording: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = source?.stream;
  useEffect(() => { const el = video.current; if (!el || !stream) return; el.srcObject = stream; void el.play().catch(() => {}); return () => { el.srcObject = null; }; }, [stream]);
  return (
    <figure className={`studio__tile ${seen ? 'is-seen' : ''}`}>
      <button type="button" className="studio__show" disabled={!n} aria-pressed={seen} aria-label={`Show ${track.source!.name}`} title={n ? `Show this camera (${n})` : undefined} onClick={() => ed.studio.showAngle(n)}>
        {/* Without sound: it would be heard twice, or come back into the microphones. */}
        {stream ? <video ref={video} muted playsInline aria-label={`Live picture of ${track.source!.name}`} /> : <Icon name={SOURCE_ICON[source?.kind ?? 'camera']} size={32} />}
        {!!n && <kbd className="studio__num">{n}</kbd>}
        {recording && <span className="clip__live studio__rec"><i />Recording</span>}
        {source?.phone && <Facts phone={source.phone} />}
      </button>
      <Caption ed={ed} track={track} source={source} />
    </figure>
  );
}

/** What the person at the computer has to know about a phone before it stops by itself. */
function Facts({ phone }: { phone: LivePhone }) {
  const { battery, charging, free, hot } = phone.power ?? {};
  return (
    <span className="studio__facts">
      {phone.records === false && <span className="studio__fact" title="This phone does not record itself, so what arrives here is all there is">Live quality</span>}
      {hot && <span className="studio__warn">Hot</span>}
      {free !== undefined && free < FULL && <span className="studio__warn" title="Free space on the phone">{(free / 1e9).toFixed(1)} GB left</span>}
      {battery !== undefined && <span className={battery < 20 && !charging ? 'studio__warn' : 'studio__fact'} title={charging ? 'Battery of the phone, charging' : 'Battery of the phone'}>{Math.round(battery)}%</span>}
    </span>
  );
}

const STATE: Record<Source['state'], string> = { off: 'Not open', opening: 'Connecting', on: '', failed: 'Cannot be used' };
function Caption({ ed, track, source }: { ed: Editor; track: Track; source?: Source }) {
  const { studio, live } = ed;
  const { phone } = source ?? {};
  const state = source ? STATE[source.state] : 'Not connected';
  return (
    <div className="studio__caption">
      <Icon name={SOURCE_ICON[source?.kind ?? (track.source!.picture ? 'camera' : 'mic')]} size={13} />
      <span className="livecam__name" title={`${track.source!.name} on ${track.name}`}>{track.source!.name}</span>
      {state && <span className="caption">{state}</span>}
      {source?.stream && track.source!.sound && <Level stream={source.stream} />}
      {phone && !track.source!.picture && <Facts phone={phone} />}
      {source?.state === 'failed' && <IconButton icon="rotate" label={`Try ${source.name} again`} size={13} onClick={() => studio.tryAgain(source.id)} />}
      {phone && <IconButton icon="flipX" label="Use the other camera of the phone" size={13} disabled={!phone.on} onClick={() => live.turnLive(phone)} />}
      <IconButton icon="unlink" label={`Unlink ${track.source!.name}`} size={13} disabled={!!studio.running} onClick={() => studio.linkSource(track.id, null)} />
    </div>
  );
}

let ears: AudioContext | null = null;
/** How loud a source is now. */
export function Level({ stream, upright, scale, gain = 1, peak }: {
  stream: MediaStream; upright?: boolean; scale?: boolean;
  /** The volume that is set for it, so the bar shows what others hear. */
  gain?: number;
  /** Gets the loudest moment of the last seconds as a number in dB. */
  peak?: RefObject<HTMLElement | null>;
}) {
  const loudest = useRef((): number => 0);
  useEffect(() => {
    if (!stream.getAudioTracks().length) return;
    ears ??= new AudioContext();
    void ears.resume();
    const node = ears.createMediaStreamSource(stream);
    const meter = ears.createAnalyser();
    meter.fftSize = 2048; // about 43 ms, longer than one picture of the screen, so no short sound is missed
    node.connect(meter);
    const samples = new Float32Array(meter.fftSize);
    loudest.current = () => {
      meter.getFloatTimeDomainData(samples);
      let top = 0;
      for (const v of samples) top = Math.max(top, Math.abs(v));
      return top;
    };
    return () => { loudest.current = () => 0; node.disconnect(); };
  }, [stream]);
  const tell = (db: number) => {
    if (!peak?.current) return;
    const text = db <= FLOOR ? '−∞ dB' : `${db.toFixed(0).replace('-', '−')} dB`;
    if (peak.current.textContent !== text) peak.current.textContent = text;
    peak.current.classList.toggle('is-loud', db >= -0.1);
  };
  return <LevelMeter read={() => loudest.current() * gain} upright={upright} scale={scale} onHold={tell} />;
}

/** All devices, by kind. */
export function SourceList({ ed, fits, onPick, chosen, disabled }: { ed: Editor; fits(s: Source): boolean; onPick(s: Source): void; chosen?: string; disabled?: boolean }) {
  const { sources, lookAgain } = ed.studio;
  useEffect(() => { void lookAgain(); }, [lookAgain]);
  const list = sources.filter(fits);
  return (
    <>
      {GROUPS.map(([kind, title]) => {
        const own = list.filter((s) => s.kind === kind);
        return !!own.length && [
          <span key={kind} className="pop__title">{title}</span>,
          ...own.map((s) => <MenuItem key={s.id} icon={SOURCE_ICON[kind]} active={s.id === chosen} disabled={disabled} onClick={() => onPick(s)}><span className="studio__pick" title={s.name}>{s.name}</span></MenuItem>),
        ];
      })}
      {!list.length && <p className="hint pop__none">No other device found</p>}
    </>
  );
}

/** Chooses what a layer records. */
export function SourceMenu({ ed, track, at, page, onClose }: { ed: Editor; track: Track; at: DOMRect; page: Document; onClose(): void }) {
  const { studio } = ed;
  const { source } = track;
  const video = track.kind === 'video';
  return (
    <Menu label={`Record ${track.name} from`} at={at} page={page} onClose={onClose}>
      {source && (
        <>
          {video && ed.studio.sources.find((s) => s.id === source.device)?.sound && (
            <MenuItem icon={source.sound ? 'volume' : 'mute'} onClick={() => ed.change((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === track.id ? { ...t, source: { ...source, sound: !source.sound } } : t)) }))}>{source.sound ? 'Picture and sound' : 'Only the picture'}</MenuItem>
          )}
          <MenuItem icon="unlink" onClick={() => studio.linkSource(track.id, null)}>Unlink {source.name}</MenuItem>
          <hr />
        </>
      )}
      <SourceList ed={ed} fits={(s) => (video ? s.picture : s.sound)} chosen={source?.device} onPick={(s) => { studio.linkSource(track.id, s); studio.setOpen(true); }} />
    </Menu>
  );
}

/** Stops all sources together for a moment, and lets them go on together. */
export function PauseButton({ ed }: { ed: Editor }) {
  const { running, saving, pause, resume } = ed.studio;
  const paused = !!running && isPaused(running.clock);
  return <Button icon={paused ? 'play' : 'pause'} disabled={!running || saving} onClick={paused ? resume : pause}>{paused ? 'Resume' : 'Pause'}</Button>;
}

export function TimeLeft({ room }: { room: { seconds: number; asked: number } }) {
  const left = Math.max(0, room.seconds);
  const hours = Math.floor(left / 3600);
  return <span className={left < 600 ? 'studio__warn' : 'studio__fact'} title="Space on the disk of this computer">{hours ? `${hours} h ` : ''}{Math.floor(left / 60) % 60} min left on the disk</span>;
}

export function Since({ clock }: { clock: Clock }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t); }, []);
  return <>{tc(passed(clock, performance.now()), false)}</>;
}
