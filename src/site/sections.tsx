// The parts of the website after the start. Each one has something to try.
// Color and Cutout use the shader of the app (src/engine/chroma.ts). The others are small examples made for this page.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../components/Icon';
import { NEW_COLORS } from '../data/catalog';
import { drawScene, figureAt, type SceneKind } from '../data/scenes';
import { token } from '../editor/look';
import { Button, CurveBox, IconButton, Segmented, Select, SliderRow, SwitchRow, Tabs } from '../editor/ui';
import { recolor } from '../engine/chroma';
import { CURVE, NO_ADJUST, NO_WHEEL, NO_WHEELS, type Adjust, type Wheel, type Wheels } from '../model/project';
import { SCREENS } from './features';
import { clamp, follow, Mock, Part, SCENE_H, SCENE_W, SceneCanvas, useFrame, type Layout, type Press } from './kit';

type Curve = typeof CURVE;
const blank = () => Object.assign(document.createElement('canvas'), { width: SCENE_W, height: SCENE_H });
/* ---------- 02 Cut ---------- */

interface Clip { id: number; lane: number; at: number; long: number; kind: 'video' | 'text' | 'audio'; name: string }
const LONG = 20; // seconds of the small timeline
const SNAP = 0.35;
const FIRST: Clip[] = [
  { id: 1, lane: 0, at: 2, long: 5, kind: 'text', name: 'Title' },
  { id: 2, lane: 1, at: 0, long: 7, kind: 'video', name: 'Morning' },
  { id: 3, lane: 1, at: 8, long: 6, kind: 'video', name: 'Walk' },
  { id: 4, lane: 2, at: 0, long: 17, kind: 'audio', name: 'Music' },
];
const hits = (all: Clip[], c: Clip) => all.some((o) => o.id !== c.id && o.lane === c.lane && o.at < c.at + c.long - 0.01 && c.at < o.at + o.long - 0.01);

function CutDemo() {
  const [clips, setClips] = useState(FIRST);
  const [chosen, setChosen] = useState(3);
  const [play, setPlay] = useState(10.5);
  const [snap, setSnap] = useState(true);
  const lanes = useRef<HTMLDivElement>(null);
  const next = useRef(10);

  const drag = (e: Press<HTMLElement>, id: number, mode: 'move' | 'start' | 'end') => {
    e.stopPropagation();
    setChosen(id);
    const before = clips;
    const first = before.find((c) => c.id === id)!;
    const edges = [0, LONG, play, ...before.filter((c) => c.id !== id).flatMap((c) => [c.at, c.at + c.long])];
    const near = (v: number) => { const to = snap ? edges.find((p) => Math.abs(p - v) < SNAP) : undefined; return to ?? v; };
    let from: number | null = null;
    follow(e, (x) => {
      from ??= x;
      const d = (x - from) * LONG;
      let c = first;
      if (mode === 'move') {
        const at = near(first.at + d);
        const end = near(first.at + first.long + d);
        c = { ...first, at: clamp(at !== first.at + d ? at : end - first.long, 0, LONG - first.long) };
      } else if (mode === 'start') {
        const at = clamp(near(first.at + d), 0, first.at + first.long - 1);
        c = { ...first, at, long: first.at + first.long - at };
      } else c = { ...first, long: clamp(near(first.at + first.long + d), first.at + 1, LONG) - first.at };
      setClips(hits(before, c) ? before : before.map((o) => (o.id === id ? c : o)));
    }, lanes.current!);
  };
  const split = () => setClips((all) => all.flatMap((c) => {
    if ((chosen && c.id !== chosen) || play <= c.at + 0.2 || play >= c.at + c.long - 0.2) return [c];
    return [{ ...c, long: play - c.at }, { ...c, id: next.current++, at: play, long: c.at + c.long - play }];
  }));
  const remove = (close: boolean) => setClips((all) => {
    const gone = all.find((c) => c.id === chosen);
    if (!gone) return all;
    return all.filter((c) => c !== gone).map((c) => (close && c.lane === gone.lane && c.at >= gone.at ? { ...c, at: c.at - gone.long } : c));
  });

  return (
    <>
      <div className="demo__row">
        <Button icon="split" onClick={split}>Split</Button>
        <Button icon="trash" onClick={() => remove(false)}>Delete</Button>
        <Button icon="ripple" onClick={() => remove(true)} title="Delete and close the gap">Ripple delete</Button>
        <IconButton icon="magnet" label="Snap" active={snap} onClick={() => setSnap(!snap)} />
        <span className="grow" />
        <Button icon="reset" onClick={() => { setClips(FIRST); setChosen(3); setPlay(10.5); }}>Start again</Button>
      </div>
      <div ref={lanes} className="cut" onPointerDown={(e) => follow(e, (x) => setPlay(clamp(x) * LONG))}>
        {[0, 1, 2].map((lane) => (
          <div key={lane} className="cut__lane">
            {clips.filter((c) => c.lane === lane).map((c) => (
              <div key={c.id} className={`cut__clip mock__clip--${c.kind} ${c.id === chosen ? 'is-active' : ''}`} style={{ left: `${(c.at / LONG) * 100}%`, width: `${(c.long / LONG) * 100}%` }}
                onPointerDown={(e) => drag(e, c.id, 'move')}>
                <i className="cut__edge" onPointerDown={(e) => drag(e, c.id, 'start')} />
                <span className="ellipsis">{c.name}</span>
                <i className="cut__edge" onPointerDown={(e) => drag(e, c.id, 'end')} />
              </div>
            ))}
          </div>
        ))}
        <i className="cut__head" style={{ left: `${(play / LONG) * 100}%` }} />
      </div>
      <p className="hint">Drag a clip to move it, or its edge to trim. Click an empty place to put the playhead there, then split.</p>
    </>
  );
}

