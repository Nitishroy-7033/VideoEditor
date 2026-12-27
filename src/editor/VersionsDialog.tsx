// The older states of one project, kept by themselves while it is changed. One of them can be brought back.
import { useEffect, useRef, useState } from 'react';
import type { Version } from '../model/db';
import { totalLength } from '../model/project';
import { Button, IconButton } from './ui';
import { tc, type Editor } from './useEditor';

const when = (t: number) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function VersionsDialog({ ed, id, name, onClose }: { ed: Editor; id: string; name: string; onClose(): void }) {
  const [list, setList] = useState<Version[] | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => { void ed.listVersions(id).then(setList); }, [ed, id]);

  return (
    <dialog ref={box} className="dialog" aria-label={`Older versions of ${name}`} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Older versions</h2>
          <IconButton icon="x" label="Close" size={16} onClick={onClose} />
        </header>
        <p className="dialog__facts">A version of "{name}" is kept every few minutes while you work. Bringing one back keeps the state of now in this list too.</p>
        {list === null ? <p className="hint">Loading…</p> : list.length ? (
          <div className="versions">
            {list.map((v) => {
              const clips = v.saved.project.items.length;
              return (
                <div key={v.id} className="versions__row">
                  <span className="prow__text"><b>{when(v.at)}</b><small>{clips} clip{clips === 1 ? '' : 's'} · {tc(totalLength(v.saved.project), false)}</small></span>
                  <Button icon="history" onClick={() => { onClose(); void ed.restoreVersion(v.id); }}>Bring back</Button>
                </div>
              );
            })}
          </div>
        ) : <p className="hint">No older versions yet. They are kept while you change the project.</p>}
      </div>
    </dialog>
  );
}
