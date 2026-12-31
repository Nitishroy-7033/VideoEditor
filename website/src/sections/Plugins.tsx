// The nine plugins of the app. A switch here changes the picture at once, as the plugin manager of the app does.
import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, Gamepad2, Mic, MicOff, Plug, Power } from 'lucide-react';
import { LOOKS, PLATFORMS, PLUGINS } from '../data/content';
import { clip, report } from '../lib/clips';
import { cn, short, useSeen, useTick } from '../lib/util';
import { Btn, Dot, Head, Label, Part, Seg, Spot, Switch, Window } from '../ui/kit';
import { Fold } from '../ui/motion';
import { corner, FULL, Stage, type Places, type Source } from '../ui/Stage';

const SCENES: Record<string, { name: string; wide: Places; tall: Places }> = {
  play: { name: 'Gameplay', wide: { game: FULL, cam: corner(0.3) }, tall: { game: { x: 0, y: 0, w: 1, h: 0.46 }, cam: { x: 0, y: 0.46, w: 1, h: 0.54 } } },
  chat: { name: 'Just chatting', wide: { cam: FULL, game: corner(0.3, 'tl') }, tall: { cam: FULL, game: { x: 0.05, y: 0.04, w: 0.5, h: 0.16 } } },
};
// Without its background the camera is only the person. The person then stands larger, in front of the game.
const KEYED: { wide: Places; tall: Places } = { wide: { game: FULL, cam: { x: 0.54, y: 0.3, w: 0.44, h: 0.7 } }, tall: { game: FULL, cam: { x: 0, y: 0.42, w: 1, h: 0.58 } } };
const BREAK = 300; // seconds of the break timer
const time = () => new Date().toLocaleTimeString('en-GB');

