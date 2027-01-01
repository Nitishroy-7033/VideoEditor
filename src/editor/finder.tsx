// The action finder: type what you want to do and press Enter. It runs the same actions as the keys.
import { enhanceVoice, removeNoise } from './audioTools';
import { useEffect, useId, useRef, useState } from 'react';
import { ACTIONS, findActions, keyOf, type ActionId, type Findable } from '../model/settings';
import { keyText } from './SettingsPage';
import { filmed } from '../model/speakers';
import { silenceFinds } from '../features/silencecut';
import { MAX_ZOOM, MIN_ZOOM } from './Timeline';
import { Search } from './ui';
import { WHOLE, type Editor } from './useEditor';

/** What each action does. The keys and the finder both use this. */
export function runsOf(now: Editor): Record<ActionId, () => void> {
  const { engine, settings } = now;
  const go = (by: number) => { engine.pause(); engine.seek(Math.max(0, Math.min(now.total, engine.time + by))); };
  return {
    play: () => engine.toggle(),
    back: () => go(-settings.frameStep / 30), on: () => go(settings.frameStep / 30),
    jumpBack: () => go(-settings.secondStep), jumpOn: () => go(settings.secondStep),
    shuttleBack: () => engine.shuttle(-1), stop: () => engine.pause(), shuttleOn: () => engine.shuttle(1),
    start: () => engine.seek(0), end: () => engine.seek(now.total), loop: () => now.setLoop(!now.loop),
    split: now.split, delete: () => now.remove(false), deleteGap: () => now.remove(true),
    copyGrade: now.color.copyGrade, pasteGrade: now.color.pasteGrade,
    copy: now.copy, paste: now.paste, duplicate: now.duplicate, undo: now.undo, redo: now.redo,
    all: () => now.select(now.project.items.map((i) => i.id)), link: now.link, marker: now.marker, chapter: now.chapter, rangeIn: () => now.markRange('from'), rangeOut: () => now.markRange('to'), keyframe: now.toggleKey,
    freeze: () => void now.freeze(), select: () => now.setTool('select'), cut: () => now.setTool('cut'),
    ripple: () => now.setTool('ripple'), roll: () => now.setTool('roll'), slip: () => now.setTool('slip'), slide: () => now.setTool('slide'),
    insert: () => now.placeSource('insert', now.item?.track), overwrite: () => now.placeSource('overwrite', now.item?.track),
    viewEdit: () => now.setView('edit'), viewAudio: () => now.setView('audio'), viewColor: () => now.setView('color'), viewEffects: () => now.setView('effects'), viewSubtitles: () => now.setView('subtitles'), viewExport: () => now.setView('export'),
    snap: () => now.setSettings({ snap: !settings.snap }),
    zoomIn: () => now.setZoom((z) => Math.min(MAX_ZOOM, z * 1.25)), zoomOut: () => now.setZoom((z) => Math.max(MIN_ZOOM, z / 1.25)),
    save: () => void now.save(), export: () => { if (now.total) now.setExporting(true); }, settings: () => now.setAdjusting(true), find: () => now.setFinding(true),
    fitPreview: () => now.setStage(WHOLE),
    rulers: () => now.setSettings({ rulers: !settings.rulers }),
    studio: () => { if (!now.studio.running) now.studio.setOpen(!now.studio.open); },
    camera1: () => now.studio.showAngle(1), camera2: () => now.studio.showAngle(2), camera3: () => now.studio.showAngle(3),
    camera4: () => now.studio.showAngle(4), camera5: () => now.studio.showAngle(5), camera6: () => now.studio.showAngle(6),
    camera7: () => now.studio.showAngle(7), camera8: () => now.studio.showAngle(8), camera9: () => now.studio.showAngle(9),
  };
}

/** Things without a key. They stand in the menus too. */
function moreOf(ed: Editor): (Findable & { run(): void })[] {
  const { item } = ed;
  const sound = item?.type === 'video' || item?.type === 'audio';
  return [
    ...(sound && !ed.working ? [{ id: 'reverse', group: 'Edit', name: item.forward ? 'Play forward' : 'Reverse', words: 'backwards', run: () => void ed.reverse() }] : []),
    ...(sound && !ed.working ? [{ id: 'enhance', group: 'Sound', name: 'Enhance voice', words: 'audio clean clear speech improve', run: () => void enhanceVoice(ed, item.id, 'balanced') }, { id: 'noise', group: 'Sound', name: 'Remove noise', words: 'audio clean hum hiss fan denoise', run: () => void removeNoise(ed, item.id) }] : []),
    ...(item?.type === 'video' ? [{ id: 'detach', group: 'Edit', name: 'Put sound on its own layer', words: 'detach audio separate', run: ed.detach }] : []),
    ...(ed.selection.length > 1 && !ed.working ? [{ id: 'merge', group: 'Edit', name: 'Merge into one clip', words: 'join combine', run: () => void ed.merge() }] : []),
    ...(ed.total ? [{ id: 'picture', group: 'Project', name: 'Save this picture', words: 'snapshot screenshot image', run: () => void ed.snapshot() }] : []),
    ...(filmed(ed.project).length > 1 && !ed.working && !ed.studio.running ? [{ id: 'speakers', group: 'Cameras', name: 'Cut by who speaks', words: 'podcast multicam angle automatic voice switch', run: () => ed.studio.setAsking(true) }] : []),
    ...silenceFinds(ed),
    { id: 'new', group: 'Project', name: 'New project', run: () => void ed.newProject() },
    { id: 'home', group: 'Project', name: 'All projects', words: 'home open', run: () => void ed.goHome() },
  ];
}

export function Finder({ ed }: { ed: Editor }) {
  const box = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [find, setFind] = useState('');
  const [at, setAt] = useState(0);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    el.querySelector('input')?.focus();
    return () => el.close();
  }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at, find]);

  const close = () => ed.setFinding(false);
  const more = moreOf(ed);
  const found = findActions(find, more);
  // Without words all actions show, group by group.
  const shown = find.trim() ? found : [...new Set(ACTIONS.map((a) => a.group))].flatMap((g) => found.filter((a) => a.group === g));
  const run = (a: Findable | undefined) => {
    if (!a) return;
    close();
    (more.find((m) => m.id === a.id)?.run ?? runsOf(ed)[a.id as ActionId])();
  };
  return (
    <dialog ref={box} className="dialog finder" aria-label="Find an action" onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}
      onKeyDown={(e) => {
        const to = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: shown.length - 1 } as Record<string, number>)[e.key];
        if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); run(shown[at]); }
        else if (to !== undefined && shown.length) { e.preventDefault(); setAt((to + shown.length) % shown.length); }
      }}>
      <Search label="What do you want to do?" value={find} onChange={(v) => { setFind(v); setAt(0); }} />
      <div ref={list} id={id} className="pop__list finder__list" role="listbox" aria-label="Actions">
        {shown.map((a, i) => {
          const key = ACTIONS.some((x) => x.id === a.id) ? keyOf(ed.settings.keys, a.id as ActionId) : '';
          return [
            !find.trim() && a.group !== shown[i - 1]?.group && <span key={a.group} className="pop__title" role="presentation">{a.group}</span>,
            <button key={a.id} type="button" role="option" tabIndex={-1} aria-selected={i === at} className={i === at ? 'is-active' : ''} onPointerMove={() => setAt(i)} onClick={() => run(a)}>
              <span>{a.name}</span>{key && <kbd className="finder__key">{keyText(key)}</kbd>}
            </button>,
          ];
        })}
        {!shown.length && <p className="hint pop__none">Nothing found for "{find}"</p>}
      </div>
    </dialog>
  );
}