/* ---------- 03 Color ---------- */

const LOOKS: Record<string, { wheels: Wheels; adjust: Partial<Adjust> }> = {
  'Teal and orange': { wheels: { low: { x: -0.3, y: 0.05, light: -0.05 }, mid: NO_WHEEL, high: { x: 0.28, y: -0.16, light: 0.05 } }, adjust: { vibrance: 30 } },
  'Cold night': { wheels: { low: { x: -0.1, y: 0.2, light: -0.1 }, mid: { x: -0.2, y: 0.25, light: -0.08 }, high: NO_WHEEL }, adjust: { shadows: -20 } },
  'Warm film': { wheels: { low: { x: 0.06, y: 0, light: 0.06 }, mid: { x: 0.2, y: -0.12, light: 0.04 }, high: NO_WHEEL }, adjust: { highlights: -25 } },
};

function WheelPad({ name, value, onChange }: { name: string; value: Wheel; onChange(w: Wheel): void }) {
  const put = (x: number, y: number) => {
    const far = Math.max(1, Math.hypot(x, y));
    onChange({ ...value, x: x / far, y: y / far });
  };
  return (
    <div className="wheelpad__box">
      <div className="wheelpad" tabIndex={0} aria-label={`${name}: drag to color, double-click to reset`} title="Drag. Double-click to reset"
        onPointerDown={(e) => follow(e, (x, y) => put(x * 2 - 1, y * 2 - 1))} onDoubleClick={() => onChange(NO_WHEEL)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key];
          if (step) { e.preventDefault(); put(value.x + step[0], value.y + step[1]); }
        }}>
        <i className="wheelpad__dot" style={{ left: `${50 + value.x * 50}%`, top: `${50 + value.y * 50}%` }} />
      </div>
      <span className="caption">{name}</span>
    </div>
  );
}

function ColorDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef<HTMLCanvasElement | null>(null);
  const [wheels, setWheels] = useState<Wheels>(NO_WHEELS);
  const [adjust, setAdjust] = useState<Adjust>(NO_ADJUST);
  const [split, setSplit] = useState(0.5);
  const [card, setCard] = useState(true); // false: no graphics card to use
  useFrame(canvas, (t) => {
    const src = (source.current ??= blank());
    drawScene(src.getContext('2d')!, SCENE_W, SCENE_H, t, 'sunset');
    const c = canvas.current!.getContext('2d')!;
    const graded = recolor(src, SCENE_W, SCENE_H, undefined, wheels, { adjust });
    if (!graded && card) setCard(false);
    c.drawImage(graded ?? src, 0, 0, SCENE_W, SCENE_H);
    const cut = Math.round(split * SCENE_W);
    if (cut > 0) c.drawImage(src, 0, 0, cut, SCENE_H, 0, 0, cut, SCENE_H);
  });
  const tone = (key: 'shadows' | 'highlights' | 'vibrance') => ({ value: adjust[key] ?? 0, normal: 0, onChange: (v: number) => setAdjust({ ...adjust, [key]: v }) });
  return (
    <>
      <div className="demo__pic demo__pic--drag" onPointerDown={(e) => follow(e, (x) => setSplit(clamp(x)))}>
        <canvas ref={canvas} width={SCENE_W} height={SCENE_H} />
        <i className="splitline" style={{ left: `${split * 100}%` }} />
        <span className="pictag">Before</span>
        <span className="pictag pictag--end">After</span>
      </div>
      {!card && <p className="note note--bad">This browser gives no graphics card to the page, so the colors cannot change here.</p>}
      <div className="demo__row">
        {Object.keys(LOOKS).map((name) => <Button key={name} onClick={() => { setWheels(LOOKS[name].wheels); setAdjust({ ...NO_ADJUST, ...LOOKS[name].adjust }); }}>{name}</Button>)}
        <span className="grow" />
        <Button icon="reset" onClick={() => { setWheels(NO_WHEELS); setAdjust(NO_ADJUST); }}>Reset</Button>
      </div>
      <div className="demo__cols">
        <div className="wheelpads">
          <WheelPad name="Shadows" value={wheels.low} onChange={(low) => setWheels({ ...wheels, low })} />
          <WheelPad name="Midtones" value={wheels.mid} onChange={(mid) => setWheels({ ...wheels, mid })} />
          <WheelPad name="Highlights" value={wheels.high} onChange={(high) => setWheels({ ...wheels, high })} />
        </div>
        <div className="stack">
          <SliderRow label="Shadows" {...tone('shadows')} />
          <SliderRow label="Highlights" {...tone('highlights')} />
          <SliderRow label="Vibrance" {...tone('vibrance')} />
        </div>
      </div>
    </>
  );
}

/* ---------- 04 Cutout and follow ---------- */

function CutoutDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef<HTMLCanvasElement | null>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const [on, setOn] = useState(true);
  const [amount, setAmount] = useState(40);
  const [soft, setSoft] = useState(20);
  const [back, setBack] = useState<'City' | 'Sunset'>('City');
  const [tagged, setTagged] = useState(true);
  useFrame(canvas, (t) => {
    const src = (source.current ??= blank());
    drawScene(src.getContext('2d')!, SCENE_W, SCENE_H, t, 'studio');
    const c = canvas.current!.getContext('2d')!;
    const keyed = on ? recolor(src, SCENE_W, SCENE_H, { color: NEW_COLORS.screen, amount, soft, spill: 80 }) : null;
    if (keyed) drawScene(c, SCENE_W, SCENE_H, t, back.toLowerCase() as SceneKind, false);
    c.drawImage(keyed ?? src, 0, 0, SCENE_W, SCENE_H);
    const { x, y } = figureAt(t);
    if (tag.current) { tag.current.style.left = `${x * 100}%`; tag.current.style.top = `${(y - 0.36) * 100}%`; }
  });
  return (
    <>
      <div className="demo__pic">
        <canvas ref={canvas} width={SCENE_W} height={SCENE_H} />
        {tagged && <span ref={tag} className="pictag pictag--follow"><Icon name="target" size={12} /> Follows the person</span>}
      </div>
      <div className="demo__cols">
        <div className="stack">
          <SwitchRow label="Remove the green" on={on} onChange={setOn} />
          <SwitchRow label="A label that follows" on={tagged} onChange={setTagged} />
          <div className="demo__row"><span className="hint grow">Background</span><Segmented label="Background" options={['City', 'Sunset']} value={back} onChange={setBack} /></div>
        </div>
        <div className="stack">
          <SliderRow label="Amount" min={0} max={100} value={amount} normal={40} onChange={setAmount} />
          <SliderRow label="Soft edge" min={0} max={100} value={soft} normal={20} onChange={setSoft} />
        </div>
      </div>
    </>
  );
}

