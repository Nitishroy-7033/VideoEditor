// A phone as a source: choose what it is for, connect it with the code, and it comes into the scene by itself.
import { useEffect, useRef, useState } from 'react';
import { PhoneDialog } from '../../editor/PhoneDialog';
import type { Source } from '../../editor/sources';
import { Button, Note, Segmented } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { canUse, keepUse, lastUse, PHONE_USES, usedAs, type PhoneUse } from './phoneUse';
import type { Record_ } from './useRecord';

const USE_NAME: Record<PhoneUse, string> = { both: 'Video and audio', video: 'Video', audio: 'Audio' };
const ADDED: Record<PhoneUse, string> = { both: 'with its video and audio', video: 'with its video only', audio: 'with its audio only' };

const STEPS = ['Put the phone and this computer in the same Wi-Fi.', 'In CreatorCam, tap Scan and point the phone at this code.', 'In its settings, open Video and switch on "Live in OneClick". The phone is added here by itself.'];

export function usePhoneSource(ed: Editor, rec: Record_) {
  const [use, setUse] = useState(lastUse);
  const [asking, setAsking] = useState(false);
  /** The phones that were live when the code was opened. The next other one is the phone that is waited for, also when the code is closed by then. */
  const before = useRef<string[] | null>(null);
  const phones = ed.studio.sources.filter((s) => s.kind === 'phone');
  const isUsed = (s: Source) => rec.tracks.some((t) => t.source!.device === s.id);
  const add = (s: Source) => {
    if (!canUse(s, use)) return ed.say(`${s.name} sends no video`);
    if (!rec.add(usedAs(s, use))) return;
    before.current = null;
    setAsking(false);
    ed.say(`${s.name} is added, ${ADDED[use]}`, true);
  };
  const { link } = ed.phoneLink;
  useEffect(() => {
    if (!before.current || rec.busy) return;
    const fresh = phones.find((s) => s.state === 'on' && !before.current!.includes(s.id));
    if (!fresh) return;
    before.current = null;
    setAsking(false);
    if (!isUsed(fresh)) add(fresh);
  });
  return {
    use, setUse: (v: PhoneUse) => { setUse(v); keepUse(v); }, phones, isUsed, add, asking, linked: link ? ed.phoneLink.phone : null,
    connect: () => { before.current = phones.filter((s) => s.state === 'on').map((s) => s.id); setAsking(true); },
    close: () => setAsking(false),
    /** The phone link is switched off, so nothing is waited for. */
    off: () => { before.current = null; },
  };
}
type PhoneSource = ReturnType<typeof usePhoneSource>;

/** The page "Phone" in the menu of the sources. Everything else is in the window with the code. */
export function PhoneChoices({ phone, busy, onClose }: { phone: PhoneSource; busy: boolean; /** Closes the menu. */ onClose(): void }) {
  if (!window.desktop?.linkOpen) return <Note>A phone can connect only to the desktop app.</Note>;
  return (
    <div className="recview__phone">
      <Button icon="phone" disabled={busy} onClick={() => { onClose(); phone.connect(); }}>Connect phone</Button>
      <p className="hint">{phone.linked && !phone.phones.length ? `${phone.linked} is linked, but not live. In CreatorCam, open the settings, Video, and switch on "Live in OneClick".` : 'Use the camera or the microphone of your phone. The next window shows how, also when you do not have the app yet.'}</p>
    </div>
  );
}

/** The window: what the phone is used for, the phones that are live already, and the code for another one. It closes by itself when a phone is added. */
export function PhoneConnect({ ed, phone }: { ed: Editor; phone: PhoneSource }) {
  if (!phone.asking) return null;
  const ready = phone.phones.filter((s) => s.state === 'on' && !phone.isUsed(s));
  const opening = phone.phones.filter((s) => s.state !== 'on');
  return (
    <PhoneDialog ed={ed} onClose={phone.close} onOff={phone.off} steps={STEPS}>
      <div className="stack">
        <span className="caption">Use the phone for</span>
        <Segmented label="Use the phone for" options={PHONE_USES} value={phone.use} render={(v) => USE_NAME[v]} onChange={phone.setUse} />
        {ready.map((s) => <Button key={s.id} icon="phone" onClick={() => phone.add(s)}>Add {s.name}</Button>)}
        {opening.map((s) => <p key={s.id} className="hint" role="status">Waiting for the picture of {s.name}…</p>)}
        {phone.linked && !ready.length && !opening.length && <Note role="status">{phone.linked} is linked, but sends no picture yet. In CreatorCam, open the settings, Video, and switch on "Live in OneClick".</Note>}
      </div>
    </PhoneDialog>
  );
}
