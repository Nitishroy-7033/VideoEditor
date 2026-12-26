// The special panels of the Audio, Color and Export screens.
import { useEffect, useRef, useState } from 'react';
import { wheelColor } from '../engine/chroma';
import { NO_WHEEL, NO_WHEELS, updateTrack, type Track, type Wheel, type Wheels } from '../model/project';
import { ExportForm } from './ExportDialog';
import { token } from './look';
import { LoudnessNumbers } from './meters';
import { Button, IconButton, Range, Select } from './ui';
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

/* ---------- Color wheels ---------- */

const PARTS = [['low', 'Shadows'], ['mid', 'Midtones'], ['high', 'Highlights']] as const;

export function ColorWheels({ ed }: { ed: Editor }) {
  const { item, engine } = ed;
  const fits = item && (item.type === 'video' || item.type === 'image') ? item : null;
  const locked = fits && ed.project.tracks.find((t) => t.id === fits.track)?.locked;
  useEffect(() => () => engine.setBare(null), [engine, fits?.id]);
  if (!fits || locked) {
    return <div className="screen"><header className="screen__head"><h2>Color wheels</h2></header><p className="screen__none">{locked ? 'This layer is locked. Unlock it on the timeline.' : 'Select a video or picture on the timeline to change its colors.'}</p></div>;
  }
  const wheels = fits.wheels ?? NO_WHEELS;
  const set = (part: keyof Wheels, patch: Partial<Wheel>) => ed.edit({ wheels: { ...wheels, [part]: { ...wheels[part], ...patch } } }, `wheel-${part}`);
  const before = (on: boolean) => () => engine.setBare(on ? fits.id : null);
  return (
    <div className="screen">
      <header className="screen__head">
        <h2 title={fits.name}>{fits.name}</h2>
        <Button icon="copy" title="Give all videos and pictures these colors" onClick={() => {
          const { wheels: w, adjust, filter, filterAmount } = fits;
          ed.change((p) => ({ ...p, items: p.items.map((i) => (i.type === 'video' || i.type === 'image' ? { ...i, wheels: w, adjust, filter, filterAmount } : i)) }));
          ed.say('Colors used on all clips', true);
        }}>Use on all</Button>
        <span onPointerDown={before(true)} onPointerUp={before(false)} onPointerLeave={before(false)}><Button icon="eye" title="Hold to see the clip without color changes">Before</Button></span>
        <button type="button" className="link" onClick={() => ed.edit({ wheels: undefined })}>Reset</button>
      </header>
      <div className="wheels">
        {PARTS.map(([part, name]) => <WheelDisc key={part} name={name} value={wheels[part]} onChange={(patch) => set(part, patch)} />)}
      </div>
    </div>
  );
}

function WheelDisc({ name, value, onChange }: { name: string; value: Wheel; onChange(patch: Partial<Wheel>): void }) {
  const disc = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: Wheel } | null>(null);
  const put = (x: number, y: number) => {
    const far = Math.max(1, Math.hypot(x, y));
    onChange({ x: Math.round((x / far) * 1000) / 1000, y: Math.round((y / far) * 1000) / 1000 });
  };
  const [r, g, b] = wheelColor(value).map((v) => Math.round(128 + v * 127));
  const changed = value.x || value.y || value.light;
  const percent = Math.round(value.light * 100);
  return (
    <div className="wheel" role="group" aria-label={name}>
      <div className="wheel__head"><b>{name}</b>{changed ? <IconButton icon="undo" label={`Reset ${name}`} size={11} onClick={() => onChange(NO_WHEEL)} /> : null}</div>
      <div className="wheel__room">
        <div ref={disc} className="wheel__disc" tabIndex={0} role="application" aria-label={`Color of the ${name.toLowerCase()}, arrow keys move it`} title="Drag to add a color, double-click for none"
          onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, from: value }; }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            // Slower than the pointer, because small steps matter here.
            const half = disc.current!.offsetWidth / 2 / 0.7;
            put(d.from.x + (e.clientX - d.x) / half, d.from.y + (e.clientY - d.y) / half);
          }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          onDoubleClick={() => onChange({ x: 0, y: 0 })}
          onKeyDown={(e) => {
            const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
            if (!by) return;
            e.preventDefault();
            e.stopPropagation(); // else the playhead moves
            put(value.x + by[0] * 0.02, value.y + by[1] * 0.02);
          }}>
          <span className="wheel__dot" style={{ left: `${50 + value.x * 46}%`, top: `${50 + value.y * 46}%`, ['--dot' as string]: `rgb(${r}, ${g}, ${b})` }} />
        </div>
      </div>
      <label className="wheel__light">Light
        <Range label={`Light of the ${name.toLowerCase()}`} min={-100} value={percent} onChange={(v) => onChange({ light: v / 100 })} onReset={() => onChange({ light: 0 })} />
        <output>{percent}</output>
      </label>
    </div>
  );
}

/* ---------- Scopes ---------- */

const SCOPES = [['wave', 'Brightness'], ['parade', 'Red, green, blue'], ['bars', 'Histogram'], ['vector', 'Color circle']] as const;
type Scope = (typeof SCOPES)[number][0];
let lastScope: Scope = 'parade';
const [SW, SH] = [192, 108]; // the picture that is measured
const [W, H] = [384, 200]; // the drawing

