// The desktop work area. Every part is a panel that can be resized, moved, stacked, floated or put in its own window.
import {
  DockviewDefaultTab, DockviewReact, type BuiltInContextMenuItem, type ReactContextMenuItemConfig, type DockviewApi, type DockviewGroupPanel, type DockviewReadyEvent, type DockviewTheme, type GetTabContextMenuItemsParams,
  type IDockviewHeaderActionsProps, type IDockviewPanel, type IDockviewPanelHeaderProps, type SerializedDockview,
} from 'dockview-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type FunctionComponent } from 'react';
import { Icon } from '../components/Icon';
import { plugged } from '../model/plugins';
import { addWindow, removeWindow } from './windows';
import { Button, IconButton, MenuItem, Pop } from './ui';
import type { View } from './useEditor';

export const MAIN_PANELS = [['library', 'Library'], ['preview', 'Preview'], ['inspector', 'Properties'], ['timeline', 'Timeline'], ['transcript', 'Transcript'], ['subtitles', 'Subtitles'], ['mixer', 'Mixer'], ['meters', 'Meters'], ['tools', 'Color tools'], ['basic', 'Basic'], ['wheels', 'Wheels'], ['curves', 'Curves'], ['hsl', 'HSL'], ['toning', 'Toning'], ['luts', 'LUTs'], ['film', 'Film'], ['parts', 'Masks'], ['scopes', 'Scopes'], ['export', 'Export'], ['queue', 'Queue'], ['chapters', 'Chapters'], ['keys', 'Keyframes'], ['history', 'History']] as const;
export type MainPanel = (typeof MAIN_PANELS)[number][0];
/** A page of the library that is opened as its own panel gets this in front of its name. */
export const PAGE = 'page:';
/** The same for a panel of a plugin. */
export const PLUGIN = 'plugin:';
export const PAGES = ['Media', 'Text', 'Effects', 'Transitions', 'Projects', 'Templates', 'Brand Kit', 'Assets', 'Audio', 'Help'];

/** Every screen keeps its own layout. The first one has the name from before there were several. */
/** A screen outside the editor that uses the same panels: its own place to keep the layout, its panels, and how they start. */
export interface DockSetup { key: string; panels: [string, string][]; build(api: DockviewApi): void }
const SETUPS: Record<string, DockSetup> = {};
const keyFor = (view: string) => SETUPS[view] ? SETUPS[view].key : (view === 'edit' ? 'video-editor:layout' : `video-editor:layout:${view}:${VERSION[view as Exclude<View, 'edit'>]}`);
/** Goes up when a screen gets a new panel, else a stored layout would hide it. */
const VERSION: Record<Exclude<View, 'edit'>, number> = { audio: 5, color: 8, effects: 5, subtitles: 1, export: 5 };
const OWN = 'video-editor:layouts';
const PREFS = 'video-editor:layout-prefs';
type Direction = 'left' | 'right' | 'above' | 'below' | 'within';
/** Without a panel to refer to, the direction means that side of the whole area. */
type Place = { referencePanel: string; direction: Direction } | { direction: Exclude<Direction, 'within'> };

const read = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
};

const themeFor = (gap: number): DockviewTheme => ({ name: 'editor', className: 'dockview-theme-abyss', colorScheme: 'dark', gap });

/* ---------- Ready-made layouts ---------- */

export function add(api: DockviewApi, id: string, position?: Place, size: { initialWidth?: number; initialHeight?: number } = {}) {
  const page = id.startsWith(PAGE);
  const plugin = id.startsWith(PLUGIN) && id.slice(PLUGIN.length);
  const title = plugin ? plugged.panels.get(plugin)?.name ?? 'Plugin' : page ? id.slice(PAGE.length) : [...MAIN_PANELS, ...Object.values(SETUPS).flatMap((s) => s.panels)].find(([p]) => p === id)![1];
  return api.addPanel({
    id, title, component: plugin ? 'plugin' : page ? 'page' : id, params: plugin ? { page: plugin } : page ? { page: title } : undefined, minimumWidth: id === 'tools' ? 68 : 180, minimumHeight: id === 'timeline' ? 72 : id === 'tools' ? 48 : 120, position, ...size,
  });
}

