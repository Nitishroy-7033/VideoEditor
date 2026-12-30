// The installed plugins: the question before an install, where each one works, remove, what each plugin adds, and what is wrong with it.
// The plugin store (src/features/store) shows these.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { Button, IconButton, Note, Switch, SwitchRow } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { usePlugins } from '../../editor/usePlugins';
import { measured } from '../../engine/fx';
import { troublesOf } from '../../model/plugins';
import type { Answer, Place, PluginInfo, PluginOffer, PluginThings } from '../../platform/desktop';
import { usePluginList } from './load';
import { addressOf } from './things';

const NAMES: Record<keyof PluginThings, [one: string, many: string]> = {
  effects: ['effect', 'effects'], moves: ['transition', 'transitions'], looks: ['look', 'looks'], sounds: ['sound effect', 'sound effects'],
  sources: ['source', 'sources'], panels: ['panel', 'panels'], platforms: ['platform', 'platforms'],
};
/** The two workspaces, with their short name and with the words of their switch. */
export const PLACES: readonly (readonly [id: Place, name: string, use: string])[] = [['record', 'Recording', 'Use in recording'], ['edit', 'Video editing', 'Use in video editing']];
/** The places in their order, with one of them switched. */
const switched = (now: Place[], id: Place, on: boolean) => PLACES.map(([p]) => p).filter((p) => (p === id ? on : now.includes(p)));

/** "2 effects, 1 panel". */
export const counted = (count: Record<keyof PluginThings, number>) => (Object.keys(NAMES) as (keyof PluginThings)[]).filter((k) => count[k]).map((k) => `${count[k]} ${NAMES[k][count[k] === 1 ? 0 : 1]}`).join(', ');
const countOf = (t: PluginThings) => Object.fromEntries(Object.keys(NAMES).map((k) => [k, t[k as keyof PluginThings].length])) as Record<keyof PluginThings, number>;
/** Half of the time that a picture has at 60 a second. A slower effect may not fit into a stream. */
const SLOW = 8;

/**
 * The way from a plugin that the main process read to an installed one: the question, then the install, or what is wrong.
 * It is the same for a file, for a folder and for the store. Put `dialogs` into the screen.
 */
export function usePluginInstall(ed: Editor) {
  const [offer, setOffer] = useState<PluginOffer | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  /** `found`: what `pluginChoose` or `storeOffer` answers. */
  const take = async (found: Promise<PluginOffer | { errors: string[] } | null>) => {
    const got = await found.catch(() => ({ errors: ['The plugin could not be read'] }));
    if (!got) return;
    if ('errors' in got) setErrors(got.errors); else setOffer(got);
  };
  const install = async (o: PluginOffer, places: Place[]) => {
    setOffer(null);
    const done = await window.desktop!.pluginInstall!(o.token, places);
    if (done.error !== undefined) setErrors([done.error]); else ed.say(o.old ? `${o.name} is updated` : `${o.name} is installed`, true);
  };
  return {
    take,
    /** From a file, or straight from the folder in which a plugin is made. */
    choose: (kind: 'file' | 'folder') => take(window.desktop!.pluginChoose!(kind)),
    dialogs: (
      <>
        {offer && <Ask offer={offer} onClose={() => setOffer(null)} onInstall={(places) => void install(offer, places)} />}
        {!!errors.length && <Wrong errors={errors} onClose={() => setErrors([])} />}
      </>
    ),
  };
}

function useBox() {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close(); }, []);
  return box;
}

/** What people should know before they say yes. The main button is the safe one. */
function Ask({ offer: o, onClose, onInstall }: { offer: PluginOffer; onClose(): void; onInstall(places: Place[]): void }) {
  const box = useBox();
  // An update keeps where the old one is used. A new plugin begins everywhere that it can work.
  const [places, setPlaces] = useState<Place[]>(o.places.length ? o.places : o.can);
  const pages = o.count.panels + o.count.sources > 0;
  return (
    <dialog ref={box} className="dialog" aria-label={`Install ${o.name}?`} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dialog__box">
        <header className="dialog__head"><h2>Install {o.name}?</h2><IconButton icon="x" label="Close" size={16} onClick={onClose} /></header>
        <p className="dialog__facts">{o.old ? `Version ${o.version} in place of ${o.old}` : `Version ${o.version}`}{o.by && ` by ${o.by}`}. {o.about}</p>
        {counted(o.count) && <p className="dialog__facts">It adds {counted(o.count)}.</p>}
        {o.full ? <Note bad>This plugin can read your files and use the internet. Install it only if you trust who made it.</Note>
          : pages ? <Note>This plugin can use the internet and control your studio. It cannot read your files.</Note>
            : <p className="dialog__facts">It only changes pictures and sound. It cannot read your files or use the internet.</p>}
        <span className="caption">Where you use it</span>
        {PLACES.map(([id, , use]) => (o.can.includes(id)
          ? <SwitchRow key={id} label={use} on={places.includes(id)} onChange={(on) => setPlaces(switched(places, id, on))} />
          : <p key={id} className="hint">It has nothing for video editing. Sources, panels, platforms and programs work while you record.</p>))}
        <div className="dialog__foot">
          <Button disabled={!places.length} title={places.length ? undefined : 'Choose where you use it'} onClick={() => onInstall(places)}>{o.old ? 'Update' : 'Install'}</Button>
          <Button variant="primary" onClick={onClose}>Do not install</Button>
        </div>
      </div>
    </dialog>
  );
}

