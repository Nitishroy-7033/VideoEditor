// The phone with CreatorCam as a part of this project: the shoot list, and phones as live cameras. See docs/phone-link-plan.md.
import { useEffect, useRef, useState } from 'react';
import { addShot, askForGaps, gapsOf, placeOf, removeShot, updateShot } from '../model/shots';
import type { LivePhone } from './liveTools';
import { PhoneDialog } from './PhoneDialog';
import { Button, IconButton, Section } from './ui';
import { tc, type Editor } from './useEditor';

export function PhonePanel({ ed }: { ed: Editor }) {
  const [asking, setAsking] = useState(false);
  const { link, phone } = ed.phoneLink;
  const can = !!window.desktop?.linkOpen;
  return (
    <div className="pad stack">
      {!can && <p className="note">A phone can connect only to the desktop app.</p>}
      {can && <p className="hint">{phone ? `Connected with ${phone}` : link ? 'Ready. CreatorCam on your phone can connect now' : 'Connect CreatorCam on your phone to use this page.'}</p>}
      {can && <Button icon="phone" onClick={() => setAsking(true)}>{link ? 'Show the code' : 'Connect phone'}</Button>}
      {asking && <PhoneDialog ed={ed} onClose={() => setAsking(false)} />}
      <ShotList ed={ed} />
      {can && <LiveCameras ed={ed} />}
    </div>
  );
}

function ShotList({ ed }: { ed: Editor }) {
  const { project } = ed;
  const list = project.shots ?? [];
  const gaps = gapsOf(project).length;
  const fresh = useRef(false);
  const last = useRef<HTMLOListElement>(null);
  const known = useRef<string[]>([]);
  // A new shot wants its words first.
  useEffect(() => {
    const added = list.find((s) => !known.current.includes(s.id));
    known.current = list.map((s) => s.id);
    if (!fresh.current || !added) return;
    fresh.current = false;
    last.current?.querySelector<HTMLInputElement>(`[data-shot="${added.id}"]`)?.focus();
  }, [list]);
  return (
    <Section title="Shoot list">
      <p className="hint">Videos you still need. In CreatorCam, open Shoot List and record one. It lands at its place here.</p>
      {!!list.length && (
        <ol className="chapters" ref={last}>
          {list.map((s, i) => {
            const { at } = placeOf(project, s);
            return (
              <li key={s.id} className="chapters__row is-shot">
                <button type="button" className="chapters__num" title="Go to the place of this shot" aria-label={`Go to shot ${i + 1}`} onClick={() => ed.engine.seek(at)}>{i + 1}</button>
                <div className="chapters__body">
                  <input className="chapters__name" data-shot={s.id} aria-label={`What to record in shot ${i + 1}`} defaultValue={s.text} key={s.text} maxLength={300} placeholder="What to record"
                    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
                    onBlur={(e) => { const text = e.target.value.trim(); if (text !== s.text) ed.change((p) => updateShot(p, s.id, { text })); }} />
                  <div className="chapters__meta">
                    <span className="chapters__len">{tc(at, false)}</span>
                    {!!s.seconds && <span className="chapters__len" title="The empty space it fills">{s.seconds.toFixed(1)} s</span>}
                    <span className="chapters__tools"><IconButton icon="trash" label="Delete shot" size={14} onClick={() => ed.change((p) => removeShot(p, s.id))} /></span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <Button icon="plus" onClick={() => { fresh.current = true; ed.change((p) => addShot(p, ed.engine.time)); }}>Ask for a shot at the playhead</Button>
      {!!gaps && <Button icon="fitWidth" onClick={() => ed.change(askForGaps)}>{gaps === 1 ? 'Ask for the empty space' : `Ask for all ${gaps} empty spaces`}</Button>}
    </Section>
  );
}

function LiveCameras({ ed }: { ed: Editor }) {
  const { studio } = ed;
  const { phones, turnLive, endLive } = ed.live;
  const ready = phones.filter((p) => p.on).length;
  const busy = !!studio.running || studio.starting || studio.saving;
  const keeps = phones.some((p) => p.records);
  return (
    <Section title="Live cameras">
      {!phones.length && <p className="hint">In CreatorCam, open the settings, Video, and switch on "Live in OneClick". Several phones can film at the same time.</p>}
      {phones.map((p) => <LiveCamera key={p.id} phone={p} busy={busy} onTurn={() => turnLive(p)} onEnd={() => endLive(p.id)} />)}
      {!!phones.length && <Button variant="primary" icon="live" disabled={!ready || busy} onClick={() => void studio.start(true)}>{studio.saving ? 'Adding the recording…' : studio.running ? 'Recording' : ready === 1 ? 'Record' : `Record ${ready} cameras`}</Button>}
      {!!phones.length && <p className="hint">{keeps ? 'Each phone also records in full quality and sends that afterwards. It takes the place of the live picture by itself.' : 'This records the picture as it arrives here. For the best quality, record on the phone and send the clip.'}</p>}
      {!studio.open && <Button icon="layout" onClick={() => studio.setOpen(true)}>Open the live studio</Button>}
      {!!studio.waiting && (
        <>
          <p className="note">{studio.waiting === 1 ? 'One clip waits' : `${studio.waiting} clips wait`} for the original of the phone. Keep CreatorCam open near the computer.</p>
          <Button icon="check" onClick={studio.stopWaiting}>Keep the live quality</Button>
        </>
      )}
    </Section>
  );
}

function LiveCamera({ phone, busy, onTurn, onEnd }: { phone: LivePhone; busy: boolean; onTurn(): void; onEnd(): void }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { const el = video.current!; el.srcObject = phone.stream; void el.play().catch(() => {}); return () => { el.srcObject = null; }; }, [phone.stream]);
  return (
    <figure className="livecam">
      {/* Without sound: the phone is in the same room. */}
      <video ref={video} muted playsInline aria-label={`Live picture of ${phone.name}`} />
      <figcaption>
        <span className="livecam__name">{phone.name}</span>
        <span className="caption">{phone.on ? 'Live' : 'Connecting'}</span>
        <IconButton icon="rotate" label="Use the other camera of the phone" size={14} disabled={!phone.on} onClick={onTurn} />
        <IconButton icon="x" label={`Disconnect ${phone.name}`} size={14} disabled={busy} onClick={onEnd} />
      </figcaption>
    </figure>
  );
}
