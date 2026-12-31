// The editor: seven small demos behind tabs. Color and Cutout use the real shader of the app (../../../src/engine/chroma.ts).
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AudioLines, Blend, Captions, Check, Crosshair, Diamond, Download, Eye, FastForward, FileText, Film, Languages, ListVideo, Magnet, Mic, Palette, Pause, Pen, Pipette, Play, Plus, RotateCcw, Scissors, Shapes,
  SlidersHorizontal, Spline, Split, Target, Trash2, Type, User, Volume2, WandSparkles, Wind, type LucideIcon } from 'lucide-react';
import { recolor } from '../../../src/engine/chroma.ts';
import { NO_ADJUST, NO_WHEEL, NO_WHEELS, type Adjust, type Wheel, type Wheels } from '../../../src/model/project.ts';
import { clip, clipAt, strip, WALL, type ClipName } from '../lib/clips';
import { clamp, cn, follow, useFrame, useTick, type Press } from '../lib/util';
import { Btn, Head, Label, Part, Points, Scene, Seg, Slider, Switch, Wave, Window } from '../ui/kit';

const W = 960;
const H = 540;
const blank = () => Object.assign(document.createElement('canvas'), { width: W, height: H });

/* ---------- Cut ---------- */

/** `skip` is how many seconds of the file lie before the start of the clip. */
interface Clip { id: number; lane: number; at: number; long: number; kind: 'video' | 'text' | 'audio'; name: string; clip?: ClipName; skip?: number }
const LONG = 20; // seconds of the small timeline
const SNAP = 0.35;
const FIRST: Clip[] = [
  { id: 1, lane: 0, at: 2, long: 5, kind: 'text', name: 'Title' },
  { id: 2, lane: 1, at: 0, long: 7, kind: 'video', name: 'Snow drive', clip: 'snow', skip: 0 },
  { id: 3, lane: 1, at: 8, long: 4.8, kind: 'video', name: 'Night ride', clip: 'ride', skip: 0 },
  { id: 4, lane: 2, at: 0, long: 17, kind: 'audio', name: 'Music' },
];
const TONE = { video: 'bg-rise', text: 'bg-coral text-on-coral', audio: 'bg-ice/20' };
const hits = (all: Clip[], c: Clip) => all.some((o) => o.id !== c.id && o.lane === c.lane && o.at < c.at + c.long - 0.01 && c.at < o.at + o.long - 0.01);

