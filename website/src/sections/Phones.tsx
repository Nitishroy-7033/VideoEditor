// Phones as live cameras: link them, cut between them with keys, or let the app cut to the person who speaks.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileText, Lock, QrCode, Smartphone, Users, Video, Waves } from 'lucide-react';
import { clip, type ClipName, type Frame } from '../lib/clips';
import { chance, clock, cn, useSeen, useTick } from '../lib/util';
import { Btn, Dot, Film, Head, Label, Meter, Part, Points, Reveal, Scene, Switch, voice, Window } from '../ui/kit';
import { Side } from '../ui/motion';

/** `tall` is the part of the picture that an upright phone shows. */
const CAMS: readonly { name: string; clip: ClipName; tall: Frame }[] = [
  { name: 'Host', clip: 'host', tall: { x: 0.5 } }, { name: 'Guest 1', clip: 'talk', tall: { x: 0.5 } }, { name: 'Guest 2', clip: 'guest', tall: { x: 0.28, y: 0.55, zoom: 1.35 } },
];
const DRAWS = CAMS.map((c) => ({ wide: clip(c.clip), tall: clip(c.clip, c.tall) }));
const TURN = 3.4; // seconds one person speaks
const SHORTEST = 1.6; // a shot lasts at least this long
const WINDOW = 30; // seconds on the lanes before they get tighter

/** Who speaks at a time. It is the same for the pictures, the meters and the cut. */
const speakerAt = (t: number, count: number) => Math.floor(chance(Math.floor(t / TURN)) * count) % count;

/** A code that looks like a QR code. It is made up and links nothing. */
function Code() {
  const cells = useMemo(() => {
    const n = 21;
    const eye = (x: number, y: number) => [[0, 0], [n - 7, 0], [0, n - 7]].some(([ex, ey]) => x >= ex && x < ex + 7 && y >= ey && y < ey + 7);
    const inEye = (x: number, y: number) => [[0, 0], [n - 7, 0], [0, n - 7]].some(([ex, ey]) => {
      const dx = x - ex, dy = y - ey;
      return dx >= 0 && dx < 7 && dy >= 0 && dy < 7 && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx > 1 && dx < 5 && dy > 1 && dy < 5));
    });
    const out: [number, number][] = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (eye(x, y) ? inEye(x, y) : chance(x * 31 + y * 17) > 0.52) out.push([x, y]);
    return out;
  }, []);
  return (
    <svg viewBox="-2 -2 25 25" className="w-full rounded-xl bg-white" role="img" aria-label="A made-up code to scan">
      {cells.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill="#0b2d45" />)}
    </svg>
  );
}