/* ---------- 05 Animate ---------- */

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
type Spot = { x: number; y: number };

function AnimateDemo() {
  const stage = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLElement>(null);
  const [a, setA] = useState<Spot>({ x: 0.2, y: 0.7 });
  const [b, setB] = useState<Spot>({ x: 0.78, y: 0.3 });
  const [keys, setKeys] = useState<[number, number]>([0.15, 0.75]);
  const [curve, setCurve] = useState<Curve>(CURVE);
  const [letters, setLetters] = useState(true);
  useFrame(stage, (t) => {
    const now = (t % ROUND) / ROUND;
    const part = clamp((now - keys[0]) / Math.max(0.01, keys[1] - keys[0]));
    const e = eased(curve, part);
    const { style } = card.current!;
    style.left = `${(a.x + (b.x - a.x) * e) * 100}%`;
    style.top = `${(a.y + (b.y - a.y) * e) * 100}%`;
    style.setProperty('--said', letters ? String(part * (WORD.length + 1)) : '99');
    head.current!.style.left = `${now * 100}%`;
  });
  const spot = (at: Spot, set: (s: Spot) => void, name: string) => (
    <i className="anim__spot" title={`Drag: ${name}`} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
      onPointerDown={(e) => follow(e, (x, y) => set({ x: clamp(x, 0.08, 0.92), y: clamp(y, 0.1, 0.9) }), stage.current!)} />
  );
  const key = (n: 0 | 1) => (
    <button type="button" className="keys__key" aria-label={n ? 'Last keyframe' : 'First keyframe'} style={{ left: `${keys[n] * 100}%` }}
      onPointerDown={(e) => follow(e, (x) => setKeys(n ? [keys[0], clamp(x, keys[0] + 0.1, 1)] : [clamp(x, 0, keys[1] - 0.1), keys[1]]), e.currentTarget.parentElement!)}>
      <Icon name="key" size={14} />
    </button>
  );
  return (
    <>
      <div ref={stage} className="demo__pic anim">
        <svg className="anim__way" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><line x1={a.x * 100} y1={a.y * 100} x2={b.x * 100} y2={b.y * 100} /></svg>
        {spot(a, setA, 'where it starts')}
        {spot(b, setB, 'where it ends')}
        <div ref={card} className="anim__card">{[...WORD].map((ch, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{ch}</span>)}</div>
      </div>
      <div className="keys">{key(0)}{key(1)}<i ref={head} className="keys__head" /></div>
      <div className="demo__cols">
        <div className="stack">
          <SwitchRow label="Text letter by letter" on={letters} onChange={setLetters} />
          <p className="hint">Drag the two dots in the picture, and the two keyframes on the line under it.</p>
        </div>
        <CurveBox label="Speed curve" value={curve} onChange={setCurve} />
      </div>
    </>
  );
}

/* ---------- 06 Sound ---------- */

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
  const [volume, setVolume] = useState(70);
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
      const h = Math.max(2, (v / 255) * el.height);
      c.fillStyle = token(i < 2 ? '--warn' : '--value');
      c.fillRect(i * wide + 1, el.height - h, wide - 2, h);
    });
  });
  return (
    <>
      <div className="demo__pic demo__pic--low"><canvas ref={canvas} width={640} height={200} /></div>
      <div className="demo__row">
        <Button variant="primary" icon={playing ? 'pause' : 'play'} onClick={toggle}>{playing ? 'Pause' : 'Play the sound'}</Button>
        <span className="hint">The yellow bars at the left are the hum. The low blue floor is the noise.</span>
      </div>
      <div className="demo__cols">
        <div className="stack">
          <SwitchRow label="Take away noise" on={clean} onChange={setClean} />
          <SwitchRow label="Take away hum" on={noHum} onChange={setNoHum} />
        </div>
        <SliderRow label="Volume" min={0} max={100} value={volume} normal={70} onChange={setVolume} />
      </div>
    </>
  );
}

