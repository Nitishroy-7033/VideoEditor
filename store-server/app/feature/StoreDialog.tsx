// The plugin store: a pop-up with the plugins of the store server and with the installed ones.
// A plugin is installed for the recording workspace, for the video editing workspace, or for both.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Button, IconButton, MenuItem, Note, Pop, Search, Segmented, Tabs } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import type { Place, PluginInfo, StorePlugin } from '../../platform/desktop';
import { counted, PLACES, PluginRows, usePluginInstall, usePluginList } from '../plugins';
import { fits, shortAddress, sizeText, stepOf, updateFor } from './catalog';
import { closeStore, hasStore, openStore, useCatalog, useStoreOpen, useStoreState, useStoreVersions, type StoreTab } from './state';

type Where = 'all' | Place;
const WHERE: readonly Where[] = ['all', 'record', 'edit'];
const whereName = (w: Where) => (w === 'all' ? 'All' : PLACES.find(([id]) => id === w)![1]);
const PLACE_ICON: Record<Place, string> = { record: 'live', edit: 'scissors' };

/** Mounted once in App. It shows nothing until `openStore` is called. */
export function PluginStore({ ed }: { ed: Editor }) {
  const tab = useStoreOpen();
  return tab && hasStore() ? <Store ed={ed} first={tab} /> : null;
}

/** Opens the store. `bar`: in the look of the top bar of the editor. Nothing outside the desktop app. */
export function StoreButton({ bar, disabled }: { bar?: boolean; disabled?: boolean }) {
  if (!hasStore()) return null;
  if (bar) return <button type="button" className="topbar__btn topbar__btn--line" aria-label="Plugins" title="Plugin store: install plugins, and choose where each one works" disabled={disabled} onClick={() => openStore()}><Icon name="plugin" size={14} /> <span>Plugins</span></button>;
  return <Button icon="plugin" title="Install plugins, and choose where each one works" disabled={disabled} onClick={() => openStore()}>Plugins</Button>;
}

function Store({ ed, first }: { ed: Editor; first: StoreTab }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close(); }, []);
  const [tab, setTab] = useState<StoreTab>(first);
  const [search, setSearch] = useState('');
  // It begins with the workspace from which it was opened: that is where people want the plugin.
  const [where, setWhere] = useState<Where>(ed.recordView ? 'record' : 'edit');
  const [getting, setGetting] = useState<string | null>(null);
  const list = usePluginList();
  const installed = list?.plugins ?? [];
  const catalog = useCatalog(search, where === 'all' ? undefined : where);
  const inStore = useStoreVersions(installed.filter((p) => !p.locked && !p.linked).map((p) => p.id), installed.map((p) => `${p.id}@${p.version}`).join());
  const [store] = useStoreState();
  const install = usePluginInstall(ed);

  /** Downloads a plugin and asks before it is installed. */
  const get = async (s: Pick<StorePlugin, 'id' | 'version'>) => {
    if (getting) return;
    setGetting(s.id);
    await install.take(window.desktop!.storeOffer!(s.id, s.version));
    setGetting(null);
  };
  const shownRows = installed.filter((p) => fits(p, search, where));
  const updates = shownRows.filter((p) => updateFor(p, inStore)).length;

  return (
    <dialog ref={box} className="dialog store" aria-label="Plugin store" onCancel={(e) => { e.preventDefault(); closeStore(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) closeStore(); }}>
      <div className="store__box">
        <header className="store__head">
          <Icon name="plugin" size={16} />
          <h2>Plugin store</h2>
          <Search label="Search plugins" value={search} onChange={setSearch} />
          <IconButton icon="x" label="Close" size={16} onClick={closeStore} />
        </header>
        <div className="store__bar">
          <Tabs tabs={[['update', 'available', catalog.state === 'ready' ? `Available · ${catalog.total}` : 'Available'], ['check', 'installed', `Installed · ${shownRows.length}${updates ? `, ${updates} to update` : ''}`]]} value={tab} onChange={(t) => setTab(t as StoreTab)} />
          <Segmented label="Where it works" options={WHERE} value={where} render={whereName} onChange={setWhere} />
        </div>

        {tab === 'available' ? (
          <div className="store__list" role="tabpanel" aria-label="Available">
            {catalog.state === 'failed' && (
              <div className="store__wide">
                <Note bad role="alert">{catalog.error}</Note>
                <div><Button icon="restore" onClick={catalog.again}>Try again</Button></div>
              </div>
            )}
            {catalog.state === 'looking' && !catalog.items.length && <p className="hint store__wide" role="status">Looking in the store…</p>}
            {catalog.state === 'ready' && !catalog.items.length && <p className="hint store__wide" role="status">{search.trim() ? `No plugin fits "${search.trim()}".` : where === 'all' ? 'The store has no plugin yet.' : `The store has no plugin for ${whereName(where).toLowerCase()} yet.`}</p>}
            {catalog.items.map((s) => <StoreCard key={s.id} s={s} installed={installed} getting={getting} onGet={() => void get(s)} onShow={() => setTab('installed')} />)}
            {catalog.items.length < catalog.total && catalog.state !== 'failed' && <div className="store__wide"><Button disabled={catalog.state !== 'ready'} onClick={catalog.more}>Show more</Button></div>}
          </div>
        ) : (
          <div className="store__list store__list--rows" role="tabpanel" aria-label="Installed">
            {installed.length && !shownRows.length
              ? <p className="hint" role="status">{search.trim() ? `No installed plugin fits "${search.trim()}".` : `No installed plugin works in ${whereName(where).toLowerCase()}.`}</p>
              : <PluginRows ed={ed} show={(p) => fits(p, search, where)} extra={(p) => { const s = updateFor(p, inStore); return s && <Button disabled={!!getting} onClick={() => void get(s)}>{getting === p.id ? 'Getting it…' : `Update to ${s.version}`}</Button>; }} />}
          </div>
        )}

        <footer className="store__foot">
          <span>{store ? `The store at ${shortAddress(store.address)}` : ''}</span>
          <Pop label="Add a plugin from your computer" className="btn btn--soft" button={<><Icon name="folder" size={16} />From your computer</>}>
            <MenuItem icon="openFile" onClick={() => void install.choose('file')}>From a file</MenuItem>
            <MenuItem icon="folder" onClick={() => void install.choose('folder')}>From a folder, for makers</MenuItem>
          </Pop>
        </footer>
      </div>
      {install.dialogs}
    </dialog>
  );
}

