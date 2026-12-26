// Asks for size and quality, then shows how far the export is.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExportOptions } from '../engine/exporter';
import { sceneSize } from '../model/project';
import { getPlatform, type SaveFile } from '../platform';
import { Button, IconButton, Row, Segmented } from './ui';
import { tc, type Editor } from './useEditor';

export const SIZES = ['720', '1080', '1440', '2160'] as const;
export const SIZE_NAME = { 720: 'HD', 1080: 'Full HD', 1440: '2K', 2160: '4K' };
export const RATES = ['24', '30', '60'] as const;
export const QUALITIES = ['small', 'good', 'best'] as const;
export const QUALITY_NAME = { small: 'Small file', good: 'Good', best: 'Best' };

type State =
  | { at: 'form' }
  | { at: 'work'; done: number; left: number | null }
  | { at: 'done'; place: string; file: SaveFile }
  | { at: 'error'; text: string };

/** The local date, like 2026-12-27. */
const today = () => new Date().toLocaleDateString('sv');
const span = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

/** What the video will be. The export window and the export screen both show it. */
export function ExportForm({ ed, onStart }: { ed: Editor; onStart(): void }) {
  const { project, media, settings: s, setSettings: set } = ed;
  const { exportShort: short, exportFps: fps, exportQuality: quality } = s;
  const [size, setSize] = useState(0);
  const [w, h] = sceneSize(project.ratio, short);
  const lost = new Set(project.items.filter((i) => i.media && !media.find((m) => m.id === i.media)?.url).map((i) => i.name)).size;
  useEffect(() => { void import('../engine/exporter').then((m) => setSize(m.fileSize(project, { short, fps, quality }))); }, [project, short, fps, quality]);
  return (
    <>
      <Row label="Size"><Segmented label="Size" options={SIZES} value={String(short) as (typeof SIZES)[number]} onChange={(v) => set({ exportShort: Number(v) })} render={(v) => SIZE_NAME[v]} /></Row>
      <Row label="Frames a second"><Segmented label="Frames a second" options={RATES} value={String(fps) as (typeof RATES)[number]} onChange={(v) => set({ exportFps: Number(v) })} /></Row>
      <Row label="Quality"><Segmented label="Quality" options={QUALITIES} value={quality} onChange={(v) => set({ exportQuality: v })} render={(v) => QUALITY_NAME[v]} /></Row>
      <p className="dialog__facts">MP4 · {w} × {h} · {tc(ed.total, false)} · up to {size >= 1e9 ? `${(size / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(size / 1e6))} MB`}</p>
      {lost > 0 && <p className="note">{lost} file{lost > 1 ? 's are' : ' is'} missing, so {lost > 1 ? 'they' : 'it'} will not be in the video.</p>}
      <Button icon="export" variant="primary" disabled={!ed.total} onClick={onStart}>Choose where to save</Button>
    </>
  );
}

export function ExportDialog({ ed }: { ed: Editor }) {
  const { exportShort: short, exportFps: fps, exportQuality: quality, exportName, exportShow } = ed.settings;
  const o = useMemo<ExportOptions>(() => ({ short, fps, quality }), [short, fps, quality]);
  const [state, setState] = useState<State>({ at: 'form' });
  const stop = useRef<AbortController | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  const { project, media } = ed;
  const working = state.at === 'work';

  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => { stop.current?.abort(); el.close(); };
  }, []);
  // The export screen has asked already, so it starts at once.
  const started = useRef(false);
  useEffect(() => { if (ed.exporting === 'run' && !started.current) { started.current = true; void run(); } });

  async function run() {
    ed.engine.pause();
    let file: SaveFile | null = null;
    const abort = new AbortController();
    try {
      const { exportVideo } = await import('../engine/exporter');
      file = await getPlatform().save(`${project.name}${exportName === 'date' ? ` ${today()}` : ''}.mp4`, 'video/mp4');
      if (!file) { if (ed.exporting === 'run') ed.setExporting(false); return; }
      stop.current = abort;
      setState({ at: 'work', done: 0, left: null });
      const began = performance.now();
      let told = 0;
      await exportVideo(project, media, o, file, abort.signal, (done) => {
        const now = performance.now();
        if (now - told < 150) return;
        told = now;
        setState({ at: 'work', done, left: now - began > 1500 ? ((now - began) / 1000 / done) * (1 - done) : null });
      });
      setState({ at: 'done', place: await file.done(), file });
      if (exportShow) file.reveal?.();
    } catch (e) {
      await file?.cancel().catch(() => {});
      setState(abort.signal.aborted ? { at: 'form' } : { at: 'error', text: e instanceof Error && e.message ? e.message : 'Something went wrong' });
    } finally {
      stop.current = null;
    }
  }

  const close = () => { if (!working) ed.setExporting(false); };
  return (
    <dialog ref={box} className="dialog" aria-label="Export video" onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Export video</h2>
          <IconButton icon="x" label="Close" size={16} disabled={working} onClick={close} />
        </header>
        {(state.at === 'form' || state.at === 'error') && (
          <>
            {state.at === 'error' && <p className="note note--bad" role="alert">The export did not work: {state.text}.</p>}
            <ExportForm ed={ed} onStart={() => void run()} />
          </>
        )}
        {state.at === 'work' && (
          <>
            <progress className="dialog__bar" value={state.done} max={1} aria-label="Export progress" />
            <p className="dialog__facts" role="status">{Math.floor(state.done * 100)}%{state.left !== null && ` · about ${span(state.left)} left`}</p>
            <Button onClick={() => stop.current?.abort()}>Cancel</Button>
          </>
        )}
        {state.at === 'done' && (
          <>
            <p className="dialog__facts" role="status">Your video is ready.<br /><span className="dialog__place">{state.place}</span></p>
            <div className="grid2">
              {state.file.reveal ? <Button icon="folder" onClick={state.file.reveal}>Show in folder</Button> : <span />}
              <Button variant="primary" onClick={close}>Done</Button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
