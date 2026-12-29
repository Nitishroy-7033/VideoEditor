// Mock of phase 1 of docs/visual-editing-plan.md. It uses the real controls and tokens of the app, but no engine. Not part of the app.
import { useEffect, useRef, useState, type PointerEvent as PE, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, IconButton, MenuItem, NumField, PairRow, Pop, Row, Section, Segmented, Select, SliderRow, SwitchRow, Tabs } from '../../../../src/editor/ui';
import { Icon } from '../../../../src/components/Icon';
import '../../../../src/design/index.css';
import './mock.css';

type P = [number, number];
type How = 'add' | 'sub' | 'both';
interface Pt { x: number; y: number; hx: number; hy: number }
interface M { id: number; name: string; shape: string; how: How; on: boolean; x: number; y: number; w: number; h: number; turn: number; feather: number; grow: number; opacity: number; invert: boolean; points?: Pt[] }
interface Clip { x: number; y: number; sx: number; sy: number; linked: boolean; turn: number; kx: number; ky: number; flipX: boolean; flipY: boolean; fit: string; blend: string; opacity: number; crop: { l: number; t: number; r: number; b: number }; cropRatio: string; cropUnit: string }

const [W, H] = [1280, 720];
const [CW, CH] = [1280, 720]; // the clip, before its size
const SRC = [1920, 1080];
const SHAPES = [['circle', 'Circle'], ['rect', 'Rectangle'], ['round', 'Rounded'], ['diamond', 'Diamond'], ['path', 'Own shape']] as const;
const HOW: Record<How, string> = { add: 'Add', sub: 'Take away', both: 'Only both' };
const BLENDS = [['normal', 'Normal'], ['darken', 'Darken'], ['multiply', 'Multiply'], ['color-burn', 'Color burn'], ['lighten', 'Lighten'], ['screen', 'Screen'], ['color-dodge', 'Color dodge'], ['plus-lighter', 'Add'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['difference', 'Difference'], ['exclusion', 'Exclusion']] as const;
const RATIOS = [['0', 'Free'], ['1.7778', '16:9'], ['0.5625', '9:16'], ['1', '1:1'], ['0.8', '4:5'], ['1.3333', '4:3']] as const;
const mask = (id: number, more: Partial<M>): M => ({ id, name: `Mask ${id}`, shape: 'circle', how: 'add', on: true, x: 0.5, y: 0.5, w: 0.4, h: 0.6, turn: 0, feather: 0, grow: 0, opacity: 100, invert: false, ...more });
const START_MASKS = [mask(1, { x: 0.42, y: 0.52, w: 0.5, h: 0.78, feather: 12 }), mask(2, { shape: 'rect', how: 'sub', x: 0.62, y: 0.72, w: 0.2, h: 0.24, turn: 15 })];
const START_CLIP: Clip = { x: 0.5, y: 0.5, sx: 0.86, sy: 0.86, linked: true, turn: 0, kx: 0, ky: 0, flipX: false, flipY: false, fit: 'fit', blend: 'normal', opacity: 100, crop: { l: 0, t: 0, r: 0, b: 0 }, cropRatio: '0', cropUnit: '%' };

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const matrixOf = (c: Clip) => new DOMMatrix().translate(c.x * W, c.y * H).rotate(c.turn).multiply(new DOMMatrix([1, Math.tan(rad(c.ky)), Math.tan(rad(c.kx)), 1, 0, 0])).scale(c.sx * (c.flipX ? -1 : 1), c.sy * (c.flipY ? -1 : 1));
const matrixIn = (m: M) => new DOMMatrix().translate((m.x - 0.5) * CW, (m.y - 0.5) * CH).rotate(m.turn).scale((m.w * CW) / 2, (m.h * CH) / 2);
const put = (m: DOMMatrix, x: number, y: number): P => { const p = m.transformPoint(new DOMPoint(x, y)); return [p.x, p.y]; };
const css = (m: DOMMatrix) => `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`;

function pathOf(m: M): string {
  switch (m.shape) {
    case 'circle': return 'M1 0A1 1 0 1 1 -1 0A1 1 0 1 1 1 0Z';
    case 'round': return 'M-.65 -1H.65Q1 -1 1 -.65V.65Q1 1 .65 1H-.65Q-1 1 -1 .65V-.65Q-1 -1 -.65 -1Z';
    case 'diamond': return 'M0 -1 1 0 0 1-1 0Z';
    case 'path': {
      const p = m.points ?? [];
      if (!p.length) return '';
      return `M${p[0].x} ${p[0].y}${p.map((a, i) => { const b = p[(i + 1) % p.length]; return `C${a.x + a.hx} ${a.y + a.hy} ${b.x - b.hx} ${b.y - b.hy} ${b.x} ${b.y}`; }).join('')}Z`;
    }
    default: return 'M-1 -1H1V1H-1Z';
  }
}

/** The film that is edited, and the one below it. Drawn here, so the mock needs no files. */
const Below = () => (
  <g>
    <defs><linearGradient id="dusk" x2="0" y2="1"><stop stopColor="#1b2a4a" /><stop offset=".6" stopColor="#8a4b6b" /><stop offset="1" stopColor="#e08a5a" /></linearGradient></defs>
    <rect width={W} height={H} fill="url(#dusk)" />
    {Array.from({ length: 26 }, (_, i) => <rect key={i} x={i * 50} y={430 - ((i * 73) % 190)} width={42} height={400} fill={i % 3 ? '#121a2e' : '#1c2742'} />)}
    {Array.from({ length: 60 }, (_, i) => <rect key={i} x={10 + ((i * 197) % 1240)} y={450 + ((i * 53) % 240)} width={7} height={10} fill="#f7c873" />)}
  </g>
);
const Film = () => (
  <g>
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stopColor="#4aa3df" /><stop offset="1" stopColor="#cfeaf7" /></linearGradient></defs>
    <g transform={`translate(${-CW / 2} ${-CH / 2})`}>
      <rect width={CW} height={CH} fill="url(#sky)" />
      <circle cx="1040" cy="130" r="64" fill="#ffe08a" />
      <path d="M0 470 260 210 430 380 640 150 900 420 1060 290 1280 480V720H0Z" fill="#5f7f8f" />
      <path d="M640 150 710 222 660 240 620 215 575 222Z" fill="#fff" />
      <path d="M0 540Q320 450 640 540T1280 530V720H0Z" fill="#3f8f5a" />
      <g transform="translate(540 330)"><path d="M-95 300Q-95 110 0 110T95 300Z" fill="#d6453d" /><rect x="-20" y="70" width="40" height="55" fill="#d9a07a" /><circle r="78" cy="20" fill="#e9b48f" /><path d="M-82 15Q-85 -75 0 -75T82 15Q50 -30 0 -28T-82 15Z" fill="#3a2a22" /></g>
      <rect x="730" y="500" width="150" height="100" rx="12" fill="#8b5a2b" /><path d="M730 530H880M805 500V600" stroke="#5e3a18" strokeWidth="6" />
    </g>
  </g>
);

/** All masks of the clip, one after the other: add, take away, only both. */
function MaskDefs({ masks }: { masks: M[] }) {
  const all = masks.filter((m) => m.on);
  const box = { x: -CW * 3, y: -CH * 3, width: CW * 6, height: CH * 6 };
  const area = { ...box, maskUnits: 'userSpaceOnUse' as const };
  return (
    <defs>
      {all.map((m, i) => (
        <g key={m.id}>
          <filter id={`f${i}`} filterUnits="userSpaceOnUse" {...box}><feGaussianBlur stdDeviation={(m.feather / 100) * CH * 0.2} /></filter>
          <mask id={`s${i}`} {...area}>
            {m.invert && <rect {...box} fill="#fff" />}
            <g filter={m.feather ? `url(#f${i})` : undefined}>
              <path d={pathOf(m)} transform={css(matrixIn(m))} fill={m.invert ? '#000' : '#fff'} stroke={m.grow ? ((m.grow > 0) !== m.invert ? '#fff' : '#000') : 'none'} strokeWidth={(Math.abs(m.grow) / 100) * CH * 0.4} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </g>
          </mask>
          <mask id={`m${i}`} {...area}>
            {m.how === 'both' ? <g mask={i ? `url(#m${i - 1})` : undefined}><rect {...box} fill="#fff" mask={`url(#s${i})`} opacity={m.opacity / 100} /></g> : (
              <>
                {(i > 0 || m.how === 'sub') && <rect {...box} fill="#fff" mask={i ? `url(#m${i - 1})` : undefined} />}
                <rect {...box} fill={m.how === 'sub' ? '#000' : '#fff'} mask={`url(#s${i})`} opacity={m.opacity / 100} />
              </>
            )}
          </mask>
        </g>
      ))}
    </defs>
  );
}

const SIDES: [string, number, number][] = [['tl', -1, -1], ['t', 0, -1], ['tr', 1, -1], ['r', 1, 0], ['br', 1, 1], ['b', 0, 1], ['bl', -1, 1], ['l', -1, 0]];

function App() {
  const [tab, setTab] = useState('cutout');
  const [clip, setClipRaw] = useState(START_CLIP);
  const [masks, setMasksRaw] = useState(START_MASKS);
  const [chosen, setChosen] = useState<number | null>(1);
  const [zoom, setZoom] = useState(0); // 0: fit
  const [pan, setPan] = useState<P>([0, 0]);
  const [space, setSpace] = useState(false);
  const [pen, setPen] = useState<Pt[] | null>(null);
  const [outlines, setOutlines] = useState(true);
  const [toast, setToast] = useState('');
  const [tip, setTip] = useState('');
  const [copied, setCopied] = useState<M[] | null>(null);
  const [fitK, setFitK] = useState(0.6);
  const past = useRef<{ clip: Clip; masks: M[]; group: string }[]>([]);
  const next = useRef<{ clip: Clip; masks: M[]; group: string }[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const count = useRef(3);
  const now = useRef({ clip, masks });
  now.current = { clip, masks };

  const keep = (group: string) => { if (!group || past.current.at(-1)?.group !== group) past.current.push({ ...now.current, group }); next.current = []; };
  const setClip = (patch: Partial<Clip>, group = '') => { keep(group); setClipRaw((c) => ({ ...c, ...patch })); };
  const setMasks = (fn: (all: M[]) => M[], group = '') => { keep(group); setMasksRaw(fn); };
  const setMask = (patch: Partial<M>, group = '') => setMasks((all) => all.map((m) => (m.id === chosen ? { ...m, ...patch } : m)), group);
  const undo = () => { const p = past.current.pop(); if (p) { next.current.push({ ...now.current, group: '' }); setClipRaw(p.clip); setMasksRaw(p.masks); } };
  const redo = () => { const p = next.current.pop(); if (p) { past.current.push({ ...now.current, group: '' }); setClipRaw(p.clip); setMasksRaw(p.masks); } };
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 1800); };
  const drags = useRef(0);

  useEffect(() => {
    const el = stage.current!;
    const size = () => setFitK(Math.min((el.clientWidth - 40) / W, (el.clientHeight - 40) / H));
    const watch = new ResizeObserver(size);
    watch.observe(el); size();
    return () => watch.disconnect();
  }, []);
  const k = zoom || fitK;
  const view = useRef({ k, pan }); view.current = { k, pan };
  /** Zooms, and the place under the pointer stays where it is. */
  const zoomTo = (to: number, at: P = [0, 0]) => {
    const { k: old, pan: p } = view.current;
    const z = clamp(to, 0.1, 8);
    setPan([at[0] - ((at[0] - p[0]) * z) / old, at[1] - ((at[1] - p[1]) * z) / old]);
    setZoom(z);
  };
  const fit = () => { setZoom(0); setPan([0, 0]); };
  useEffect(() => {
    const el = stage.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomTo(view.current.k * Math.exp(-e.deltaY / 400), [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]);
      else setPan(([x, y]) => [x - (e.shiftKey ? e.deltaY : e.deltaX), y - (e.shiftKey ? 0 : e.deltaY)]);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const act = useRef<(e: KeyboardEvent) => void>(() => {});
  act.current = (e) => {
    if ((e.target as HTMLElement).matches('input')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.code === 'Space') { e.preventDefault(); setSpace(e.type === 'keydown'); }
    if (e.type !== 'keydown') return;
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    if (ctrl && e.altKey && e.key.toLowerCase() === 'c') copy();
    if (ctrl && e.altKey && e.key.toLowerCase() === 'v') paste();
    if (e.key === 'Escape') { setPen(null); setChosen(null); }
    if (e.key === 'Enter' && pen) closePen(pen);
    if (e.key === 'Delete' && tab === 'cutout' && chosen) remove(chosen);
    if (e.key === '0' && e.shiftKey === false && !ctrl) fit();
  };
  useEffect(() => { const f = (e: KeyboardEvent) => act.current(e); addEventListener('keydown', f); addEventListener('keyup', f); return () => { removeEventListener('keydown', f); removeEventListener('keyup', f); }; }, []);

  const matrix = matrixOf(clip);
  const own = masks.find((m) => m.id === chosen);
  /** Where the pointer is in the scene. */
  const at = (e: { clientX: number; clientY: number }): P => { const r = svg.current!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  /** Follows the pointer until it is let go. The whole way is one step back. */
  const drag = (e: PE, move: (p: P, from: P, e: PointerEvent, group: string) => void, done?: () => void) => {
    if (space || e.button) return;
    e.stopPropagation(); e.preventDefault();
    const from = at(e);
    const group = `drag${++drags.current}`;
    const go = (ev: PointerEvent) => move(at(ev), from, ev, group);
    const stop = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); setTip(''); done?.(); };
    addEventListener('pointermove', go); addEventListener('pointerup', stop);
  };
  const startPan = (e: PE) => {
    if (!space && e.button !== 1) return false;
    e.preventDefault(); e.stopPropagation();
    const [x, y, p] = [e.clientX, e.clientY, pan];
    const go = (ev: PointerEvent) => setPan([p[0] + ev.clientX - x, p[1] + ev.clientY - y]);
    const stop = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); };
    addEventListener('pointermove', go); addEventListener('pointerup', stop);
    return true;
  };

  const addMask = (shape: string, points?: Pt[]) => {
    const id = count.current++;
    let place: Partial<M> = { w: 0.3, h: (0.3 * CW) / CH };
    if (points) {
      const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
      const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const [cx, cy, rw, rh] = [(l + r) / 2, (t + b) / 2, Math.max(1, (r - l) / 2), Math.max(1, (b - t) / 2)];
      place = { x: cx / CW + 0.5, y: cy / CH + 0.5, w: (rw * 2) / CW, h: (rh * 2) / CH, points: points.map((p) => ({ x: (p.x - cx) / rw, y: (p.y - cy) / rh, hx: p.hx / rw, hy: p.hy / rh })) };
    }
    setMasks((all) => [...all, mask(id, { shape, ...place })]);
    setChosen(id);
  };
  const remove = (id: number) => { setMasks((all) => all.filter((m) => m.id !== id)); setChosen(null); };
  const closePen = (points: Pt[]) => { setPen(null); if (points.length > 2) addMask('path', points); };
  const copy = () => { setCopied(now.current.masks); say('Masks copied'); };
  const paste = () => { if (copied) { setMasks(() => copied.map((m) => ({ ...m, id: count.current++ }))); setChosen(null); say('Masks pasted'); } };
  const choose = (shape: string) => { if (shape === 'path' && own && !own.points) { const s = 0.5523; setMask({ shape, points: [{ x: 0, y: -1, hx: s, hy: 0 }, { x: 1, y: 0, hx: 0, hy: s }, { x: 0, y: 1, hx: -s, hy: 0 }, { x: -1, y: 0, hx: 0, hy: -s }] }); } else setMask({ shape }); };

  /** The way from the place of a mask in the scene to the clip and back. */
  const turnTo = (e: PE, middle: P, old: number, set: (turn: number, group: string) => void) => drag(e, (p, from, ev, group) => {
    const angle = (q: P) => (Math.atan2(q[1] - middle[1], q[0] - middle[0]) * 180) / Math.PI;
    let t = old + angle(p) - angle(from);
    t = ((((t + 180) % 360) + 360) % 360) - 180;
    if (ev.shiftKey) t = Math.round(t / 15) * 15;
    set(Math.round(t), group); setTip(`${Math.round(t)}°`);
  });

  const line = 1 / k;
  const Dot = ({ p, name, round, gold, small, cursor = 'move', down, twice }: { p: P; name: string; round?: boolean; gold?: boolean; small?: boolean; cursor?: string; down(e: PE): void; twice?(): void }) => {
    const s = (small ? 8 : 11) * line;
    return (
      <g className="dot" style={{ cursor }} onPointerDown={down} onDoubleClick={twice} data-handle={name}>
        <title>{name}</title>
        <circle cx={p[0]} cy={p[1]} r={14 * line} fill="transparent" />
        <rect className={gold ? 'is-gold' : ''} x={p[0] - s / 2} y={p[1] - s / 2} width={s} height={s} rx={round ? s / 2 : 2 * line} strokeWidth={line} />
      </g>
    );
  };
  const cursorOf = (a: P, b: P) => { const d = (((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI) + 360) % 180; return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(d / 45) % 4]; };

  function ClipHandles() {
    const { l, t, r, b } = clip.crop;
    const box = { l: -CW / 2 + l * CW, r: CW / 2 - r * CW, t: -CH / 2 + t * CH, b: CH / 2 - b * CH };
    const spot = (sx: number, sy: number): P => put(matrix, sx < 0 ? box.l : sx > 0 ? box.r : (box.l + box.r) / 2, sy < 0 ? box.t : sy > 0 ? box.b : (box.t + box.b) / 2);
    const middle: P = [clip.x * W, clip.y * H];
    const top = spot(0, -1), low = spot(0, 1);
    const far = Math.hypot(top[0] - low[0], top[1] - low[1]) || 1;
    const turn: P = [top[0] + ((low[0] - top[0]) / far) * 22 * line, top[1] + ((low[1] - top[1]) / far) * 22 * line];
    const size = (sx: number, sy: number) => (e: PE) => {
      const old = clip;
      const back = matrixOf(old).inverse();
      drag(e, (p, from, ev, group) => {
        const [a, c] = [put(back, ...from), put(back, ...p)];
        const both = sx !== 0 && sy !== 0;
        if (both && !ev.shiftKey) {
          const f = Math.max(0.05, Math.hypot(...c) / (Math.hypot(...a) || 1));
          setClip({ sx: old.sx * f, sy: old.sy * f }, group); setTip(`${Math.round(old.sx * f * 100)}%`); return;
        }
        const nx = sx ? Math.max(0.05, old.sx * (c[0] / (a[0] || 1))) : old.sx;
        const ny = sy ? Math.max(0.05, old.sy * (c[1] / (a[1] || 1))) : old.sy;
        setClip({ sx: nx, sy: ny, linked: false }, group); setTip(`${Math.round(nx * 100)} × ${Math.round(ny * 100)}%`);
      });
    };
    return (
      <>
        <polygon className="edge edge--clip" points={[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => spot(x, y).join()).join(' ')} strokeWidth={1.5 * line}
          onPointerDown={(e) => { const old = clip; drag(e, (p, f, _e, g) => setClip({ x: old.x + (p[0] - f[0]) / W, y: old.y + (p[1] - f[1]) / H }, g)); }} />
        {SIDES.map(([id, sx, sy]) => <Dot key={id} p={spot(sx, sy)} name={sx && sy ? 'Size. Shift: width and height on their own' : sx ? 'Width' : 'Height'} cursor={cursorOf(middle, spot(sx, sy))} small={!(sx && sy)} down={size(sx, sy)} />)}
        <Dot p={turn} name="Turn. Shift: steps of 15°" round gold cursor="grab" down={(e) => turnTo(e, middle, clip.turn, (v, g) => setClip({ turn: v }, g))} />
      </>
    );
  }

  function MaskHandles({ m }: { m: M }) {
    const inner = matrixIn(m);
    const full = matrix.multiply(inner);
    const middle = put(full, 0, 0);
    const back = matrix.inverse();
    const size = (sx: number, sy: number) => (e: PE) => {
      const own_ = matrix.multiply(new DOMMatrix().translate((m.x - 0.5) * CW, (m.y - 0.5) * CH).rotate(m.turn)).inverse();
      drag(e, (p, _f, ev, group) => {
        const [x, y] = put(own_, ...p);
        let [w, h] = [sx ? Math.max(0.02, (Math.abs(x) * 2) / CW) : m.w, sy ? Math.max(0.02, (Math.abs(y) * 2) / CH) : m.h];
        if (sx && sy && !ev.shiftKey) { const f = Math.max(w / m.w, h / m.h); w = m.w * f; h = m.h * f; }
        setMask({ w, h }, group); setTip(`${Math.round(w * 100)} × ${Math.round(h * 100)}%`);
      });
    };
    const top = put(full, 0, -1);
    const away = Math.hypot(top[0] - middle[0], top[1] - middle[1]) || 1;
    const out = (d: number): P => [top[0] + ((top[0] - middle[0]) / away) * d * line, top[1] + ((top[1] - middle[1]) / away) * d * line];
    const soft = out(30 + m.feather * 0.8);
    const low = put(full, 0, 1);
    const turn: P = [low[0] + ((low[0] - middle[0]) / away) * 26 * line, low[1] + ((low[1] - middle[1]) / away) * 26 * line];
    const free = m.shape === 'path';
    const setPoint = (i: number, patch: Partial<Pt>, group = '') => setMasks((all) => all.map((o) => (o.id === m.id ? { ...o, points: o.points!.map((q, n) => (n === i ? { ...q, ...patch } : q)) } : o)), group);
    const into = full.inverse();
    return (
      <>
        <path className="edge" d={pathOf(m)} transform={css(full)} strokeWidth={2} vectorEffect="non-scaling-stroke"
          onPointerDown={(e) => drag(e, (p, f, _e, g) => { const [a, b] = [put(back, ...f), put(back, ...p)]; setMask({ x: m.x + (b[0] - a[0]) / CW, y: m.y + (b[1] - a[1]) / CH }, g); })} />
        {m.feather > 0 && <path className="edge edge--soft" d={pathOf(m)} transform={css(matrix.multiply(matrixIn({ ...m, w: m.w + (m.feather / 100) * 0.4 * (CH / CW), h: m.h + (m.feather / 100) * 0.4 })))} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        <polygon className="edge edge--box" points={[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => put(full, x, y).join()).join(' ')} strokeWidth={line} strokeDasharray={`${4 * line}`} />
        <line className="stem" x1={top[0]} y1={top[1]} x2={soft[0]} y2={soft[1]} strokeWidth={line} />
        <line className="stem" x1={low[0]} y1={low[1]} x2={turn[0]} y2={turn[1]} strokeWidth={line} />
        {SIDES.filter(([, x, y]) => !free || (x && y)).map(([id, sx, sy]) => <Dot key={id} p={put(full, sx, sy)} name={sx && sy ? 'Size of the mask. Shift: width and height on their own' : sx ? 'Width of the mask' : 'Height of the mask'} small={!(sx && sy)} cursor={cursorOf(middle, put(full, sx, sy))} down={size(sx, sy)} />)}
        <Dot p={soft} name="Soft edge" round cursor="ns-resize" down={(e) => drag(e, (p, f, _e, g) => { const d = ((p[0] - f[0]) * (top[0] - middle[0]) + (p[1] - f[1]) * (top[1] - middle[1])) / away / line; const v = Math.round(clamp(m.feather + d / 0.8, 0, 100)); setMask({ feather: v }, g); setTip(`Soft edge ${v}`); })} />
        <Dot p={turn} name="Turn the mask. Shift: steps of 15°" round gold cursor="grab" down={(e) => turnTo(e, middle, m.turn, (v, g) => setMask({ turn: v }, g))} />
        {free && m.points!.map((q, i) => {
          const curved = q.hx || q.hy;
          const [a, b] = [put(full, q.x + q.hx, q.y + q.hy), put(full, q.x - q.hx, q.y - q.hy)];
          const bend = (sign: number) => (e: PE) => drag(e, (p, _f, _e, g) => { const [x, y] = put(into, ...p); setPoint(i, { hx: (x - q.x) * sign, hy: (y - q.y) * sign }, g); });
          return (
            <g key={i}>
              {curved ? <><line className="stem" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={line} /><Dot p={a} name="Bends the line" round small down={bend(1)} /><Dot p={b} name="Bends the line" round small down={bend(-1)} /></> : null}
              <Dot p={put(full, q.x, q.y)} name="Point. Double-click: corner or curve" gold down={(e) => drag(e, (p, _f, _e, g) => { const [x, y] = put(into, ...p); setPoint(i, { x, y }, g); })}
                twice={() => { const n = m.points!.length; const [o, z] = [m.points![(i + n - 1) % n], m.points![(i + 1) % n]]; setPoint(i, curved ? { hx: 0, hy: 0 } : { hx: (z.x - o.x) / 5, hy: (z.y - o.y) / 5 }); }} />
            </g>
          );
        })}
      </>
    );
  }

  /** Clicks set corners, a drag sets a curve, a click on the first point closes the shape. Points are kept in the clip. */
  function Pen({ points }: { points: Pt[] }) {
    const back = matrix.inverse();
    const spots = points.map((p) => put(matrix, p.x, p.y));
    const d = points.map((p, i) => { const s = spots[i]; if (!i) return `M${s}`; const o = points[i - 1]; return `C${put(matrix, o.x + o.hx, o.y + o.hy)} ${put(matrix, p.x - p.hx, p.y - p.hy)} ${s}`; }).join('');
    return (
      <g>
        <rect x={-W * 4} y={-H * 4} width={W * 9} height={H * 9} fill="transparent" style={{ cursor: 'crosshair' }} data-handle="pen" onPointerDown={(e) => {
          if (space || e.button) return;
          const p = at(e);
          if (points.length > 2 && Math.hypot(p[0] - spots[0][0], p[1] - spots[0][1]) < 12 * line) { e.stopPropagation(); closePen(points); return; }
          const [x, y] = put(back, ...p);
          setPen([...points, { x, y, hx: 0, hy: 0 }]);
          drag(e, (q) => { const [a, b] = put(back, ...q); if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 5 * line) setPen([...points, { x, y, hx: a - x, hy: b - y }]); });
        }} />
        <path className="edge" style={{ pointerEvents: 'none', fill: 'none' }} d={d} strokeWidth={2 * line} />
        {points.map((p, i) => { const [a, b] = [put(matrix, p.x + p.hx, p.y + p.hy), put(matrix, p.x - p.hx, p.y - p.hy)]; return (
          <g key={i} style={{ pointerEvents: 'none' }}>{(p.hx || p.hy) ? <line className="stem" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={line} /> : null}<Dot p={spots[i]} name="" gold={!i} down={() => {}} /></g>
        ); })}
      </g>
    );
  }

  const on = masks.filter((m) => m.on).length;
  const { l, t, r, b } = clip.crop;
  const cropUrl = 'url(#crop)';
  const setCrop = (side: 'l' | 't' | 'r' | 'b', v: number, group: string) => setClip({ crop: { ...clip.crop, [side]: clamp(v, 0, 0.45) } }, group);
  const cropTo = (ratio: string) => {
    const want = Number(ratio);
    if (!want) return setClip({ cropRatio: ratio });
    const have = SRC[0] / SRC[1];
    const [x, y] = want < have ? [(1 - want / have) / 2, 0] : [0, (1 - have / want) / 2];
    setClip({ cropRatio: ratio, crop: { l: x, r: x, t: y, b: y } });
  };
  const key = { state: 'none', toggle: () => say('Keyframes work as they do today. The mock has none') } as any;
  const px = clip.cropUnit === 'px';

  return (
    <div className="mock">
      <header className="mock__bar">
        <b>Phase 1 mock</b><span className="hint">Effects screen. Only new parts work here</span><span className="grow" />
        <IconButton icon="undo" label="Undo" onClick={undo} /><IconButton icon="redo" label="Redo" onClick={redo} />
        <Button icon="reset" onClick={() => location.reload()}>Start again</Button>
      </header>
      <main className="mock__work">
        <section className="mock__panel mock__stage">
          <div ref={stage} className={`mock__view ${space ? 'is-pan' : ''}`} onPointerDownCapture={(e) => startPan(e)} onPointerDown={() => { if (!pen) setChosen(null); }}>
            <svg ref={svg} className="mock__scene" viewBox={`0 0 ${W} ${H}`} style={{ width: W * k, height: H * k, left: `calc(50% + ${pan[0]}px)`, top: `calc(50% + ${pan[1]}px)` }}>
              <MaskDefs masks={masks} />
              <defs><clipPath id="crop"><rect x={-CW / 2 + l * CW} y={-CH / 2 + t * CH} width={(1 - l - r) * CW} height={(1 - t - b) * CH} /></clipPath><clipPath id="scene"><rect width={W} height={H} /></clipPath></defs>
              <g clipPath="url(#scene)" style={{ isolation: 'isolate' }}>
                <Below />
                <g style={{ mixBlendMode: clip.blend as any }} opacity={clip.opacity / 100}><g transform={css(matrix)}><g mask={on ? `url(#m${on - 1})` : undefined}><g clipPath={cropUrl}><Film /></g></g></g></g>
              </g>
              <g className="over">
                {tab === 'clip' && ClipHandles()}
                {tab === 'cutout' && !pen && outlines && masks.filter((m) => m.on && m.id !== chosen).map((m) => <path key={m.id} className="edge edge--other" d={pathOf(m)} transform={css(matrix.multiply(matrixIn(m)))} strokeWidth={1.5} vectorEffect="non-scaling-stroke" onPointerDown={(e) => { e.stopPropagation(); if (!space) setChosen(m.id); }}><title>{m.name}</title></path>)}
                {tab === 'cutout' && !pen && own?.on && MaskHandles({ m: own })}
                {pen && Pen({ points: pen })}
              </g>
            </svg>
            {tip && <span className="mock__tip mono">{tip}</span>}
            {pen && <span className="mock__tip">Click: corner. Drag: curve. Click the first point or press Enter to close. Esc: stop</span>}
            {toast && <span className="mock__toast">{toast}</span>}
          </div>
          <div className="mock__transport">
            <span className="mono">00:00:01:12 <i>/ 00:00:06:00</i></span><span className="grow" /><IconButton icon="play" label="Play" variant="round" /><span className="grow" />
            <Pop label="Zoom of the preview" button={<span data-zoom>{zoom ? `${Math.round(k * 100)}%` : 'Fit'}</span>}>
              <span className="pop__title">Zoom of the preview</span>
              <MenuItem active={!zoom} onClick={fit}>Fit</MenuItem>
              {[0.5, 1, 2, 4].map((z) => <MenuItem key={z} active={zoom === z} onClick={() => zoomTo(z)}>{`${z * 100}%`}</MenuItem>)}
            </Pop>
            <Pop label="Quality" button="720p"><MenuItem onClick={() => {}}>As today</MenuItem></Pop>
          </div>
          <p className="hint mock__help">Ctrl + wheel: zoom. Wheel, or hold Space and drag: move the picture. 0: fit</p>
        </section>
        <aside className="mock__panel inspector">
          <Tabs tabs={[['film', 'clip', 'Video'], ['mask', 'cutout', 'Cutout']]} value={tab} onChange={(v) => { setTab(v); setPen(null); }} />
          <div className="inspector__scroll"><div className="panel-body">
            {tab === 'cutout' ? (
              <>
                <p className="hint">Person and Green screen stay above, as today.</p>
                <Section title="Masks" onReset={masks.length ? () => { setMasks(() => []); setChosen(null); } : undefined}>
                  <div className="mlist" role="listbox" aria-label="Masks of the clip">
                    {masks.map((m, i) => (
                      <div key={m.id} role="option" aria-selected={m.id === chosen} className={`mlist__row ${m.id === chosen ? 'is-active' : ''} ${m.on ? '' : 'is-off'}`} onClick={() => setChosen(m.id)}>
                        <IconButton icon={m.on ? 'eye' : 'eyeOff'} size={14} label={m.on ? `Switch off ${m.name}` : `Switch on ${m.name}`} onClick={() => setMasks((all) => all.map((o) => (o.id === m.id ? { ...o, on: !o.on } : o)))} />
                        <svg className="mlist__shape" viewBox="-1.2 -1.2 2.4 2.4" aria-hidden><path d={pathOf(m)} /></svg>
                        <span className="grow ellipsis">{m.name}</span><span className="hint">{i || m.how === 'sub' ? HOW[m.how] : 'First'}</span>
                        <Pop label={`More for ${m.name}`} className="ibtn" arrow={false} button={<Icon name="more" size={14} />}>
                          <MenuItem icon="up" disabled={!i} onClick={() => setMasks((all) => { const c = [...all]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; return c; })}>Move up</MenuItem>
                          <MenuItem icon="down" disabled={i === masks.length - 1} onClick={() => setMasks((all) => { const c = [...all]; [c[i + 1], c[i]] = [c[i], c[i + 1]]; return c; })}>Move down</MenuItem>
                          <MenuItem icon="copy" onClick={() => setMasks((all) => [...all, { ...m, id: count.current, name: `Mask ${count.current++}`, x: m.x + 0.05 }])}>Duplicate</MenuItem>
                          <hr /><MenuItem icon="trash" onClick={() => remove(m.id)}>Delete</MenuItem>
                        </Pop>
                      </div>
                    ))}
                    {!masks.length && <p className="hint">No mask. The whole picture shows.</p>}
                  </div>
                  <div className="grid2">
                    <Pop label="Add a mask" className="btn btn--soft" button={<><Icon name="plus" size={14} /> Add a mask</>}>
                      {SHAPES.slice(0, 4).map(([id, name]) => <MenuItem key={id} onClick={() => addMask(id)}>{name}</MenuItem>)}
                    </Pop>
                    <Button icon="pen" className={pen ? 'is-on' : ''} onClick={() => { setChosen(null); setPen(pen ? null : []); }}>Draw a mask</Button>
                  </div>
                  <div className="grid2"><Button icon="copy" disabled={!masks.length} onClick={copy}>Copy masks</Button><Button icon="paste" disabled={!copied} onClick={paste}>Paste masks</Button></div>
                  <SwitchRow label="Show the other outlines" on={outlines} onChange={setOutlines} />
                </Section>
                {own && (
                  <Section title={own.name} onReset={() => setMask({ turn: 0, feather: 0, grow: 0, opacity: 100, invert: false })}>
                    <Row label="Shape"><Select label="Mask shape" value={own.shape} options={SHAPES} onChange={choose} /></Row>
                    <Segmented label="With the masks above" options={own.id === masks[0].id ? ['add', 'sub'] as const : ['add', 'sub', 'both'] as const} value={own.how} render={(h) => HOW[h]} onChange={(how) => setMask({ how })} />
                    <PairRow label="Position" keyed={key}><NumField label="Position X" unit="%" value={Math.round(own.x * 100)} onChange={(v) => setMask({ x: v / 100 }, 'mx')} /><NumField label="Position Y" unit="%" value={Math.round(own.y * 100)} onChange={(v) => setMask({ y: v / 100 }, 'my')} /></PairRow>
                    <PairRow label="Size" names={['W', 'H']} keyed={key}><NumField label="Width" unit="%" min={2} value={Math.round(own.w * 100)} onChange={(v) => setMask({ w: v / 100 }, 'mw')} /><NumField label="Height" unit="%" min={2} value={Math.round(own.h * 100)} onChange={(v) => setMask({ h: v / 100 }, 'mh')} /></PairRow>
                    <SliderRow label="Turn" min={-180} max={180} value={own.turn} onChange={(turn) => setMask({ turn }, 'mt')} keyed={key} normal={0} />
                    <SliderRow label="Soft edge" min={0} max={100} value={own.feather} onChange={(feather) => setMask({ feather }, 'mf')} keyed={key} normal={0} />
                    <SliderRow label="Edge in / out" value={own.grow} onChange={(grow) => setMask({ grow }, 'mg')} keyed={key} normal={0} />
                    <SliderRow label="Opacity" min={0} max={100} value={own.opacity} onChange={(opacity) => setMask({ opacity }, 'mo')} keyed={key} normal={100} />
                    <SwitchRow label="Show the outside" on={own.invert} onChange={(invert) => setMask({ invert })} keyed={key} />
                    <span className="caption">Follow in the video</span>
                    <div className="grid2"><Button icon="target" onClick={() => say('Works as today, for this mask')}>A thing</Button><Button icon="face" onClick={() => say('Works as today, for this mask')}>A face</Button></div>
                  </Section>
                )}
              </>
            ) : (
              <>
                <Section title="Transform" onReset={() => setClip({ ...START_CLIP, sx: 1, sy: 1, crop: clip.crop, cropRatio: clip.cropRatio, blend: clip.blend, opacity: clip.opacity })}>
                  {clip.linked ? <SliderRow label="Zoom" min={5} max={400} value={Math.round(clip.sx * 100)} onChange={(v) => setClip({ sx: v / 100, sy: (v / 100) * (clip.sy / clip.sx) }, 'z')} keyed={key} normal={100} /> : (
                    <>
                      <SliderRow label="Width" min={5} max={400} value={Math.round(clip.sx * 100)} onChange={(v) => setClip({ sx: v / 100 }, 'sx')} keyed={key} normal={100} />
                      <SliderRow label="Height" min={5} max={400} value={Math.round(clip.sy * 100)} onChange={(v) => setClip({ sy: v / 100 }, 'sy')} keyed={key} normal={100} />
                    </>
                  )}
                  <SwitchRow label="Keep the shape" on={clip.linked} onChange={(linked) => setClip(linked ? { linked, sy: clip.sx } : { linked })} />
                  <PairRow label="Position" keyed={key} onReset={() => setClip({ x: 0.5, y: 0.5 })}><NumField label="Position X" unit="%" value={Math.round(clip.x * 100)} onChange={(v) => setClip({ x: v / 100 }, 'x')} /><NumField label="Position Y" unit="%" value={Math.round(clip.y * 100)} onChange={(v) => setClip({ y: v / 100 }, 'y')} /></PairRow>
                  <SliderRow label="Rotation angle" min={-180} max={180} value={clip.turn} onChange={(turn) => setClip({ turn }, 't')} keyed={key} normal={0} />
                  <SliderRow label="Slant sideways" min={-60} max={60} value={clip.kx} onChange={(kx) => setClip({ kx }, 'kx')} keyed={key} normal={0} />
                  <SliderRow label="Slant up" min={-60} max={60} value={clip.ky} onChange={(ky) => setClip({ ky }, 'ky')} keyed={key} normal={0} />
                  <Row label="Fit" keyed={key}><Segmented label="Fit" options={['fit', 'fill', 'stretch'] as const} value={clip.fit as 'fit'} render={(f) => ({ fit: 'Fit', fill: 'Fill', stretch: 'Stretch' })[f as string]} onChange={(f) => setClip({ fit: f })} /></Row>
                </Section>
                <Section title="Crop" onReset={() => setClip({ crop: START_CLIP.crop, cropRatio: '0' })}>
                  <Row label="Shape"><Select label="Shape of the crop" value={clip.cropRatio} options={RATIOS} onChange={cropTo} /></Row>
                  <Row label="Unit"><Segmented label="Unit of the crop" options={['%', 'px'] as const} value={clip.cropUnit as '%'} onChange={(cropUnit) => setClip({ cropUnit })} /></Row>
                  {([['l', 'Left', 0], ['r', 'Right', 0], ['t', 'Top', 1], ['b', 'Bottom', 1]] as const).map(([side, name, way]) => {
                    const full = px ? SRC[way] : 100;
                    return <SliderRow key={side} label={name} min={0} max={Math.round(full * 0.45)} value={Math.round(clip.crop[side] * full)} onChange={(v) => { setCrop(side, v / full, side); }} keyed={key} normal={0} />;
                  })}
                  {px && <p className="hint">{`${Math.round((1 - l - r) * SRC[0])} × ${Math.round((1 - t - b) * SRC[1])} of ${SRC[0]} × ${SRC[1]} pixels are left.`}</p>}
                </Section>
                <Section title="Composite" onReset={() => setClip({ blend: 'normal', opacity: 100 })}>
                  <Row label="Mode" keyed={key}><Select label="Blend" value={clip.blend} options={BLENDS} onChange={(blend) => setClip({ blend })} /></Row>
                  <SliderRow label="Opacity" min={0} max={100} value={clip.opacity} onChange={(opacity) => setClip({ opacity }, 'o')} keyed={key} normal={100} />
                </Section>
              </>
            )}
          </div></div>
        </aside>
      </main>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