function CutDemo() {
  const [clips, setClips] = useState(FIRST);
  const [chosen, setChosen] = useState(3);
  const [play, setPlay] = useState(10.5);
  const [snap, setSnap] = useState(true);
  const [running, setRunning] = useState(false);
  const lanes = useRef<HTMLDivElement>(null);
  const next = useRef(10);
  const at = useRef(play);
  at.current = play;
  useTick(running, 50, () => setPlay((p) => (p + 0.05 >= LONG ? 0 : p + 0.05)));
  const under = (kind: Clip['kind']) => clips.find((c) => c.kind === kind && c.at <= play && play < c.at + c.long);
  const seen = under('video');

  const drag = (e: Press<HTMLElement>, id: number, mode: 'move' | 'start' | 'end') => {
    e.stopPropagation();
    setChosen(id);
    const before = clips;
    const first = before.find((c) => c.id === id)!;
    const edges = [0, LONG, play, ...before.filter((c) => c.id !== id).flatMap((c) => [c.at, c.at + c.long])];
    const near = (v: number) => (snap ? edges.find((p) => Math.abs(p - v) < SNAP) : undefined) ?? v;
    let from: number | null = null;
    follow(e, (x) => {
      from ??= x;
      const d = (x - from) * LONG;
      let c = first;
      if (mode === 'move') {
        const start = near(first.at + d);
        const end = near(first.at + first.long + d);
        c = { ...first, at: clamp(start !== first.at + d ? start : end - first.long, 0, LONG - first.long) };
      } else if (mode === 'start') {
        const start = clamp(near(first.at + d), Math.max(0, first.at - (first.skip ?? 60)), first.at + first.long - 1);
        c = { ...first, at: start, skip: first.clip && first.skip! + start - first.at, long: first.at + first.long - start };
      } else c = { ...first, long: clamp(near(first.at + first.long + d), first.at + 1, LONG) - first.at };
      setClips(hits(before, c) ? before : before.map((o) => (o.id === id ? c : o)));
    }, lanes.current!);
  };
  const split = () => setClips((all) => all.flatMap((c) => {
    if ((chosen && c.id !== chosen) || play <= c.at + 0.2 || play >= c.at + c.long - 0.2) return [c];
    return [{ ...c, long: play - c.at }, { ...c, id: next.current++, at: play, long: c.at + c.long - play, skip: c.clip && c.skip! + play - c.at }];
  }));
  const remove = (close: boolean) => setClips((all) => {
    const gone = all.find((c) => c.id === chosen);
    if (!gone) return all;
    return all.filter((c) => c !== gone).map((c) => (close && c.lane === gone.lane && c.at >= gone.at ? { ...c, at: c.at - gone.long } : c));
  });

  return (
    <div className="space-y-3">
      <div className="relative mx-auto max-w-2xl overflow-hidden rounded-xl bg-black">
        <Scene draw={(c, w, h) => { if (seen?.clip) clipAt(c, w, h, seen.clip, at.current - seen.at + seen.skip!); else { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); } }} className="aspect-video w-full" />
        {under('text') && <p className="absolute inset-x-0 top-[38%] text-center font-display text-3xl font-bold drop-shadow-[0_2px_8px_rgba(0,0,0,.8)]">First snow</p>}
        {!seen && <p className="absolute inset-0 grid place-items-center text-sm text-dim">No clip at the playhead</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn small look="main" icon={running ? Pause : Play} onClick={() => setRunning(!running)}>{running ? 'Pause' : 'Play'}</Btn>
        <Btn small icon={Split} onClick={split}>Split</Btn>
        <Btn small icon={Trash2} onClick={() => remove(false)}>Delete</Btn>
        <Btn small icon={Scissors} onClick={() => remove(true)} title="Delete and close the gap">Ripple delete</Btn>
        <Btn small icon={Magnet} active={snap} onClick={() => setSnap(!snap)}>Snap</Btn>
        <span className="grow" />
        <Btn small look="quiet" icon={RotateCcw} onClick={() => { setClips(FIRST); setChosen(3); setPlay(10.5); }}>Start again</Btn>
      </div>
      <div ref={lanes} className="relative touch-none space-y-1.5 rounded-xl border border-edge bg-ink/60 p-2" onPointerDown={(e) => follow(e, (x) => setPlay(clamp(x) * LONG))}>
        {[0, 1, 2].map((lane) => (
          <div key={lane} className="relative h-12 rounded-lg bg-rise/50">
            {clips.filter((c) => c.lane === lane).map((c) => (
              <div key={c.id} onPointerDown={(e) => drag(e, c.id, 'move')} style={{ left: `${(c.at / LONG) * 100}%`, width: `${(c.long / LONG) * 100}%`, backgroundImage: c.clip && strip(c.clip), backgroundSize: 'auto 100%' }}
                className={cn('absolute inset-y-0.5 flex cursor-grab items-center overflow-hidden rounded-md px-3 text-xs font-medium active:cursor-grabbing', TONE[c.kind], c.id === chosen && 'ring-2 ring-snow')}>
                <i className="absolute inset-y-0 left-0 w-2 cursor-ew-resize bg-black/25" onPointerDown={(e) => drag(e, c.id, 'start')} />
                {c.kind === 'audio' && <Wave className="absolute! inset-0 rounded-none!" />}
                <span className={cn('relative truncate', c.kind !== 'text' && 'rounded bg-black/70 px-1.5 text-[11px] text-white')}>{c.name}</span>
                <i className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-black/25" onPointerDown={(e) => drag(e, c.id, 'end')} />
              </div>
            ))}
          </div>
        ))}
        <i className="pointer-events-none absolute inset-y-0 w-0.5 bg-coral" style={{ left: `calc(8px + (100% - 16px) * ${play / LONG})` }} />
      </div>
      <p className="text-xs text-dim">Drag a clip to move it, or its edge to trim. Click an empty place to put the playhead there, then split.</p>
    </div>
  );
}

/* ---------- Color ---------- */

const GRADES: Record<string, { wheels: Wheels; adjust: Partial<Adjust> }> = {
  'Teal and orange': { wheels: { low: { x: -0.3, y: 0.05, light: -0.05 }, mid: NO_WHEEL, high: { x: 0.28, y: -0.16, light: 0.05 } }, adjust: { vibrance: 30 } },
  'Cold night': { wheels: { low: { x: -0.1, y: 0.2, light: -0.1 }, mid: { x: -0.2, y: 0.25, light: -0.08 }, high: NO_WHEEL }, adjust: { shadows: -20 } },
  'Warm film': { wheels: { low: { x: 0.06, y: 0, light: 0.06 }, mid: { x: 0.2, y: -0.12, light: 0.04 }, high: NO_WHEEL }, adjust: { highlights: -25 } },
};
// The colors of the wheel are content: they are the colors that the wheel gives to the picture.
const WHEEL = 'radial-gradient(closest-side, #134262 0 18%, transparent 78%), conic-gradient(from 90deg, #ff4d4d, #ff4dff, #4d4dff, #4dffff, #4dff4d, #ffff4d, #ff4d4d)';