const PRESETS: { name: string; build(api: DockviewApi): void }[] = [
  { name: 'Standard', build: (api) => {
    add(api, 'preview');
    add(api, 'timeline', { referencePanel: 'preview', direction: 'below' }, { initialHeight: api.height * 0.4 });
    add(api, 'library', { referencePanel: 'preview', direction: 'left' }, { initialWidth: 300 });
    add(api, 'inspector', { referencePanel: 'preview', direction: 'right' }, { initialWidth: 360 });
  } },
  { name: 'Big timeline', build: (api) => {
    add(api, 'preview');
    add(api, 'timeline', { referencePanel: 'preview', direction: 'below' }, { initialHeight: api.height * 0.58 });
    add(api, 'library', { referencePanel: 'preview', direction: 'left' }, { initialWidth: 300 });
    add(api, 'inspector', { referencePanel: 'preview', direction: 'right' }, { initialWidth: 360 });
  } },
  { name: 'Vertical video', build: (api) => {
    add(api, 'library');
    add(api, 'preview', { referencePanel: 'library', direction: 'right' }, { initialWidth: api.width * 0.36 });
    add(api, 'timeline', { referencePanel: 'library', direction: 'below' }, { initialHeight: api.height * 0.45 });
    add(api, 'inspector', { referencePanel: 'library', direction: 'right' }, { initialWidth: api.width * 0.3 });
  } },
  { name: 'Tall preview', build: (api) => {
    add(api, 'library');
    add(api, 'inspector', { referencePanel: 'library', direction: 'right' }, { initialWidth: api.width * 0.3 });
    add(api, 'timeline', { direction: 'below' }, { initialHeight: api.height * 0.4 });
    add(api, 'preview', { direction: 'right' }, { initialWidth: api.width * 0.38 });
  } },
  { name: 'Focus', build: (api) => {
    add(api, 'preview');
    add(api, 'timeline', { referencePanel: 'preview', direction: 'below' }, { initialHeight: api.height * 0.35 });
  } },
];

/** The panels at the sides take part of each new one's room, so they get their width at the end. */
const sides = (api: DockviewApi, widths: Record<string, number>) => { for (const [id, width] of Object.entries(widths)) api.getPanel(id)?.group.api.setSize({ width }); };

const OTHERS: Record<Exclude<View, 'edit'>, (api: DockviewApi) => void> = {
  audio: (api) => {
    add(api, 'timeline');
    add(api, 'library', { direction: 'left' }, { initialWidth: 270 });
    add(api, 'preview', { direction: 'right' }, { initialWidth: 320 });
    add(api, 'inspector', { referencePanel: 'preview', direction: 'below' }, { initialHeight: api.height * 0.65 });
    add(api, 'mixer', { referencePanel: 'timeline', direction: 'below' }, { initialHeight: api.height * 0.42 });
    add(api, 'meters', { referencePanel: 'mixer', direction: 'within' });
    api.getPanel('mixer')!.api.setActive();
    sides(api, { library: 280, preview: 320 });
  },
  color: (api) => {
    add(api, 'preview');
    add(api, 'tools', { direction: 'left' }, { initialWidth: 76 });
    add(api, 'basic', { direction: 'right' }, { initialWidth: 360 });
    add(api, 'scopes', { referencePanel: 'basic', direction: 'above' }, { initialHeight: api.height * 0.28 });
    for (const id of ONE_CLIP.slice(1)) add(api, id, { referencePanel: 'basic', direction: 'within' });
    add(api, 'timeline', { referencePanel: 'preview', direction: 'below' }, { initialHeight: Math.max(195, api.height * 0.25) });
    api.getPanel('basic')!.api.setActive();
    sides(api, { tools: 76, basic: 360 });
  },
  effects: (api) => {
    add(api, 'preview');
    add(api, 'library', { direction: 'left' }, { initialWidth: 300 });
    add(api, 'inspector', { direction: 'right' }, { initialWidth: 320 });
    add(api, 'timeline', { referencePanel: 'preview', direction: 'below' }, { initialHeight: api.height * 0.36 });
    sides(api, { library: 300, inspector: 320 });
  },
  subtitles: (api) => {
    add(api, 'preview');
    add(api, 'transcript', { direction: 'left' }, { initialWidth: 440 });
    add(api, 'subtitles', { direction: 'right' }, { initialWidth: 340 });
    add(api, 'timeline', { referencePanel: 'preview', direction: 'below' }, { initialHeight: api.height * 0.36 });
    sides(api, { transcript: 440, subtitles: 340 });
  },
  export: (api) => {
    add(api, 'preview');
    add(api, 'export', { direction: 'right' }, { initialWidth: 360 });
    add(api, 'queue', { direction: 'left' }, { initialWidth: 290 });
    add(api, 'timeline', { referencePanel: 'preview', direction: 'below' }, { initialHeight: api.height * 0.28 });
    sides(api, { queue: 290, export: 360 });
  },
};
const presetsOf = (view: string) => (SETUPS[view] ? [{ name: 'Standard', build: SETUPS[view].build }] : view === 'edit' ? PRESETS : [{ name: 'Standard', build: OTHERS[view as Exclude<View, 'edit'>] }]);