function Wrong({ errors, onClose }: { errors: string[]; onClose(): void }) {
  const box = useBox();
  return (
    <dialog ref={box} className="dialog" aria-label="This plugin cannot be used" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dialog__box">
        <header className="dialog__head"><h2>This plugin cannot be used</h2><IconButton icon="x" label="Close" size={16} onClick={onClose} /></header>
        <ul className="plug__errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        <div className="dialog__foot"><Button variant="primary" onClick={onClose}>Close</Button></div>
      </div>
    </dialog>
  );
}

/** Every plugin that is there. `show`: only these. `extra`: one more control in the head of a row, as an update. */
export function PluginRows({ ed, show, extra }: { ed: Editor; show?(p: PluginInfo): boolean; extra?(p: PluginInfo): ReactNode }) {
  usePlugins();
  const list = usePluginList();
  if (!list) return null;
  const rows = (locked: boolean) => list.plugins.filter((p) => p.locked === locked && (!show || show(p))).map((p) => <PluginRow key={p.id} ed={ed} p={p} safe={!!list.safe} extra={extra?.(p)} />);
  const added = rows(false);
  const fixed = rows(true);
  return (
    <div className="plugs">
      {list.safe && <Note>{list.safe === 'crash' ? 'OneClick closed in the middle of its last start, so only the essentials were loaded this time. Switch off the one that you do not trust, then start again.' : 'OneClick was started with the essentials only. Your other plugins are back at the next start.'}</Note>}
      <h3 className="caption">Added by you</h3>
      {added.length ? added : <p className="hint">{show ? 'No plugin that you added fits.' : 'No other plugin is installed.'}</p>}
      {!!fixed.length && <h3 className="caption">Essentials</h3>}
      {!!fixed.length && <p className="hint">They are a part of OneClick. They are always on and cannot be removed.</p>}
      {fixed}
    </div>
  );
}

function PluginRow({ ed, p, safe, extra }: { ed: Editor; p: PluginInfo; safe: boolean; extra?: ReactNode }) {
  const [sure, setSure] = useState(false);
  const [speeds, setSpeeds] = useState<{ name: string; ms: number }[] | null>(null);
  useEffect(() => setSpeeds(null), [p.stamp]);
  const run = async (work: Promise<Answer>) => { const { error } = await work; if (error) ed.say(error); };
  const drawn = p.on && p.things ? [...p.things.effects, ...p.things.moves] : [];
  const test = () => setSpeeds(drawn.flatMap((d) => { const ms = measured(d.id); return ms === null ? [] : [{ name: d.name, ms }]; }));
  const stopped = p.on && (p.program === 'failed' || p.program === 'ended');
  const nameOf = (id: string) => Object.values(p.things ?? {}).flat().find((t) => t.id === id)?.name ?? id;
  return (
    <article className="plug" aria-label={p.name}>
      <header className="plug__head">
        {p.icon && p.on ? <img className="plug__icon" src={addressOf(p.id, p.icon)} alt="" /> : <span className="plug__icon"><Icon name="plugin" size={16} /></span>}
        <div className="plug__name">
          <b>{p.name}</b>
          <span>{[p.version, p.by && `by ${p.by}`, p.linked && 'from a folder'].filter(Boolean).join(' · ')}</span>
        </div>
        {extra}
        {!!drawn.length && <IconButton icon="speed" label="Test the speed" size={14} onClick={test} />}
        {p.locked && <span className="plug__lock"><Icon name="lock" size={12} /> Essential</span>}
        {!p.locked && <IconButton icon="trash" label={`Remove ${p.name}`} size={14} onClick={() => setSure(true)} />}
      </header>
      {p.about && <p className="hint">{p.about}</p>}
      {p.things && counted(countOf(p.things)) && <p className="hint">{counted(countOf(p.things))}</p>}
      {p.full && <p className="plug__full"><Icon name="warn" size={12} /> Full access: its program can read your files and use the internet</p>}
      {!p.locked && p.things && (
        <div className="plug__places">
          {PLACES.map(([id, , use]) => (p.can.includes(id)
            ? <label key={id}><Switch label={`${use}: ${p.name}`} on={p.places.includes(id)} onChange={(on) => void run(window.desktop!.pluginPlaces!(p.id, switched(p.places, id, on)))} /><span>{use}</span></label>
            : <span key={id}>It has nothing for video editing</span>))}
        </div>
      )}
      {sure && (
        <div className="plug__sure">
          <span>{p.linked ? 'Remove it? Its folder stays on your computer.' : 'Remove it? Projects that use it keep their settings.'}</span>
          <Button onClick={() => setSure(false)}>Keep it</Button>
          <Button variant="danger" onClick={() => { setSure(false); void run(window.desktop!.pluginRemove!(p.id)); }}>Remove</Button>
        </div>
      )}
      {speeds && <dl className="plug__speeds">{speeds.map((s) => <div key={s.name}><dt>{s.name}</dt><dd className={s.ms > SLOW ? 'is-slow' : ''}>{s.ms.toFixed(1)} ms{s.ms > SLOW && ', slow'}</dd></div>)}</dl>}
      {!!p.errors.length && <Note bad>{p.errors.join('. ')}</Note>}
      {troublesOf(p.id).map((t) => <Note key={t.id} bad>{nameOf(t.id)}: {t.text}</Note>)}
      {stopped && !safe && <><Note bad>Its program stopped. {p.why}</Note><div><Button icon="restore" onClick={() => void run(window.desktop!.pluginAgain!(p.id))}>Start again</Button></div></>}
    </article>
  );
}

/** For when a plugin breaks the app. */
export function PluginSafe() {
  const list = usePluginList();
  return <Switch label="Start without plugins once" on={!!list?.next} onChange={(on) => void window.desktop!.pluginsSafe!(on)} />;
}