/* ---------- 07 Captions ---------- */

const SAID = 'Every cut, every color and every sound is made on your own device.'.split(' ');
const EACH = 0.42; // seconds for one word
const two = (n: number) => String(n).padStart(2, '0');
const stamp = (s: number) => `00:00:${two(Math.floor(s))},${String(Math.round((s % 1) * 1000)).padStart(3, '0')}`;
const SRT = [SAID.slice(0, 6), SAID.slice(6)].map((line, i) => `${i + 1}\n${stamp(i * 6 * EACH)} --> ${stamp((i ? SAID.length : 6) * EACH)}\n${line.join(' ')}`).join('\n\n');

function CaptionsDemo() {
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const [look, setLook] = useState<'Plain' | 'Box' | 'Word'>('Word');
  useFrame(box, (t) => {
    const at = Math.floor((t % ((SAID.length + 3) * EACH)) / EACH);
    if (at !== now) setNow(at);
  });
  const first = now < 6 ? 0 : 6;
  return (
    <>
      <div ref={box} className="demo__pic">
        <SceneCanvas kind="city" />
        <p className={`cap cap--${look.toLowerCase()}`}>
          {SAID.slice(first, first + 6).map((w, i) => <span key={w + i} className={first + i === now ? 'is-now' : first + i < now ? 'is-said' : ''}>{w} </span>)}
        </p>
      </div>
      <div className="demo__row"><span className="hint grow">Look of the captions</span><Segmented label="Look of the captions" options={['Plain', 'Box', 'Word']} value={look} onChange={setLook} /></div>
      <pre className="srt mono">{SRT}</pre>
    </>
  );
}

/* ---------- 08 Five screens ---------- */

const SCREEN_LINES: Record<string, string> = {
  edit: 'Library, preview, properties and timeline.',
  audio: 'A mixer for each layer, live meters and loudness.',
  color: 'Wheels, curves and scopes around a large picture.',
  effects: 'The effect library, animation, cutout and masks.',
  export: 'What to export, the kind of file, and a queue with progress.',
};

function ScreensDemo() {
  const [screen, setScreen] = useState<string>('edit');
  return (
    <>
      <Tabs tabs={SCREENS} value={screen} onChange={setScreen} />
      <div className="demo__stage"><Mock layout={screen as Layout} /></div>
      <p className="hint">{SCREEN_LINES[screen]} The project, the time and the undo steps stay the same.</p>
    </>
  );
}

/* ---------- 09 Private ---------- */

const LOCAL = [['captions', 'Captions from the sound'], ['person', 'People without a green screen'], ['target', 'Following a face or a thing'], ['wand', 'Noise taken away'], ['export', 'The export']] as const;

