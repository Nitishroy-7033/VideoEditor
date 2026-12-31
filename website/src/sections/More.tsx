// The parts of the page around the large demos: who the app is for, every feature, privacy and devices, what comes next, and the download.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll, useSpring, useTransform } from 'motion/react';
import { ArrowRight, Camera, Captions, Check, CloudOff, Download, FolderOpen, Gamepad2, Laptop, Lock, MessageSquare, Monitor, Radio, Rocket, Scissors, Search, Smartphone, Star, Target, User, Wifi, WifiOff, WandSparkles,
  Palette, Keyboard, Layers, ListVideo, type LucideIcon } from 'lucide-react';
import { FEATURES, GET_WINDOWS, ROADMAP, SHIPPED, VERSION, type Coming } from '../data/content';
import { clip, screen } from '../lib/clips';
import { cn } from '../lib/util';
import { Btn, Dot, Film, Head, Label, Marquee, Part, Reveal, Scene, Seg, Spot, Switch, Wave } from '../ui/kit';
import { LogoField } from '../ui/LogoField';
import { Waves } from '../ui/motion';
import { corner, FULL, Stage, type Places, type Source } from '../ui/Stage';

/* ---------- Who it is for ---------- */

interface Role { id: string; name: string; line: string; steps: readonly (readonly [LucideIcon, string, string, string])[]; sources: Source[]; places: Places }
const game = clip('game');
const ROLES: Role[] = [
  { id: 'streamer', name: 'Streamer', line: 'From the first scene to the highlights of last night.',
    sources: [{ id: 'cam', name: 'Camera', icon: Camera, draw: clip('host') }, { id: 'game', name: 'Game', icon: Gamepad2, draw: clip('game') }], places: { cam: FULL, game: corner(0.32, 'tl') },
    steps: [[Layers, 'Build your scenes', 'Game, camera, chat and a break scene. Each source lies at its place.', '#record'],
      [Radio, 'Go live everywhere', 'YouTube, Twitch and others at the same time, each in its own format.', '#live'],
      [Scissors, 'Cut the highlights', 'The stream is also a recording. Mark moments while live and cut them after.', '#edit']] },
  { id: 'gamer', name: 'Gamer', line: 'Capture the run. Share the best 30 seconds.',
    sources: [{ id: 'game', name: 'Game', icon: Gamepad2, draw: clip('game') }, { id: 'cam', name: 'Camera', icon: Camera, draw: clip('gamer', { x: 0.62, zoom: 1.1 }), round: true }], places: { game: FULL, cam: { x: 0.8, y: 0.62, w: 0.17, h: 0.3 } },
    steps: [[Gamepad2, 'Capture the game', 'The game and its sound alone, written by the graphics card.', '#record'],
      [Keyboard, 'Never leave the game', 'Keys in every program record, stop and pause. A small window shows the time.', '#record'],
      [Smartphone, 'Make a Short', 'One click: upright, pauses cut out, your face kept in the picture, captions.', '#edit']] },
  { id: 'creator', name: 'Creator', line: 'Shoot with phones. Finish like a studio.',
    sources: [{ id: 'screen', name: 'Screen', icon: Monitor, draw: screen }, { id: 'cam', name: 'Camera', icon: Camera, draw: clip('talk') }], places: { screen: FULL, cam: corner(0.28, 'bl') },
    steps: [[Smartphone, 'Shoot with your phones', 'Phones are cameras over Wi-Fi, in step by their sound.', '#phones'],
      [Palette, 'Edit like a professional', 'Color wheels, masks, keyframes and clean sound.', '#edit'],
      [ListVideo, 'Export and go on', 'Exports wait in a queue while you edit the next video.', '#edit']] },
];

