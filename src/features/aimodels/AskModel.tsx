// The question before the first download of a model, and its progress.
import { useEffect, useRef } from 'react';
import { Button, IconButton, Note } from '../../editor/ui';
import { useAsking } from './ask';
import { modelInfo } from './models';

export function AskModel() {
  const ask = useAsking();
  const box = useRef<HTMLDialogElement>(null);
  const open = !!ask;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  if (!ask) return null;
  const m = modelInfo(ask.id);
  const loading = ask.phase === 'load';
  return (
    <dialog ref={box} className="dialog" aria-label={`Download ${m.name}`} onCancel={(e) => { e.preventDefault(); if (!loading) ask.no(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>{m.name}</h2>
          {!loading && <IconButton icon="x" label="Close" size={16} onClick={ask.no} />}
        </header>
        {loading ? (
          <>
            <p className="dialog__facts" role="status">Downloading {m.use}: {Math.round(ask.done * 100)}%</p>
            <progress className="dialog__bar" max={1} value={ask.done} aria-label="Download" />
          </>
        ) : (
          <p className="dialog__facts">This needs a {m.mb} MB download once ({m.use}, {m.license}). It stays on this device and works without internet after that.</p>
        )}
        {ask.error && <Note bad>{ask.error}</Note>}
        {!loading && (
          <div className="dialog__foot">
            <Button onClick={ask.no}>Not now</Button>
            <Button variant="primary" icon="cloud" onClick={ask.yes}>{ask.error ? 'Try again' : `Download ${m.mb} MB`}</Button>
          </div>
        )}
      </div>
    </dialog>
  );
}