function PrivateDemo() {
  const [net, setNet] = useState(true);
  return (
    <>
      <SwitchRow label="Internet" on={net} onChange={setNet} />
      <ul className="plist">
        {LOCAL.map(([icon, name]) => <li key={name}><Icon name={icon} size={16} /><span className="grow">{name}</span><span className="okmark"><Icon name="check" size={12} /> On this device</span></li>)}
      </ul>
      <div className="sent"><b className="mono">0 B</b><span className="hint">of your videos sent away{net ? '' : '. Without internet everything above still works'}</span></div>
    </>
  );
}

/* ---------- 10 Desktop and Android ---------- */

function DevicesDemo() {
  const [device, setDevice] = useState<'Desktop' | 'Tablet' | 'Phone'>('Desktop');
  return (
    <>
      <div className="demo__row"><span className="hint grow">The same editor on</span><Segmented label="Device" options={['Desktop', 'Tablet', 'Phone']} value={device} onChange={setDevice} /></div>
      <div className="demo__stage demo__stage--center">
        <div className={`device device--${device.toLowerCase()}`}><Mock layout={device === 'Desktop' ? 'edit' : 'phone'} /></div>
      </div>
    </>
  );
}

/* ---------- 11 Export ---------- */

const KINDS = [['mp4', 'MP4'], ['mov', 'MOV'], ['mkv', 'MKV'], ['webm', 'WebM']] as const;
interface Job { id: number; name: string; done: number }

function ExportDemo() {
  const [kind, setKind] = useState('mp4');
  const [size, setSize] = useState<'720p' | '1080p' | '4K'>('1080p');
  const [jobs, setJobs] = useState<Job[]>([{ id: 0, name: 'Morning walk 1080p.mp4', done: 100 }]);
  const busy = jobs.some((j) => j.done < 100);
  useEffect(() => {
    if (!busy) return;
    // One job runs at a time, as in the app.
    const tick = window.setInterval(() => setJobs((all) => { const at = all.findIndex((j) => j.done < 100); return all.map((j, i) => (i === at ? { ...j, done: Math.min(100, j.done + 3) } : j)); }), 90);
    return () => window.clearInterval(tick);
  }, [busy]);
  return (
    <>
      <div className="demo__row">
        <Select label="Kind of file" value={kind} options={KINDS} onChange={setKind} />
        <Segmented label="Size" options={['720p', '1080p', '4K']} value={size} onChange={setSize} />
        <span className="grow" />
        <Button variant="primary" icon="plus" onClick={() => setJobs((all) => [...all.slice(-3), { id: Date.now(), name: `Morning walk ${size}.${kind}`, done: 0 }])}>Add to queue</Button>
      </div>
      <ul className="jobs">
        {jobs.map((j, i) => {
          const waits = j.done === 0 && jobs.findIndex((o) => o.done < 100) !== i;
          return (
            <li key={j.id} className="job">
              <Icon name={j.done === 100 ? 'check' : 'film'} size={16} className={j.done === 100 ? 'job__ok' : ''} />
              <span className="grow ellipsis mono">{j.name}</span>
              <span className="job__bar"><i style={{ width: `${j.done}%` }} /></span>
              <span className="job__state">{j.done === 100 ? 'Ready' : waits ? 'Waits' : `${j.done}%`}</span>
            </li>
          );
        })}
      </ul>
      <p className="hint">This queue only shows how it works. In the app each job writes a real file while you go on editing.</p>
    </>
  );
}

/* ---------- The parts, in the order of the page ---------- */