function WheelPad({ name, value, onChange }: { name: string; value: Wheel; onChange(w: Wheel): void }) {
  const put = (x: number, y: number) => { const far = Math.max(1, Math.hypot(x, y)); onChange({ ...value, x: x / far, y: y / far }); };
  return (
    <div className="flex min-w-0 flex-col items-center gap-2">
      <div tabIndex={0} role="slider" aria-label={`${name}: drag to color, double-click to reset`} aria-valuetext={`${value.x.toFixed(2)}, ${value.y.toFixed(2)}`} title="Drag. Double-click to reset"
        className="relative aspect-square w-20 cursor-crosshair touch-none rounded-full ring-1 ring-edge" style={{ background: WHEEL }}
        onPointerDown={(e) => follow(e, (x, y) => put(x * 2 - 1, y * 2 - 1))} onDoubleClick={() => onChange(NO_WHEEL)}
        onKeyDown={(e) => {
          const step = ({ ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] } as Record<string, number[]>)[e.key];
          if (step) { e.preventDefault(); put(value.x + step[0], value.y + step[1]); }
        }}>
        <i className="pointer-events-none absolute -ml-1.5 -mt-1.5 size-3 rounded-full border-2 border-white shadow" style={{ left: `${50 + value.x * 50}%`, top: `${50 + value.y * 50}%` }} />
      </div>
      <span className="text-xs text-fog">{name}</span>
    </div>
  );
}

function ColorDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef<HTMLCanvasElement | null>(null);
  const [wheels, setWheels] = useState<Wheels>(GRADES['Teal and orange'].wheels);
  const [adjust, setAdjust] = useState<Adjust>({ ...NO_ADJUST, ...GRADES['Teal and orange'].adjust });
  const [split, setSplit] = useState(0.5);
  const [card, setCard] = useState(true); // false: no graphics card to use
  useFrame(canvas, (t) => {
    const src = (source.current ??= blank());
    clip('snow')(src.getContext('2d')!, W, H, t);
    const c = canvas.current!.getContext('2d')!;
    const graded = recolor(src, W, H, undefined, wheels, { adjust });
    if (!graded && card) setCard(false);
    c.drawImage(graded ?? src, 0, 0, W, H);
    const cut = Math.round(split * W);
    if (cut > 0) c.drawImage(src, 0, 0, cut, H, 0, 0, cut, H);
  });
  const tone = (key: 'shadows' | 'highlights' | 'vibrance', label: string) => (
    <Slider label={label} min={-100} max={100} value={adjust[key] ?? 0} onChange={(v) => setAdjust({ ...adjust, [key]: v })} />
  );
  return (
    <div className="space-y-3">
      <div className="relative cursor-ew-resize touch-none overflow-hidden rounded-xl" onPointerDown={(e) => follow(e, (x) => setSplit(clamp(x)))}>
        <canvas ref={canvas} width={W} height={H} className="aspect-video w-full" />
        <i className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_10px] shadow-white" style={{ left: `${split * 100}%` }} />
        <span className="absolute left-3 top-3 rounded-md bg-black/70 px-2 py-0.5 text-xs">Before</span>
        <span className="absolute right-3 top-3 rounded-md bg-black/70 px-2 py-0.5 text-xs">After</span>
      </div>
      {!card && <p className="rounded-lg border border-coral/40 bg-coral/10 p-2.5 text-xs text-coral-2">This browser gives no graphics card to the page, so the colors cannot change here.</p>}
      <div className="flex flex-wrap gap-2">
        {Object.keys(GRADES).map((name) => <Btn key={name} small onClick={() => { setWheels(GRADES[name].wheels); setAdjust({ ...NO_ADJUST, ...GRADES[name].adjust }); }}>{name}</Btn>)}
        <span className="grow" />
        <Btn small look="quiet" icon={RotateCcw} onClick={() => { setWheels(NO_WHEELS); setAdjust(NO_ADJUST); }}>Reset</Btn>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex justify-around gap-2">
          <WheelPad name="Shadows" value={wheels.low} onChange={(low) => setWheels({ ...wheels, low })} />
          <WheelPad name="Midtones" value={wheels.mid} onChange={(mid) => setWheels({ ...wheels, mid })} />
          <WheelPad name="Highlights" value={wheels.high} onChange={(high) => setWheels({ ...wheels, high })} />
        </div>
        <div>{tone('shadows', 'Shadows')}{tone('highlights', 'Highlights')}{tone('vibrance', 'Vibrance')}</div>
      </div>
    </div>
  );
}

