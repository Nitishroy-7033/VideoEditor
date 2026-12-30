// The moving pictures of the slides. The scenes, the colors and the green screen come from the code of the app, so nothing is a video file.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { AppLogoParts, Icon } from '../../components/Icon';
import { NEW_COLORS } from '../../data/catalog';
import { drawScene, figureAt, type SceneKind } from '../../data/scenes';
import { token } from '../../editor/look';
import { recolor } from '../../engine/chroma';
import { NO_ADJUST, NO_WHEEL, NO_WHEELS, type Adjust, type Wheels } from '../../model/project';
import type { SlideId } from './slides';

const W = 960;
const H = 540;
type Pen = CanvasRenderingContext2D;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix = (a: number, b: number, part: number) => a + (b - a) * Math.max(0, Math.min(1, part));
const soft = (part: number) => { const p = Math.max(0, Math.min(1, part)); return p * p * (3 - 2 * p); };

/** Calls `draw` for every picture of the screen, with the seconds since the slide came. Without movement it draws one good moment. */
function useClock(draw: (t: number) => void, still: number) {
  const latest = useRef(draw);
  latest.current = draw;
  // Before the screen is drawn: it has to stop together with the picture, or it draws into one that is gone.
  useLayoutEffect(() => {
    if (calm()) { latest.current(still); return; }
    const from = performance.now();
    let raf = requestAnimationFrame(function loop(now) { latest.current(Math.max(0, now - from) / 1000); raf = requestAnimationFrame(loop); });
    return () => cancelAnimationFrame(raf);
  }, [still]);
}