function StoreCard({ s, installed, getting, onGet, onShow }: { s: StorePlugin; installed: PluginInfo[]; getting: string | null; onGet(): void; onShow(): void }) {
  const step = stepOf(s, installed);
  const have = installed.find((p) => p.id === s.id);
  return (
    <article className="store__card" aria-label={s.name}>
      <header className="plug__head">
        <span className="plug__icon"><Icon name="plugin" size={16} /></span>
        <div className="plug__name">
          <b>{s.name}</b>
          <span>{[s.version, s.by && `by ${s.by}`, sizeText(s.size)].filter(Boolean).join(' · ')}</span>
        </div>
      </header>
      {s.about && <p className="hint">{s.about}</p>}
      {counted(s.count) && <p className="hint">{counted(s.count)}</p>}
      {s.full && <p className="plug__full"><Icon name="warn" size={12} /> Full access: its program can read your files and use the internet</p>}
      <footer className="store__cardfoot">
        <span className="store__places" aria-label={`Works in: ${PLACES.filter(([id]) => s.places.includes(id)).map(([, name]) => name.toLowerCase()).join(' and ')}`}>
          {PLACES.filter(([id]) => s.places.includes(id)).map(([id, name]) => <span key={id} className="store__place"><Icon name={PLACE_ICON[id]} size={12} />{name}</span>)}
        </span>
        {step === 'install' && <Button disabled={!!getting} onClick={onGet}>{getting === s.id ? 'Getting it…' : 'Install'}</Button>}
        {step === 'update' && <Button disabled={!!getting} onClick={onGet}>{getting === s.id ? 'Getting it…' : `Update to ${s.version}`}</Button>}
        {step === 'installed' && <button type="button" className="link store__done" title="Show it in the installed plugins" onClick={onShow}><Icon name="check" size={12} />Installed</button>}
        {step === 'essential' && <span className="plug__lock"><Icon name="lock" size={12} /> Essential</span>}
        {step === 'linked' && <span className="plug__lock" title={have?.folder}>From your folder</span>}
        {step === 'tooNew' && <span className="plug__lock">Needs a newer OneClick</span>}
      </footer>
    </article>
  );
}

/** For Settings > Plugins. */
export function StoreOpen() {
  return <Button icon="plugin" onClick={() => openStore('installed')}>Open the plugin store</Button>;
}

/** For Settings > Plugins: where the store is. An empty field is the normal store. */
export function StoreAddress({ ed }: { ed: Editor }) {
  const [store, set] = useStoreState();
  const [draft, setDraft] = useState<string | null>(null);
  if (!store) return null;
  const keep = async () => {
    if (draft === null) return;
    const error = await set(draft);
    if (error) { ed.say(error); return; }
    setDraft(null);
    ed.say(draft.trim() ? 'The plugin store has a new address' : 'The normal plugin store is used again', true);
  };
  return (
    <input className="textline store__address" aria-label="Address of the plugin store" placeholder={store.normal} spellCheck={false} maxLength={300}
      value={draft ?? (store.own ? store.address : '')} onChange={(e) => setDraft(e.target.value)} onBlur={() => void keep()}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape' && draft !== null) { e.stopPropagation(); setDraft(null); } }} />
  );
}