/* ---------- Where a panel belongs when it comes back ---------- */

/** The color tools that open as tabs of each other. */
const ONE_CLIP = ['basic', 'wheels', 'curves', 'hsl', 'toning', 'luts', 'film', 'parts'] as const;
const HOME: Record<Exclude<MainPanel, 'timeline'>, [string, Direction][]> = {
  library: [['preview', 'left'], ['timeline', 'above']],
  preview: [['inspector', 'left'], ['library', 'right'], ['timeline', 'above']],
  inspector: [['preview', 'right'], ['library', 'right'], ['timeline', 'above']],
  mixer: [['meters', 'within'], ['timeline', 'below'], ['preview', 'below']],
  meters: [['mixer', 'within'], ['timeline', 'below'], ['preview', 'below']],
  tools: [['preview', 'left'], ['timeline', 'above']],
  ...Object.fromEntries(ONE_CLIP.map((id) => [id, [...ONE_CLIP.filter((other) => other !== id).map((other) => [other, 'within']), ['inspector', 'within'], ['preview', 'right'], ['timeline', 'above']]])) as Record<(typeof ONE_CLIP)[number], [string, Direction][]>,
  transcript: [['library', 'within'], ['preview', 'left'], ['timeline', 'above']],
  subtitles: [['inspector', 'within'], ['preview', 'right'], ['timeline', 'above']],
  scopes: [['basic', 'above'], ['inspector', 'above'], ['preview', 'right']],
  export: [['preview', 'right'], ['timeline', 'above']],
  queue: [['preview', 'left'], ['export', 'below'], ['timeline', 'above']],
  chapters: [['inspector', 'within'], ['preview', 'right'], ['timeline', 'above']],
  keys: [['timeline', 'right'], ['preview', 'below']],
  history: [['inspector', 'within'], ['preview', 'right'], ['timeline', 'above']],
};
function homeOf(api: DockviewApi, id: string): Place | undefined {
  if (id === 'timeline') return { direction: 'below' };
  const wishes = id.startsWith(PAGE) ? ([['library', 'within'], ...HOME.library] as [string, Direction][]) : HOME[id as keyof typeof HOME];
  const found = (wishes ?? []).find(([ref]) => ref !== id && api.getPanel(ref)?.api.location.type === 'grid');
  return found && { referencePanel: found[0], direction: found[1] };
}

const homeSize = (api: DockviewApi, id: string) =>
  id === 'timeline' ? { initialHeight: api.height * 0.4 } : id === 'tools' ? { initialWidth: 76 } : id === 'mixer' || id === 'meters' ? { initialHeight: 250 } : id === 'keys' ? { initialWidth: 480, initialHeight: 250 } : id === 'scopes' ? { initialHeight: 220, initialWidth: 300 } : id === 'preview' ? {} : { initialWidth: 300 };

