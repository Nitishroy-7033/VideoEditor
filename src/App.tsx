import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import { DesktopEditor } from './editor/DesktopEditor';
import { ExportDialog } from './editor/ExportDialog';
import { HomePage } from './editor/HomePage';
import { Splash } from './editor/Splash';
import { MobileEditor } from './editor/MobileEditor';
import { useExportNotes } from './editor/exports';
import { Finder, runsOf } from './editor/finder';
import { useEditor } from './editor/useEditor';
import { applyLook } from './editor/look';
import { readBrand } from './editor/library';
import { ColorChoices } from './editor/ui';
import { onEachWindow } from './editor/windows';
import { AskModel, connectAiModels } from './features/aimodels';
import { DeskAsk } from './features/desk';
import { PluginManager, usePluginStart } from './features/plugins';
import { RecordView } from './features/record';
import { UpdateCard } from './features/update';
import { setPlace } from './model/plugins';
import { colorsOf } from './model/project';
import { actionFor, comboOf } from './model/settings';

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

/** What the keys do in the record view. The others change things that are not seen there. */
const IN_RECORD = new Set(['play', 'start', 'end', 'undo', 'redo', 'zoomIn', 'zoomOut', 'save']);

connectAiModels();

export default function App() {
  const ed = useEditor();
  const isDesktop = useIsDesktop();
  const picker = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const [starting, setStarting] = useState(!navigator.webdriver); // the start screen with the moving logo; not in automated tests
  const started = useCallback(() => setStarting(false), []);
  const open = () => picker.current?.click();

  const latest = useRef(ed);
  latest.current = ed;
  // The browser tests look at the project itself, not only at the screen.
  if (import.meta.env.DEV) (window as { editor?: typeof ed }).editor = ed;

  useExportNotes(ed);
  usePluginStart(ed);
  setPlace(isDesktop && ed.recordView ? 'record' : 'edit'); // the menus offer the plugins of the workspace on the screen
  const { settings } = ed;
  useLayoutEffect(() => applyLook(settings), [settings]);
  useLayoutEffect(() => window.desktop?.zoom(settings.size / 100), [settings.size]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const now = latest.current;
      if (now.exporting || now.adjusting || now.finding || now.home) return;
      // A window over the page has the keyboard for itself. Else Esc does not close it, and Delete removes the clip behind it.
      if ((e.target as Node | null)?.ownerDocument?.querySelector('dialog:modal')) return;
      const { settings } = now;
      const combo = comboOf(e);
      if (!combo) return;
      // A slider that has the focus uses these keys itself.
      if ((e.target as HTMLInputElement | null)?.type === 'range' && ['Left', 'Right', 'Up', 'Down', 'Home', 'End'].includes(combo.split('+').at(-1)!)) return;
      const runs = runsOf(now);
      const action = actionFor(settings.keys, combo);
      if (now.recordView && !(action && IN_RECORD.has(action))) return;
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

  const colors = useCallback(() => [['In this project', colorsOf(latest.current.project)], ['Brand colors', [...new Set(readBrand().colors.map((c) => c.toUpperCase()))]]] as const satisfies ReturnType<React.ContextType<typeof ColorChoices>>, []);

  const isFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

  return (
    <ColorChoices.Provider value={colors}>
    <div className="app"
      onDragOver={(e) => { if (isFiles(e) && !ed.home) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDropping(false); }}
      onDropCapture={() => setDropping(false)}
      onDrop={(e) => { if (isFiles(e) && !ed.home) { e.preventDefault(); void ed.importFiles([...e.dataTransfer.files]); } }}
    >
      {starting && <Splash onDone={started} />}
      <input ref={picker} type="file" accept="video/*,image/*,audio/*,.mkv,.srt,.vtt,.ass,.ssa,.cube" multiple hidden
        onChange={(e) => {
          // The library is not in sight on a phone, so the first files go straight to the timeline.
          void ed.importFiles([...(e.target.files ?? [])], !isDesktop && !ed.project.items.length ? {} : undefined);
          e.target.value = '';
        }} />
      {ed.loaded && (ed.home ? <HomePage ed={ed} phone={!isDesktop} /> : isDesktop && ed.recordView ? <Suspense fallback={null}><RecordView ed={ed} /></Suspense> : isDesktop ? <DesktopEditor ed={ed} onOpen={open} /> : <MobileEditor ed={ed} onOpen={open} />)}
      {dropping && <div className="dropnote">Drop to import</div>}
      {ed.exporting && <ExportDialog ed={ed} />}
      {ed.finding && <Finder ed={ed} />}
      <PluginManager ed={ed} />
      <DeskAsk />
      <AskModel />
      {ed.working && <div className="worknote" role="status"><span>{ed.working.text}</span><progress value={ed.working.done} max={1} />{ed.working.stop && <button type="button" className="link" onClick={ed.working.stop}>Stop</button>}</div>}
      {!starting && !ed.recordView && <UpdateCard />}
      {ed.toast && !ed.adjusting && (
        <div className={`toast ${ed.toast.ok ? 'toast--ok' : 'toast--err'}`} role="status">
          <span>{ed.toast.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => ed.setToast(null)}><Icon name="x" size={14} /></button>
        </div>
      )}
    </div>
    </ColorChoices.Provider>
  );
}