export function Parts({ onGet }: { onGet(): void }) {
  return (
    <>
      <Part id="cut" no="02" title="Cut without fear." lead="Layers are free. Clips snap, trim and split, and nothing is lost when two would overlap." demo="A small timeline"
        points={[['ripple', 'Ripple, roll, slip and slide'], ['speed', 'Speed points, reverse and freeze frame'], ['scissors', 'Cuts at scene changes, by itself']]}>
        <CutDemo />
      </Part>
      <Part id="color" no="03" flip title="Color like a colorist." lead="These wheels use the same shader as the app. Drag one and the picture changes at once." demo="Color wheels"
        points={[['wheels', 'Wheels, curves and scopes'], ['stills', 'LUTs, presets and stills'], ['wand', 'Auto color, and match to another clip']]}>
        <ColorDemo />
      </Part>
      <Part id="cutout" no="04" title="Take the background away." lead="A green screen is keyed here by the shader of the app. In the app, people are also found without one." demo="Green screen and follow"
        points={[['person', 'People without a green screen'], ['mask', 'Masks as a ready or drawn shape'], ['face', 'Clips and masks follow a face or a thing']]}>
        <CutoutDemo />
      </Part>
      <Part id="animate" no="05" flip title="Make it move." lead="Keyframes for almost every value, each with its own speed curve." demo="Keyframes and speed curve"
        points={[['key', 'Keyframes with marks on the clip'], ['pen', 'A way drawn in the picture'], ['text', 'Text letter by letter, motion blur, repeats']]}>
        <AnimateDemo />
      </Part>
      <Part id="sound" no="06" title="Sound that is clean." lead="Take away noise and hum, then shape the sound with an equalizer, a compressor and a limiter." demo="Noise and hum"
        points={[['wand', 'Noise, hum, wind and sharp S'], ['sliders', 'A mixer with live meters and LUFS'], ['mic', 'Voice recording, and music that gets quieter under it']]}>
        <SoundDemo />
      </Part>
      <Part id="captions" no="07" flip title="Captions that write themselves." lead="The app listens on your device and writes the words. Some looks show the word that is said." demo="Caption looks"
        points={[['captions', 'From the sound, a text or a file'], ['text', 'Ready looks'], ['openFile', 'SRT and VTT in, SRT out']]}>
        <CaptionsDemo />
      </Part>
      <Part id="screens" no="08" title="Five screens, one project." lead="Each kind of work has its own screen. Switch, and the panels move to where you need them." demo="The screens of the app"
        points={[['layout', 'Panels you can move, stack and detach'], ['keyboard', 'Alt + 1 to Alt + 5 switches'], ['bookmark', 'Your own saved layouts']]}>
        <ScreensDemo />
      </Part>
      <Part id="private" no="09" flip title="Your videos stay with you." lead="Captions, cutout and following run on your own device. There is no upload and no account." demo="What runs where"
        points={[['lock', 'No upload'], ['backup', 'Projects saved by themselves, with older versions'], ['folder', 'A backup file holds a project with all its media']]}>
        <PrivateDemo />
      </Part>
      <Part id="devices" no="10" title="Desktop and Android." lead="One editor for both. On a phone the same tools sit under your thumb." demo="One editor, two places"
        points={[['dock', 'Windows desktop app'], ['panel', 'Android phone and tablet'], ['layout', 'The same screens and tools on both']]}>
        <DevicesDemo />
      </Part>
      <section id="export" className="sec sec--flip" aria-labelledby="export-title">
        <div className="sec__copy">
          <span className="sec__no">11</span>
          <h2 id="export-title">Export, and keep editing.</h2>
          <p className="sec__lead">MP4, MOV, MKV and WebM. Exports wait in a queue and run in the background.</p>
          <ul className="sec__list">
            <li><Icon name="rangeIn" size={16} /> Everything, a range or single clips</li>
            <li><Icon name="volume" size={16} /> A loudness goal for the sound</li>
            <li><Icon name="eye" size={16} /> WebM without a background</li>
          </ul>
          <div className="demo__row"><Button variant="primary" icon="update" onClick={onGet}>Get OneClick</Button></div>
        </div>
        <div className="demo">
          <header className="demo__head"><h3>Export queue</h3><span className="caption">Try it</span></header>
          <div className="demo__body"><ExportDemo /></div>
        </div>
      </section>
    </>
  );
}
