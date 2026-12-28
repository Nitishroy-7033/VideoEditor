// The start screen: the logo builds itself, then the app shows. A click or a key skips it.
import { useEffect, type CSSProperties } from 'react';
import { AppLogoParts } from '../components/Icon';

/** How long the start screen stays, in milliseconds. Without animations it is short. */
export const SPLASH_MS = 5000;
const CALM_MS = 800;

export function Splash({ onDone }: { onDone(): void }) {
  useEffect(() => {
    const calm = document.documentElement.classList.contains('calm') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(onDone, calm ? CALM_MS : SPLASH_MS);
    const skip = () => onDone();
    window.addEventListener('keydown', skip);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', skip); };
  }, [onDone]);
  return (
    <div className="splash" role="status" aria-label="OneClick is starting" onPointerDown={onDone}>
      <AppLogoParts size={144} />
      <h1 className="splash__name" aria-label="OneClick">{[...'OneClick'].map((ch, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{ch}</span>)}</h1>
      <p className="splash__line">Video editor</p>
      <span className="splash__bar"><i /></span>
    </div>
  );
}
