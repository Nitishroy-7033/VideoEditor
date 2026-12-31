// The start of the page: what OneClick is, and a small studio that shows its three kinds of work.
import { useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react';
import { ArrowDown, Camera, CloudOff, Download, Gamepad2, Mic, Music, Pause, Plus, Radio, Scissors, Square, Users } from 'lucide-react';
import { FEATURES, PLATFORMS, PLUGINS } from '../data/content';
import { clip, type ClipName } from '../lib/clips';
import { clock, cn, useFrame, useSeen, useTick } from '../lib/util';
import { Btn, Count, Dot, Label, Film, Meter, Wave, music, Seg, Tilt, voice, Window } from '../ui/kit';
import { LogoField } from '../ui/LogoField';
import { Run, Waves } from '../ui/motion';
import { corner, FULL, Stage, type Source } from '../ui/Stage';

type Mode = 'record' | 'live' | 'edit';
const MODES = [['record', 'Record'], ['live', 'Go live'], ['edit', 'Edit']] as const;
const ROLES = ['gamers', 'streamers', 'teachers', 'creators'];
const LONGEST = ROLES.reduce((a, b) => (b.length > a.length ? b : a));
const SOURCES: Source[] = [{ id: 'game', name: 'Game', icon: Gamepad2, draw: clip('game') }, { id: 'cam', name: 'Camera', icon: Camera, draw: clip('host') }];
const PLACES = { game: FULL, cam: corner(0.27) };
const CHAT = ['that turn was clean', 'GG', 'which mic is that?', 'first time here, love it', 'clip that', 'lap record soon'];
const RUNNING = ['Screen and game capture', 'Scenes with movements', 'Phones as cameras', 'Sound of one program', 'Several platforms at once', 'Horizontal and vertical', 'Chat in the app',
  'Color wheels and LUTs', 'Background remover', 'Keyframes', 'Auto captions', 'Noise remover', 'Export queue', 'Plugins', 'No upload'];
/** The clips of the small timeline: start and length in percent. */
const CLIPS: readonly (readonly [ClipName, number, number])[] = [['game', 0, 34], ['host', 34.6, 25], ['snow', 60.2, 20], ['ride', 80.8, 19.2]];

/** The strip under the picture. It changes with the kind of work. */
function Strip({ mode, seen }: { mode: Mode; seen: boolean }) {
  const [secs, setSecs] = useState(727);
  const [viewers, setViewers] = useState(1284);
  const head = useRef<HTMLElement>(null);
  const lanes = useRef<HTMLDivElement>(null);
  useTick(seen, 1000, () => { setSecs((s) => s + 1); setViewers((v) => v + Math.round(Math.random() * 6 - 2)); });
  useFrame(lanes, (t) => { if (head.current) head.current.style.left = `${((t * 6) % 100).toFixed(2)}%`; });
  return (
    <div className="h-32 border-t border-edge bg-ink/60 px-4 py-3">
      {mode === 'edit' ? (
        <div ref={lanes} className="relative grid h-full grid-rows-[18px_1fr_24px] gap-1.5">
          <div className="relative">{[[6, 26, 'Title'], [62, 16, 'Snow drive']].map(([at, long, name]) => <span key={at} className="absolute inset-y-0 flex items-center overflow-hidden rounded-md bg-coral px-2 text-[11px] font-semibold text-on-coral" style={{ left: `${at}%`, width: `${long}%` }}>{name}</span>)}</div>
          <div className="relative">{CLIPS.map(([name, at, long]) => <Film key={name} clip={name} className="absolute! inset-y-0" style={{ left: `${at}%`, width: `${long}%` }} />)}</div>
          <Wave />
          <i ref={head} className="absolute inset-y-0 w-0.5 bg-coral" />
        </div>
      ) : (
        <div ref={lanes} className="flex h-full items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-coral text-on-coral">
            {mode === 'record' ? <Square size={16} fill="currentColor" /> : <Radio size={18} />}
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-mono text-lg"><Dot blink /> {clock(secs)}</p>
            <p className="truncate text-xs text-dim">{mode === 'record' ? '1080p, 60 frames. 3 sources, each its own clip' : 'Good. 1080p, 5.0 Mbit/s, 0 frames lost'}</p>
          </div>
          <span className="grow" />
          {mode === 'live'
            ? <p className="hidden items-center gap-2 text-sm text-fog sm:flex"><Users size={16} /> <b className="font-mono text-snow">{viewers.toLocaleString('en')}</b> watch now</p>
            : <span className="hidden h-9 items-center gap-2 rounded-xl border border-edge px-3 text-[13px] text-fog sm:flex"><Pause size={14} /> Pause <span className="kbd">Ctrl+Shift+F10</span></span>}
        </div>
      )}
    </div>
  );
}

/** A small copy of the studio. Its tabs change between recording, live and editing. */
function MiniStudio() {
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  const [mode, setMode] = useState<Mode>('record');
  const [auto, setAuto] = useState(true);
  const [said, setSaid] = useState(0);
  useTick(seen && auto, 5200, () => setMode((m) => MODES[(MODES.findIndex(([id]) => id === m) + 1) % MODES.length][0]));
  useTick(seen && mode === 'live', 1500, () => setSaid((n) => n + 1));
  return (
    <div ref={box}>
      <Window title="OneClick: My stream" bar={<Seg small label="Kind of work" options={MODES} value={mode} onChange={(m) => { setMode(m); setAuto(false); }} />}>
        <div className="grid lg:grid-cols-[1fr_210px]">
          <div className="min-w-0 p-3">
            <Stage sources={SOURCES} places={PLACES}>
              <span className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-black/65 px-2.5 py-1 font-mono text-xs backdrop-blur">
                {mode === 'edit' ? <><Scissors size={12} /> Preview</> : <><Dot blink /> {mode === 'record' ? 'REC' : 'LIVE'}</>}
              </span>
              {mode === 'live' && (
                <ul className="absolute bottom-3 left-3 w-[46%] space-y-1.5">
                  <AnimatePresence initial={false}>
                    {[0, 1, 2].map((i) => {
                      const n = said + i;
                      const p = PLATFORMS[n % 2];
                      return (
                        <motion.li key={n} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1 - (2 - i) * 0.25, y: 0 }} exit={{ opacity: 0 }} className="truncate rounded-lg bg-black/65 px-2.5 py-1 text-xs backdrop-blur">
                          <b style={{ color: p.color }}>viewer{(n * 7) % 90}</b> {CHAT[n % CHAT.length]}
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              )}
            </Stage>
          </div>
          <aside className="hidden space-y-3 border-l border-edge p-4 lg:block">
            {mode === 'live' ? (
              <>
                <Label>Where to</Label>
                {PLATFORMS.slice(0, 3).map((p) => (
                  <p key={p.id} className="flex items-center gap-2 text-[13px]"><i className="size-2.5 rounded-full" style={{ background: p.color }} /> {p.name}<span className="ml-auto flex items-center gap-1.5 text-xs text-ice"><Dot tone="go" /> Live</span></p>
                ))}
              </>
            ) : (
              <>
                <Label>{mode === 'record' ? 'Sound mixer' : 'Sound'}</Label>
                {([[Mic, 'Microphone', (t: number) => voice(t)], [Gamepad2, 'Game', (t: number) => music(t, 2) * 0.8], [Music, 'Music', (t: number) => music(t, 5) * 0.5]] as const).map(([Icon, name, level]) => (
                  <div key={name} className="space-y-1.5">
                    <p className="flex items-center gap-2 text-[13px] text-fog"><Icon size={13} /> {name}</p>
                    <Meter level={level} />
                  </div>
                ))}
              </>
            )}
          </aside>
        </div>
        <Strip mode={mode} seen={seen} />
      </Window>
    </div>
  );
}

/** Small notes that float around the studio. Each one lies at its own depth and follows the scroll by a different amount. */
function Notes({ lift }: { lift: MotionValue<number> }) {
  const near = useTransform(lift, [0, 1], [0, -90]);
  const far = useTransform(lift, [0, 1], [0, 60]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 hidden lg:block">
      <motion.p style={{ y: near }} className="studio absolute -left-10 top-16 flex animate-bob items-center gap-2 rounded-full border border-edge bg-deck px-4 py-2 text-sm font-medium shadow-xl shadow-shade/30">
        <Dot blink /> Recording, 60 frames
      </motion.p>
      <motion.p style={{ y: far }} className="absolute -right-12 top-1/3 flex animate-bob items-center gap-2 rounded-full border border-edge bg-rise px-4 py-2 text-sm font-medium shadow-xl shadow-shade/20 [animation-delay:-2s]">
        <Users size={15} className="text-ice" /> 1,284 watch now
      </motion.p>
      <motion.p style={{ y: near }} className="absolute -right-6 bottom-24 flex animate-bob items-center gap-2 rounded-full bg-coral px-4 py-2 text-sm font-semibold text-on-coral shadow-xl shadow-coral/40 [animation-delay:-4s]">
        <CloudOff size={15} /> 0 bytes uploaded
      </motion.p>
    </div>
  );
}

export function Hero() {
  const [role, setRole] = useState(0);
  useTick(true, 2400, () => setRole((r) => (r + 1) % ROLES.length));
  const count = FEATURES.reduce((n, g) => n + g.list.length, 0);
  // The words fill the first window. The studio comes after them, leans back and stands up while it scrolls into view.
  const still = useReducedMotion();
  const { scrollY } = useScroll();
  const studio = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: studio, offset: ['start 0.95', 'start 0.2'] });
  const lift = useSpring(scrollYProgress, { stiffness: 140, damping: 26, mass: 0.4 });
  const rotateX = useTransform(lift, [0, 1], [24, 0]);
  const scale = useTransform(lift, [0, 1], [0.9, 1]);
  const rise = useTransform(lift, [0, 1], [0, -36]);
  const words = useTransform(scrollY, [0, 800], [0, -50]);
  const fade = useTransform(scrollY, [200, 800], [1, 0.35]);
  return (
    <header id="top">
      <div className="relative">
      <LogoField className="pt-20">

      <div className="relative mx-auto max-w-7xl px-4 md:px-8">
        <motion.div style={still ? undefined : { y: words, opacity: fade }} className="grid min-h-[calc(100svh-5rem)] content-center items-center gap-6 py-6 lg:grid-cols-[1fr_440px] lg:gap-10 xl:grid-cols-[1fr_min(600px,calc(100svh-10rem))]">
          <div className="mx-auto w-full max-w-[200px] sm:max-w-[260px] lg:order-last lg:max-w-[400px] xl:max-w-[460px]">
            <div data-logo className="aspect-square w-full" />
            <p aria-hidden className="mx-auto mt-4 w-fit rounded-full bg-deck/85 px-3 py-1 text-center font-mono text-xs uppercase tracking-[0.16em] text-fog"><span className="lg:hidden">Press the logo</span><span className="hidden lg:inline">Move anywhere, or press</span></p>
          </div>
          <div data-words className="text-center lg:text-left">
          {/* The last word changes. A screen reader gets one sentence that stands still. */}
          <h1 className="text-4xl font-bold leading-[1.12] sm:text-5xl xl:text-6xl">
            <span className="sr-only">Record. Go live. Edit. All in one app for gamers, streamers, teachers and creators.</span>
            <span aria-hidden>
              Record. Go live. Edit.<br />All in one app for<br />
              <span className="relative inline-grid overflow-hidden pb-[0.12em]">
                {/* The longest word keeps the width, so nothing jumps when the word changes. */}
                <span className="invisible col-start-1 row-start-1">{LONGEST}.</span>
                <AnimatePresence initial={false}>
                  <motion.span key={role} initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '-110%' }} transition={{ duration: 0.5, ease: [0.65, 0, 0.2, 1] }} className="col-start-1 row-start-1 text-coral-2">{ROLES[role]}.</motion.span>
                </AnimatePresence>
              </span>
            </span>
          </h1>
          <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5, duration: 0.6 }} className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-fog md:text-lg lg:mx-0 lg:max-w-xl">
            OneClick is a recorder, a live studio and a professional video editor. One project goes from the first scene to the finished video, and everything runs on your own device.
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.62, duration: 0.6 }} className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
            <Btn look="main" icon={Download} href="#download">Get OneClick</Btn>
            <Btn icon={ArrowDown} href="#flow">See how it flows</Btn>
          </motion.div>
          <p className="mt-4 text-sm text-dim">The clips are real, and the controls work in your browser. Drag, switch and play.</p>
          </div>
        </motion.div>
      </div>
      </LogoField>

      <div className="relative mx-auto max-w-7xl px-4 md:px-8">
        <motion.div initial={{ opacity: 0, y: 80 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5, duration: 0.9, ease: [0.2, 0.7, 0.2, 1] }} ref={studio} className="relative mx-auto mt-8 max-w-5xl" style={{ perspective: 1600 }}>
          <motion.div style={still ? undefined : { rotateX, scale, y: rise, transformOrigin: '50% 0%' }} className="relative">
            <Notes lift={lift} />
            <Tilt className="relative" max={2.5}><MiniStudio /></Tilt>
          </motion.div>
        </motion.div>

        <div className="mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-4 md:grid-cols-4">
          {([[count, 'features on this page'], [PLUGINS.length, 'plugins in the app'], [6, 'phones as live cameras'], [0, 'bytes of your video uploaded']] as const).map(([n, text]) => (
            <div key={text} className="panel lift px-4 py-5 text-center">
              <p className="font-display text-4xl font-bold"><Count to={n} /></p>
              <p className="mt-1 text-sm text-dim">{text}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="h-24 md:h-28" />
      </div>

      <div className="ocean relative bg-deck py-6 md:py-8">
        <Waves />
        <Run speed={2.2}>
          {RUNNING.map((r, i) => <span key={r} className={cn('mx-5 flex items-center gap-10 whitespace-nowrap font-display text-4xl font-bold md:text-6xl', i % 2 === 1 && 'outline-text')}>{r}<Plus size={28} strokeWidth={3} className="shrink-0 text-coral" /></span>)}
        </Run>
        <Run speed={-1.6} className="mt-3 md:mt-4">
          {[...RUNNING].reverse().map((r) => <span key={r} className="mx-4 flex items-center gap-8 whitespace-nowrap font-mono text-sm uppercase tracking-[0.2em] text-fog md:text-base">{r}<i className="size-1.5 shrink-0 rounded-full bg-coral" /></span>)}
        </Run>
        <Waves flip />
      </div>
      <div className="h-10 md:h-16" />
    </header>
  );
}
