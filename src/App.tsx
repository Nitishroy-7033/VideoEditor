import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import { DesktopEditor } from './editor/DesktopEditor';
import { ExportDialog } from './editor/ExportDialog';
import { HomePage } from './editor/HomePage';
import { MobileEditor } from './editor/MobileEditor';
import { MAX_ZOOM, MIN_ZOOM } from './editor/Timeline';
import { useExportNotes } from './editor/exports';
import { useEditor } from './editor/useEditor';
import { applyLook } from './editor/look';
import { onEachWindow } from './editor/windows';
import { actionFor, comboOf, type ActionId } from './model/settings';

const DESKTOP_QUERY = '(min-width: 1024px)';

function useIsDesktop() {
  const [is, setIs] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const on = () => setIs(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return is;
}

// No instanceof here: an element of another window has other classes.
const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  if (!el?.tagName) return false;
  return el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
    || (el.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'file'].includes((el as HTMLInputElement).type));
};

export default function App() {
  const ed = useEditor();
  const isDesktop = useIsDesktop();
  const picker = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const open = () => picker.current?.click();

  const latest = useRef(ed);
  latest.current = ed;
  // The browser tests look at the project itself, not only at the screen.
  if (import.meta.env.DEV) (window as { editor?: typeof ed }).editor = ed;

  useExportNotes(ed);
  const { settings } = ed;
  useLayoutEffect(() => applyLook(settings), [settings]);
  useLayoutEffect(() => window.desktop?.zoom(settings.size / 100), [settings.size]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const now = latest.current;
      if (now.exporting || now.adjusting || now.home) return;
      const { engine, settings } = now;
      const combo = comboOf(e);
      if (!combo) return;
      // A slider that has the focus uses these keys itself.
      if ((e.target as HTMLInputElement | null)?.type === 'range' && ['Left', 'Right', 'Up', 'Down', 'Home', 'End'].includes(combo.split('+').at(-1)!)) return;
      const go = (by: number) => { engine.pause(); engine.seek(Math.max(0, Math.min(now.total, engine.time + by))); };
      const runs: Record<ActionId, () => void> = {
        play: () => engine.toggle(),
        back: () => go(-settings.frameStep / 30), on: () => go(settings.frameStep / 30),
        jumpBack: () => go(-settings.secondStep), jumpOn: () => go(settings.secondStep),
        shuttleBack: () => engine.shuttle(-1), stop: () => engine.pause(), shuttleOn: () => engine.shuttle(1),
        start: () => engine.seek(0), end: () => engine.seek(now.total), loop: () => now.setLoop(!now.loop),
        split: now.split, delete: () => now.remove(), deleteGap: () => now.remove(true),
        copyGrade: now.color.copyGrade, pasteGrade: now.color.pasteGrade,
        copy: now.copy, paste: now.paste, duplicate: now.duplicate, undo: now.undo, redo: now.redo,
        all: () => now.select(now.project.items.map((i) => i.id)), link: now.link, marker: now.marker, chapter: now.chapter, rangeIn: () => now.markRange('from'), rangeOut: () => now.markRange('to'), keyframe: now.toggleKey,
        freeze: () => void now.freeze(), select: () => now.setTool('select'), cut: () => now.setTool('cut'),
        ripple: () => now.setTool('ripple'), roll: () => now.setTool('roll'), slip: () => now.setTool('slip'), slide: () => now.setTool('slide'),
        insert: () => now.placeSource('insert', now.item?.track), overwrite: () => now.placeSource('overwrite', now.item?.track),
        viewEdit: () => now.setView('edit'), viewAudio: () => now.setView('audio'), viewColor: () => now.setView('color'), viewEffects: () => now.setView('effects'), viewExport: () => now.setView('export'),
        snap: () => now.setSettings({ snap: !settings.snap }),
        zoomIn: () => now.setZoom((z) => Math.min(MAX_ZOOM, z * 1.25)), zoomOut: () => now.setZoom((z) => Math.max(MIN_ZOOM, z / 1.25)),
        save: () => void now.save(), export: () => { if (now.total) now.setExporting(true); }, settings: () => now.setAdjusting(true),
      };
      const action = actionFor(settings.keys, combo);
      const run = combo === 'Escape' ? () => { now.setPicking(false); if (now.drawing) return now.setDrawing(null); now.setTool('select'); now.setSelected(null); } : action && runs[action];
      if (!run) return;
      e.preventDefault(); // also stops Space from pressing the button that has the focus
      run();
    };
    // The end of a drag or of typing ends one undo step.
    const settle = () => latest.current.settle();
    return onEachWindow((w) => {
      w.addEventListener('keydown', onKey);
      w.addEventListener('pointerup', settle);
      w.addEventListener('focusout', settle);
      return () => {
        w.removeEventListener('keydown', onKey);
        w.removeEventListener('pointerup', settle);
        w.removeEventListener('focusout', settle);
      };
    });
  }, []);

  const isFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

  return (
    <div className="app"
      onDragOver={(e) => { if (isFiles(e) && !ed.home) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDropping(false); }}
      onDropCapture={() => setDropping(false)}
      onDrop={(e) => { if (isFiles(e) && !ed.home) { e.preventDefault(); void ed.importFiles([...e.dataTransfer.files]); } }}
    >
      <SharpFilters />
      <input ref={picker} type="file" accept="video/*,image/*,audio/*,.mkv,.srt,.vtt,.cube" multiple hidden
        onChange={(e) => { void ed.importFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {ed.loaded && (ed.home ? <HomePage ed={ed} phone={!isDesktop} /> : isDesktop ? <DesktopEditor ed={ed} onOpen={open} /> : <MobileEditor ed={ed} onOpen={open} />)}
      {dropping && <div className="dropnote">Drop to import</div>}
      {ed.exporting && <ExportDialog ed={ed} />}
      {ed.working && <div className="worknote" role="status"><span>{ed.working.text}</span><progress value={ed.working.done} max={1} />{ed.working.stop && <button type="button" className="link" onClick={ed.working.stop}>Stop</button>}</div>}
      {ed.toast && !ed.adjusting && (
        <div className={`toast ${ed.toast.ok ? 'toast--ok' : 'toast--err'}`} role="status">
          <span>{ed.toast.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => ed.setToast(null)}><Icon name="x" size={14} /></button>
        </div>
      )}
    </div>
  );
}

/** CSS has no filter for sharpness, so the canvas uses these ten SVG filters. */
function SharpFilters() {
  return (
    <svg id="svg-filters" width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      {Array.from({ length: 10 }, (_, i) => {
        const s = (i + 1) * 0.15;
        return <filter key={i} id={`sharp-${i + 1}`} colorInterpolationFilters="sRGB"><feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix={`0 ${-s} 0 ${-s} ${1 + 4 * s} ${-s} 0 ${-s} 0`} /></filter>;
      })}
    </svg>
  );
}
