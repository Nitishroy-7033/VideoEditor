// Every step that undo can reach, with a name. A click goes there, and the steps after it can still be brought back.
import { useEffect, useRef } from 'react';
import { stepsOf } from '../model/steps';
import { IconButton } from './ui';
import type { Editor } from './useEditor';

const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function StepsPanel({ ed }: { ed: Editor }) {
  const { steps, now } = stepsOf(ed.history);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [now, steps.length]);
  return (
    <div className="inspector">
      <header className="panel-head">
        <h2>History</h2>
        <span className="tlbar__group">
          <IconButton icon="undo" label="One step back" size={14} disabled={!ed.canUndo} onClick={ed.undo} />
          <IconButton icon="redo" label="One step on" size={14} disabled={!ed.canRedo} onClick={ed.redo} />
        </span>
      </header>
      <div className="inspector__scroll">
        <ol className="steps" ref={list}>
          {steps.map((s, i) => (
            <li key={i}>
              <button type="button" aria-current={i === now ? 'step' : undefined} className={`steps__row ${i === now ? 'is-active' : ''} ${i > now ? 'is-later' : ''}`} onClick={() => ed.goTo(i)}>
                <span>{s.name}</span><time>{clock(s.at)}</time>
              </button>
            </li>
          ))}
        </ol>
        <p className="hint pad">{steps.length < 2 ? 'Every change you make appears here.' : 'The last 50 steps since the project was opened. A new change removes the grey ones.'}</p>
      </div>
    </div>
  );
}