/** Which part of the story is on: counts up at each of these seconds, and starts again after `long`. */
function useBeat(at: readonly number[], long: number) {
  const [beat, setBeat] = useState(() => (calm() ? at.length : 0));
  useEffect(() => {
    if (calm()) return;
    const from = performance.now();
    const timer = window.setInterval(() => { const t = ((performance.now() - from) / 1000) % long; setBeat(at.filter((x) => t >= x).length); }, 60);
    return () => window.clearInterval(timer);
    // The seconds never change for one picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return beat;
}

const pen = (c: RefObject<HTMLCanvasElement | null>) => c.current!.getContext('2d')!;
const blank = () => Object.assign(document.createElement('canvas'), { width: W, height: H });

/** A scene that plays by itself. */
function Scene({ kind, from = 0, person = true, className = '' }: { kind: SceneKind; from?: number; person?: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useClock((t) => drawScene(pen(canvas), W, H, t + from, kind, person), 3);
  return <canvas ref={canvas} className={`setpic__scene ${className}`} width={W} height={H} />;
}

/* ---------- Cut ---------- */

const CUT = [1.6, 2.7, 3.6];
function Cut() {
  const beat = useBeat(CUT, 7);
  const head = useRef<HTMLElement>(null);
  useClock((t) => { head.current!.style.left = `${mix(4, 96, (t % 7) / 7)}%`; }, 3);
  return (
    <div className={`setcut is-beat${beat}`}>
      <div className="setcut__view"><Scene kind="sunset" from={2} /><Scene kind="city" from={4} className="setcut__second" /></div>
      <div className="setcut__lanes">
        <div className="setcut__lane"><i className="setclip setclip--text setcut__title"><span>Title</span></i></div>
        <div className="setcut__lane">
          <i className="setclip setclip--video setcut__a"><span>Morning</span></i>
          <i className="setclip setclip--video setcut__b"><span>Shaky part</span></i>
          <i className="setclip setclip--video setcut__c"><span>City</span></i>
          <b className="setcut__knife"><Icon name="scissors" size={16} /></b>
        </div>
        <div className="setcut__lane"><i className="setclip setclip--audio setcut__music"><span>Music</span></i></div>
        <i ref={head} className="setcut__head" />
      </div>
    </div>
  );
}

/* ---------- Color ---------- */

const LOOKS: { name: string; wheels: Wheels; adjust: Partial<Adjust>; plain: string }[] = [
  { name: 'Teal and orange', wheels: { low: { x: -0.34, y: 0.06, light: -0.05 }, mid: NO_WHEEL, high: { x: 0.3, y: -0.18, light: 0.05 } }, adjust: { vibrance: 35 }, plain: 'saturate(1.5) contrast(1.1)' },
  { name: 'Cold night', wheels: { low: { x: -0.12, y: 0.26, light: -0.12 }, mid: { x: -0.26, y: 0.3, light: -0.1 }, high: NO_WHEEL }, adjust: { shadows: -25 }, plain: 'hue-rotate(-40deg) brightness(.8)' },
  { name: 'Warm film', wheels: { low: { x: 0.08, y: 0, light: 0.07 }, mid: { x: 0.24, y: -0.16, light: 0.04 }, high: NO_WHEEL }, adjust: { highlights: -25 }, plain: 'sepia(.45) saturate(1.3)' },
];

function Color() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLElement>(null);
  const source = useRef<HTMLCanvasElement | null>(null);
  const mouse = useRef<number | null>(null);
  const look = LOOKS[useBeat([2.7, 5.4], 8)];
  useClock((t) => {
    const src = (source.current ??= blank());
    drawScene(src.getContext('2d')!, W, H, t + 3, 'sunset');
    const c = pen(canvas);
    const graded = recolor(src, W, H, undefined, look.wheels ?? NO_WHEELS, { adjust: { ...NO_ADJUST, ...look.adjust } });
    // Without a graphics card the browser makes something near to it.
    c.filter = graded ? 'none' : look.plain;
    c.drawImage(graded ?? src, 0, 0, W, H);
    c.filter = 'none';
    const at = mouse.current ?? 0.5 + 0.28 * Math.sin(t * 0.9);
    const cut = Math.round(at * W);
    if (cut > 0) c.drawImage(src, 0, 0, cut, H, 0, 0, cut, H);
    line.current!.style.left = `${at * 100}%`;
  }, 1);
  const follow = (e: PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); mouse.current = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  return (
    <div className="setpic__fill" onPointerMove={follow} onPointerLeave={() => { mouse.current = null; }}>
      <canvas ref={canvas} className="setpic__scene" width={W} height={H} />
      <i ref={line} className="setcolor__line" />
      <span className="settag settag--start">Before</span>
      <span className="settag settag--end">{look.name}</span>
      <div className="setcolor__wheels">
        {(['low', 'mid', 'high'] as const).map((k) => <span key={k} className="setcolor__wheel"><i style={{ left: `${50 + look.wheels[k].x * 100}%`, top: `${50 + look.wheels[k].y * 100}%` }} /></span>)}
      </div>
    </div>
  );
}

/* ---------- Cutout ---------- */

function Cutout() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const source = useRef<HTMLCanvasElement | null>(null);
  useClock((time) => {
    const t = time + 1.5;
    const src = (source.current ??= blank());
    drawScene(src.getContext('2d')!, W, H, t, 'studio');
    const c = pen(canvas);
    c.drawImage(src, 0, 0, W, H);
    // The new background comes in from the left, and later the next one.
    const part = time % 7;
    const back = (kind: SceneKind, wide: number) => {
      if (wide <= 0) return;
      c.save();
      c.beginPath();
      c.rect(0, 0, W * wide, H);
      c.clip();
      drawScene(c, W, H, t, kind, false);
      const keyed = recolor(src, W, H, { color: NEW_COLORS.screen, amount: 40, soft: 20, spill: 80 });
      if (keyed) c.drawImage(keyed, 0, 0, W, H);
      else drawScene(c, W, H, t, kind);
      c.restore();
    };
    back('city', soft((part - 0.9) / 1.1));
    back('sunset', soft((part - 4) / 1.1));
    const { x, y } = figureAt(t);
    tag.current!.style.left = `${x * 100}%`;
    tag.current!.style.top = `${(y - 0.38) * 100}%`;
  }, 3);
  return (
    <div className="setpic__fill">
      <canvas ref={canvas} className="setpic__scene" width={W} height={H} />
      <span ref={tag} className="settag setcutout__tag"><Icon name="target" size={12} /> Follows</span>
    </div>
  );
}

/* ---------- Captions ---------- */

const SAID: readonly (readonly [string, readonly string[]])[] = [
  ['English', ['Say', 'it', 'once,', 'and', 'the', 'words', 'are', 'there.']],
  ['Spanish', ['Dilo', 'una', 'vez', 'y', 'las', 'palabras', 'aparecen.']],
];
const WORDS = Array.from({ length: 16 }, (_, i) => 0.4 + i * 0.44);
function CaptionsPicture() {
  const beat = useBeat(WORDS, 8);
  const [language, list] = SAID[beat > 8 ? 1 : 0];
  const now = beat > 8 ? beat - 9 : beat - 1;
  return (
    <div className="setpic__fill">
      <Scene kind="sunset" from={6} />
      <span className="settag settag--start"><Icon name="language" size={12} /> {language}</span>
      <p className="setcap" key={language}>{list.map((w, i) => <span key={i} className={i === now ? 'is-now' : i < now ? 'is-said' : ''}>{w} </span>)}</p>
    </div>
  );
}

/* ---------- Sound ---------- */

/** One line of the wave: the voice, and the noise that sits on it. */
const voice = (i: number, t: number) => Math.abs(Math.sin(i * 0.21 + t * 1.6) * Math.sin(i * 0.057 + t * 0.7)) * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.9)));
const noise = (i: number, t: number) => 0.16 + 0.2 * Math.abs(Math.sin(i * 12.9898 + Math.floor(t * 14) * 7.233));
function Sound() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colors = useRef<{ clean: string; dirty: string; line: string } | null>(null);
  const beat = useBeat([1, 3.6], 7);
  useClock((t) => {
    const c = pen(canvas);
    const { clean, dirty, line } = (colors.current ??= { clean: token('--kind-audio'), dirty: token('--text-3'), line: token('--accent') });
    c.clearRect(0, 0, W, H);
    const wide = 10;
    const sweep = soft(((t % 7) - 1) / 2.6) * (W + 20) - 10;
    for (let i = 0; i * wide < W; i++) {
      const x = i * wide;
      const done = x < sweep;
      const high = Math.max(0.012, voice(i, t) * 0.62 + (done ? 0 : noise(i, t))) * H * 0.62;
      c.fillStyle = done ? clean : dirty;
      c.beginPath();
      c.roundRect(x + 2, H / 2 - high / 2, wide - 4, high, 3);
      c.fill();
    }
    if (sweep > 0 && sweep < W) { c.fillStyle = line; c.fillRect(sweep, H * 0.08, 3, H * 0.84); }
  }, 2.4);
  return (
    <div className="setpic__fill setpic__fill--dark">
      <canvas ref={canvas} className="setpic__scene" width={W} height={H} />
      <span className="settag settag--start">{beat === 0 ? 'With noise and hum' : beat === 1 ? 'Cleaning' : 'Clean voice'}</span>
      <span className={`settag settag--end ${beat === 2 ? 'is-ok' : ''}`}><Icon name={beat === 2 ? 'check' : 'sound'} size={12} /> {beat === 2 ? '-14 LUFS' : 'Listening'}</span>
    </div>
  );
}