/* ---------- Cutout ---------- */

const BACKS = ['Snow', 'Game', 'Road'] as const;
const BEHIND = { Snow: clip('snow'), Game: clip('game'), Road: clip('ride') };

function CutoutDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef<HTMLCanvasElement | null>(null);
  const [on, setOn] = useState(true);
  const [amount, setAmount] = useState(40);
  const [soft, setSoft] = useState(20);
  const [back, setBack] = useState<(typeof BACKS)[number]>('Snow');
  useFrame(canvas, (t) => {
    const src = (source.current ??= blank());
    clip('green')(src.getContext('2d')!, W, H, t);
    const c = canvas.current!.getContext('2d')!;
    const keyed = on ? recolor(src, W, H, { color: WALL, amount, soft, spill: 80 }) : null;
    if (keyed) BEHIND[back](c, W, H, t);
    c.drawImage(keyed ?? src, 0, 0, W, H);
  });
  return (
    <div className="space-y-3">
      <canvas ref={canvas} width={W} height={H} className="aspect-video w-full rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-3">
          <Switch label="Remove the green" on={on} onChange={setOn} />
          <div><p className="mb-2 text-sm text-fog">Behind the person</p><Seg small label="Background" options={BACKS} value={back} onChange={setBack} /></div>
        </div>
        <div>
          <Slider label="Amount" value={amount} onChange={setAmount} />
          <Slider label="Soft edge" value={soft} onChange={setSoft} />
        </div>
      </div>
    </div>
  );
}

/* ---------- Animate ---------- */

type Curve = [number, number, number, number];
const CURVES: [string, Curve][] = [['Even', [0.33, 0.33, 0.67, 0.67]], ['Soft', [0.25, 0.1, 0.25, 1]], ['Late start', [0.7, 0, 0.84, 0.2]], ['Fast start', [0.1, 0.8, 0.3, 1]]];
/** How far a movement is at a part of its time, for a speed curve with two handles. */
function eased([x1, y1, x2, y2]: Curve, part: number) {
  const bend = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 20; i++) { const mid = (low + high) / 2; if (bend(mid, x1, x2) < part) low = mid; else high = mid; }
  return bend((low + high) / 2, y1, y2);
}
const ROUND = 3.2; // seconds of one round
const WORD = 'OneClick';
const road = clip('ride');
type SpotAt = { x: number; y: number };

function CurveBox({ value, onChange }: { value: Curve; onChange(c: Curve): void }) {
  const [x1, y1, x2, y2] = value;
  const handle = (n: 0 | 1) => (
    <circle cx={(n ? x2 : x1) * 100} cy={(1 - (n ? y2 : y1)) * 100} r="5" className="cursor-grab fill-coral stroke-ink" strokeWidth="2" tabIndex={0} role="slider" aria-label={n ? 'End of the speed curve' : 'Start of the speed curve'}
      aria-valuetext={`${(n ? x2 : x1).toFixed(2)}, ${(n ? y2 : y1).toFixed(2)}`}
      onPointerDown={(e) => follow(e as unknown as Press, (x, y) => { const p = [clamp((x * 116 - 8) / 100), clamp(1 - (y * 116 - 8) / 100)]; // the picture has a border of 8 around the curve
        onChange(n ? [x1, y1, p[0], p[1]] : [p[0], p[1], x2, y2]); }, (e.currentTarget.ownerSVGElement as unknown as HTMLElement))} />
  );
  return (
    <svg viewBox="-8 -8 116 116" className="aspect-square w-full max-w-44 touch-none rounded-xl border border-edge bg-ink/70">
      <path d="M0 100 L100 0" className="stroke-edge" strokeDasharray="4 4" fill="none" />
      <path d={`M0 100 L${x1 * 100} ${(1 - y1) * 100} M100 0 L${x2 * 100} ${(1 - y2) * 100}`} className="stroke-dim" fill="none" />
      <path d={`M0 100 C${x1 * 100} ${(1 - y1) * 100} ${x2 * 100} ${(1 - y2) * 100} 100 0`} className="stroke-pick" strokeWidth="3" fill="none" />
      {handle(0)}{handle(1)}
    </svg>
  );
}