function measure(kind: Scope, data: Uint8ClampedArray, out: ImageData) {
  const px = out.data;
  px.fill(0);
  const dot = (x: number, y: number, c: number, by: number) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    px[i + c] = Math.min(255, px[i + c] + by);
    px[i + 3] = 255;
  };
  const up = (v: number) => (1 - v / 255) * (H - 1);
  if (kind === 'bars') {
    const count = [0, 1, 2].map(() => new Float32Array(W));
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) count[c][Math.round((data[i + c] / 255) * (W - 1))]++;
    // Fewer values than columns: the empty ones between them are filled from their neighbors.
    const soft = count.map((a) => a.map((_, x) => (a[x - 1] ?? 0) + a[x] * 2 + (a[x + 1] ?? 0)));
    // One flat color would press everything else down, so the highest columns are cut.
    const most = Math.max(1, soft.flatMap((a) => [...a]).sort((a, b) => b - a)[12] * 1.05);
    soft.forEach((a, c) => a.forEach((n, x) => { for (let y = H - 1; y >= H - Math.min(1, n / most) * (H - 4); y--) dot(x, y, c, 190); }));
    return;
  }
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % SW;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (kind === 'wave') {
      const y = up(0.2126 * r + 0.7152 * g + 0.0722 * b);
      for (let c = 0; c < 3; c++) for (const s of [0, 1]) dot(x * 2 + s, y, c, 55);
    } else if (kind === 'parade') {
      [r, g, b].forEach((v, c) => { dot(((x / SW + c) / 3) * W, up(v), c, 90); for (let o = 0; o < 3; o++) if (o !== c) dot(((x / SW + c) / 3) * W, up(v), o, 25); });
    } else {
      const [u, v] = [r - (g + b) / 2, ((g - b) * Math.sqrt(3)) / 2]; // red to the right, like the wheels
      const [px1, py1] = [W / 2 + (u / 255) * (H / 2 - 4), H / 2 - (v / 255) * (H / 2 - 4)];
      [r, g, b].forEach((value, c) => { dot(px1, py1, c, 30 + value / 3); });
    }
  }
}

export function Scopes({ ed }: { ed: Editor }) {
  const { engine } = ed;
  const [kind, setKindState] = useState<Scope>(lastScope);
  const setKind = (k: string) => { lastScope = k as Scope; setKindState(lastScope); };
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const image = ctx.createImageData(W, H);
    let seen = -1;
    const look = () => {
      if (engine.drawn === seen) return;
      const data = engine.sample(SW, SH);
      if (!data) return;
      seen = engine.drawn;
      measure(kind, data, image);
      ctx.putImageData(image, 0, 0);
      ctx.strokeStyle = token('--tint-2');
      ctx.beginPath();
      if (kind === 'vector') { for (const r of [0.33, 0.66, 1]) { ctx.moveTo(W / 2 + r * (H / 2 - 4), H / 2); ctx.arc(W / 2, H / 2, r * (H / 2 - 4), 0, 7); } }
      else for (let i = 0; i <= 4; i++) { const y = Math.min(H - 0.5, 0.5 + (i * H) / 4); ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    };
    look();
    const timer = setInterval(look, 100);
    return () => clearInterval(timer);
  }, [engine, kind]);
  return (
    <div className="screen">
      <header className="screen__head"><h2>Scopes</h2><Select label="Scope" value={kind} options={SCOPES} onChange={setKind} /></header>
      <div className="scopes"><canvas ref={canvas} width={W} height={H} aria-label="Color measurement of the picture" style={{ objectFit: kind === 'vector' ? 'contain' : 'fill' }} /></div>
    </div>
  );
}

/* ---------- Export ---------- */

const READY = [
  { name: 'YouTube', set: { exportShort: 1080, exportFps: 30, exportQuality: 'good' } },
  { name: '4K', set: { exportShort: 2160, exportFps: 30, exportQuality: 'good' } },
  { name: 'Smooth', set: { exportShort: 1080, exportFps: 60, exportQuality: 'best' } },
  { name: 'Chat, small', set: { exportShort: 720, exportFps: 30, exportQuality: 'small' } },
] as const;

export function ExportPanel({ ed }: { ed: Editor }) {
  const { settings: s } = ed;
  return (
    <div className="screen">
      <header className="screen__head"><h2>Export video</h2></header>
      <div className="exportpanel">
        <h3 className="caption">Ready-made</h3>
        <div className="grid2">
          {READY.map((r) => (
            <Button key={r.name} className={Object.entries(r.set).every(([k, v]) => s[k as keyof typeof s] === v) ? 'is-on' : ''} onClick={() => ed.setSettings(r.set)}>{r.name}</Button>
          ))}
        </div>
        <ExportForm ed={ed} onStart={() => ed.setExporting('run')} />
        <h3 className="caption">Also save</h3>
        <div className="grid2">
          <Button icon="camera" disabled={!ed.total} onClick={() => void ed.snapshot()}>This picture</Button>
          <Button icon="captions" disabled={!ed.project.items.some((i) => i.caption)} onClick={ed.saveCaptions}>Captions</Button>
        </div>
      </div>
    </div>
  );
}
