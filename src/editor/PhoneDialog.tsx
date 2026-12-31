// Connects CreatorCam on the phone: shows the code to scan, and what the phone is sending.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import qrcode from 'qrcode-generator';
import { Note, Button, IconButton, Segmented } from './ui';
import type { Editor } from './useEditor';

/** Where people get CreatorCam. main.cjs opens only this address in the browser of the computer. */
export const GET_APP = 'https://github.com/Nitishroy-7033/CreatorCam/releases/latest';
const APP = ['get', 'have'] as const;
const APP_NAME = { get: 'Get the app', have: 'I have the app' };
const KNOWN = 'video-editor:has-creatorcam';
const SEND = ['Put the phone and this computer in the same Wi-Fi.', 'In CreatorCam, tap Scan and point the phone at this code.', 'Send a project from the Studio. It opens here.'];

/** Only the desktop app can receive over Wi-Fi. */
export function PhoneButton({ ed }: { ed: Editor }) {
  const [open, setOpen] = useState(false);
  if (!window.desktop?.linkOpen) return null;
  return (
    <>
      <IconButton icon="phone" label="Connect phone" size={15} onClick={() => setOpen(true)} />
      {open && <PhoneDialog ed={ed} onClose={() => setOpen(false)} />}
    </>
  );
}

/** One path for all dark squares, with the empty border that a scanner needs. */
function useCode(text?: string) {
  return useMemo(() => {
    if (!text) return null;
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { d, side: n + 8 };
  }, [text]);
}

export function PhoneDialog({ ed, onClose, onOff, steps = SEND, children }: {
  ed: Editor; onClose(): void; onOff?(): void;
  /** What to do on the phone, one after the other, when it is not for sending a project. */
  steps?: string[];
  /** Choices above the code. */
  children?: ReactNode;
}) {
  const { link, phone, incoming, startLink, stopLink } = ed.phoneLink;
  const box = useRef<HTMLDialogElement>(null);
  // Who had a phone connected has the app. Everybody else is asked first.
  const [app, setApp] = useState<(typeof APP)[number]>(() => (phone || ed.live.phones.length || localStorage.getItem(KNOWN) ? 'have' : 'get'));
  const choose = (v: (typeof APP)[number]) => { setApp(v); if (v === 'have') localStorage.setItem(KNOWN, '1'); };
  useEffect(() => { if (phone || ed.live.phones.length) choose('have'); }, [phone, ed.live.phones.length]);
  const get = app === 'get';
  // A linked phone needs no code. It comes back for a second phone or with a new code.
  const [more, setMore] = useState(false);
  const linked = !get && !!phone && !more;
  const code = useCode(get ? GET_APP : link?.url);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  // The addresses of the computer may have changed since the app started.
  useEffect(() => { void startLink(); }, [startLink]);

  return (
    <dialog ref={box} className="dialog" aria-label="Connect phone" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Connect phone</h2>
          <IconButton icon="x" label="Close" size={16} onClick={onClose} />
        </header>
        <Segmented label="CreatorCam" options={APP} value={app} render={(v) => APP_NAME[v]} onChange={choose} />
        {!get && children}
        {!linked && <ol className="phonesteps">
          {(get ? ['Scan this code with the camera of your Android phone.', 'Download CreatorCam and install it.', 'Come back here and choose "I have the app".'] : steps).map((step) => <li key={step}>{step}</li>)}
        </ol>}
        {linked ? null : code ? (
          <svg className="phonecode" viewBox={`0 0 ${code.side} ${code.side}`} role="img" aria-label={get ? 'Code to get CreatorCam' : 'Code for the phone'} shapeRendering="crispEdges"><path d={code.d} /></svg>
        ) : <p className="hint">Getting ready…</p>}
        {incoming ? (
          <div className="stack" role="status">
            <span>{incoming.opening ? `Opening "${incoming.title}"` : `Receiving "${incoming.title}"`}</span>
            <progress className="dialog__bar" value={incoming.opening ? undefined : incoming.done} max={incoming.total || 1} aria-label="Progress" />
          </div>
        ) : phone && <Note role="status">Connected with {phone}</Note>}
        {!get && <p className="hint">If the computer asks, allow OneClick in private networks. Everything goes straight from the phone to this computer.</p>}
        <footer className="dialog__foot">
          {get ? (
            <>
              <Button icon="web" onClick={() => window.open(GET_APP)}>Open the download page</Button>
              <Button variant="primary" onClick={() => choose('have')}>I have the app</Button>
            </>
          ) : (
            <>
              {!!phone && <Button active={more} onClick={() => setMore(!more)}>{more ? 'Hide the code' : 'Show the code'}</Button>}
              <Button title="Phones that used the old code cannot connect any more" onClick={() => { setMore(true); void startLink(true); }}>New code</Button>
              <Button onClick={() => { void stopLink(); onOff?.(); onClose(); }}>Turn off</Button>
            </>
          )}
        </footer>
      </div>
    </dialog>
  );
}
