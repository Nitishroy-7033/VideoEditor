// The live studio: platforms, a format for each of them, quality by advice, a chat and the state of the connection.
// The clips are real, the numbers and the chat are made up. Nothing is sent to a platform.
import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Activity, Camera, Coffee, Gamepad2, LayoutGrid, MessageSquare, Mic, MicOff, Radio, Send, Signal, Square, Users } from 'lucide-react';
import { PLATFORMS, QUALITIES } from '../data/content';
import { clip } from '../lib/clips';
import { clock, cn, useFrame, useSeen, useTick } from '../lib/util';
import { Btn, Dot, Head, Label, Meter, Part, Points, Reveal, Seg, Slider, Switch, voice, Window } from '../ui/kit';
import { Wipe } from '../ui/motion';
import { corner, FULL, Stage, type Box, type Places, type Source } from '../ui/Stage';

type Shape = 'wide' | 'tall';
type Phase = 'off' | 'joining' | 'live' | 'break';
const SHAPES = [['wide', 'Horizontal'], ['tall', 'Vertical']] as const;
const SIZE: Record<Shape, string> = { wide: '1920 × 1080', tall: '1080 × 1920' };
const SOURCES: Source[] = [{ id: 'game', name: 'Game', icon: Gamepad2, draw: clip('game') }, { id: 'cam', name: 'Camera', icon: Camera, draw: clip('host') }];
const FIRST: Record<Shape, Places> = { wide: { game: FULL, cam: corner(0.26) }, tall: { game: { x: 0, y: 0, w: 1, h: 0.46 }, cam: { x: 0, y: 0.46, w: 1, h: 0.54 } } };
const SAID = ['hello from Brazil', 'that drift', 'GG', 'what is your setup?', 'the overlay looks clean', 'W stream', 'first', 'how long have you played this?', 'clip it', 'nice lap', 'sound is perfect', 'vertical looks great on my phone'];
const NAMES = ['pixelfox', 'nova_k', 'slowhands', 'mira', 'turbo_tom', 'lunar', 'quietstorm', 'eightbit'];
const SHARE = 0.8; // this part of the upload speed is used, the rest is left free
const KEPT = 90; // samples in the chart

interface Line { id: number; from: string; color: string; text: string }