function AnimateDemo() {
  const stage = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLElement>(null);
  const [a, setA] = useState<SpotAt>({ x: 0.2, y: 0.7 });
  const [b, setB] = useState<SpotAt>({ x: 0.78, y: 0.3 });
  const [keys, setKeys] = useState<[number, number]>([0.15, 0.75]);
  const [curve, setCurve] = useState<Curve>(CURVES[1][1]);
  const [letters, setLetters] = useState(true);
  useFrame(stage, (t) => {
    const now = (t % ROUND) / ROUND;
    const part = clamp((now - keys[0]) / Math.max(0.01, keys[1] - keys[0]));
    const e = eased(curve, part);
    const el = card.current!;
    el.style.left = `${(a.x + (b.x - a.x) * e) * 100}%`;
    el.style.top = `${(a.y + (b.y - a.y) * e) * 100}%`;
    [...el.children].forEach((ch, i) => { (ch as HTMLElement).style.opacity = letters ? String(clamp(part * (WORD.length + 1) - i)) : '1'; });
    head.current!.style.left = `${now * 100}%`;
  });
  const spot = (at: SpotAt, set: (s: SpotAt) => void, name: string) => (
    <i title={`Drag: ${name}`} className="absolute -ml-2.5 -mt-2.5 size-5 cursor-grab touch-none rounded-full border-2 border-ice bg-ink" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
      onPointerDown={(e) => follow(e, (x, y) => set({ x: clamp(x, 0.08, 0.92), y: clamp(y, 0.1, 0.9) }), stage.current!)} />
  );
  const key = (n: 0 | 1) => (
    <button type="button" aria-label={n ? 'Last keyframe' : 'First keyframe'} className="absolute top-1/2 -ml-3 -mt-3 grid size-6 cursor-ew-resize touch-none place-items-center text-coral-2" style={{ left: `${keys[n] * 100}%` }}
      onPointerDown={(e) => follow(e, (x) => setKeys(n ? [keys[0], clamp(x, keys[0] + 0.1, 1)] : [clamp(x, 0, keys[1] - 0.1), keys[1]]), e.currentTarget.parentElement!)}>
      <Diamond size={16} fill="currentColor" />
    </button>
  );
  return (
    <div className="space-y-3">
      <div ref={stage} className="relative aspect-video w-full overflow-hidden rounded-xl border border-edge bg-ink">
        <Scene draw={road} className="absolute inset-0 size-full object-cover opacity-70" />
        <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><line x1={a.x * 100} y1={a.y * 100} x2={b.x * 100} y2={b.y * 100} className="stroke-ice/60" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" /></svg>
        {spot(a, setA, 'where it starts')}
        {spot(b, setB, 'where it ends')}
        <div ref={card} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-xl bg-coral px-4 py-2 font-display text-xl font-bold text-on-coral shadow-xl shadow-shade/40">
          {[...WORD].map((ch, i) => <span key={i}>{ch}</span>)}
        </div>
      </div>
      <div className="relative h-8 rounded-lg border border-edge bg-ink/60">{key(0)}{key(1)}<i ref={head} className="pointer-events-none absolute inset-y-0 w-0.5 bg-snow" /></div>
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <div className="space-y-3">
          <Switch label="Text letter by letter" on={letters} onChange={setLetters} />
          <div className="flex flex-wrap gap-2">{CURVES.map(([name, c]) => <Btn key={name} small active={c.every((v, i) => v === curve[i])} onClick={() => setCurve(c)}>{name}</Btn>)}</div>
          <p className="text-xs text-dim">Drag the two dots in the picture, the two keyframes on the line under it, and the handles of the speed curve.</p>
        </div>
        <CurveBox value={curve} onChange={setCurve} />
      </div>
    </div>
  );
}

/* ---------- Sound ---------- */

const NOTES = [440, 554, 659, 554, 494, 622, 740, 622];
const NOISE = 0.012;
const HUM = 0.14;
interface Rig { ctx: AudioContext; noise: GainNode; hum: GainNode; all: GainNode; ear: AnalyserNode; stop(): void }

