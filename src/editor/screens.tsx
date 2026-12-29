// The mixer of the Audio screen. The scopes are in scopes.tsx, the wheels and curves are in colorPanels.tsx, the Export screen in exportPanels.tsx.
import { useEffect, useRef } from 'react';
import { updateTrack, type Track } from '../model/project';
import { LoudnessNumbers } from './meters';
import { Button, Range } from './ui';
import type { Editor } from './useEditor';

/* ---------- Mixer ---------- */

const decibel = (v: number) => (v < 0.001 ? '−∞' : `${v >= 1 ? '+' : '−'}${Math.abs(20 * Math.log10(v)).toFixed(1)}`);
/** From -48 dB at the bottom to 0 dB at the top. */
const onMeter = (peak: number) => Math.max(0, Math.min(1, 1 + (20 * Math.log10(Math.max(peak, 1e-6))) / 48));

export function Mixer({ ed }: { ed: Editor }) {
  const { project, engine } = ed;
  const box = useRef<HTMLDivElement>(null);
  // The meters move without React. They fall slowly, so a short loud moment can be seen.
  useEffect(() => {
    const view = box.current!.ownerDocument.defaultView!;
    const last = new Map<Element, number>();
    let frame = 0;
    const tick = () => {
      frame = view.requestAnimationFrame(tick);
      for (const el of box.current!.querySelectorAll<HTMLElement>('.meter i')) {
        const now = Math.max(onMeter(engine.peak(el.dataset.track || undefined)), (last.get(el) ?? 0) - 0.02);
        if (now === last.get(el)) continue;
        last.set(el, now);
        el.style.transform = `scaleY(${1 - now})`;
      }
    };
    frame = view.requestAnimationFrame(tick);
    return () => view.cancelAnimationFrame(frame);
  }, [engine]);

  const set = (t: Track, patch: Partial<Track>, group: string) => ed.change((p) => updateTrack(p, t.id, patch), `${t.id}:${group}`);
  const tracks = project.tracks.filter((t) => t.kind === 'video' || t.kind === 'audio');
  return (
    <div className="screen">
      <header className="screen__head">
        <h2>Mixer</h2>
        <button type="button" className="link" onClick={() => ed.change((p) => ({ ...p, volume: undefined, tracks: p.tracks.map((t) => ({ ...t, volume: undefined, pan: undefined, solo: undefined })) }))}>Reset</button>
      </header>
      <div className="mixer" ref={box}>
        {tracks.map((t) => (
          <div key={t.id} className="strip" role="group" aria-label={t.name}>
            <b title={t.name}>{t.name}</b>
            <label className="strip__pan" title="Left or right. Double-click for the middle.">L
              <Range label={`Left or right of ${t.name}`} min={-1} max={1} step={0.05} value={t.pan ?? 0}
                onChange={(v) => set(t, { pan: v || undefined }, 'pan')} onReset={() => set(t, { pan: undefined }, 'pan')} />R
            </label>
            <Level name={t.name} track={t.id} value={t.volume ?? 1} onChange={(volume) => set(t, { volume }, 'volume')} />
            <div className="strip__btns">
              <button type="button" title="Mute" aria-label={`Mute ${t.name}`} aria-pressed={t.muted} onClick={() => ed.change((p) => updateTrack(p, t.id, { muted: !t.muted }))}>M</button>
              <button type="button" title="Solo: hear only this layer" aria-label={`Solo ${t.name}`} aria-pressed={!!t.solo} onClick={() => ed.change((p) => updateTrack(p, t.id, { solo: !t.solo || undefined }))}>S</button>
            </div>
          </div>
        ))}
        <div className="strip strip--main" role="group" aria-label="Everything">
          <b>Everything</b>
          <div className="strip__both">
            <div className="strip__one"><Level name="Everything" value={project.volume ?? 1} onChange={(volume) => ed.change((p) => ({ ...p, volume }), 'mix:volume')} /></div>
            <LoudnessNumbers ed={ed} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Level({ name, track, value, onChange }: { name: string; track?: string; value: number; onChange(v: number): void }) {
  return (
    <>
      <div className="strip__level">
        <Range look="vertical" label={`Volume of ${name}`} title="Double-click for normal" max={2} step={0.01} value={value} onChange={onChange} onReset={() => onChange(1)} />
        <span className="meter" aria-hidden><i data-track={track} /></span>
      </div>
      <output>{decibel(value)} dB</output>
    </>
  );
}
