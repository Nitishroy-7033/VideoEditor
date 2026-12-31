// The page on the phone: connects, asks for a code when it has none, and shows the layout for the way the phone is held.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppLogo } from '../../components/Icon';
import { Button, IconButton, Note } from '../../editor/ui';
import { keepAwake } from './awake';
import { DeskGrid, DeskTools } from './DeskGrid';
import { DeskProps } from './DeskProps';
import { usable, type Side, type Tile } from './grid';
import { act, connect, keepLayouts, linkNow, say, secretIn, showing, watchLink } from './link';

const query = matchMedia('(orientation: landscape)');
const useSide = (): Side => useSyncExternalStore((cb) => { query.addEventListener('change', cb); return () => query.removeEventListener('change', cb); }, () => (query.matches ? 'l' : 'p'));
const useSeen = () => useSyncExternalStore((cb) => { document.addEventListener('visibilitychange', cb); return () => document.removeEventListener('visibilitychange', cb); }, () => !document.hidden);
const useFull = () => useSyncExternalStore((cb) => { document.addEventListener('fullscreenchange', cb); return () => document.removeEventListener('fullscreenchange', cb); }, () => !!document.fullscreenElement);

function Welcome({ why }: { why: string }) {
  const [text, setText] = useState('');
  const secret = secretIn(text);
  return (
    <main className="deskhello">
      <AppLogo size={64} />
      <h1>Connect to OneClick</h1>
      {why && <Note bad role="alert">{why}</Note>}
      <p>On the computer, open Settings, then Phone desk. Switch it on, press "Show a code", and scan it with the camera of this phone.</p>
      <input className="textline" aria-label="Link of the code" placeholder="Or paste the link of the code here" spellCheck={false} autoCapitalize="none" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && secret) connect(secret); }} />
      <Button variant="primary" disabled={!secret} onClick={() => connect(secret)}>Connect</Button>
    </main>
  );
}

export function DeskPage() {
  const link = useSyncExternalStore(watchLink, linkNow);
  const side = useSide();
  const seen = useSeen();
  const full = useFull();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const layouts = useMemo(() => usable(link.layouts), [link.layouts]);
  const tiles = layouts[side];
  const ready = link.stage === 'in';

  const wanted = seen && ready ? ['picture', 'chat'].filter((k) => tiles.some((t) => t.kind === k)).join() : '';
  useEffect(() => { showing(wanted ? wanted.split(',') : []); }, [wanted]);
  useEffect(() => {
    if (!link.said.text) return;
    setNote(link.said.text);
    const timer = setTimeout(() => setNote(''), 3500);
    return () => clearTimeout(timer);
  }, [link.said]);
  // A browser plays a video only after a touch.
  useEffect(() => { addEventListener('pointerup', keepAwake); return () => removeEventListener('pointerup', keepAwake); }, []);

  if (link.stage === 'new') return <Welcome why={link.why} />;
  if (link.stage === 'asking') return (
    <main className="deskhello" role="status">
      <AppLogo size={64} />
      <h1>Allow this phone on the computer</h1>
      <strong className="deskhello__number">{link.number}</strong>
      <p>The computer shows the same number. Press "Allow" there.</p>
    </main>
  );
  const change = (next: Tile[]) => keepLayouts({ ...layouts, [side]: next });
  const open = editing && ready ? tiles.find((t) => t.id === chosen) : undefined;
  const data = { view: ready ? link.view : null, picture: link.picture, chat: link.chat, clock: link.clock, act };
  const tools = { side, tiles, data, say };
  return (
    <main className="deskpage">
      <header className="deskpage__bar">
        <span className={`deskpage__state ${ready ? 'is-on' : ''}`} role="status"><span className="ellipsis">{ready ? (link.view ? 'Connected' : 'Open Record or Go live') : link.why || 'Looking for the computer'}</span></span>
        {editing && ready && <DeskTools {...tools} onChange={change} />}
        {!editing && document.fullscreenEnabled && <IconButton icon={full ? 'shrink' : 'expand'} label={full ? 'Leave full screen' : 'Full screen'} onClick={() => void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})} />}
        <Button icon={editing ? 'check' : 'pencil'} active={editing} disabled={!ready} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</Button>
      </header>
      <DeskGrid {...tools} onChange={editing && ready ? change : undefined} chosen={open?.id} onChoose={setChosen} />
      {open && <DeskProps tile={open} tiles={tiles} view={data.view} onChange={change} onClose={() => setChosen(null)} />}
      {note && <div className="desknote" role="alert">{note}</div>}
    </main>
  );
}