/** A small tune with noise and hum on top, made by the browser. The switches turn the noise and the hum down. */
function rig(): Rig {
  const ctx = new AudioContext();
  const all = ctx.createGain();
  const ear = ctx.createAnalyser();
  ear.fftSize = 512;
  ear.minDecibels = -75;
  ear.maxDecibels = -12;
  all.connect(ear).connect(ctx.destination);
  const part = (level: number) => { const g = ctx.createGain(); g.gain.value = level; g.connect(all); return g; };
  const tune = ctx.createOscillator();
  tune.type = 'triangle';
  tune.connect(part(0.22));
  const samples = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  samples.getChannelData(0).forEach((_, i, data) => { data[i] = Math.random() * 2 - 1; });
  const hiss = ctx.createBufferSource();
  hiss.buffer = samples;
  hiss.loop = true;
  const noise = part(NOISE);
  hiss.connect(noise);
  const low = ctx.createOscillator();
  low.frequency.value = 50;
  const hum = part(HUM);
  low.connect(hum);
  let step = 0;
  const beat = window.setInterval(() => tune.frequency.setTargetAtTime(NOTES[step++ % NOTES.length], ctx.currentTime, 0.02), 280);
  for (const s of [tune, hiss, low]) s.start();
  return { ctx, noise, hum, all, ear, stop() { window.clearInterval(beat); void ctx.close(); } };
}

function SoundDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sound = useRef<Rig | null>(null);
  const [playing, setPlaying] = useState(false);
  const [clean, setClean] = useState(false);
  const [noHum, setNoHum] = useState(false);
  const [volume, setVolume] = useState(60);
  const level = (node: 'noise' | 'hum' | 'all', v: number) => { const s = sound.current; s?.[node].gain.setTargetAtTime(v, s.ctx.currentTime, 0.12); };
  useEffect(() => level('noise', clean ? 0 : NOISE), [clean]);
  useEffect(() => level('hum', noHum ? 0 : HUM), [noHum]);
  useEffect(() => level('all', volume / 100), [volume]);
  useEffect(() => () => sound.current?.stop(), []);
  // Away from the screen it is quiet.
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { if (!e.isIntersecting && sound.current?.ctx.state === 'running') { void sound.current.ctx.suspend(); setPlaying(false); } });
    watch.observe(canvas.current!);
    return () => watch.disconnect();
  }, []);
  const toggle = () => {
    if (!sound.current) {
      sound.current = rig();
      level('noise', clean ? 0 : NOISE); level('hum', noHum ? 0 : HUM); level('all', volume / 100);
    } else void (playing ? sound.current.ctx.suspend() : sound.current.ctx.resume());
    setPlaying(!playing);
  };
  useFrame(canvas, () => {
    const el = canvas.current!;
    const c = el.getContext('2d')!;
    const bars = new Uint8Array(64);
    if (playing) sound.current?.ear.getByteFrequencyData(bars);
    c.clearRect(0, 0, el.width, el.height);
    const wide = el.width / bars.length;
    bars.forEach((v, i) => {
      const h = Math.max(3, (v / 255) * el.height);
      c.fillStyle = i < 2 ? '#ff6b5a' : '#86cbf5';
      c.fillRect(i * wide + 1, el.height - h, wide - 2, h);
    });
  });
  return (
    <div className="space-y-3">
      <canvas ref={canvas} width={640} height={200} className="h-40 w-full rounded-xl border border-edge bg-ink/70" />
      <div className="flex flex-wrap items-center gap-3">
        <Btn look="main" icon={playing ? Pause : Play} onClick={toggle}>{playing ? 'Pause' : 'Play the sound'}</Btn>
        <p className="min-w-0 flex-1 basis-48 text-xs text-dim">This plays a real sound. The coral bars at the left are the hum. The low blue floor is the noise.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-3">
          <Switch label="Take away noise" on={clean} onChange={setClean} />
          <Switch label="Take away hum" on={noHum} onChange={setNoHum} />
        </div>
        <Slider label="Volume" value={volume} onChange={setVolume} show={(v) => `${v}%`} />
      </div>
    </div>
  );
}

/* ---------- Captions ---------- */

const SAID = 'Every cut, every color and every sound is made on your own device.'.split(' ');
const EACH = 0.42; // seconds for one word
const two = (n: number) => String(n).padStart(2, '0');
const stamp = (s: number) => `00:00:${two(Math.floor(s))},${String(Math.round((s % 1) * 1000)).padStart(3, '0')}`;
const SRT = [SAID.slice(0, 6), SAID.slice(6)].map((line, i) => `${i + 1}\n${stamp(i * 6 * EACH)} --> ${stamp((i ? SAID.length : 6) * EACH)}\n${line.join(' ')}`).join('\n\n');
const CAP_LOOKS = ['Plain', 'Box', 'Word'] as const;
const talking = clip('talk');