export function openPanel(api: DockviewApi, id: string) {
  const panel = api.getPanel(id);
  if (panel) return panel.api.setActive();
  if (api.hasMaximizedGroup()) api.exitMaximizedGroup();
  add(api, id, homeOf(api, id), homeSize(api, id));
}

/** Puts a floating group, or one in its own window, back into the main area. */
function dock(api: DockviewApi, group: DockviewGroupPanel) {
  const id = group.activePanel?.id;
  if (!id) return;
  const home = homeOf(api, id);
  if (home && 'referencePanel' in home && home.direction === 'within') return group.api.moveTo({ group: api.getPanel(home.referencePanel)!.group, position: 'center' });
  const place = api.addGroup(home ? { ...home, ...homeSize(api, id) } : { direction: 'below' });
  group.api.moveTo({ group: place, position: 'center' });
}

/* ---------- Buttons in the head of a group ---------- */

function GroupActions({ api, containerApi, group }: IDockviewHeaderActionsProps) {
  const [, again] = useState(0);
  useEffect(() => {
    const subs = [api.onDidLocationChange(() => again((n) => n + 1)), containerApi.onDidMaximizedGroupChange(() => again((n) => n + 1))];
    return () => subs.forEach((s) => s.dispose());
  }, [api, containerApi]);
  const where = api.location.type;
  // A docked panel has only a grab handle. It offers the same with a double click or a right click.
  if (where === 'grid' && !api.isMaximized()) return null;
  return (
    <div className="dockbtns">
      {where === 'grid' && <IconButton icon="shrink" label="Normal size" size={13} onClick={() => api.exitMaximized()} />}
      {where !== 'grid' && <IconButton icon="dock" label="Put back into the main window" size={13} onClick={() => dock(containerApi, group)} />}
      {where === 'floating' && <IconButton icon="popout" label="Open in its own window" size={13} onClick={() => void containerApi.addPopoutGroup(group)} />}
    </div>
  );
}

const Locked = createContext(false);

/** Lets one panel float above the others. Panels stacked with it stay where they are. */
function detach(api: DockviewApi, panel: IDockviewPanel) {
  if (api.hasMaximizedGroup()) api.exitMaximizedGroup();
  const { width, height } = panel.group.api;
  api.addFloatingGroup(panel, { width: Math.max(320, width * 0.8), height: Math.max(260, height * 0.8) });
}

function Tab(props: IDockviewPanelHeaderProps) {
  const { api, containerApi } = props;
  const locked = useContext(Locked);
  const [docked, setDocked] = useState(api.location.type === 'grid');
  useEffect(() => {
    const look = () => setDocked(api.location.type === 'grid');
    look();
    const subs = [api.onDidLocationChange(look), api.onDidGroupChange(look)];
    return () => subs.forEach((s) => s.dispose());
  }, [api]);
  return (
    <DockviewDefaultTab {...props} hideClose={docked} data-locked={locked} title={`${api.title}${docked && !locked ? ': drag to move, double-click to detach, right-click for more' : ''}`}
      onDoubleClick={() => { if (docked && !locked) detach(containerApi, containerApi.getPanel(api.id)!); }} />
  );
}

function tabMenu({ panel, group, api }: GetTabContextMenuItemsParams): (BuiltInContextMenuItem | ReactContextMenuItemConfig)[] {
  const where = group.api.location.type;
  const large = where === 'grid' && group.api.isMaximized();
  return [
    where === 'grid' ? { label: 'Detach', action: () => detach(api, panel) } : { label: 'Put back into the main window', action: () => dock(api, group) },
    ...(where === 'popout' ? [] : [{ label: 'Open in its own window', action: () => { if (large) group.api.exitMaximized(); void api.addPopoutGroup(panel); } }]),
    ...(where === 'grid' ? [{ label: large ? 'Normal size' : 'Fill the whole area', action: () => (large ? group.api.exitMaximized() : panel.api.maximize()) }] : []),
    'separator',
    { label: 'Close', action: () => panel.api.close() },
  ];
}
const noMenu = () => [];

