// A small window that stays over other programs while it records. The desktop app shows it when its own window is not in front.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Since } from '../../editor/LiveStudio';
import { IconButton } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { LiveTime } from '../live';
import type { OnAir } from './onAir';
import type { Record_ } from './useRecord';

export function MiniControls({ ed, rec, air }: { ed: Editor; rec: Record_; air: OnAir }) {
  const [page, setPage] = useState<Window | null>(null);
  const { running, saving } = ed.studio;
  const { live } = air;
  const isLive = live.phase === 'live';
  const on = (!!running || isLive) && !!window.desktop?.recordView;
  useEffect(() => {
    if (!on) return;
    const w = window.open('popout.html', 'record-controls', 'width=236,height=48');
    if (!w) return;
    let gone = false;
    const ready = () => {
      if (gone) return;
      const { document: to } = w;
      for (const el of document.querySelectorAll('link[rel="stylesheet"], style')) to.head.append(to.importNode(el, true));
      for (const { name, value } of document.documentElement.attributes) to.documentElement.setAttribute(name, value);
      to.title = 'OneClick recording';
      setPage(w);
    };
    if (w.document.readyState === 'complete' && w.location.pathname.endsWith('popout.html')) ready(); else w.addEventListener('load', ready, { once: true });
    return () => { gone = true; setPage(null); w.close(); };
  }, [on]);
  if (page && isLive) {
    return createPortal(
      <div className="recmini">
        <span className="recbar__time"><i /><LiveTime since={live.since} /><span className="caption">Live</span></span>
        <span className="grow" />
        <IconButton icon={live.muted ? 'mute' : 'volume'} label={live.muted ? 'Unmute' : 'Mute'} variant="soft" size={14} onClick={() => live.setMuted(!live.muted)} />
        <IconButton icon="stop" label="End the stream" variant="soft" size={14} onClick={() => void air.end()} />
      </div>, page.document.body);
  }
  if (!page || !running) return null;
  return createPortal(
    <div className="recmini">
      <span className={`recbar__time ${rec.paused ? 'is-paused' : ''}`}><i /><Since clock={running.clock} /></span>
      <span className="grow" />
      <IconButton icon={rec.paused ? 'play' : 'pause'} label={rec.paused ? 'Resume' : 'Pause'} variant="soft" size={14} disabled={saving} onClick={() => rec.press('pause')} />
      <IconButton icon="stop" label="Stop the recording" variant="soft" size={14} disabled={saving} onClick={() => rec.press('record')} />
    </div>, page.document.body);
}