function CaptionsDemo() {
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const [look, setLook] = useState<(typeof CAP_LOOKS)[number]>('Word');
  useFrame(box, (t) => {
    const at = Math.floor((t % ((SAID.length + 3) * EACH)) / EACH);
    if (at !== now) setNow(at);
  });
  const first = now < 6 ? 0 : 6;
  return (
    <div className="space-y-3">
      <div ref={box} className="relative overflow-hidden rounded-xl">
        <Scene draw={talking} className="aspect-video w-full" />
        <p className={cn('absolute inset-x-6 bottom-5 text-center font-display text-lg font-bold leading-snug md:text-2xl', look === 'Plain' && '[text-shadow:0_2px_6px_#000]')}>
          {SAID.slice(first, first + 6).map((w, i) => {
            const at = first + i;
            return (
              <span key={w + i} className={cn('transition-all', look === 'Box' && 'box-decoration-clone bg-black/80 px-1.5 py-0.5',
                look === 'Word' && (at === now ? 'rounded bg-coral px-1 text-on-coral' : at < now ? '[text-shadow:0_2px_6px_#000]' : 'opacity-45 [text-shadow:0_2px_6px_#000]'))}>{w} </span>
            );
          })}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3"><span className="text-sm text-fog">Look of the captions</span><Seg small label="Look of the captions" options={CAP_LOOKS} value={look} onChange={setLook} /></div>
      <pre className="overflow-x-auto rounded-xl border border-edge bg-ink/70 p-3 font-mono text-xs leading-relaxed text-fog">{SRT}</pre>
    </div>
  );
}

/* ---------- Export ---------- */

const KINDS = ['MP4', 'MOV', 'MKV', 'WebM'] as const;
const SIZES = ['720p', '1080p', '4K'] as const;
interface Job { id: number; name: string; done: number }