/* ---------- Animate ---------- */

const WAY = 'M 12 74 C 26 18, 46 12, 54 46 S 72 84, 81 30';
function Animate() {
  const card = useRef<HTMLDivElement>(null);
  const way = useRef<SVGPathElement>(null);
  const head = useRef<HTMLElement>(null);
  const beat = useBeat([0.6, 0.75, 0.9, 1.05, 1.2, 1.35, 1.5, 1.65], 7);
  useClock((time) => {
    const t = time % 7;
    const part = soft((t - 1.4) / 3.6);
    const path = way.current!;
    const p = path.getPointAtLength(path.getTotalLength() * part);
    card.current!.style.left = `${p.x}%`;
    card.current!.style.top = `${p.y}%`;
    card.current!.style.rotate = `${mix(-8, 6, part)}deg`;
    card.current!.style.scale = String(mix(0.8, 1.25, part));
    path.style.clipPath = `inset(-10% ${100 - p.x}% -10% -10%) view-box`; // the way goes to the right, so this shows what is behind the card
    head.current!.style.left = `${mix(0, 100, t / 7)}%`;
  }, 6);
  return (
    <div className="setpic__fill setpic__fill--dark setanim">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><path className="setanim__all" d={WAY} /><path ref={way} className="setanim__done" d={WAY} /></svg>
      <div ref={card} className="setanim__card">{[...'OneClick'].map((ch, i) => <span key={i} className={i < beat ? 'is-in' : ''}>{ch}</span>)}</div>
      <div className="setanim__keys">{[20, 45, 71].map((x) => <b key={x} style={{ left: `${x}%` }}><Icon name="key" size={12} /></b>)}<i ref={head} /></div>
    </div>
  );
}