export function Who() {
  const [role, setRole] = useState('streamer');
  const now = ROLES.find((r) => r.id === role)!;
  return (
    <Part id="who">
      <Head center eyebrow="One app, three kinds of work" title={<>What do you make?</>} lead="Choose yourself. The app is the same, the way through it is yours." />
      <Reveal>
        <div className="flex justify-center"><Seg label="Who you are" options={ROLES.map((r) => [r.id, r.name] as const)} value={role} onChange={setRole} /></div>
        <AnimatePresence mode="wait">
          <motion.div key={role} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.25 }} className="mt-8 grid items-center gap-8 lg:grid-cols-[1fr_1.1fr]">
            <div className="relative">
              <Stage sources={now.sources} places={now.places} className="relative border border-edge shadow-2xl shadow-shade/30" />
            </div>
            <div>
              <p className="font-display text-2xl font-semibold md:text-3xl">{now.line}</p>
              <ol className="mt-6 space-y-3">
                {now.steps.map(([Icon, title, text, to], i) => (
                  <motion.li key={title} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.08 * i + 0.1 }}>
                    <a href={to} className="group block">
                      <Spot className="flex items-start gap-4 rounded-2xl border border-edge bg-deck p-4 transition-colors group-hover:border-pick/60">
                        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-pick/10 text-pick"><Icon size={20} /></span>
                        <span className="min-w-0 grow">
                          <span className="flex items-center gap-2 font-medium"><span className="font-mono text-xs text-dim">0{i + 1}</span> {title}</span>
                          <span className="mt-1 block text-sm leading-relaxed text-fog">{text}</span>
                        </span>
                        <ArrowRight size={18} className="mt-3 shrink-0 text-dim transition group-hover:translate-x-1 group-hover:text-ice" />
                      </Spot>
                    </a>
                  </motion.li>
                ))}
              </ol>
            </div>
          </motion.div>
        </AnimatePresence>
      </Reveal>
    </Part>
  );
}

/* ---------- Every feature ---------- */

