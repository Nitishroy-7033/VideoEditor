// Settings > Phone desk, and the question when a new phone wants to control OneClick.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQrCode } from '../../components/qrCode';
import { Button, IconButton, Note, Segmented, Switch } from '../../editor/ui';
import { chatsNow, keepChats, kickChannel, twitchChannel, youtubeId } from '../live';
import { DeskGrid, DeskTools } from './DeskGrid';
import { DeskProps } from './DeskProps';
import { usable, type Side, type Tile } from './grid';
import { switchDesk, useDesk } from './store';

export function DeskSwitch() {
  const desk = useDesk();
  return <Switch label="Phone desk" on={!!desk?.on} onChange={switchDesk} />;
}
export function DeskProblem() {
  const desk = useDesk();
  return desk?.on && desk.why ? <Note bad>{desk.why}</Note> : null;
}

export function DeskConnect() {
  const desk = useDesk();
  const [code, setCode] = useState<{ url: string; until: number } | null>(null);
  const [left, setLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const picture = useQrCode(code?.url);
  const known = useRef(0);
  const asking = !!desk?.question;
  const count = desk?.phones.length ?? 0;
  useEffect(() => {
    if (!code) return;
    const tick = () => { const s = Math.ceil((code.until - Date.now()) / 1000); setLeft(s); if (s <= 0) setCode(null); };
    tick();
    const timer = setInterval(tick, 500);
    return () => { clearInterval(timer); window.desktop!.deskNoCode!(); };
  }, [code]);
  // The code works once. So it goes as soon as a phone has used it.
  useEffect(() => { if (asking || count > known.current) setCode(null); known.current = count; }, [asking, count]);
  if (!desk?.on) return <div className="stack"><p className="hint">Switch the phone desk on to get its address.</p><div className="recview__acts"><Button icon="phone" onClick={() => switchDesk(true)}>Switch it on</Button></div></div>;
  if (!desk.running || !desk.hosts.length) return null;
  const address = `http://${desk.hosts[0]}:${desk.port}`;
  const head = (
    <div className="stack">
      <p>The address of the desk is <span className="mono">{address}</span></p>
      <p className="hint">A phone that you allowed opens it again with this address. A new phone or browser needs a code first.</p>
      <div className="recview__acts">
        <Button icon="popout" onClick={() => void window.desktop!.deskOpen!()}>Open in the browser</Button>
        <Button icon="copy" onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true), () => {})}>{copied && !code ? 'Copied' : 'Copy the address'}</Button>
        {!(code && picture) && <Button icon="phone" onClick={() => { setCopied(false); void window.desktop!.deskCode!().then(setCode); }}>Show a code</Button>}
      </div>
    </div>
  );
  if (!code || !picture) return head;
  return (
    <>{head}
    <div className="deskcode">
      <svg className="phonecode" viewBox={`0 0 ${picture.side} ${picture.side}`} role="img" aria-label="Code for the phone" shapeRendering="crispEdges"><path d={picture.d} /></svg>
      <div className="stack">
        <p>Scan it with the camera of the phone. It works once, for {left} more seconds.</p>
        <p className="hint">The address is <span className="mono">{desk.hosts[0]}:{desk.port}</span>. If Windows asks, allow OneClick in private networks.</p>
        <div className="recview__acts"><Button icon="copy" onClick={() => void navigator.clipboard.writeText(code.url).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy the link'}</Button><Button onClick={() => setCode(null)}>Hide the code</Button></div>
      </div>
    </div>
    </>
  );
}