/* ---------- Dock and its state ---------- */

interface Prefs { locked: boolean }
interface OwnLayout { name: string; view?: string; data: SerializedDockview }

/** `setups` names screens that are not views of the editor, as Record and Go live. */
export function useDock(say: (text: string, ok?: boolean) => void, view: string, setups?: Record<string, DockSetup>) {
  if (setups) Object.assign(SETUPS, setups);
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [open, setOpen] = useState<string[]>([]);
  const [inFront, setInFront] = useState<string[]>([]);
  const [allOwn, setOwn] = useState<OwnLayout[]>(() => read(OWN, []));
  const [prefs, setPrefsState] = useState<Prefs>(() => ({ locked: false, ...read<Partial<Prefs>>(PREFS, {}) }));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const shown = useRef<string>(view); // the screen whose panels are there now
  const store = (from: DockviewApi) => {
    clearTimeout(timer.current);
    localStorage.setItem(keyFor(shown.current), JSON.stringify(from.toJSON()));
  };
  const load = (to: DockviewApi, next: string) => {
    const saved = read<SerializedDockview | null>(keyFor(next), null);
    to.clear();
    try {
      if (saved) to.fromJSON(saved);
    } catch { to.clear(); }
    if (!to.totalPanels) presetsOf(next)[0].build(to);
  };
  useEffect(() => {
    if (!api || shown.current === view) return;
    if (api.hasMaximizedGroup()) api.exitMaximizedGroup();
    store(api);
    shown.current = view;
    load(api, view);
  });

  const onReady = ({ api: ready }: DockviewReadyEvent) => {
    // These come first, so windows that a saved layout opens are seen too.
    ready.onDidAddPopoutGroup((p) => addWindow(p.window));
    ready.onDidRemovePopoutGroup((p) => removeWindow(p.window));
    ready.onDidOpenPopoutWindowFail(() => say('The window could not be opened. Allow pop-up windows for this page.'));
    load(ready, shown.current);
    const list = () => { setOpen(ready.panels.map((p) => p.id)); setInFront(ready.groups.flatMap((g) => g.activePanel?.id ?? [])); };
    list();
    ready.onDidActivePanelChange(list);
    // The rail of tools needs only one row or one column, wherever it is put.
    ready.onDidMovePanel(({ panel }) => {
      if (panel.id !== 'tools') return;
      setTimeout(() => {
        const { group } = panel;
        if (group.api.location.type !== 'grid' || group.panels.length > 1) return;
        group.api.setSize(group.api.width > group.api.height ? { height: 72 } : { width: 76 });
      });
    });
    ready.onDidLayoutChange(() => {
      list();
      clearTimeout(timer.current);
      timer.current = setTimeout(() => store(ready), 300);
    });
    setApi(ready);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const setPrefs = (patch: Partial<Prefs>) => setPrefsState((p) => {
    const next = { ...p, ...patch };
    localStorage.setItem(PREFS, JSON.stringify(next));
    return next;
  });
  const isHere = (o: OwnLayout) => (o.view ?? 'edit') === view;
  const own = allOwn.filter(isHere);
  const saveOwn = (next: OwnLayout[]) => { setOwn(next); localStorage.setItem(OWN, JSON.stringify(next)); };

  return {
    api, onReady, open, /** Those that can be seen: open, and in front of their group. */ inFront, own, prefs, setPrefs, presets: presetsOf(view).map((p) => p.name),
    show: (id: string) => { if (api) openPanel(api, id); },
    toggle: (id: string) => { if (!api) return; const p = api.getPanel(id); if (p) p.api.close(); else openPanel(api, id); },
    preset: (name: string) => { if (!api) return; api.clear(); presetsOf(view).find((p) => p.name === name)!.build(api); },
    saveAs: (name: string) => { if (api) saveOwn([...allOwn.filter((o) => o.name !== name || !isHere(o)), { name, view, data: api.toJSON() }]); },
    useOwn: (name: string) => {
      const found = own.find((o) => o.name === name);
      if (!api || !found) return;
      try { api.fromJSON(found.data); } catch { api.clear(); presetsOf(view)[0].build(api); say(`"${name}" could not be opened`); }
    },
    removeOwn: (name: string) => saveOwn(allOwn.filter((o) => o.name !== name || !isHere(o))),
  };
}
export type Dock = ReturnType<typeof useDock>;

export function DockArea({ dock: d, components, gap = 8 }: { dock: Dock; components: Record<string, FunctionComponent<{ params: { page?: string } }>>; gap?: number }) {
  const theme = useMemo(() => themeFor(gap), [gap]);
  const { locked } = d.prefs;
  return (
    <Locked.Provider value={locked}>
      <DockviewReact className="dockarea" theme={theme} components={components} onReady={d.onReady} defaultTabComponent={Tab}
        rightHeaderActionsComponent={GroupActions} getTabContextMenuItems={locked ? noMenu : tabMenu} popoutUrl="popout.html" locked={locked} floatingGroupDragHandle="tabbar"
        disableDnd={locked} dndEdges={{ size: { value: 24, type: 'pixels' }, activationSize: { value: 8, type: 'percentage' } }} floatingGroupBounds="boundedWithinViewport" watermarkComponent={Empty} />
    </Locked.Provider>
  );
}

function Empty() {
  return <div className="dockempty">All panels are closed. Open them again with the Layout button at the top.</div>;
}

/* ---------- Layout menu ---------- */

export function LayoutMenu({ dock: d, panels }: { dock: Dock; /** The panels of a screen outside the editor. */ panels?: [string, string][] }) {
  const [name, setName] = useState('');
  const save = () => { if (name.trim()) { d.saveAs(name.trim()); setName(''); } };
  return (
    <Pop label="Layout" className="topbar__btn" keepOpen button={<><Icon name="layout" size={15} /> <span>Layout</span></>}>
      <span className="pop__title">Ready-made</span>
      <div className="grid2">{d.presets.map((name) => <Button key={name} onClick={() => d.preset(name)}>{name}</Button>)}</div>
      <span className="pop__title">My layouts</span>
      {d.own.map((o) => (
        <div key={o.name} className="ownlayout">
          <MenuItem icon="templates" onClick={() => d.useOwn(o.name)}>{o.name}</MenuItem>
          <IconButton icon="trash" label={`Delete layout ${o.name}`} size={13} onClick={() => d.removeOwn(o.name)} />
        </div>
      ))}
      <form className="ownlayout" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input className="textline" aria-label="Layout name" placeholder="Name for this layout" value={name} onChange={(e) => setName(e.target.value)} />
        <Button disabled={!name.trim()} onClick={save}>Save</Button>
      </form>
      <span className="pop__title">Panels</span>
      {(panels ?? MAIN_PANELS).map(([id, title]) => (
        <MenuItem key={id} icon={d.open.includes(id) ? 'eye' : 'eyeOff'} active={d.open.includes(id)} onClick={() => d.toggle(id)}>{title}</MenuItem>
      ))}
      {!panels && <>
        <span className="pop__title">Also as its own panel</span>
        <div className="chips">
          {PAGES.map((p) => <button key={p} type="button" aria-pressed={d.open.includes(PAGE + p)} className={`chip ${d.open.includes(PAGE + p) ? 'is-active' : ''}`} onClick={() => d.toggle(PAGE + p)}>{p}</button>)}
        </div>
      </>}
      <hr />
      <MenuItem icon={d.prefs.locked ? 'lock' : 'unlock'} active={d.prefs.locked} onClick={() => d.setPrefs({ locked: !d.prefs.locked })}>{d.prefs.locked ? 'Layout is locked' : 'Lock the layout'}</MenuItem>
    </Pop>
  );
}