export function Plugins() {
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(PLUGINS.map((p) => [p.id, p.on])));
  const [look, setLook] = useState<(typeof LOOKS)[number][0]>('warm');
  const [scene, setScene] = useState('play');
  const [words, setWords] = useState('Next stream on Friday at 20:00. New video every Sunday. Thank you for watching');
  const [left, setLeft] = useState(BREAK);
  const [now, setNow] = useState(time);
  const [mic, setMic] = useState(true);
  useTick(seen, 1000, () => { setNow(time()); setLeft((s) => (s > 0 ? s - 1 : BREAK)); });

  // Both plugins change how the camera is drawn: a soft background, or none at all.
  const sources = useMemo<Source[]>(() => {
    const game: Source = { id: 'game', name: 'Game', icon: Gamepad2, draw: clip('game') };
    const person: Source = { id: 'cam', name: 'Camera', icon: Camera, draw: report(on.green ? 'none' : on.blur ? 'blur' : 'sharp') };
    return scene === 'chat' && !on.green ? [person, game] : [game, person];
  }, [on.blur, on.green, scene]);
  const places = on.green ? KEYED : SCENES[scene];
  const filter = on.looks ? LOOKS.find((l) => l[0] === look)![2] : '';
  const count = PLUGINS.filter((p) => on[p.id]).length;

  const over = (
    <>
      <AnimatePresence>
        {on.clock && <motion.span key="clock" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="absolute right-[3cqw] top-[3cqw] rounded-lg bg-black/70 px-2.5 py-1 font-mono text-[max(10px,2.6cqw)] backdrop-blur">{now}</motion.span>}
        {on.countdown && (
          <motion.div key="count" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="absolute left-[3cqw] top-[3cqw] rounded-xl border border-white/15 bg-black/70 px-3 py-1.5 backdrop-blur">
            <p className="text-[max(9px,1.9cqw)] uppercase tracking-widest text-fog">Break ends in</p>
            <p className="font-mono text-[max(13px,4cqw)] font-semibold leading-none text-coral-2">{short(left)}</p>
          </motion.div>
        )}
        {on.ticker && (
          <motion.div key="ticker" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} className="absolute inset-x-0 bottom-0 overflow-hidden bg-coral py-[1cqw] text-on-coral">
            <div className="marquee" style={{ ['--marquee-time' as string]: '16s' }}>
              {[0, 1].map((n) => <span key={n} className="shrink-0 whitespace-nowrap px-[4cqw] text-[max(10px,2.6cqw)] font-medium">{words || 'Write your words'}</span>)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );

  return (
    <Part id="plugins">
      <Head art="plugins" eyebrow="05 / Plugins" title={<>Nine plugins inside. <span className="mark">Switch on what you need.</span></>}
        lead="Every plugin is a part of the app, so there is nothing to download and nothing to trust. Switch one off and its buttons leave the screen." />

      <div ref={box} className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
        <div>
          <Window title="Studio" bar={<span className="flex items-center gap-2 font-mono text-xs text-dim"><Plug size={12} /> {count} of {PLUGINS.length} on</span>}>
            <div className="p-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 grow"><Stage sources={sources} places={places.wide} look={filter} glide>{over}</Stage></div>
                <AnimatePresence>
                  {on.formats && (
                    <motion.div key="tall" initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: '24%' }} exit={{ opacity: 0, width: 0 }} className="shrink-0 overflow-hidden">
                      <Stage sources={sources} places={places.tall} ratio={9 / 16} look={filter} glide>{over}</Stage>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {on.looks && (
                  <div className="rounded-xl border border-edge bg-ink/60 p-3 sm:col-span-2">
                    <Label>Look pack</Label>
                    <Seg small className="mt-2" label="Look of the colors" options={LOOKS.map((l) => [l[0], l[1]] as const)} value={look} onChange={setLook} />
                  </div>
                )}
                {on.ticker && (
                  <label className="block rounded-xl border border-edge bg-ink/60 p-3">
                    <Label>Moving text</Label>
                    <input value={words} onChange={(e) => setWords(e.target.value)} maxLength={120} className="mt-2 h-9 w-full rounded-lg border border-edge bg-rise px-3 text-[13px]" />
                  </label>
                )}
                {on.countdown && (
                  <div className="rounded-xl border border-edge bg-ink/60 p-3">
                    <Label>Countdown</Label>
                    <div className="mt-2 flex gap-2">{[60, 300, 600].map((s) => <Btn key={s} small onClick={() => setLeft(s)}>{s / 60} min</Btn>)}</div>
                  </div>
                )}
                {on.deck && (
                  <div className="rounded-xl border border-pick/40 bg-pick/5 p-3 sm:col-span-2">
                    <Label>Scene deck</Label>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {Object.entries(SCENES).map(([id, s]) => (
                        <button key={id} type="button" aria-pressed={scene === id} onClick={() => setScene(id)}
                          className={cn('h-14 rounded-xl border text-sm font-semibold transition', scene === id ? 'border-pick bg-pick text-on-pick' : 'border-edge bg-rise hover:border-pick/60')}>{s.name}</button>
                      ))}
                      <button type="button" aria-pressed={!mic} onClick={() => setMic(!mic)}
                        className={cn('flex h-14 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition', mic ? 'border-edge bg-rise hover:border-pick/60' : 'border-coral bg-coral/20 text-coral-2')}>
                        {mic ? <Mic size={16} /> : <MicOff size={16} />} {mic ? 'Mic on' : 'Mic off'}
                      </button>
                    </div>
                  </div>
                )}
                {on.server && (
                  <div className="rounded-xl border border-edge bg-ink/60 p-3 sm:col-span-2">
                    <Label>Where to</Label>
                    <ul className="mt-2 flex flex-wrap gap-2 text-[13px]">
                      {PLATFORMS.slice(0, 2).map((p) => <li key={p.id} className="flex h-9 items-center gap-2 rounded-lg border border-edge px-3"><i className="size-2.5 rounded-full" style={{ background: p.color }} /> {p.name}</li>)}
                      <motion.li initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} className="flex h-9 items-center gap-2 rounded-lg border border-ice/50 bg-ice/10 px-3"><Dot tone="go" /> Server on this computer <span className="font-mono text-xs text-dim">rtmp://127.0.0.1:1935/live</span></motion.li>
                    </ul>
                  </div>
                )}
              </div>
              <p className="mt-3 text-xs text-dim">In the app the looks are LUT files and the blur finds the person by itself. Here the person is cut from a green wall by the shader of the app.</p>
            </div>
          </Window>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Plugin manager</Label>
            <Btn small look="quiet" icon={Power} onClick={() => setOn(Object.fromEntries(PLUGINS.map((p) => [p.id, p.on])))}>As the app begins</Btn>
          </div>
          {PLUGINS.map(({ id, name, about, icon: Icon }, i) => (
            <Fold key={id} i={i}><Spot className={cn('rounded-xl border p-3 transition-colors', on[id] ? 'border-pick/60 bg-rise' : 'border-edge bg-deck/50')}>
              <div className="flex items-start gap-3">
                <span className={cn('mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg transition-colors', on[id] ? 'bg-pick text-on-pick' : 'bg-rise text-dim')}><Icon size={16} /></span>
                <div className="min-w-0 grow"><Switch on={on[id]} onChange={(v) => setOn((all) => ({ ...all, [id]: v }))} label={name} hint={about} /></div>
              </div>
            </Spot></Fold>
          ))}
        </div>
      </div>
    </Part>
  );
}