/** The same chats as in the Chat panel of Record and Go live. The phones get their lines while one of them is open. */
export function DeskChats() {
  const [text, setText] = useState(() => { const c = chatsNow(); return { twitch: c.twitch ?? '', youtube: c.youtube ? `https://youtu.be/${c.youtube}` : '', kick: c.kick ?? '' }; });
  const [saved, setSaved] = useState(false);
  const bad = { twitch: !!text.twitch.trim() && !twitchChannel(text.twitch), youtube: !!text.youtube.trim() && !youtubeId(text.youtube), kick: !!text.kick.trim() && !kickChannel(text.kick) };
  const save = () => {
    if (bad.twitch || bad.youtube || bad.kick) return;
    keepChats({ ...chatsNow(), twitch: twitchChannel(text.twitch) ?? undefined, youtube: youtubeId(text.youtube) ?? undefined, kick: kickChannel(text.kick) ?? undefined });
    setSaved(true);
  };
  const type = (k: 'twitch' | 'youtube' | 'kick', v: string) => { setSaved(false); setText({ ...text, [k]: v }); };
  return (
    <div className="stack">
      <input className="textline" aria-label="Twitch channel" placeholder="Twitch channel or its link" spellCheck={false} value={text.twitch} onChange={(e) => type('twitch', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {bad.twitch && <Note bad>This is not a name of a Twitch channel.</Note>}
      <input className="textline" aria-label="Link of the YouTube live video" placeholder="Link of the YouTube live video" spellCheck={false} value={text.youtube} onChange={(e) => type('youtube', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {bad.youtube && <Note bad>This is not a link of a YouTube video.</Note>}
      <input className="textline" aria-label="Kick channel" placeholder="Kick channel or its link" spellCheck={false} value={text.kick} onChange={(e) => type('kick', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {bad.kick && <Note bad>This is not a name of a Kick channel.</Note>}
      <div className="recview__acts"><Button icon={saved ? 'check' : 'chat'} disabled={bad.twitch || bad.youtube || bad.kick} onClick={save}>{saved ? 'Saved' : 'Use these chats'}</Button></div>
    </div>
  );
}

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
export function DeskPhones() {
  const desk = useDesk();
  if (!desk?.phones.length) return <p className="hint">No phone is allowed yet.</p>;
  return (
    <ul className="deskphones">
      {desk.phones.map((p) => (
        <li key={p.id}>
          <span className="stack"><b>{p.name}</b><span className="hint">Allowed on {day(p.made)}. {p.here ? 'Connected now' : 'Not connected'}</span></span>
          <Button icon="trash" title={`Remove ${p.name}`} onClick={() => window.desktop!.deskRemove!(p.id)}>Remove</Button>
        </li>
      ))}
    </ul>
  );
}

const SIDES = ['p', 'l'] as const;
/** The same grid as on the phone. Each change is sent to the phones at once. */
export function DeskLayoutEditor() {
  const desk = useDesk();
  const [side, setSide] = useState<Side>('p');
  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const layouts = useMemo(() => usable(desk?.layouts), [desk?.layouts]);
  useEffect(() => { if (!note) return; const timer = setTimeout(() => setNote(''), 3500); return () => clearTimeout(timer); }, [note]);
  if (!desk) return null;
  const change = (next: Tile[]) => window.desktop!.deskLayouts!({ ...layouts, [side]: next });
  const open = layouts[side].find((t) => t.id === chosen);
  const all = { side, tiles: layouts[side], data: { view: desk.view, chat: [], clock: 0, act: () => {} }, onChange: change, say: setNote };
  return (
    <div className="deskedit">
      <div className="deskedit__bar">
        <Segmented label="How the phone is held" options={SIDES} value={side} render={(v) => (v === 'p' ? 'Upright' : 'On its side')} onChange={setSide} />
        <span className="grow" />
        <DeskTools key={side} {...all} />
      </div>
      <div className="deskedit__work">
        <div className={`deskedit__phone deskedit__phone--${side}`}><DeskGrid {...all} chosen={open?.id} onChoose={setChosen} /></div>
        {open ? <DeskProps tile={open} tiles={layouts[side]} view={desk.view} onChange={change} onClose={() => setChosen(null)} /> : <p className="hint deskedit__nothing">Press the gear of a part to change its name, color and what it shows.</p>}
      </div>
      <p className="hint" role="status">{note || (desk.view ? 'Drag a part to move it, or its corner to change its size.' : 'Drag a part to move it. Open Record or Go live to add buttons for your own scenes and sounds.')}</p>
    </div>
  );
}

/** Over everything else, also over the settings. */
export function DeskAsk() {
  const question = useDesk()?.question;
  return question ? <Ask key={question.n} {...question} /> : null;
}
function Ask({ n, name, number }: { n: number; name: string; number: string }) {
  const box = useRef<HTMLDialogElement>(null);
  const answer = (yes: boolean) => window.desktop!.deskAnswer!(n, yes);
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close(); }, []);
  return (
    <dialog ref={box} className="dialog" aria-label="Allow this phone?" onCancel={(e) => { e.preventDefault(); answer(false); }}>
      <div className="dialog__box">
        <header className="dialog__head"><h2>Allow this phone?</h2><IconButton icon="x" label="Refuse and close" size={16} onClick={() => answer(false)} /></header>
        <p>"{name}" in your network wants to control OneClick. Allow it only if the phone shows this number:</p>
        <strong className="deskhello__number">{number}</strong>
        <footer className="dialog__foot"><Button onClick={() => answer(false)}>Refuse</Button><Button variant="primary" onClick={() => answer(true)}>Allow</Button></footer>
      </div>
    </dialog>
  );
}