function ExportDemo() {
  const [kind, setKind] = useState<(typeof KINDS)[number]>('MP4');
  const [size, setSize] = useState<(typeof SIZES)[number]>('1080p');
  const [jobs, setJobs] = useState<Job[]>([{ id: 0, name: 'Stream highlights 1080p.mp4', done: 100 }]);
  const next = useRef(1);
  const busy = jobs.some((j) => j.done < 100);
  // One job runs at a time, as in the app.
  useTick(busy, 90, () => setJobs((all) => { const at = all.findIndex((j) => j.done < 100); return all.map((j, i) => (i === at ? { ...j, done: Math.min(100, j.done + 3) } : j)); }));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Seg small label="Kind of file" options={KINDS} value={kind} onChange={setKind} />
        <Seg small label="Size" options={SIZES} value={size} onChange={setSize} />
        <span className="grow" />
        <Btn small look="main" icon={Plus} onClick={() => setJobs((all) => [...all.slice(-4), { id: next.current++, name: `Stream highlights ${size}.${kind.toLowerCase()}`, done: 0 }])}>Add to queue</Btn>
      </div>
      <ul className="space-y-2">
        <AnimatePresence initial={false}>
          {jobs.map((j, i) => {
            const waits = j.done === 0 && jobs.findIndex((o) => o.done < 100) !== i;
            return (
              <motion.li key={j.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-xl border border-edge bg-ink/60 p-3">
                <div className="flex items-center gap-3 text-[13px]">
                  {j.done === 100 ? <Check size={16} className="text-ice" /> : <Film size={16} className="text-fog" />}
                  <span className="min-w-0 grow truncate font-mono">{j.name}</span>
                  <span className={cn('font-mono text-xs', j.done === 100 ? 'text-ice' : 'text-fog')}>{j.done === 100 ? 'Ready' : waits ? 'Waits' : `${j.done}%`}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-edge"><i className={cn('block h-full rounded-full transition-[width]', j.done === 100 ? 'bg-ice' : 'bg-ice')} style={{ width: `${j.done}%` }} /></div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      <p className="text-xs text-dim">This queue only shows how it works. In the app each job writes a real file while you go on editing.</p>
    </div>
  );
}

/* ---------- The tabs ---------- */

interface Tab { id: string; name: string; icon: LucideIcon; title: string; lead: string; points: readonly (readonly [LucideIcon, string])[]; Demo: ComponentType }
const TABS: Tab[] = [
  { id: 'cut', name: 'Cut', icon: Scissors, title: 'Cut without fear.', lead: 'Layers are free. Clips snap, trim and split, and nothing is lost when two would overlap.', Demo: CutDemo,
    points: [[Scissors, 'Ripple, roll, slip and slide'], [FastForward, 'Speed points, reverse and freeze frame'], [Split, 'Cuts at scene changes, by itself'], [Crosshair, 'Steady picture for hand-held video']] },
  { id: 'color', name: 'Color', icon: Palette, title: 'Color like a colorist.', lead: 'These wheels use the same shader as the app. Drag one and the picture changes at once.', Demo: ColorDemo,
    points: [[Palette, 'Wheels, curves and scopes'], [Blend, 'LUTs, presets and film looks'], [WandSparkles, 'Auto color, and match to another clip'], [Shapes, 'Colors for a part of the picture, with masks']] },
  { id: 'cutout', name: 'Cutout', icon: Pipette, title: 'Take the background away.', lead: 'The green wall is keyed here by the shader of the app. In the app, people are also found without a wall.', Demo: CutoutDemo,
    points: [[User, 'People without a green screen, found on this device'], [Shapes, 'Masks as a ready or drawn shape'], [Target, 'Clips and masks follow a face or a thing']] },
  { id: 'animate', name: 'Animate', icon: Diamond, title: 'Make it move.', lead: 'Keyframes for almost every value, each with its own speed curve.', Demo: AnimateDemo,
    points: [[Diamond, 'Keyframes with marks on the clip'], [Pen, 'A way drawn in the picture'], [Spline, 'A speed curve for each movement'], [Type, 'Text letter by letter']] },
  { id: 'sound', name: 'Sound', icon: AudioLines, title: 'Sound that is clean.', lead: 'Take away noise and hum, then shape the sound with an equalizer, a compressor and a limiter.', Demo: SoundDemo,
    points: [[Wind, 'Noise, room echo, hum, wind and sharp S'], [SlidersHorizontal, 'A mixer with live meters and LUFS'], [Mic, 'Voice recording, and music that gets quieter under it'], [Volume2, 'Loudness goals for the export']] },
  { id: 'captions', name: 'Captions', icon: Captions, title: 'Captions that write themselves.', lead: 'The app listens on your device and writes the words. Some looks show the word that is said.', Demo: CaptionsDemo,
    points: [[Captions, 'From the sound, a text or a file'], [Languages, 'Translations made on this device'], [FileText, 'Opens and saves SRT, VTT, ASS and SSA']] },
  { id: 'export', name: 'Export', icon: Download, title: 'Export, and keep editing.', lead: 'MP4, MOV, MKV and WebM. Exports wait in a queue and run in the background.', Demo: ExportDemo,
    points: [[ListVideo, 'Everything, a range or single clips'], [Volume2, 'Sound only as MP3, WAV, M4A or FLAC'], [Eye, 'WebM without a background']] },
];

export function Edit() {
  const [tab, setTab] = useState('color');
  const now = TABS.find((t) => t.id === tab)!;
  return (
    <Part id="edit">
      <Head art="edit" flip eyebrow="04 / Edit" title={<>Then edit it <span className="mark">like a professional.</span></>}
        lead="The recording is already on the timeline. Cut it, grade it, clean the sound and add captions in the same app, with tools that a film editor knows." />
      <div>
        <div role="tablist" aria-label="Kinds of editing" className="mb-6 flex flex-wrap gap-2">
          {TABS.map(({ id, name, icon: Icon }) => (
            <button key={id} type="button" role="tab" aria-selected={id === tab} onClick={() => setTab(id)}
              className={cn('relative flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors', id === tab ? 'border-transparent text-on-pick' : 'border-edge text-fog hover:text-snow')}>
              {id === tab && <motion.span layoutId="edit-tab" className="absolute inset-0 rounded-xl bg-pick" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
              <Icon size={16} className="relative" /><span className="relative">{name}</span>
            </button>
          ))}
        </div>
        <div className="grid items-start gap-6 lg:grid-cols-[280px_1fr]">
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.2 }} className="panel order-last p-6 lg:order-first">
              <Label>Try it</Label>
              <h3 className="mt-2 text-2xl font-semibold">{now.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-fog">{now.lead}</p>
              <Points className="mt-5" list={now.points} />
            </motion.div>
          </AnimatePresence>
          <Window title={`Edit: ${now.name}`}>
            <AnimatePresence mode="wait">
              <motion.div key={tab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="p-4"><now.Demo /></motion.div>
            </AnimatePresence>
          </Window>
        </div>
      </div>
    </Part>
  );
}