/* ---------- Record ---------- */

const SCENES = [['webcam', 'Hello'], ['screen', 'Show the screen'], ['beside', 'Side by side']] as const;
function Record() {
  const beat = useBeat([2.4, 5.2], 8);
  const time = useRef<HTMLElement>(null);
  useClock((t) => { time.current!.textContent = `00:0${Math.floor(t % 8)}`; }, 6);
  return (
    <div className={`setpic__fill setpic__fill--dark setrec is-beat${beat}`}>
      <div className="setrec__screen">
        <div className="setrec__bar"><i /><i /><i /></div>
        <div className="setrec__rows">{[72, 48, 86, 60, 38].map((w) => <i key={w} style={{ width: `${w}%` }} />)}</div>
      </div>
      <div className="setrec__cam"><Scene kind="city" from={4} /></div>
      <div className="setrec__list">{SCENES.map(([icon, name], i) => <span key={name} className={i === beat ? 'is-active' : ''}><Icon name={icon} size={14} /> {name}</span>)}</div>
      <span className="settag settag--end is-rec"><i /> REC <b ref={time} className="mono" /></span>
    </div>
  );
}

/* ---------- Live ---------- */

const PLACES = ['YouTube', 'Twitch', 'Facebook', 'Instagram'];
const CHAT = [['Asha', 'Hello from Pune'], ['Leo', 'The sound is great today'], ['Mina', 'Show that cut again']] as const;
function Live() {
  const beat = useBeat([0.5, 0.9, 1.3, 1.7, 2.4, 3.5, 4.6], 7);
  return (
    <div className="setpic__fill setpic__fill--dark setlive">
      <div className="setlive__view"><Scene kind="sunset" from={1} /><span className="settag settag--start is-rec"><i /> LIVE</span></div>
      <div className="setlive__places">{PLACES.map((p, i) => <span key={p} className={beat > i ? 'is-on' : ''}><i />{p}<Icon name="check" size={14} /></span>)}</div>
      <div className="setlive__chat">{CHAT.map(([who, text], i) => <p key={who} className={beat > i + 4 ? 'is-in' : ''}><b>{who}</b> {text}</p>)}</div>
    </div>
  );
}

/* ---------- Export ---------- */

