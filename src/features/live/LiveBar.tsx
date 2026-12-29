// The bar under the picture: go live, how it goes, and the end.
import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Button, MenuItem, Pop } from '../../editor/ui';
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

/** `ready`: there is something to show or to hear. */
/** `onStart(keep)`: with a recording of the stream, or only the stream. */
export function LiveBar({ live, ready, onStart, onEnd }: { live: Live_; ready: boolean; onStart(keep: boolean): void; onEnd(): void }) {
  const { phase, chosen, tip, muted, lines } = live;
  if (phase === 'live' || phase === 'ending') {
    const on = Object.values(lines).filter((l) => l.state === 'live').length;
    const [text, more] = HEALTH[live.health];
    return (
      <div className="recbar" role="group" aria-label="Live stream">
        <span className="recbar__time"><i />{phase === 'live' && <LiveTime since={live.since} />}<span className="caption">Live</span></span>
        <Button icon={muted ? 'mute' : 'mic'} onClick={() => live.setMuted(!muted)}>{muted ? 'Unmute' : 'Mute'}</Button>
        {phase === 'ending' ? <Button variant="danger" disabled>Ending…</Button>
          : <Pop label="End the stream" className="btn btn--danger" arrow={false} button="End stream"><span className="pop__title">It ends for everybody</span><MenuItem icon="stop" onClick={onEnd}>End it now</MenuItem></Pop>}
        <span className="grow" />
        {phase === 'live' && <span className={live.health === 'good' && on === Object.keys(lines).length ? 'studio__fact' : 'studio__warn'} role="status" title={more}>{on < Object.keys(lines).length ? `Live on ${on} of ${Object.keys(lines).length}` : text}</span>}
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
      <Button icon={muted ? 'mute' : 'mic'} onClick={() => live.setMuted(!muted)}>{muted ? 'Unmute' : 'Mute'}</Button>
      <span className="grow" />
      <span className={missing || !tip.enough ? 'studio__warn' : 'studio__fact'}>{missing || (tip.enough ? `Ready for ${chosen.length} platform${chosen.length > 1 ? 's' : ''}` : 'Your internet may be too slow')}</span>
    </div>
  );
}
