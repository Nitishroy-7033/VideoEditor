// The bar under the picture: go live, how it goes, and the end.
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Button, IconButton, MenuItem, Pop } from '../../editor/ui';
import { clockOf } from '../../editor/ui';
import type { Health, Live_ } from './useLive';

const HEALTH: Record<Health, [text: string, more: string]> = {
  good: ['Good', 'The internet and the computer keep up'],
  internet: ['Slow internet, quality lowered', 'It goes up again by itself when the internet is faster'],
  computer: ['The computer is too busy', 'Close other programs, or choose Easy the next time'],
};

export function LiveTime({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  return <>{clockOf(Math.max(0, (performance.now() - since) / 1000)).replace(/[.,]\d+$/, '')}</>;
}

/** The pause of a stream: one scene is linked with the button, and the next click goes back to the scene before. */
export interface Break {
  on: boolean; /** The linked scene. */ scene?: string; scenes: { id: string; name: string }[];
  link(id: string): void; start(id?: string): void; end(): void;
}

/** The camera of the scene that is shown. */
export interface CameraOf { there: boolean; on: boolean; set(on: boolean): void }

/** `ahead`: not live yet, so a scene can only be linked. */
function PauseButton({ pause, disabled, ahead }: { pause: Break; disabled?: boolean; ahead?: boolean }) {
  if (pause.on) return <Button variant="primary" icon="play" disabled={disabled} title="Shows the scene from before the pause again" onClick={pause.end}>Resume</Button>;
  const linked = pause.scenes.find((s) => s.id === pause.scene);
  if (disabled) return <Button icon="pause" disabled>Pause</Button>;
  if (ahead) {
    return (
      <Pop label="Scene for the pause" className="btn btn--soft" button={<><Icon name="pause" size={16} />Pause</>}>
        <span className="pop__title">Which scene does Pause show?</span>
        {pause.scenes.map((s) => <MenuItem key={s.id} icon="layout" active={s.id === linked?.id} onClick={() => pause.link(s.id)}>{s.name}</MenuItem>)}
        <p className="hint livebar__ask">Pause works while you are live. It shows this scene, and Resume goes back.</p>
      </Pop>
    );
  }
  if (!linked) {
    return (
      <Pop label="Pause" className="btn btn--soft" button={<><Icon name="pause" size={16} />Pause</>}>
        <span className="pop__title">Which scene does Pause show?</span>
        {pause.scenes.map((s) => <MenuItem key={s.id} icon="layout" onClick={() => pause.start(s.id)}>{s.name}</MenuItem>)}
        <p className="hint livebar__ask">The pause begins at once, and the button keeps this scene.{pause.scenes.length < 2 && ' To show something else in a pause, add a scene in Scenes first.'}</p>
      </Pop>
    );
  }
  return (
    <span className="livebar__break">
      <Button icon="pause" title={`Shows the scene ${linked.name} until you click Resume`} onClick={() => pause.start()}>Pause</Button>
      <Pop label="Scene for the pause" button={<span className="livebar__scene">{linked.name}</span>}>
        <span className="pop__title">Scene for the pause</span>
        {pause.scenes.map((s) => <MenuItem key={s.id} icon="layout" active={s.id === linked.id} onClick={() => pause.link(s.id)}>{s.name}</MenuItem>)}
      </Pop>
    </span>
  );
}

const countText = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Every point that should be fine before going live, as in a check list. */
export function liveChecks(live: Live_, ready: boolean, mic: boolean): { ok: boolean; text: string }[] {
  const { chosen, tip, muted, checked } = live;
  return [
    { ok: ready, text: ready ? 'Something is shown' : 'Nothing is shown yet: add your screen or a camera' },
    { ok: mic && !muted, text: muted ? 'All sound is muted' : !mic ? 'No microphone is added' : 'The microphone is on' },
    { ok: chosen.length > 0 && chosen.every((p) => p.ready), text: !chosen.length ? 'No platform is chosen' : chosen.every((p) => p.ready) ? `Stream keys for ${chosen.length} platform${chosen.length > 1 ? 's' : ''}` : 'A stream key is missing' },
    { ok: !!checked && tip.enough, text: !checked ? 'The internet is not checked yet' : tip.enough ? 'The internet is fast enough' : 'Your internet may be too slow' },
  ];
}

/** `ready`: there is something to show or to hear. */
/** `onStart(keep)`: with a recording of the stream, or only the stream. */
export function LiveBar({ live, ready, mic = true, onStart, onEnd, meter, onStatus, onMark, markKey, left = 0, onStartNow, onCheck, pause, camera, scenes }: {
  live: Live_; ready: boolean; /** A microphone is in the scene. */ mic?: boolean; onStart(keep: boolean): void; onEnd(): void; /** How loud the microphone is, beside Mute. */ meter?: ReactNode; /** Opens the list of platforms. */ onStatus?(): void;
  /** A marker at this moment, for the editor. */ onMark?(): void; markKey?: string; /** Seconds of "Starting soon" that are left. */ left?: number; onStartNow?(): void; /** Checks the internet again. */ onCheck?(): void; pause?: Break; camera?: CameraOf; /** A button for each scene. */ scenes?: ReactNode;
}) {
  const { phase, chosen, tip, muted, lines } = live;
  const sound = <><Button icon={muted ? 'mute' : 'volume'} active={muted} title={muted ? 'Viewers hear nothing now. Click to let them hear everything again' : 'Mutes everything for the viewers: the microphone, the sound of the computer, films and music'} onClick={() => live.setMuted(!muted)}>{muted ? 'Unmute' : 'Mute'}</Button>{!muted && !live.quietMics && meter}</>;
  const cam = camera && <Button icon={camera.on ? 'camera' : 'cameraOff'} active={camera.there && !camera.on} disabled={!camera.there} title={!camera.there ? 'This scene has no camera' : camera.on ? 'Hides the camera in this scene' : 'Shows the camera in this scene again'} onClick={() => camera.set(!camera.on)}>{camera.there && !camera.on ? 'Show camera' : 'Hide camera'}</Button>;
  if (phase === 'live' || phase === 'ending') {
    const on = Object.values(lines).filter((l) => l.state === 'live').length;
    const [text, more] = HEALTH[live.health];
    return (
      <div className="recbar" role="group" aria-label="Live stream">
        <span className="recbar__time"><i />{phase === 'live' && <LiveTime since={live.since} />}<span className="caption">{pause?.on ? 'Paused' : 'Live'}</span></span>
        {sound}{cam}
        {pause && <PauseButton pause={pause} disabled={phase !== 'live' || left > 0} />}
        {onMark && phase === 'live' && <IconButton icon="bookmark" label={markKey ? `Mark this moment for the editor (${markKey})` : 'Mark this moment for the editor'} onClick={onMark} />}
        {left > 0 && <><span className="studio__fact livebar__count" role="timer">Starting in {countText(left)}</span><Button onClick={onStartNow}>Start now</Button></>}
        {phase === 'ending' ? <Button variant="danger" disabled>Ending…</Button>
          : <Pop label="End the stream" className="btn btn--danger" arrow={false} button="End stream"><span className="pop__title">It ends for everybody</span><MenuItem icon="stop" onClick={onEnd}>End it now</MenuItem></Pop>}
        {scenes ?? <span className="grow" />}
        {phase === 'live' && live.settings.delay > 0 && <span className="caption" title="The delay is in the settings, under Live">Viewers see it {live.settings.delay} s later</span>}
        {phase === 'live' && <button type="button" className={`link ${live.health === 'good' && on === Object.keys(lines).length ? 'studio__fact' : 'studio__warn'}`} role="status" title={`${more} Click to see each platform.`} onClick={onStatus}>{on < Object.keys(lines).length ? `Live on ${on} of ${Object.keys(lines).length}` : text}</button>}
      </div>
    );
  }
  const missing = !ready ? 'Add your screen or a camera first' : !chosen.length ? 'Choose a platform first' : !chosen.every((p) => p.ready) ? 'A stream key is missing' : '';
  return (
    <div className="recbar" role="group" aria-label="Live stream">
      {live.settings.keep !== 'ask' || phase === 'starting' || missing
        ? <Button variant="primary" icon="live" disabled={phase === 'starting' || !!missing} onClick={() => onStart(live.settings.keep === 'always')}>{phase === 'starting' ? 'Connecting…' : 'Go live'}</Button>
        : <Pop label="Go live" className="btn btn--primary" arrow={false} button={<><Icon name="live" size={14} />Go live</>}>
          <span className="pop__title">Keep a recording of this stream?</span>
          <MenuItem icon="check" onClick={() => onStart(true)}>Yes, record it too</MenuItem>
          <MenuItem icon="live" onClick={() => onStart(false)}>No, only go live</MenuItem>
          <hr />
          <p className="hint livebar__ask">Yes records every source on its own layer, to edit later. It is more work for the computer.</p>
        </Pop>}
      {sound}{cam}
      {pause && <PauseButton pause={pause} disabled={phase === 'starting'} ahead />}
      {scenes ?? <span className="grow" />}
      <CheckList checks={liveChecks(live, ready, mic)} checking={live.checking} onCheck={onCheck} />
      <span className={missing || !tip.enough ? 'studio__warn' : 'studio__fact'}>{missing || (tip.enough ? `Ready for ${chosen.length} platform${chosen.length > 1 ? 's' : ''}` : 'Your internet may be too slow')}</span>
    </div>
  );
}

/** The check before going live: each point with a mark, and the way to check the internet. */
function CheckList({ checks, checking, onCheck }: { checks: { ok: boolean; text: string }[]; checking?: boolean; onCheck?(): void }) {
  const bad = checks.filter((c) => !c.ok).length;
  return (
    <Pop label="Check before going live" className="chipbtn" button={<><Icon name={bad ? 'warn' : 'check'} size={14} />{bad ? `${bad} to check` : 'All set'}</>}>
      <span className="pop__title">Before you go live</span>
      {checks.map((c) => <p key={c.text} className={`livebar__check ${c.ok ? '' : 'is-bad'}`}><Icon name={c.ok ? 'check' : 'warn'} size={14} />{c.text}</p>)}
      {onCheck && <><hr /><MenuItem icon="speed" disabled={checking} onClick={onCheck}>{checking ? 'Checking the internet…' : 'Check the internet'}</MenuItem></>}
    </Pop>
  );
}
