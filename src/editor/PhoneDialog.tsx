// Connects CreatorCam on the phone: shows the code to scan, and what the phone is sending.
import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Button, IconButton } from './ui';
import type { Editor } from './useEditor';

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

export function PhoneDialog({ ed, onClose }: { ed: Editor; onClose(): void }) {
  const { link, phone, incoming, startLink, stopLink } = ed.phoneLink;
  const box = useRef<HTMLDialogElement>(null);
  const code = useCode(link?.url);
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
        <p className="dialog__facts">Open CreatorCam on your phone, choose Scan and point it at this code. Then a project in the Studio can be sent here.</p>
        {code ? (
          <svg className="phonecode" viewBox={`0 0 ${code.side} ${code.side}`} role="img" aria-label="Code for the phone" shapeRendering="crispEdges"><path d={code.d} /></svg>
        ) : <p className="hint">Getting ready…</p>}
        {incoming ? (
          <div className="stack" role="status">
            <span>{incoming.opening ? `Opening "${incoming.title}"` : `Receiving "${incoming.title}"`}</span>
            <progress className="dialog__bar" value={incoming.opening ? undefined : incoming.done} max={incoming.total || 1} aria-label="Progress" />
          </div>
        ) : phone && <p className="note" role="status">Connected with {phone}</p>}
        <p className="hint">Both need the same Wi-Fi. If Windows asks, allow OneClick in private networks. Files go straight from the phone to this computer, encrypted.</p>
        <footer className="dialog__foot">
          <Button title="Phones that used the old code cannot connect any more" onClick={() => void startLink(true)}>New code</Button>
          <Button onClick={() => { void stopLink(); onClose(); }}>Turn off</Button>
        </footer>
      </div>
    </dialog>
  );
}