export function Live() {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLCanvasElement>(null);
  const seen = useSeen(box);
  const [shape, setShape] = useState<Shape>('wide');
  const [places, setPlaces] = useState(FIRST);
  const [chosen, setChosen] = useState<string>();
  const [panel, setPanel] = useState<'where' | 'quality'>('where');
  const [on, setOn] = useState<Record<string, boolean>>({ youtube: true, twitch: true, facebook: false, instagram: true });
  const [sends, setSends] = useState<Record<string, Shape>>({ youtube: 'wide', twitch: 'wide', facebook: 'wide', instagram: 'tall' });
  const [quality, setQuality] = useState<(typeof QUALITIES)[number]['id']>('good');
  const [upload, setUpload] = useState(20);
  const [phase, setPhase] = useState<Phase>('off');
  const [joined, setJoined] = useState(0);
  const [secs, setSecs] = useState(0);
  const [viewers, setViewers] = useState(0);
  const [muted, setMuted] = useState(false);
  const [chat, setChat] = useState<Line[]>([]);
  const [words, setWords] = useState('');
  const history = useRef<number[]>([]);
  const next = useRef(1);

  const live = phase === 'live' || phase === 'break';
  const q = QUALITIES.find((x) => x.id === quality)!;
  const used = PLATFORMS.filter((p) => on[p.id]);
  const pictures = new Set(used.map((p) => sends[p.id])).size; // platforms with the same format share one picture
  const room = (upload * SHARE) / Math.max(1, pictures);
  const each = Math.min(q.mbit, room); // what each picture really gets
  const lowered = each < q.mbit;

  useTick(phase === 'joining', 550, () => { if (joined + 1 >= used.length) { setPhase('live'); setSecs(0); setViewers(3); history.current = []; } setJoined(joined + 1); });
  useTick(live && seen, 1000, () => { setSecs((s) => s + 1); setViewers((v) => Math.round(v + (used.length * 420 - v) * 0.06 + Math.random() * 4)); });
  useTick(live && seen, 250, () => { history.current = [...history.current, each * (0.95 + Math.random() * 0.08)].slice(-KEPT); });
  useTick(phase === 'live' && seen, 1400, () => {
    const from = PLATFORMS.filter((p) => on[p.id] && (p.id === 'youtube' || p.id === 'twitch'));
    if (!from.length) return;
    const n = next.current++;
    const p = from[n % from.length];
    setChat((c) => [...c, { id: n, from: NAMES[(n * 5) % NAMES.length], color: p.color, text: SAID[(n * 7) % SAID.length] }].slice(-7));
  });
  useFrame(chart, () => {
    const el = chart.current!;
    const c = el.getContext('2d')!;
    const { width: w, height: h } = el;
    const top = 8; // Mbit/s at the top of the chart
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255, 255, 255, .07)';
    c.lineWidth = 1;
    for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(0, (h * i) / 4); c.lineTo(w, (h * i) / 4); c.stroke(); }
    c.setLineDash([6, 6]);
    c.strokeStyle = 'rgba(215, 232, 246, .7)';
    c.beginPath(); c.moveTo(0, h - (q.mbit / top) * h); c.lineTo(w, h - (q.mbit / top) * h); c.stroke();
    c.setLineDash([]);
    const data = history.current;
    if (data.length < 2) return;
    const x = (i: number) => w - (data.length - 1 - i) * (w / (KEPT - 1));
    const y = (v: number) => h - (v / top) * h;
    c.beginPath();
    data.forEach((v, i) => (i ? c.lineTo(x(i), y(v)) : c.moveTo(x(i), y(v))));
    c.strokeStyle = '#86cbf5';
    c.lineWidth = 2.5;
    c.stroke();
    c.lineTo(w, h); c.lineTo(x(0), h); c.closePath();
    const fill = c.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, 'rgba(134, 203, 245, .3)');
    fill.addColorStop(1, 'rgba(134, 203, 245, 0)');
    c.fillStyle = fill;
    c.fill();
  });

  const start = () => { setJoined(0); setChat([]); setPhase('joining'); };
  const say = () => { if (!words.trim()) return; setChat((c) => [...c, { id: next.current++, from: 'You', color: '#ffa093', text: words.trim() }].slice(-7)); setWords(''); };
  const place = (id: string, b: Box) => setPlaces((all) => ({ ...all, [shape]: { ...all[shape], [id]: b } }));

  return (
    <Part id="live">
      <Head art="live" flip eyebrow="02 / Go live" title={<>One button. <span className="mark">Every platform, each in its format.</span></>}
        lead="Send a horizontal picture to one platform and a vertical one to another, at the same time. The app chooses the quality, says why, and lowers it by itself when the internet gets slow." />

      <Wipe>
        <div ref={box}>
          <Window title="Go live: Road to the lap record" bar={live ? <span className="flex items-center gap-2 font-mono text-xs"><Dot blink /> {phase === 'break' ? 'BREAK' : 'LIVE'} {clock(secs)}</span> : <span className="font-mono text-xs text-dim">Not live</span>}>
            <div className="grid lg:grid-cols-[1fr_320px]">
              <div className="min-w-0 p-3">
                <div className="mb-3 flex flex-wrap items-center gap-3">
                  <Seg small label="Format to look at" options={SHAPES} value={shape} onChange={(s) => { setShape(s); setChosen(undefined); }} />
                  <p className="font-mono text-xs text-dim">{SIZE[shape]}</p>
                  <p className="ml-auto text-xs text-dim">Goes to: {used.filter((p) => sends[p.id] === shape).map((p) => p.name).join(', ') || 'no platform'}</p>
                </div>
                <div className={cn('mx-auto', shape === 'tall' ? 'max-w-[250px]' : 'w-full')}>
                  <Stage key={shape} sources={SOURCES} places={places[shape]} ratio={shape === 'wide' ? 16 / 9 : 9 / 16} chosen={chosen} onChoose={setChosen} onPlace={place}>
                    {live && <span className="absolute left-[3cqw] top-[3cqw] flex items-center gap-2 rounded-lg bg-black/70 px-2.5 py-1 font-mono text-xs backdrop-blur"><Dot blink /> LIVE</span>}
                    {live && <span className="absolute right-[3cqw] top-[3cqw] flex items-center gap-1.5 rounded-lg bg-black/70 px-2.5 py-1 font-mono text-xs backdrop-blur"><Users size={12} /> {viewers.toLocaleString('en')}</span>}
                    <AnimatePresence>
                      {phase === 'break' && (
                        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center bg-ink/85 text-center backdrop-blur-md">
                          <div><Coffee className="mx-auto text-pick" size={36} /><p className="mt-3 font-display text-[7cqw] font-bold leading-none">Be right back</p><p className="mt-2 text-xs text-fog">The microphone is off during a break</p></div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </Stage>
                </div>
                <p className="mt-2 text-xs text-dim">Each format has its own layout. Drag a source here, then look at the other format: it did not change there.</p>

                <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-edge bg-ink/60 p-3">
                  {live ? <Btn look="soft" icon={Square} onClick={() => setPhase('off')}>End the stream</Btn>
                    : <Btn look="live" icon={Radio} onClick={start} disabled={!used.length || phase === 'joining'}>{phase === 'joining' ? 'Connecting' : 'Go live'}</Btn>}
                  <Btn icon={Coffee} active={phase === 'break'} disabled={!live} onClick={() => setPhase(phase === 'break' ? 'live' : 'break')}>{phase === 'break' ? 'End the break' : 'Break'}</Btn>
                  <Btn icon={muted ? MicOff : Mic} active={muted} onClick={() => setMuted(!muted)}>{muted ? 'Muted' : 'Mute'}</Btn>
                  <div className="w-24"><Meter level={(t) => (muted || phase === 'break' ? 0 : voice(t))} /></div>
                  {!used.length && <p className="text-xs text-coral-2">Switch on a platform first.</p>}
                </div>

                <div className="mt-3 rounded-xl border border-edge bg-ink/60 p-3">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-fog">
                    <span className="flex items-center gap-2"><Activity size={14} className="text-ice" /> Sent for each picture: <b className="font-mono text-snow">{live ? each.toFixed(1) : '0.0'} Mbit/s</b></span>
                    <span>Pictures: <b className="font-mono text-snow">{pictures}</b></span>
                    <span>Frames: <b className="font-mono text-snow">{q.fps}</b></span>
                    <span>Frames lost: <b className="font-mono text-ice">0</b></span>
                  </div>
                  <canvas ref={chart} width={720} height={110} className="mt-2 h-24 w-full" />
                  <p className="text-xs text-dim">The broken line is the goal of the quality. {live ? 'Move the internet slider and watch the app follow.' : 'Go live to see the line.'}</p>
                </div>
              </div>

              <aside className="space-y-5 border-t border-edge p-4 lg:border-l lg:border-t-0">
                <Seg small label="What to set" options={[['where', 'Where to'], ['quality', 'Quality']]} value={panel} onChange={setPanel} className="flex! [&>button]:grow" />
                {panel === 'where' && <div>
                  <ul className="space-y-2">
                    {PLATFORMS.map((p, i) => {
                      const state = !on[p.id] ? '' : live ? 'Live' : phase === 'joining' ? (used.indexOf(p) < joined ? 'Ready' : 'Connecting') : '';
                      return (
                        <li key={p.id} className={cn('rounded-xl border p-2.5 transition', on[p.id] ? 'border-edge bg-rise/50' : 'border-edge/50 opacity-70')}>
                          <div className={cn(live && 'pointer-events-none')}>
                            <Switch on={on[p.id]} onChange={(v) => setOn({ ...on, [p.id]: v })} label={p.name} />
                          </div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <i className="size-2.5 rounded-full" style={{ background: p.color }} />
                            <div className={cn(live && 'pointer-events-none opacity-60')}>
                              <Seg small label={`Format for ${p.name}`} options={SHAPES} value={sends[p.id]} onChange={(s) => setSends({ ...sends, [p.id]: s })} />
                            </div>
                            {state && <span className={cn('ml-auto flex items-center gap-1.5 text-xs', state === 'Connecting' ? 'text-coral-2' : 'text-ice')}><Dot tone={state === 'Connecting' ? 'sun' : 'go'} blink={state !== 'Ready'} /> {state}</span>}
                          </div>
                          {i === PLATFORMS.length - 1 && live && <p className="mt-2 text-xs text-dim">While live, layouts can change. Platforms and formats cannot.</p>}
                        </li>
                      );
                    })}
                  </ul>
                </div>}

                {panel === 'quality' && <div>
                  <Seg className="mt-2" label="Quality" options={QUALITIES.map((x) => [x.id, x.name] as const)} value={quality} onChange={setQuality} />
                  <p className="mt-2 text-xs text-dim">{q.hint}</p>
                  <div className="mt-3"><Slider label="Your internet (upload)" min={1} max={50} value={upload} onChange={setUpload} show={(v) => `${v} Mbit/s`} tone={lowered ? 'var(--color-coral)' : undefined} /></div>
                  <p className={cn('flex items-start gap-2 rounded-lg border p-2.5 text-xs leading-snug', lowered ? 'border-coral/40 bg-coral/10 text-coral-2' : 'border-ice/30 bg-ice/5 text-ice')}>
                    <Signal size={14} className="mt-0.5 shrink-0" />
                    {lowered ? `Too slow for ${pictures} ${pictures === 1 ? 'picture' : 'pictures'} in ${q.name}. The app sends ${each.toFixed(1)} Mbit/s and raises it again when the internet is faster.` : `Enough for ${pictures} ${pictures === 1 ? 'picture' : 'pictures'} in ${q.name}, with room to spare.`}
                  </p>
                </div>}

                <div>
                  <Label>Chat</Label>
                  <ul className="mt-2 flex h-56 flex-col justify-end gap-1.5 overflow-hidden rounded-xl border border-edge bg-ink/60 p-2.5 text-[13px]">
                    {!chat.length && <li className="m-auto flex items-center gap-2 text-xs text-dim"><MessageSquare size={14} /> The chat of Twitch and YouTube shows here</li>}
                    <AnimatePresence initial={false}>
                      {chat.map((l) => (
                        <motion.li key={l.id} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="leading-snug"><b style={{ color: l.color }}>{l.from}</b> <span className="text-fog">{l.text}</span></motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                  <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); say(); }}>
                    <label className="sr-only" htmlFor="chat-words">Write in the chat</label>
                    <input id="chat-words" value={words} onChange={(e) => setWords(e.target.value)} maxLength={80} placeholder="Write in the chat" disabled={!live}
                      className="h-9 min-w-0 grow rounded-lg border border-edge bg-rise px-3 text-[13px] placeholder:text-dim disabled:opacity-50" />
                    <Btn small icon={Send} type="submit" disabled={!live} aria-label="Send" />
                  </form>
                </div>
              </aside>
            </div>
          </Window>
        </div>
      </Wipe>

      <Reveal className="mt-10">
        <Points className="md:grid-cols-3" list={[
          [Radio, 'YouTube, Twitch, Facebook and Instagram at the same time, or any server that takes RTMP.'],
          [LayoutGrid, 'Platforms with the same format share one picture. It is drawn and encoded once.'],
          [Signal, 'No knowledge of bitrate, codec or keyframes is needed. The app chooses and says why.'],
          [MessageSquare, 'Read and write the chat of Twitch and YouTube in a panel of the app.'],
          [Coffee, 'Break shows your break scene and switches the microphone off until you come back.'],
          [Activity, 'The stream is also a recording, so the highlights are ready to cut.'],
        ]} />
      </Reveal>
    </Part>
  );
}
