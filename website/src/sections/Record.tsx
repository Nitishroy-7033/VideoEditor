// The record studio: scenes, sources that can be dragged, a sound mixer and a recording that lands as clips.
import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, type TargetAndTransition } from 'motion/react';
import { AudioLines, Camera, Check, Circle, Eye, EyeOff, Gamepad2, Gauge, Keyboard, Layers, ListVideo, Mic, Monitor, Pause, Play, Plus, RotateCcw, Square, Timer, Type, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { BUNDLES } from '../data/content';
import { clip, screen, type ClipName } from '../lib/clips';
import { clock, cn, useSeen, useTick } from '../lib/util';
import { Btn, Dot, Head, Label, Film, Meter, music, Part, Points, Reveal, Seg, Slider, voice, Wave, Window } from '../ui/kit';
import { ScrollIn } from '../ui/motion';
import { corner, FULL, Stage, type Box, type Places, type Source } from '../ui/Stage';

type Move = 'cut' | 'fade' | 'slide' | 'push' | 'zoom' | 'wipe';
/** The movements between two scenes, as in the app. */
const MOVES = [['cut', 'Cut'], ['fade', 'Fade'], ['slide', 'Slide in'], ['push', 'Push'], ['zoom', 'Zoom'], ['wipe', 'Wipe']] as const;
const ENTER: Record<Move, TargetAndTransition> = { cut: {}, fade: { opacity: 0 }, slide: { x: '100%' }, push: { x: '100%' }, zoom: { scale: 0.5, opacity: 0 }, wipe: { clipPath: 'inset(0 100% 0 0)' } };
// The old scene stays under the new one until the movement ends. 0.999 keeps it there for that time.
const LEAVE: Record<Move, TargetAndTransition> = { cut: { opacity: 0, transition: { duration: 0 } }, fade: { opacity: 0.999 }, slide: { opacity: 0.999 }, push: { x: '-100%' }, zoom: { opacity: 0.999 }, wipe: { opacity: 0.999 } };
const SHOW = { opacity: 1, x: 0, scale: 1, clipPath: 'inset(0 0% 0 0)' };

interface SceneOf { id: string; name: string; words: string; places: Places }
const SCENES: SceneOf[] = [
  { id: 'play', name: 'Gameplay', words: 'Road to the lap record', places: { game: FULL, cam: corner(0.26), title: { x: 0.03, y: 0.14, w: 0.34, h: 0.1 } } },
  { id: 'chat', name: 'Just chatting', words: 'Ask me anything', places: { cam: FULL, game: corner(0.3, 'tl'), title: { x: 0.56, y: 0.82, w: 0.4, h: 0.11 } } },
  { id: 'tutorial', name: 'Tutorial', words: 'How I build my overlay', places: { screen: FULL, cam: corner(0.22, 'bl') } },
  { id: 'brb', name: 'Be right back', words: 'Be right back', places: { game: FULL, title: { x: 0.18, y: 0.36, w: 0.64, h: 0.26 } } },
];
const KINDS: { id: string; name: string; icon: LucideIcon }[] = [
  { id: 'game', name: 'Game', icon: Gamepad2 }, { id: 'screen', name: 'Screen', icon: Monitor }, { id: 'cam', name: 'Camera', icon: Camera }, { id: 'title', name: 'Text', icon: Type },
];
const START: Record<string, Box> = { game: corner(0.34, 'tl'), screen: corner(0.34, 'tr'), cam: corner(0.26), title: { x: 0.3, y: 0.44, w: 0.4, h: 0.12 } };
const CHANNELS = [['mic', 'Microphone', Mic, 80], ['game', 'Game only', AudioLines, 62], ['pc', 'Computer', Volume2, 40]] as const;
const LEVEL: Record<string, (t: number) => number> = { mic: (t) => voice(t), game: (t) => music(t, 2), pc: (t) => music(t, 6) * 0.8 };
const CHECKS = ['The graphics card writes H.264', 'The encoder is fast enough for all sources', 'The files fit on the disk'];
/** What a source looks like on the timeline. The text and the sound have a look of their own. */
const FILM: Record<string, ClipName | 'app'> = { game: 'game', screen: 'app', cam: 'host' };
const PANELS = [['scenes', 'Scenes'], ['sound', 'Sound'], ['quality', 'Quality']] as const;
const MB_EACH_SECOND = 1.9;

type Phase = 'idle' | 'count' | 'rec' | 'pause' | 'done';
interface Mark { at: number; kind: 'pause' | 'scene'; name: string }

export function Record() {
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  const [scenes, setScenes] = useState(() => Object.fromEntries(SCENES.map((s) => [s.id, s.places])) as Record<string, Places>);
  const [hidden, setHidden] = useState<Record<string, string[]>>({});
  const [scene, setScene] = useState('play');
  const [move, setMove] = useState<Move>('fade');
  const [chosen, setChosen] = useState<string | undefined>('cam');
  const [volume, setVolume] = useState<Record<string, number>>(() => Object.fromEntries(CHANNELS.map(([id, , , v]) => [id, v])));
  const [muted, setMuted] = useState<string[]>([]);
  const [bundle, setBundle] = useState<string>('balanced');
  const [checked, setChecked] = useState(-1); // which check runs, -1: not started, 3: done
  const [phase, setPhase] = useState<Phase>('idle');
  const [left, setLeft] = useState(3);
  const [secs, setSecs] = useState(0);
  const [panel, setPanel] = useState<(typeof PANELS)[number][0]>('scenes');
  const [marks, setMarks] = useState<Mark[]>([]);

  const now = SCENES.find((s) => s.id === scene)!;
  const sources = useMemo<Source[]>(() => [
    { id: 'game', name: 'Game', icon: Gamepad2, draw: clip('game') },
    { id: 'screen', name: 'Screen', icon: Monitor, draw: screen },
    { id: 'cam', name: 'Camera', icon: Camera, draw: clip('host') },
    { id: 'title', name: 'Text', icon: Type, node: (
      <div className="grid size-full place-items-center rounded-[1.2cqw] border border-white/15 bg-ink/75 px-[2cqw] text-center font-display font-bold leading-none backdrop-blur-sm" style={{ containerType: 'size' }}>
        <span className="mark whitespace-nowrap text-[min(46cqh,7.5cqw)]">{now.words}</span>
      </div>
    ) },
  ], [now.words]);
  const places = scenes[scene];
  // A larger source lies behind a smaller one, so the small picture is never covered. The text is always on top.
  const area = (id: string) => (id === 'title' ? 0 : (places[id]?.w ?? 0) * (places[id]?.h ?? 0));
  const layers = [...sources].sort((a, b) => area(b.id) - area(a.id));
  const off = hidden[scene] ?? [];
  const shown = Object.fromEntries(Object.entries(places).filter(([id]) => !off.includes(id)));
  const inScene = KINDS.filter((k) => places[k.id]);
  const notIn = KINDS.filter((k) => !places[k.id]);

  const go = (id: string) => {
    if (id === scene) return;
    if (phase === 'rec') setMarks((m) => [...m, { at: secs, kind: 'scene', name: SCENES.find((s) => s.id === id)!.name }]);
    setScene(id);
    setChosen(undefined);
  };
  const place = (id: string, b: Box) => setScenes((all) => ({ ...all, [scene]: { ...all[scene], [id]: b } }));
  const toggle = (id: string) => setHidden((h) => ({ ...h, [scene]: off.includes(id) ? off.filter((x) => x !== id) : [...off, id] }));

  useTick(phase === 'count', 700, () => { if (left > 1) setLeft(left - 1); else { setPhase('rec'); setSecs(0); setMarks([]); } });
  useTick(phase === 'rec' && seen, 1000, () => setSecs((s) => s + 1));
  useTick(checked >= 0 && checked < CHECKS.length, 650, () => { setChecked(checked + 1); if (checked + 1 === CHECKS.length) setBundle('smooth'); });

  const start = () => { setLeft(3); setPhase('count'); };
  const pause = () => { if (phase === 'rec') { setMarks((m) => [...m, { at: secs, kind: 'pause', name: 'Pause' }]); setPhase('pause'); } else setPhase('rec'); };
  const picked = BUNDLES.find((b) => b.id === bundle)!;
  // While it records, the lanes fill the first 12 seconds and then stay full.
  const long = phase === 'done' ? Math.max(secs, 1) : Math.max(secs, 12);

  return (
    <Part id="record">
      <Head art="record" eyebrow="01 / Record" title={<>A studio that records <span className="mark">every source as its own clip.</span></>}
        lead="Screens, games, cameras and microphones lie in scenes. Press Record once, and each source lands on the timeline as a clip of its own, in step with the others." />

      <ScrollIn>
        <div ref={box}>
          <Window title="Record: Road to the lap record" bar={<><span className="hidden text-xs text-dim sm:inline">Movement</span><Seg small label="Movement between scenes" options={MOVES} value={move} onChange={setMove} /></>}>
            <div className="grid lg:grid-cols-[1fr_300px]">
              {/* The picture and the record bar */}
              <div className="min-w-0 p-3">
                <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
                  <AnimatePresence initial={false} custom={move}>
                    <motion.div key={scene} className="absolute inset-0" custom={move} initial="enter" animate="show" exit="leave" transition={{ duration: 0.45, ease: 'easeInOut' }}
                      variants={{ enter: (m: Move) => ENTER[m], show: SHOW, leave: (m: Move) => LEAVE[m] }}>
                      <Stage sources={layers} places={shown} chosen={chosen} onChoose={setChosen} onPlace={place} className="rounded-none" />
                    </motion.div>
                  </AnimatePresence>
                  {(phase === 'rec' || phase === 'pause') && (
                    <span className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg bg-black/70 px-2.5 py-1 font-mono text-xs backdrop-blur"><Dot tone={phase === 'rec' ? 'live' : 'sun'} blink={phase === 'rec'} /> {phase === 'rec' ? 'REC' : 'PAUSE'} {clock(secs)}</span>
                  )}
                  <AnimatePresence>
                    {phase === 'count' && (
                      <motion.div key={left} initial={{ scale: 1.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className="absolute inset-0 z-10 grid place-items-center bg-black/40 font-display text-8xl font-bold">{left}</motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <p className="mt-2 text-xs text-dim">Drag a source to move it. Choose it and drag the blue dot to size it. Each scene keeps its own places.</p>

                <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-edge bg-ink/60 p-3">
                  {phase === 'idle' || phase === 'done' || phase === 'count' ? (
                    <Btn look="live" icon={Circle} onClick={start} disabled={phase === 'count'}>{phase === 'done' ? 'Record again' : 'Record'}</Btn>
                  ) : (
                    <>
                      <Btn look="live" icon={Square} onClick={() => setPhase('done')}>Stop</Btn>
                      <Btn icon={phase === 'pause' ? Play : Pause} onClick={pause}>{phase === 'pause' ? 'Go on' : 'Pause'}</Btn>
                    </>
                  )}
                  <p className="font-mono text-lg tabular-nums">{clock(secs)}</p>
                  <p className="text-xs text-dim">{picked.size}, {picked.fps} frames<br />{(secs * MB_EACH_SECOND).toFixed(0)} MB written</p>
                  <span className="grow" />
                  <p className="hidden items-center gap-2 text-xs text-dim md:flex"><Keyboard size={14} /> <span className="kbd">Ctrl+Shift+F9</span> record <span className="kbd">Ctrl+Shift+F10</span> pause</p>
                </div>

                {phase !== 'idle' && phase !== 'count' && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-3">
                    <p className="flex items-center gap-2 text-sm text-fog">
                      {phase === 'done' ? <><Check size={16} className="text-ice" /> The recording is on the timeline: {inScene.length + 1} clips, in step.</> : <><Dot blink={phase === 'rec'} /> Each source is written as its own clip.</>}
                    </p>
                    <div className="relative mt-2 space-y-1">
                      {inScene.map(({ id, name }) => (
                        <div key={id} className="h-9 transition-[width] duration-1000 ease-linear" style={{ width: `${Math.max(4, (secs / long) * 100)}%` }}>
                          {FILM[id] ? <Film clip={FILM[id]} className="h-full">{name}</Film> : <span className="flex h-full items-center overflow-hidden rounded-md bg-coral px-2 text-[11px] font-semibold text-on-coral">{name}</span>}
                        </div>
                      ))}
                      <div className="h-9 transition-[width] duration-1000 ease-linear" style={{ width: `${Math.max(4, (secs / long) * 100)}%` }}><Wave className="h-full">Microphone</Wave></div>
                      {marks.map((m, i) => (
                        <i key={i} title={`${m.name} at ${clock(m.at)}`} className={cn('absolute inset-y-0 w-0.5', m.kind === 'pause' ? 'bg-snow' : 'bg-coral')} style={{ left: `${(m.at / long) * 100}%` }} />
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-dim">White lines: where you paused. Coral lines: where the scene changed.{phase === 'done' && ' In the app the edit begins here at once.'}</p>
                  </motion.div>
                )}
              </div>

              {/* One panel with everything that can be set */}
              <aside className="space-y-5 border-t border-edge p-4 lg:border-l lg:border-t-0">
                <Seg small label="What to set" options={PANELS} value={panel} onChange={setPanel} className="flex! [&>button]:grow" />
                {panel === 'scenes' && <>
                <div>
                  <Label>Scenes</Label>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {SCENES.map((s, i) => (
                      <button key={s.id} type="button" onClick={() => go(s.id)} aria-pressed={s.id === scene}
                        className={cn('flex h-9 items-center gap-2 rounded-lg px-2.5 text-left text-[13px] transition', s.id === scene ? 'bg-pick/10 text-snow ring-1 ring-pick/60' : 'text-fog hover:bg-rise hover:text-snow')}>
                        <span className="font-mono text-[11px] text-dim">{i + 1}</span><span className="truncate">{s.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label>Sources of this scene</Label>
                  <ul className="mt-2 space-y-1">
                    {inScene.map(({ id, name, icon: Icon }) => (
                      <li key={id} className={cn('flex h-9 items-center gap-2 rounded-lg pl-2.5 text-[13px]', chosen === id ? 'bg-ice/15 text-snow' : 'text-fog')}>
                        <button type="button" className="flex min-w-0 grow items-center gap-2 text-left pointer-coarse:min-h-10" onClick={() => setChosen(id)}><Icon size={14} /> <span className="truncate">{name}</span></button>
                        <button type="button" aria-label={off.includes(id) ? `Show ${name}` : `Hide ${name}`} className="grid size-9 place-items-center rounded-lg hover:bg-rise hover:text-snow" onClick={() => toggle(id)}>
                          {off.includes(id) ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {notIn.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {notIn.map(({ id, name }) => <Btn key={id} small icon={Plus} onClick={() => { place(id, START[id]); setChosen(id); }}>{name}</Btn>)}
                    </div>
                  )}
                </div>
                </>}
                {panel === 'sound' && (
                <div>
                  <Label>Sound mixer</Label>
                  <div className="mt-2 space-y-3">
                    {CHANNELS.map(([id, name, Icon]) => {
                      const quiet = muted.includes(id);
                      return (
                        <div key={id}>
                          <div className="flex items-center gap-2">
                            <button type="button" aria-label={quiet ? `Unmute ${name}` : `Mute ${name}`} aria-pressed={quiet} onClick={() => setMuted(quiet ? muted.filter((m) => m !== id) : [...muted, id])}
                              className={cn('grid size-9 shrink-0 place-items-center rounded-lg border', quiet ? 'border-coral/60 bg-coral/15 text-coral-2' : 'border-edge text-fog hover:text-snow')}>
                              {quiet ? <VolumeX size={15} /> : <Icon size={15} />}
                            </button>
                            <div className="min-w-0 grow"><Slider label={name} value={volume[id]} onChange={(v) => setVolume({ ...volume, [id]: v })} show={(v) => `${v}%`} /></div>
                          </div>
                          <Meter level={(t) => (quiet ? 0 : LEVEL[id](t) * (volume[id] / 70))} />
                        </div>
                      );
                    })}
                  </div>
                </div>
                )}
                {panel === 'quality' && (
                <div>
                  <Label>Quality</Label>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {BUNDLES.map((b) => (
                      <button key={b.id} type="button" aria-pressed={b.id === bundle} title={b.hint} onClick={() => setBundle(b.id)}
                        className={cn('rounded-lg border px-2.5 py-2 text-left transition', b.id === bundle ? 'border-pick bg-pick/10' : 'border-edge hover:border-pick/50')}>
                        <span className="block text-[13px] font-medium">{b.name}</span>
                        <span className="block font-mono text-[11px] text-dim">{b.size} / {b.fps}</span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 min-h-8 text-xs leading-snug text-dim">{picked.hint}</p>
                  <Btn small icon={checked === CHECKS.length ? RotateCcw : Gauge} className="mt-2 w-full" onClick={() => setChecked(0)} disabled={checked >= 0 && checked < CHECKS.length}>Recommend for this computer</Btn>
                  {checked >= 0 && (
                    <ul className="mt-2 space-y-1">
                      {CHECKS.map((c, i) => (
                        <li key={c} className={cn('flex items-center gap-2 text-xs', i < checked ? 'text-fog' : 'text-dim')}>
                          {i < checked ? <Check size={13} className="text-ice" /> : <i className={cn('mx-0.5 size-2 rounded-full bg-edge', i === checked && 'animate-blink bg-ice')} />} {c}
                        </li>
                      ))}
                      {checked === CHECKS.length && <li className="text-xs text-ice">Smooth fits. Here the result is made up: the app measures your real computer.</li>}
                    </ul>
                  )}
                </div>
                )}
              </aside>
            </div>
          </Window>
        </div>
      </ScrollIn>

      <Reveal className="mt-10">
        <Points className="md:grid-cols-3" list={[
          [Layers, 'Scenes hold sources with their places. Change them with Cut, Fade, Slide in, Push, Zoom or Wipe.'],
          [AudioLines, 'Record the sound of one program alone, so the game has no music player in it. On Windows.'],
          [Timer, 'One clock for all sources. A pause is cut out of every file at the same moment and leaves a marker.'],
          [Gauge, 'The app measures your computer and recommends encoder, size and frames with one button.'],
          [Keyboard, 'Keys work in every program, and a small window shows the time while a game is in front.'],
          [ListVideo, 'When you press Stop, texts, pictures and videos of the scene become normal clips to edit.'],
        ]} />
      </Reveal>
    </Part>
  );
}
