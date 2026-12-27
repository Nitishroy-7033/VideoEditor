// The source of three-point editing: a file of the library with a part marked in it. Insert or overwrite puts that part in at the playhead.
import { useEffect, useRef, useState } from 'react';
import { keyOf } from '../model/settings';
import { Button, IconButton, Range } from './ui';
import { tc, type Editor } from './useEditor';

export function SourcePanel({ ed }: { ed: Editor }) {
  const { source } = ed;
  const m = source && ed.library.find((x) => x.id === source.id);
  const player = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  useEffect(() => setTime(0), [source?.id]);
  if (!source || !m) return null;
  const seek = (t: number) => { setTime(t); if (player.current) player.current.currentTime = t; };
  const key = (id: string) => (keyOf(ed.settings.keys, id) ? ` (${keyOf(ed.settings.keys, id)})` : '');
  const length = source.to - source.from;
  return (
    <section className="source" aria-label={`Source: ${m.name}`}>
      <div className="source__head">
        <b className="source__name" title={m.name}>{m.name}</b>
        <IconButton icon="x" label="Close the source" size={14} onClick={() => ed.setSource(null)} />
      </div>
      {m.url ? (
        <video ref={player} className={`source__video ${m.kind === 'audio' ? 'is-sound' : ''}`} src={m.proxyUrl ?? m.url} controls={m.kind === 'audio'} playsInline
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onClick={(e) => (e.currentTarget.paused ? void e.currentTarget.play() : e.currentTarget.pause())} />
      ) : <p className="note note--bad">The file is missing. Find it first.</p>}
      <div className="source__bar">
        <span className="source__mark" style={{ left: `${(source.from / m.duration) * 100}%`, width: `${(length / m.duration) * 100}%` }} />
        <Range label="Time in the source" min={0} max={m.duration} step={0.01} value={time} onChange={seek} />
      </div>
      <div className="source__times">
        <Button icon="rangeIn" title={`Start of the part${key('rangeIn')}`} onClick={() => ed.markSource('from', time)}>Start {tc(source.from, false)}</Button>
        <span className="source__length">{tc(length, false)}</span>
        <Button icon="rangeOut" title="End of the part" onClick={() => ed.markSource('to', time)}>End {tc(source.to, false)}</Button>
      </div>
      <div className="grid2">
        <Button icon="insert" title={`Puts the part in at the playhead, what follows moves to the right${key('insert')}`} onClick={() => ed.placeSource('insert', ed.item?.track)}>Insert</Button>
        <Button icon="overwrite" title={`Puts the part in at the playhead and covers what is there${key('overwrite')}`} onClick={() => ed.placeSource('overwrite', ed.item?.track)}>Overwrite</Button>
      </div>
    </section>
  );
}
