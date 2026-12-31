// A story that the scroll tells: the part stays in the window while one project goes through recording, the live stream and the edit.
// Every move here reads the place of the scroll, so the visitor plays it forward and back with the wheel or a finger.
import { useRef } from 'react';
import { motion, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react';
import { ArrowRight, Camera, Mouse, Scissors, Users } from 'lucide-react';
import { PLATFORMS } from '../data/content';
import { clip, type ClipName } from '../lib/clips';
import { clock } from '../lib/util';
import { Dot, Film, Scene, Wave, Window } from '../ui/kit';
import { LogoField } from '../ui/LogoField';

const STEPS = [
  { n: '01', name: 'Record', line: 'Press Record once. The game, the camera and the microphone each land as a clip of their own.', to: '#record', go: 'Try the record studio' },
  { n: '02', name: 'Go live', line: 'The same scenes go out to several platforms at once, each in its own format.', to: '#live', go: 'Try the live studio' },
  { n: '03', name: 'Edit', line: 'The recording is already on the timeline. Cut it, color it and add captions.', to: '#edit', go: 'Try the editor' },
] as const;
const game = clip('game'), person = clip('host');
const CHAT = [['viewer12', 'that turn was clean'], ['mira', 'GG'], ['lap_fan', 'clip that']] as const;
const LANES = [['Game', 'game'], ['Camera', 'host'], ['Microphone', undefined]] as const;
/** The clips of the edit: lane, start and length in percent, look. */
const CUTS: readonly (readonly [number, number, number, ClipName | 'title' | 'music', string])[] = [[0, 4, 30, 'title', 'Title'], [1, 0, 37, 'game', 'Lap 1'], [1, 38, 26, 'host', 'Reaction'], [1, 65, 35, 'game', 'Finish'], [2, 0, 100, 'music', 'Music']];

/** 0 before `from`, 1 after `to`. */
const useBetween = (p: MotionValue<number>, from: number, to: number) => useTransform(p, [from, to], [0, 1], { clamp: true });
/** 1 between `a` and `b`, with a soft start and end. */
const useWhile = (p: MotionValue<number>, a: number, b: number, soft = 0.05) => useTransform(p, [a - soft, a, b, b + soft], [0, 1, 1, 0], { clamp: true });

/** The words of one step. Only the step of the scroll can be seen and pressed. */
function Step({ p, i }: { p: MotionValue<number>; i: number }) {
  const { n, name, line, to, go } = STEPS[i];
  const a = i / 3, b = (i + 1) / 3;
  const opacity = useTransform(p, i === 0 ? [0, b - 0.05, b] : i === 2 ? [a, a + 0.05, 1] : [a, a + 0.05, b - 0.05, b], i === 0 ? [1, 1, 0] : i === 2 ? [0, 1, 1] : [0, 1, 1, 0]);
  const y = useTransform(p, [a, a + 0.05, b - 0.05, b], [i ? 50 : 0, 0, 0, i === 2 ? 0 : -50]);
  const pointerEvents = useTransform(opacity, (v) => (v > 0.5 ? 'auto' : 'none'));
  return (
    <motion.div style={{ opacity, y, pointerEvents }} className="col-start-1 row-start-1">
      <p className="flex items-baseline gap-4">
        <span className="outline-text font-display text-6xl font-bold leading-none md:text-7xl" style={{ ['--line' as string]: 'var(--color-coral)' }}>{n}</span>
        <span className="font-display text-4xl font-bold md:text-5xl">{name}</span>
      </p>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-fog md:mt-5 md:text-lg">{line}</p>
      <a href={to} className="group mt-3 inline-flex h-11 items-center gap-2 rounded-lg text-sm font-semibold text-coral-2 md:mt-5">{go} <ArrowRight size={16} className="transition group-hover:translate-x-1" /></a>
    </motion.div>
  );
}

/** One of the three lines at the top. It fills while its step runs. */
function Bar({ p, i }: { p: MotionValue<number>; i: number }) {
  const scaleX = useBetween(p, i / 3, (i + 1) / 3);
  return <i className="relative h-1 grow overflow-hidden rounded-full bg-edge"><motion.i style={{ scaleX }} className="absolute inset-0 origin-left rounded-full bg-coral" /></i>;
}

/** A line of the chat. It comes in at its place of the scroll. */
function Said({ p, i }: { p: MotionValue<number>; i: number }) {
  const at = 0.41 + i * 0.065;
  const opacity = useBetween(p, at, at + 0.04);
  const x = useTransform(opacity, [0, 1], [-24, 0]);
  return <motion.li style={{ opacity, x }} className="w-fit rounded-lg bg-black/65 px-2.5 py-1 text-xs backdrop-blur"><b style={{ color: PLATFORMS[i % 2].color }}>{CHAT[i][0]}</b> {CHAT[i][1]}</motion.li>;
}

/** A platform that the stream goes to. It flies in from the right. */
function Target({ p, i }: { p: MotionValue<number>; i: number }) {
  const at = 0.38 + i * 0.05;
  const opacity = useBetween(p, at, at + 0.05);
  const x = useTransform(opacity, [0, 1], [40, 0]);
  const { name, color } = PLATFORMS[i];
  return <motion.p style={{ opacity, x }} className="flex items-center gap-2 rounded-lg border border-edge bg-rise/60 px-3 py-1.5 text-xs"><i className="size-2 rounded-full" style={{ background: color }} /> {name} <span className="ml-auto hidden items-center gap-1.5 text-ice sm:flex"><Dot tone="go" /> Live</span></motion.p>;
}

/** A clip of the recording. It grows while the scroll records. */
function Lane({ p, i }: { p: MotionValue<number>; i: number }) {
  const width = useTransform(useBetween(p, 0, 0.3), (v) => `${26 + v * 74}%`);
  const [name, shot] = LANES[i];
  return (
    <motion.div style={{ width }} className="h-7 md:h-9">{shot ? <Film clip={shot} className="h-full">{name}</Film> : <Wave className="h-full">{name}</Wave>}</motion.div>
  );
}

/** A clip of the edit. It rises into the timeline, one after the other. */
function Cut({ p, i }: { p: MotionValue<number>; i: number }) {
  const [, at, long, look, name] = CUTS[i];
  const opacity = useBetween(p, 0.67 + i * 0.02, 0.71 + i * 0.02);
  const y = useTransform(opacity, [0, 1], [18, 0]);
  return (
    <motion.div style={{ opacity, y, left: `${at}%`, width: `${long}%` }} className="absolute inset-y-0">
      {look === 'title' ? <span className="flex h-full items-center rounded-md bg-coral px-2 text-[11px] font-semibold text-on-coral">{name}</span>
        : look === 'music' ? <Wave className="h-full">{name}</Wave> : <Film clip={look} className="h-full">{name}</Film>}
    </motion.div>
  );
}

export function Flow() {
  const box = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: box, offset: ['start start', 'end end'] });
  const p = useSpring(scrollYProgress, { stiffness: 180, damping: 30, mass: 0.3 });

  const rec = useWhile(p, 0, 0.3);
  const live = useWhile(p, 0.36, 0.63);
  const edit = useWhile(p, 0.69, 1);
  const hint = useTransform(p, [0, 0.04], [1, 0]);
  // Recording: the camera grows into its corner, and the clock runs.
  const camIn = useBetween(p, 0.02, 0.12);
  const camSize = useTransform(camIn, [0, 1], [0.8, 1]);
  const time = useTransform(p, (v) => clock(12 + Math.min(1, v / 0.33) * 742));
  // Live: the number of viewers goes up.
  const viewers = useTransform(p, (v) => Math.round(Math.max(0, Math.min(1, (v - 0.36) / 0.27)) * 1284).toLocaleString('en'));
  // Edit: the playhead crosses the timeline, the colors get warmer and a caption comes.
  const head = useTransform(p, [0.72, 1], ['0%', '100%'], { clamp: true });
  const warm = useBetween(p, 0.78, 0.9);
  const filter = useTransform(warm, (v) => `saturate(${1 + 0.45 * v}) contrast(${1 + 0.12 * v}) sepia(${0.22 * v})`);
  const said = useBetween(p, 0.86, 0.92);
  const saidY = useTransform(said, [0, 1], [16, 0]);
  const wipe = useTransform(warm, [0, 1], ['0%', '100%']);
  const wipeOn = useTransform(warm, (v) => (v > 0.01 && v < 0.99 ? 1 : 0));

  return (
    <section id="flow" ref={box} className="relative h-[330vh]" aria-label="How one project flows through the app">
      <LogoField quiet className="sticky! top-0 flex h-[100svh] flex-col justify-center overflow-hidden px-4 pb-4 pt-20 md:px-8">
        <div className="relative mx-auto grid w-full max-w-7xl items-center gap-5 lg:grid-cols-[0.62fr_1.38fr] lg:gap-10">
          <div data-words>
            <p className="eyebrow">One project, three stages</p>
            <div className="mt-3 flex max-w-xs gap-2 md:mt-5">{[0, 1, 2].map((i) => <Bar key={i} p={p} i={i} />)}</div>
            <div className="mt-4 grid md:mt-8">{[0, 1, 2].map((i) => <Step key={i} p={p} i={i} />)}</div>
            <motion.p style={{ opacity: hint }} className="mt-2 hidden items-center gap-2 text-sm text-dim md:mt-6 md:flex"><Mouse size={16} className="animate-bob" /> Scroll to play the story</motion.p>
          </div>

          <Window title="OneClick: Road to the lap record" bar={<span className="relative block h-5 w-32">
            <motion.span style={{ opacity: rec }} className="absolute right-0 flex items-center gap-2 font-mono text-xs"><Dot blink /> REC <motion.span>{time}</motion.span></motion.span>
            <motion.span style={{ opacity: live }} className="absolute right-0 flex items-center gap-2 font-mono text-xs"><Dot blink /> LIVE</motion.span>
            <motion.span style={{ opacity: edit }} className="absolute right-0 flex items-center gap-2 font-mono text-xs"><Scissors size={12} /> EDIT</motion.span>
          </span>}>
            <div className="p-3">
              <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
                <motion.div style={{ filter }} className="absolute inset-0">
                  <Scene draw={game} className="size-full object-cover" />
                  <motion.div style={{ scale: camSize }} className="absolute origin-bottom-right bottom-[5%] right-[3%] aspect-video w-[28%] overflow-hidden rounded-lg border-2 border-snow/80 shadow-xl shadow-black/50">
                    <Scene draw={person} className="size-full object-cover" />
                  </motion.div>
                </motion.div>
                <motion.i style={{ left: wipe, opacity: wipeOn }} className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_14px_2px] shadow-white" />

                <motion.span style={{ opacity: rec }} className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-black/65 px-2.5 py-1 font-mono text-xs backdrop-blur"><Camera size={12} /> 3 sources</motion.span>
                <motion.span style={{ opacity: live }} className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-black/65 px-2.5 py-1 font-mono text-xs backdrop-blur"><Users size={12} /> <motion.span>{viewers}</motion.span></motion.span>
                <motion.ul style={{ opacity: live }} className="absolute bottom-[13%] left-3 space-y-1.5">{[0, 1, 2].map((i) => <Said key={i} p={p} i={i} />)}</motion.ul>
                <motion.p style={{ opacity: said, y: saidY }} className="absolute inset-x-0 bottom-[9%] text-center font-display text-base font-bold md:text-2xl">
                  A new <span className="rounded bg-coral px-1.5 text-on-coral">lap record</span>
                </motion.p>
              </div>

              <div className="relative mt-3 h-[100px] md:h-32">
                <motion.div style={{ opacity: rec }} className="absolute inset-0 space-y-1.5 md:space-y-2">{[0, 1, 2].map((i) => <Lane key={i} p={p} i={i} />)}</motion.div>
                <motion.div style={{ opacity: live }} className="absolute inset-0 grid grid-cols-[auto_1fr] items-center gap-4">
                  <div className="flex h-12 items-end gap-1" aria-hidden>{Array.from({ length: 12 }, (_, i) => <i key={i} className="w-1.5 origin-bottom animate-bars rounded-full bg-ice" style={{ height: '100%', animationDelay: `${-i * 0.17}s` }} />)}</div>
                  <div className="grid grid-cols-2 gap-1.5">{[0, 1, 2].map((i) => <Target key={i} p={p} i={i} />)}</div>
                </motion.div>
                <motion.div style={{ opacity: edit }} className="absolute inset-0">
                  <div className="relative grid h-full grid-rows-[1fr_1.7fr_1fr] gap-1.5 md:gap-2">
                    {[0, 1, 2].map((lane) => (
                      <div key={lane} className="relative rounded bg-rise/50">{CUTS.map((c, i) => c[0] === lane && <Cut key={c[4]} p={p} i={i} />)}</div>
                    ))}
                    <motion.i style={{ left: head }} className="absolute inset-y-0 w-0.5 bg-coral"><i className="absolute -left-[5px] -top-1 size-3 rotate-45 rounded-sm bg-coral" /></motion.i>
                  </div>
                </motion.div>
              </div>
            </div>
          </Window>
        </div>
      </LogoField>
    </section>
  );
}
