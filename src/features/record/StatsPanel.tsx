// Numbers that tell whether the stream and the recording go well: frames, left-out frames, megabits and the space on the disk.
import { useEffect, useState } from 'react';
import type { Editor } from '../../editor/useEditor';
import type { Live_ } from '../live';

const GB = 1024 ** 3;
const HEALTH = { good: 'Good', internet: 'The internet is slow', computer: 'The computer is busy' } as const;
const EVERY = 5000; // ms between two looks at the disk

export function StatsPanel({ ed, live }: { ed: Editor; live: Live_ }) {
  const [free, setFree] = useState<number | null>(null);
  useEffect(() => {
    const look = () => void window.desktop?.recFree?.().then(setFree).catch(() => setFree(null));
    look();
    const timer = setInterval(look, EVERY);
    return () => clearInterval(timer);
  }, []);
  const s = live.stats;
  const all = s ? s.sent + s.left : 0;
  const rows: [string, string, ('ok' | 'warn' | 'bad')?][] = [
    ['Stream', live.phase === 'live' ? 'Live' : live.phase === 'off' ? 'Not live' : live.phase === 'ending' ? 'Ending' : 'Starting'],
    ...(s ? [
      ['Frames a second', `${s.fps} of ${s.want}`, s.fps < s.want * 0.8 ? 'warn' : 'ok'],
      ['Left out frames', `${s.left} (${all ? ((s.left / all) * 100).toFixed(1) : '0.0'} %)`, s.left / Math.max(1, all) > 0.02 ? 'bad' : 'ok'],
      ['Sent', `${s.mbit.toFixed(1)} of ${s.target.toFixed(1)} Mbit/s`, s.mbit < s.target * 0.95 ? 'warn' : 'ok'],
      ['Connection', HEALTH[live.health], live.health === 'good' ? 'ok' : 'warn'],
    ] as [string, string, ('ok' | 'warn' | 'bad')][] : []),
    ['Recording', ed.studio.running ? 'On' : 'Off'],
    ...(free !== null ? [['Free on the disk', `${(free / GB).toFixed(1)} GB`, free < 10 * GB ? 'warn' : undefined] as [string, string, ('warn' | undefined)]] : []),
  ];
  return (
    <section className="stats" aria-label="Stats">
      <dl className="stats__list">
        {rows.map(([name, value, tone]) => <div key={name} className="stats__row"><dt>{name}</dt><dd className={tone ? `is-${tone}` : ''}>{value}</dd></div>)}
      </dl>
      {!s && <p className="hint">The numbers of the stream show while you are live.</p>}
      {s && live.health === 'internet' && <p className="hint">Lowered because the internet is slow. It goes up again by itself.</p>}
      {s && live.settings.delay > 0 && <p className="hint">Viewers see it {live.settings.delay} s later.</p>}
    </section>
  );
}