export function Features() {
  const [group, setGroup] = useState('All');
  const [find, setFind] = useState('');
  const all = useMemo(() => FEATURES.flatMap((g) => g.list.map((f) => ({ ...f, group: g.group }))), []);
  const words = find.trim().toLowerCase();
  const list = all.filter((f) => (group === 'All' || f.group === group) && (!words || `${f.name} ${f.line}`.toLowerCase().includes(words)));
  return (
    <Part id="features">
      <Head art="features" flip eyebrow="06 / Every feature" title={<>All {all.length} of them. <span className="mark">Find yours.</span></>} lead="Everything on this list is in the app today." />
      <Reveal>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-1.5">
            {['All', ...FEATURES.map((g) => g.group)].map((g) => (
              <button key={g} type="button" aria-pressed={g === group} onClick={() => setGroup(g)}
                className={cn('h-9 rounded-full border px-3.5 text-[13px] font-medium transition', g === group ? 'border-pick bg-pick text-on-pick' : 'border-edge text-fog hover:border-pick/60 hover:text-snow')}>{g}</button>
            ))}
          </div>
          <label className="relative ml-auto block w-full sm:w-64">
            <span className="sr-only">Find a feature</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a feature" className="h-11 w-full rounded-xl border border-edge bg-deck pl-9 pr-3 text-sm placeholder:text-dim" />
          </label>
        </div>
        <p className="mt-4 font-mono text-xs text-dim" aria-live="polite">{list.length} {list.length === 1 ? 'feature' : 'features'}</p>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <AnimatePresence mode="popLayout" initial={false}>
            {list.map(({ name, line, group: of, icon: Icon }) => (
              <motion.li key={`${of}-${name}`} layout initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={{ duration: 0.2 }}>
                <Spot className="h-full rounded-2xl border border-edge bg-deck p-4 transition-colors hover:border-pick/50">
                  <div className="flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-pick/10 text-pick"><Icon size={17} /></span>
                    <span className="min-w-0"><span className="block truncate text-sm font-medium">{name}</span><span className="block font-mono text-[11px] text-dim">{of}</span></span>
                  </div>
                  <p className="mt-3 text-[13px] leading-relaxed text-fog">{line}</p>
                </Spot>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        {!list.length && <p className="panel mt-3 p-8 text-center text-sm text-fog">No feature has these words. Try another word, or choose All.</p>}
      </Reveal>
    </Part>
  );
}

/* ---------- Private, and on which devices ---------- */

const LOCAL = [[Captions, 'Captions from the sound'], [User, 'People without a green screen'], [Target, 'Following a face or a thing'], [WandSparkles, 'Noise taken away'], [Download, 'The export']] as const;
const DEVICES = [['desktop', 'Windows'], ['phone', 'Android']] as const;

export function Private() {
  const [net, setNet] = useState(true);
  const [device, setDevice] = useState<(typeof DEVICES)[number][0]>('desktop');
  return (
    <Part id="private">
      <Head art="private" eyebrow="07 / Yours" title={<>Your videos stay with you. <span className="mark">On every device.</span></>} lead="There is no upload and no account. What other apps send to a server, OneClick does on your own device." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Reveal>
          <Spot className="panel h-full p-6">
            <div className="flex items-center gap-3">
              <span className={cn('grid size-11 place-items-center rounded-xl transition-colors', net ? 'bg-ice/15 text-ice' : 'bg-coral/15 text-coral-2')}>{net ? <Wifi size={20} /> : <WifiOff size={20} />}</span>
              <div className="grow"><Switch on={net} onChange={setNet} label="Internet" hint="Switch it off and see what still works." /></div>
            </div>
            <ul className="mt-5 space-y-2">
              {LOCAL.map(([Icon, name]) => (
                <li key={name} className="flex items-center gap-3 rounded-xl border border-edge bg-ink/50 px-3 py-2.5 text-sm">
                  <Icon size={16} className="text-pick" /><span className="grow">{name}</span>
                  <span className="flex items-center gap-1.5 text-xs text-ice"><Check size={14} /> On this device</span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex items-end gap-4">
              <p className="font-mono text-5xl font-semibold text-ice">0 B</p>
              <p className="pb-1 text-sm leading-snug text-fog">of your videos sent away.{!net && <span className="block text-ice">Without internet everything above still works.</span>}</p>
            </div>
            <ul className="mt-5 grid gap-2 text-sm text-fog sm:grid-cols-3">
              {([[Lock, 'No account'], [CloudOff, 'No upload'], [FolderOpen, 'Backups as one file']] as const).map(([Icon, text]) => <li key={text} className="flex items-center gap-2"><Icon size={15} className="text-dim" /> {text}</li>)}
            </ul>
          </Spot>
        </Reveal>

        <Reveal delay={0.1}>
          <Spot className="panel flex h-full flex-col p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Label>The same editor on</Label>
              <Seg small label="Device" options={DEVICES} value={device} onChange={setDevice} />
            </div>
            <div className="grid grow place-items-center py-6">
              <motion.div layout transition={{ type: 'spring', stiffness: 220, damping: 26 }} className={cn('studio overflow-hidden border-2 border-edge bg-ink shadow-2xl shadow-shade/30', device === 'desktop' ? 'w-full rounded-xl' : 'w-44 rounded-[1.75rem]')}>
                <div className={cn('grid gap-1 p-1.5', device === 'desktop' ? 'grid-cols-[1fr_2.2fr_1fr]' : 'grid-cols-1')}>
                  {device === 'desktop' && <motion.div layout="position" className="space-y-1 rounded-md bg-deck p-2">{[70, 48, 82, 56].map((w) => <i key={w} className="block h-1.5 rounded-full bg-edge" style={{ width: `${w}%` }} />)}</motion.div>}
                  <motion.div layout="position" className="overflow-hidden rounded-md"><Scene draw={game} className="aspect-video w-full" /></motion.div>
                  {device === 'desktop' && <motion.div layout="position" className="space-y-1 rounded-md bg-deck p-2">{[60, 84, 44, 72].map((w) => <i key={w} className="block h-1.5 rounded-full bg-edge" style={{ width: `${w}%` }} />)}</motion.div>}
                  <motion.div layout="position" className={cn('space-y-1 rounded-md bg-deck p-2', device === 'desktop' && 'col-span-3')}>
                    <i className="ml-[10%] block h-2 w-1/3 rounded-sm bg-coral" />
                    <Film clip="game" className="h-6 w-11/12 rounded!" />
                    <Wave className="h-3 rounded!" />
                  </motion.div>
                  {device === 'phone' && <div className="grid grid-cols-5 gap-1 rounded-md bg-deck p-2">{[0, 1, 2, 3, 4].map((n) => <i key={n} className="aspect-square rounded-md bg-edge" />)}</div>}
                </div>
              </motion.div>
            </div>
            <p className="flex items-start gap-2 text-sm leading-relaxed text-fog">
              {device === 'desktop' ? <Laptop size={16} className="mt-1 shrink-0 text-pick" /> : <Smartphone size={16} className="mt-1 shrink-0 text-pick" />}
              {device === 'desktop' ? 'On Windows: the record studio, the live studio and the whole editor.' : 'On Android: the whole editor, with the tools under your thumb. Recording and live streaming are on Windows.'}
            </p>
          </Spot>
        </Reveal>
      </div>
    </Part>
  );
}

/* ---------- What comes next ---------- */

/** A line from now to later. It draws itself while the part scrolls through the window. */
function Track() {
  const el = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: el, offset: ['start 0.9', 'start 0.25'] });
  const scaleX = useSpring(scrollYProgress, { stiffness: 120, damping: 24 });
  const at = [0, 0.5, 1];
  return (
    <div ref={el} aria-hidden className="relative mb-10 hidden h-12 md:block">
      <i className="absolute inset-x-0 top-2 h-0.5 rounded-full bg-edge" />
      <motion.i style={{ scaleX }} className="absolute inset-x-0 top-2 h-0.5 origin-left rounded-full bg-coral" />
      {(['Now', 'Next', 'Later'] as const).map((name, i) => <Stop key={name} name={name} at={at[i]} p={scaleX} />)}
    </div>
  );
}
function Stop({ name, at, p }: { name: string; at: number; p: ReturnType<typeof useSpring> }) {
  const scale = useTransform(p, [at - 0.08, at], [0.4, 1], { clamp: true });
  const fill = useTransform(p, (v) => (v >= at - 0.01 ? 'var(--color-coral)' : 'var(--color-edge)'));
  return (
    <span className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-2 first-of-type:translate-x-0 last-of-type:-translate-x-full" style={{ left: `${at * 100}%` }}>
      <motion.i style={{ scale, background: fill }} className="size-4 rounded-full ring-4 ring-ink" />
      <span className="font-mono text-xs uppercase tracking-widest text-dim">{name}</span>
    </span>
  );
}

const AREAS = ['All', 'Record', 'Live', 'Sound', 'Edit'] as const;
const KEY = 'oneclick-site-waiting';

export function Roadmap() {
  const [area, setArea] = useState<(typeof AREAS)[number]>('All');
  const [waits, setWaits] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } });
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } try { localStorage.setItem(KEY, JSON.stringify(waits)); } catch { /* the choice is then only for this visit */ } }, [waits]);
  const column = (when: Coming['when']) => ROADMAP.filter((r) => r.when === when && (area === 'All' || r.area === area));
  return (
    <Part id="roadmap">
      <Head art="roadmap" flip eyebrow="08 / Coming up" title={<>We are not done. <span className="mark">Stay tuned.</span></>}
        lead={`Version ${VERSION} is what you tried on this page. This is what we plan after it. Plans can change, so nothing here is a promise.`} />

      <Track />
      <Reveal className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <div className="panel h-fit p-6">
          <p className="flex items-center gap-2 text-sm text-ice"><Dot tone="go" blink /> Here now</p>
          <p className="mt-2 font-display text-3xl font-bold">Version {VERSION}</p>
          <ul className="mt-5 space-y-2.5">
            {SHIPPED.map((s) => <li key={s} className="flex items-start gap-2.5 text-sm text-fog"><Check size={16} className="mt-0.5 shrink-0 text-ice" /> {s}</li>)}
          </ul>
        </div>

        <div>
          <div className="flex flex-wrap items-center gap-3">
            <Seg small label="Part of the app" options={AREAS} value={area} onChange={setArea} />
            <p className="text-xs text-dim">Press the star on what you wait for. Your stars stay in this browser only.</p>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {(['Next', 'Later'] as const).map((when) => (
              <div key={when}>
                <p className="mb-3 flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-dim"><i className={cn('size-2 rounded-full', when === 'Next' ? 'bg-coral' : 'bg-pick/40')} /> {when}</p>
                <ul className="space-y-3">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {column(when).map(({ name, line, area: of, icon: Icon }) => {
                      const on = waits.includes(name);
                      return (
                        <motion.li key={name} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} transition={{ duration: 0.2 }}>
                          <Spot className={cn('flex items-start gap-3 rounded-2xl border bg-deck p-4 transition-colors', on ? 'border-coral/60' : 'border-edge')}>
                            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-pick/10 text-pick"><Icon size={17} /></span>
                            <span className="min-w-0 grow">
                              <span className="block text-sm font-medium">{name}</span>
                              <span className="mt-1 block text-[13px] leading-relaxed text-fog">{line}</span>
                              <span className="mt-2 inline-block rounded-md bg-rise px-2 py-0.5 font-mono text-[11px] text-dim">{of}</span>
                            </span>
                            <button type="button" aria-pressed={on} aria-label={on ? `Remove the star of ${name}` : `I wait for ${name}`} onClick={() => setWaits(on ? waits.filter((w) => w !== name) : [...waits, name])}
                              className={cn('grid size-11 shrink-0 place-items-center rounded-xl transition', on ? 'text-coral' : 'text-dim hover:bg-rise hover:text-snow')}>
                              <motion.span animate={{ scale: on ? [1, 1.4, 1] : 1 }} transition={{ duration: 0.3 }}><Star size={18} fill={on ? 'currentColor' : 'none'} /></motion.span>
                            </button>
                          </Spot>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                  {!column(when).length && <li className="rounded-2xl border border-dashed border-edge p-4 text-sm text-dim">Nothing planned here for this part.</li>}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </Reveal>

      <Marquee className="mt-12 rounded-2xl border border-edge bg-deck/60 py-4" seconds={30}>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="mx-6 flex items-center gap-3 whitespace-nowrap font-display text-xl font-semibold text-fog"><Rocket size={18} className="text-pick" /> More is coming. <span className="mark">Stay tuned.</span></span>
        ))}
      </Marquee>
    </Part>
  );
}

/* ---------- The download and the end of the page ---------- */

export function GetIt() {
  return (
    <footer id="download" className="ocean relative mt-16 bg-deck md:mt-24">
      <Waves />
      <LogoField quiet dark className="py-24 md:py-32">
      <div className="relative mx-auto max-w-4xl px-4 text-center">
        <div data-logo className="mx-auto aspect-square w-44 md:w-64" />
        <div data-words className="mx-auto mt-10 max-w-3xl">
          <h2 className="text-4xl font-bold leading-[1.12] sm:text-5xl xl:text-6xl">Start with <span className="mark">one click.</span></h2>
          <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-fog md:text-lg">Record, go live and edit in one app. Free of accounts, free of uploads.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Btn look="main" icon={Laptop} href={GET_WINDOWS}>For Windows</Btn>
            <Btn icon={Smartphone} disabled>For Android</Btn>
          </div>
          <p className="mt-4 text-sm text-dim">Version {VERSION} for Windows 10 and 11. The app tells you when a newer one is here. Android comes later.</p>
        </div>
      </div>
      </LogoField>
      <div className="relative bg-ink">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-6 text-sm text-dim md:px-8">
          <span className="flex items-center gap-2 font-display font-semibold text-snow"><img src="./logo.svg" alt="" width={24} height={24} className="rounded-md" /> OneClick</span>
          <span className="flex items-center gap-2"><MessageSquare size={14} /> Every demo on this page ran in your browser. Nothing was sent away.</span>
          <a href="#top" className="ml-auto rounded-lg px-2 py-1 text-fog hover:text-snow">Back to the top</a>
        </div>
        <p className="mx-auto max-w-7xl px-4 pb-6 text-xs leading-relaxed text-dim md:px-8">
          Clips in the demos, cut and compressed: gameplay of SuperTuxKart by <a className="underline hover:text-snow" href="https://www.youtube.com/@kimdenstk">kimden STK</a> (<a className="underline hover:text-snow" href="https://creativecommons.org/licenses/by/3.0">CC BY 3.0</a>), all others from <a className="underline hover:text-snow" href="https://mixkit.co">Mixkit</a>. The people in them have no link to OneClick.
        </p>
      </div>
    </footer>
  );
}