const SHAPES = [['16:9', 'YouTube'], ['9:16', 'Shorts and Reels'], ['1:1', 'Feed']] as const;
const JOBS = [['Holiday.mp4', 1], ['Holiday tall.mp4', 1.7], ['Holiday.mp3', 0.6]] as const;
function ExportPicture() {
  const beat = useBeat([2.3, 4.6], 7);
  const jobs = useRef<HTMLDivElement>(null);
  useClock((t) => { [...jobs.current!.querySelectorAll('i')].forEach((bar, i) => { bar.style.width = `${Math.min(100, ((t % 7) / (2.6 * JOBS[i][1])) * 100)}%`; }); }, 4);
  return (
    <div className="setpic__fill setpic__fill--dark setexp">
      <div className="setexp__room">
        <div className={`setexp__frame is-shape${beat}`}><Scene kind="sunset" from={3.6} /></div>
        <span className="setexp__name"><b className="mono">{SHAPES[beat][0]}</b> {SHAPES[beat][1]}</span>
      </div>
      <div ref={jobs} className="setexp__jobs">{JOBS.map(([name]) => <div key={name}><span className="ellipsis">{name}</span><span className="setexp__bar"><i /></span></div>)}</div>
    </div>
  );
}

/* ---------- Private ---------- */

const HERE = ['Captions', 'Cutout', 'Translation', 'Clean sound', 'Export'];
function Private() {
  const beat = useBeat([0.6, 1.2, 1.8, 2.4, 3, 3.8], 7);
  return (
    <div className="setpic__fill setpic__fill--dark setown">
      <div className="setown__box">
        <span className="caption">This computer</span>
        {HERE.map((name, i) => <span key={name} className={`setown__row ${beat > i ? 'is-on' : ''}`}><Icon name="check" size={14} />{name}</span>)}
      </div>
      <div className="setown__way"><i /><i /><i /><span className="hint">Your own Wi-Fi</span></div>
      <div className={`setown__phone ${beat > 5 ? 'is-on' : ''}`}><Scene kind="sunset" from={5} /><Icon name="phone" size={16} /></div>
    </div>
  );
}

const PICTURES: Record<SlideId, () => ReactNode> = { cut: Cut, color: Color, cutout: Cutout, captions: CaptionsPicture, sound: Sound, animate: Animate, record: Record, live: Live, export: ExportPicture, private: Private };
export function Picture({ id }: { id: SlideId }) {
  const One = PICTURES[id];
  return <One />;
}

/* ---------- The end, and the way out ---------- */

const PARTY = ['video', 'audio', 'text', 'effect', 'chapter'] as const;
/** Clips fly out of the logo once. */
export function Party() {
  return (
    <div className="setparty" aria-hidden>
      {Array.from({ length: 26 }, (_, i) => <i key={i} className={`setclip setclip--${PARTY[i % 5]}`} style={{ '--turn': `${(i / 26) * 360 + (i % 3) * 9}deg`, '--far': `${150 + ((i * 53) % 130)}px`, '--i': i % 7 } as CSSProperties} />)}
      <AppLogoParts size={132} />
    </div>
  );
}

/** The timeline that gets empty while the app is removed. The project below it stays. */
const LEAVING = [[0, 4, 26, 'text'], [0, 48, 30, 'text'], [1, 0, 34, 'video'], [1, 35, 28, 'video'], [1, 64, 34, 'video'], [2, 14, 40, 'effect'], [3, 0, 56, 'audio'], [3, 58, 40, 'audio']] as const;
export function Leaving({ percent }: { percent: number }) {
  return (
    <div className="setleave">
      <div className="setleave__lanes" aria-hidden>
        {[0, 1, 2, 3].map((lane) => (
          <div key={lane} className="setcut__lane">
            {LEAVING.map(([on, at, long, kind], i) => on === lane && <i key={i} className={`setclip setclip--${kind} ${percent > ((i + 1) / (LEAVING.length + 1)) * 100 ? 'is-gone' : ''}`} style={{ left: `${at}%`, width: `${long}%` }} />)}
          </div>
        ))}
      </div>
      <p className="setleave__kept"><Icon name="folder" size={16} /> <span><b>Your projects stay</b><br />They are kept on this computer, and are not touched.</span><Icon name="lock" size={16} /></p>
    </div>
  );
}
