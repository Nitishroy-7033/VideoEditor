// The plugin manager: every plugin of the app with its switch, where it is used, and what is wrong with it.
// All plugins are a part of the app (electron/plugins/). People only choose which ones they want.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '../../components/Icon';
import { Button, IconButton, Note, Search, Segmented, Switch } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { usePlugins } from '../../editor/usePlugins';
import { measured } from '../../engine/fx';
import { troublesOf } from '../../model/plugins';
import type { Answer, Place, PluginInfo } from '../../platform/desktop';
import { usePluginList } from './load';
import { closeManager, countText, fits, hasPlugins, iconOf, isManagerOpen, onManager, openManager, PLACES, switched } from './manager';
import { addressOf } from './things';

type Where = 'all' | Place;
const WHERE: readonly Where[] = ['all', 'record', 'edit'];
const whereName = (w: Where) => (w === 'all' ? 'All' : PLACES.find(([id]) => id === w)![1]);
/** Half of the time that a picture has at 60 a second. A slower effect may not fit into a stream. */
const SLOW = 8;

/** Mounted once in App. It shows nothing until `openManager` is called. */
export function PluginManager({ ed }: { ed: Editor }) {
  return useSyncExternalStore(onManager, isManagerOpen) && hasPlugins() ? <Manager ed={ed} /> : null;
}

/** Opens the manager. `bar`: in the look of the top bar of the editor. Nothing outside the desktop app. */
export function PluginsButton({ bar, disabled }: { bar?: boolean; disabled?: boolean }) {
  if (!hasPlugins()) return null;
  if (bar) return <button type="button" className="topbar__btn topbar__btn--line" aria-label="Plugins" title="Choose which plugins are on" disabled={disabled} onClick={openManager}><Icon name="plugin" size={14} /> <span>Plugins</span></button>;
  return <Button icon="plugin" title="Choose which plugins are on" disabled={disabled} onClick={openManager}>Plugins</Button>;
}

/** For Settings > Plugins. */
export function PluginsOpen() {
  return <Button icon="plugin" onClick={openManager}>Choose plugins</Button>;
}

function Manager({ ed }: { ed: Editor }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close(); }, []);
  const [search, setSearch] = useState('');
  const [where, setWhere] = useState<Where>('all');
  usePlugins();
  const list = usePluginList();
  const all = list?.plugins ?? [];
  const shown = all.filter((p) => fits(p, search, where));
  return (
    <dialog ref={box} className="dialog plugman" aria-label="Plugins" onCancel={(e) => { e.preventDefault(); closeManager(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) closeManager(); }}>
      <div className="plugman__box">
        <header className="plugman__head">
          <Icon name="plugin" size={16} />
          <h2>Plugins</h2>
          <Search label="Search plugins" value={search} onChange={setSearch} />
          <IconButton icon="x" label="Close" size={16} onClick={closeManager} />
        </header>
        <div className="plugman__bar">
          <span role="status">{list && `${all.filter((p) => p.wanted).length} of ${all.length} are on`}</span>
          <Segmented label="Where it works" options={WHERE} value={where} render={whereName} onChange={setWhere} />
        </div>
        <div className="plugman__list">
          {list?.safe && <Note className="plugman__wide">{list.safe === 'crash' ? 'OneClick closed in the middle of its last start, so no plugin was loaded this time. Switch off the one that you used last, then start again.' : 'OneClick was started without plugins. They are back at the next start.'}</Note>}
          {list && !shown.length && <p className="hint plugman__wide">{search.trim() ? `No plugin fits "${search.trim()}".` : 'No plugin works here.'}</p>}
          {shown.map((p) => <PluginCard key={p.id} ed={ed} p={p} />)}
        </div>
        <footer className="plugman__foot">Projects keep the settings of a plugin that is off. They work again when you switch it on.</footer>
      </div>
    </dialog>
  );
}

function PluginCard({ ed, p }: { ed: Editor; p: PluginInfo }) {
  const [speeds, setSpeeds] = useState<{ name: string; ms: number }[] | null>(null);
  useEffect(() => setSpeeds(null), [p.stamp, p.on]);
  const run = async (work: Promise<Answer>) => { const { error } = await work; if (error) ed.say(error); };
  const drawn = p.on && p.things ? [...p.things.effects, ...p.things.moves] : [];
  const test = () => setSpeeds(drawn.flatMap((d) => { const ms = measured(d.id); return ms === null ? [] : [{ name: d.name, ms }]; }));
  const stopped = p.on && (p.program === 'failed' || p.program === 'ended');
  const nameOf = (id: string) => Object.values(p.things ?? {}).flat().find((t) => t.id === id)?.name ?? id;
  const about = p.things ? countText(p.things) : '';
  return (
    <article className={`plug ${p.wanted ? '' : 'is-off'}`} aria-label={p.name}>
      <header className="plug__head">
        {p.icon && p.on ? <img className="plug__icon" src={addressOf(p.id, p.icon)} alt="" /> : <span className="plug__icon"><Icon name={iconOf(p.things)} size={16} /></span>}
        <div className="plug__name">
          <b>{p.name}</b>
          {about && <span>{about}</span>}
        </div>
        {!!drawn.length && <IconButton icon="speed" label={`Test the speed of ${p.name}`} size={14} onClick={test} />}
        {p.things && <Switch label={p.name} on={p.wanted} onChange={(on) => void run(window.desktop!.pluginSwitch!(p.id, on))} />}
      </header>
      {p.about && <p className="hint">{p.about}</p>}
      {p.can.length > 1 && p.wanted ? (
        <div className="plug__places">
          {PLACES.map(([id, , use]) => <label key={id}><Switch label={`${use}: ${p.name}`} on={p.places.includes(id)} onChange={(on) => void run(window.desktop!.pluginPlaces!(p.id, switched(p.places, id, on)))} /><span>{use}</span></label>)}
        </div>
      ) : <p className="plug__places">Works in {PLACES.filter(([id]) => p.can.includes(id)).map(([, name]) => name.toLowerCase()).join(' and ')}</p>}
      {speeds && <dl className="plug__speeds">{speeds.map((s) => <div key={s.name}><dt>{s.name}</dt><dd className={s.ms > SLOW ? 'is-slow' : ''}>{s.ms.toFixed(1)} ms{s.ms > SLOW && ', slow'}</dd></div>)}</dl>}
      {!!p.errors.length && <Note bad>{p.errors.join('. ')}</Note>}
      {troublesOf(p.id).map((t) => <Note key={t.id} bad>{nameOf(t.id)}: {t.text}</Note>)}
      {stopped && <><Note bad>Its program stopped. {p.why}</Note><div><Button icon="restore" onClick={() => void run(window.desktop!.pluginAgain!(p.id))}>Start again</Button></div></>}
    </article>
  );
}

/** For when a plugin breaks the app. */
export function PluginSafe() {
  const list = usePluginList();
  return <Switch label="Start without plugins once" on={!!list?.next} onChange={(on) => void window.desktop!.pluginsSafe!(on)} />;
}
