// The scopes: they measure the picture, because an eye gets used to a wrong color. Every number is made in model/scopes.ts.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { clipped, EDGE, H, marksOf, measure, onSheet, RADIUS, SCALES, SCOPES, SH, SKIN_HUE, SW, W, type Scale, type Scope } from '../model/scopes';
import { SPACES } from '../model/spaces';
import { token } from './look';
import { IconButton, MenuItem, Pop, Select, SwitchRow } from './ui';
import type { Editor } from './useEditor';

interface Prefs { kind: Scope; zoom: number; scale: Scale; skin: boolean; clip: boolean }
const KEPT = 'video-editor:scopes';
const START: Prefs = { kind: 'parade', zoom: 1, scale: 'ire', skin: true, clip: true };
const readPrefs = (): Prefs => { try { return { ...START, ...JSON.parse(localStorage.getItem(KEPT) ?? '{}') }; } catch { return START; } };
const REC709 = [[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]] as const;

/** The lines that help to read a scope. */
function guides(ctx: CanvasRenderingContext2D, { kind, zoom, skin }: Prefs) {
  ctx.lineWidth = 1;
  const line = (color: Parameters<typeof token>[0], draw: () => void) => { ctx.strokeStyle = token(color); ctx.beginPath(); draw(); ctx.stroke(); };
  if (kind === 'vector') {
    const [mx, my, r] = [W / 2, H / 2, RADIUS * zoom];
    line('--tint-2', () => { for (const k of [0.25, 0.5, 0.75, 1]) { ctx.moveTo(mx + k * r, my); ctx.arc(mx, my, k * r, 0, 7); } ctx.moveTo(mx - r, my); ctx.lineTo(mx + r, my); ctx.moveTo(mx, my - r); ctx.lineTo(mx, my + r); });
    // The six clear colors, at three quarters of their strength, as on a test card.
    line('--tint-3', () => { for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; ctx.rect(mx + Math.cos(a) * r * 0.75 - 5, my - Math.sin(a) * r * 0.75 - 5, 10, 10); } });
    if (skin) line('--accent', () => { const a = (SKIN_HUE * Math.PI) / 180; ctx.moveTo(mx, my); ctx.lineTo(mx + Math.cos(a) * r, my - Math.sin(a) * r); });
    return;
  }
  if (kind === 'cie') {
    const [cx, cy] = onSheet([0.3127, 0.329]);
    const at = (p: readonly [number, number]) => { const [x, y] = onSheet(p); return zoom === 1 ? [x, y] as const : [W / 2 + (x - cx) * zoom, H / 2 + (y - cy) * zoom] as const; };
    const shape = (points: readonly (readonly [number, number])[]) => { points.forEach((p, i) => { const [x, y] = at(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); };
    const corners = (id: string) => { const p = SPACES.find((s) => s.id === id)!.points; return [[p[0], p[1]], [p[2], p[3]], [p[4], p[5]]] as const; };
    line('--tint-2', () => shape(EDGE));
    line('--tint-2', () => shape(corners('rec2020')));
    line('--tint-3', () => shape(corners('p3')));
    line('--accent', () => shape(REC709));
    return;
  }
  line('--tint-2', () => {
    const upright = kind === 'bars';
    for (let i = 0; i <= 4; i++) {
      const at = Math.min((upright ? W : H) - 0.5, 0.5 + (i * (upright ? W : H)) / 4);
      if (upright) { ctx.moveTo(at, 0); ctx.lineTo(at, H); } else { ctx.moveTo(0, at); ctx.lineTo(W, at); }
    }
    if (kind === 'parade') for (const k of [1, 2]) { ctx.moveTo((W * k) / 3, 0); ctx.lineTo((W * k) / 3, H); }
  });
}

export function Scopes({ ed }: { ed: Editor }) {
  const { engine } = ed;
  const [prefs, setPrefs] = useState(readPrefs);
  const { kind, zoom, scale, skin, clip } = prefs;
  const set = (patch: Partial<Prefs>) => { const next = { ...prefs, ...patch }; localStorage.setItem(KEPT, JSON.stringify(next)); setPrefs(next); };
  const canvas = useRef<HTMLCanvasElement>(null);
  const [lost, setLost] = useState({ dark: 0, light: 0 });
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const image = ctx.createImageData(W, H);
    let seen = -1;
    const look = () => {
      if (engine.drawn === seen) return;
      const data = engine.sample(SW, SH);
      if (!data) return;
      seen = engine.drawn;
      measure(kind, data, image.data, zoom);
      ctx.putImageData(image, 0, 0);
      guides(ctx, prefs);
      // In whole steps, so the panel is not drawn again for every picture.
      const now = clipped(data);
      const [dark, light] = [Math.round(now.dark * 1000) / 10, Math.round(now.light * 1000) / 10];
      setLost((l) => (l.dark === dark && l.light === light ? l : { dark, light }));
    };
    look();
    const timer = setInterval(look, 66);
    return () => clearInterval(timer);
  }, [engine, prefs]); // eslint-disable-line react-hooks/exhaustive-deps
  const round = kind === 'vector' || kind === 'cie';
  return (
    <div className="screen">
      <header className="screen__head">
        <h2>Scopes</h2>
        {round && <IconButton icon="zoomIn" size={14} label={`Closer: ${zoom} times`} active={zoom > 1} onClick={() => set({ zoom: zoom >= 4 ? 1 : zoom * 2 })} />}
        <Pop label="Options of the scopes" className="ibtn" arrow={false} keepOpen button={<Icon name="sliders" size={14} />}>
          <p className="pop__title">Numbers</p>
          {SCALES.map(([id, name]) => <MenuItem key={id} active={scale === id} onClick={() => set({ scale: id })}>{name}</MenuItem>)}
          <hr />
          <SwitchRow label="Skin line on the color circle" on={skin} onChange={(on) => set({ skin: on })} />
          <SwitchRow label="Warn when detail is lost" on={clip} onChange={(on) => set({ clip: on })} />
        </Pop>
        <Select label="Scope" value={kind} options={SCOPES} onChange={(k) => set({ kind: k as Scope })} />
      </header>
      <div className={`scopes ${round ? 'scopes--round' : kind === 'bars' ? 'scopes--flat' : ''}`}>
        {!round && <ol className="scopes__scale" aria-label="Scale">{(kind === 'bars' ? marksOf(scale).reverse() : marksOf(scale)).map((v) => <li key={v}>{v}</li>)}</ol>}
        <canvas ref={canvas} width={W} height={H} aria-label="Color measurement of the picture" />
      </div>
      {clip && (
        <p className="scopes__lost" aria-live="off">
          <span className={lost.dark >= 0.1 ? 'is-lost' : ''} title="Parts that are fully black. Their detail is gone">Black {lost.dark.toFixed(1)}%</span>
          <span className={lost.light >= 0.1 ? 'is-lost' : ''} title="Parts where at least one color is at its end. Their detail is gone">Clipped {lost.light.toFixed(1)}%</span>
          {kind === 'cie' && <span title="Inside the gold triangle: every screen shows it">Gold: Rec.709</span>}
        </p>
      )}
    </div>
  );
}