export function Phones() {
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  const [count, setCount] = useState(2);
  const [linking, setLinking] = useState(false);
  const [program, setProgram] = useState(0);
  const [auto, setAuto] = useState(true);
  const [secs, setSecs] = useState(0);
  const [cuts, setCuts] = useState<{ at: number; cam: number }[]>([{ at: 0, cam: 0 }]);
  const live = useRef({ count, program, last: 0, secs: 0 });
  live.current.count = count;
  live.current.program = program;
  live.current.secs = secs;

  const cut = (to: number, at = live.current.secs) => {
    if (to === live.current.program || to >= live.current.count) return;
    live.current.last = at;
    setProgram(to);
    setCuts((c) => [...c, { at, cam: to }]);
  };
  useTick(seen, 200, () => {
    const at = secs + 0.2;
    setSecs(at);
    if (!auto) return;
    const speaks = speakerAt(performance.now() / 1000, count);
    if (speaks !== program && at - live.current.last >= SHORTEST) cut(speaks, at);
  });
  useTick(linking, 1300, () => { setLinking(false); setCount((n) => Math.min(CAMS.length, n + 1)); });
  // Keys 1 to 3 choose the camera while this part is in the window.
  useEffect(() => {
    if (!seen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof Element && e.target.closest('input, textarea'))) return;
      const n = Number(e.key);
      if (n >= 1 && n <= live.current.count) { setAuto(false); cut(n - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [seen]);

  const span = Math.max(WINDOW, secs);

  return (
    <Part id="phones">
      <Head art="phones" eyebrow="03 / Phones as cameras" title={<>Every phone is a camera. <span className="mark">The app makes the cut.</span></>}
        lead="Link phones over Wi-Fi with the CreatorCam app and record them together. Cut with the number keys, or let OneClick hear who speaks and show that person." />

      <div ref={box} className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <Side from="left" className="panel space-y-4 p-5">
          <Label>Link a phone</Label>
          <div className="relative mx-auto w-44">
            <Code />
            <AnimatePresence>
              {linking && <motion.i initial={{ top: '4%' }} animate={{ top: '92%' }} exit={{ opacity: 0 }} transition={{ duration: 1.1, ease: 'easeInOut' }} className="absolute inset-x-2 h-1 rounded-full bg-coral shadow-[0_0_14px_3px] shadow-coral" />}
            </AnimatePresence>
          </div>
          <Btn look="main" icon={QrCode} className="w-full" disabled={linking || count >= CAMS.length} onClick={() => setLinking(true)}>
            {count >= CAMS.length ? 'All phones of this demo are linked' : linking ? 'The phone scans the code' : 'Link another phone'}
          </Btn>
          <p className="text-xs leading-relaxed text-dim">This code is made up. In the app the code holds the key of the line, so nobody else can read or change what the phone sends.</p>
          <Points list={[[Lock, 'Encrypted over your own Wi-Fi. Nothing goes through the internet.'], [Smartphone, 'Up to 6 phones at the same time.'], [Download, 'After Stop each phone sends its own sharp recording.']]} />
        </Side>

        <Side from="right">
          <Window title="Live cameras" bar={<span className="flex items-center gap-2 font-mono text-xs"><Dot blink /> REC {clock(secs)}</span>}>
            <div className="grid gap-3 p-3 md:grid-cols-[1fr_auto]">
              <div className="relative aspect-video overflow-hidden rounded-xl bg-black md:aspect-auto">
                <Scene draw={DRAWS[program].wide} className="absolute inset-0 size-full object-cover" />
                <motion.i key={cuts.length} initial={{ opacity: 0.5 }} animate={{ opacity: 0 }} transition={{ duration: 0.35 }} className="pointer-events-none absolute inset-0 bg-white" />
                <span className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-black/70 px-2.5 py-1 text-xs backdrop-blur"><Video size={12} /> Camera {program + 1}: {CAMS[program].name}</span>
              </div>
              <div className="flex gap-3 md:flex-col">
                {CAMS.map((p, i) => {
                  const linked = i < count;
                  return (
                    <button key={p.name} type="button" disabled={!linked} onClick={() => { setAuto(false); cut(i); }} aria-pressed={program === i} aria-label={`Cut to camera ${i + 1}, ${p.name}`}
                      className={cn('relative w-full max-w-28 overflow-hidden rounded-2xl border-2 bg-black transition md:w-24', program === i ? 'border-coral' : 'border-edge', linked ? 'hover:border-pick' : 'opacity-50')}>
                      {linked ? <Scene draw={DRAWS[i].tall} w={360} h={640} className="aspect-[9/14] w-full object-cover" /> : <span className="grid aspect-[9/14] w-full place-items-center text-dim"><Smartphone size={22} /></span>}
                      <span className="absolute left-1.5 top-1.5 kbd">{i + 1}</span>
                      {linked && <span className="absolute inset-x-1.5 bottom-1.5"><Meter level={(t) => (speakerAt(t, count) === i ? voice(t * 1.7, i) + 0.25 : 0.05)} /></span>}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 border-t border-edge p-4 md:grid-cols-[260px_1fr]">
              <div className="space-y-3">
                <Switch on={auto} onChange={setAuto} label="Cut by who speaks" hint="The app compares the microphones and shows the person who speaks." />
                <p className="text-xs leading-relaxed text-dim">Or press <span className="kbd">1</span> <span className="kbd">2</span> <span className="kbd">3</span> on your keyboard, or a phone here. That switches the automatic cut off.</p>
              </div>
              <div className="min-w-0">
                <Label>The timeline grows while you record</Label>
                <div className="mt-2 space-y-1.5">
                  <div className="relative h-9 overflow-hidden rounded-md bg-rise/70">
                    {cuts.map((c, i) => {
                      const end = cuts[i + 1]?.at ?? secs;
                      return <Film key={i} clip={CAMS[c.cam].clip} className="absolute! inset-y-0 rounded-none! border-r-2 border-ink" style={{ left: `${(c.at / span) * 100}%`, width: `${((end - c.at) / span) * 100}%` }} />;
                    })}
                    <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1.5 text-[11px] font-medium leading-4 text-white">Camera cut</span>
                  </div>
                  {CAMS.slice(0, count).map((p, i) => (
                    <div key={p.name} className="relative h-7 overflow-hidden rounded-md bg-rise/70">
                      <Film clip={p.clip} className="absolute! inset-y-0 left-0 opacity-60" style={{ width: `${(secs / span) * 100}%` }} />
                      <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1.5 text-[11px] font-medium leading-4 text-white">Camera {i + 1}: {p.name}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-dim">The cut lies on its own layer. Every cut can be moved or changed later, and each camera keeps its whole recording.</p>
              </div>
            </div>
          </Window>
        </Side>
      </div>

      <Reveal className="mt-10">
        <Points className="md:grid-cols-3" list={[
          [Waves, 'All recordings are put in step by their sound when you press Stop.'],
          [Users, 'A short word of another person is no cut, and in a pause the camera stays.'],
          [FileText, 'Script to rough cut: the app puts the last good take of each line in the order of the script.'],
        ]} />
      </Reveal>
    </Part>
  );
}
