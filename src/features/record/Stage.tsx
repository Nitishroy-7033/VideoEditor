// How the video will look: every source live at its place. Drag to move, the corner to change the size. Only shown, never recorded from here.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as Press, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { TEXT } from '../../data/catalog';
import { SOURCE_ICON, type Source } from '../../editor/sources';
import { Button } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { clamp, ratioFor, ratioValue, type Track } from '../../model/project';
import { cssOf } from '../filters';
import { isPlugged } from '../../model/plugins';
import { EffectsLive } from './EffectsLive';
import { canShowPages, edgeOf, PAGE, shiftIn, watchPage } from '../live';
import { slideAt, type Extra } from './extras';
import { applyScene, type SceneOf } from './scenes';
import { cropped, LEAST_SCALE, pictures, placeOf, shapeOf, snap, type Place, type Rect } from './places';
import { passed } from './clock';
import type { Record_ } from './useRecord';

const STEP = 0.01;
const LEAST_PART = 0.05;

/** `live`: the shape that viewers get, as width by height, and `performance.now()` when the stream began. */
const MOVE_CLASSES = ['move--fade', 'move--slide', 'move--push', 'move--zoom', 'move--wipe'];

/** A text as the stream draws it: its font, color, box and outline. */
function textCss(x: Extra): CSSProperties {
  const st = { ...TEXT, ...x.style };
  const em = (TEXT.size / 1080) * 100;
  return {
    transform: `scale(${x.place.scale})`, fontSize: `${em}cqmin`, fontFamily: st.font, fontWeight: st.weight, lineHeight: st.height, color: st.color, textAlign: st.align,
    ...(st.back && { background: st.back, padding: `${em * 0.3}cqmin`, borderRadius: `${em * 0.18}cqmin` }),
    ...(st.border && { WebkitTextStroke: `${(st.borderWidth / 72) * em * 2}cqmin ${st.border}`, paintOrder: 'stroke fill' }),
  };
}

/** How a box is seen in the picture: turned, mirrored and see-through, as the stream draws it. */
const lookStyle = (p: Place): CSSProperties => ({
  ...(p.turn ? { rotate: `${p.turn}deg` } : {}),
  ...(p.flipX || p.flipY ? { scale: `${p.flipX ? -1 : 1} ${p.flipY ? -1 : 1}` } : {}),
  ...((p.opacity ?? 1) < 1 ? ({ '--see': p.opacity } as CSSProperties) : {}),
});

const NO_LOOK = { box: undefined, inner: undefined, line: undefined };
/** The edge of a box as the stream draws it. `w` and `h`: its size, as parts of the picture. */
function edgeStyle(p: Place, w: number, h: number, shape: number): { box?: CSSProperties; inner?: CSSProperties; line?: CSSProperties } {
  const e = edgeOf(p.frame);
  if (!e) return NO_LOOK;
  // Lengths are parts of the shorter side of the box, so they follow the size of the preview.
  const long = (k: number) => `calc(min(${w * 100}cqw, ${h * 100}cqh) * ${k})`;
  const borderRadius = e.corners.map(long).join(' ');
  const [dx, dy] = shiftIn(p, e.dx, e.dy);
  return {
    box: e.cast ? { filter: `drop-shadow(${long(dx)} ${long(dy)} ${long(e.spread)} color-mix(in srgb, ${e.castColor} ${e.cast * 100}%, transparent))` } : undefined,
    inner: { borderRadius, ...(e.blur && { maskImage: softMask(e, shape), maskSize: '100% 100%' }) },
    line: e.line ? { borderRadius, borderWidth: long(e.line), borderColor: e.lineColor } : undefined,
  };
}
/** The soft edge as a picture for the browser: the shape, a little smaller and blurred. */
function softMask({ corners, blur, inset }: NonNullable<ReturnType<typeof edgeOf>>, shape: number): string {
  const [w, h] = [Math.max(1, shape) * 100, Math.max(1, 1 / shape) * 100]; // the shorter side is 100
  const [a, b, c, d] = corners.map((r) => Math.max(0, r - inset) * 100);
  const [l, r, bottom] = [inset * 100, w - inset * 100, h - inset * 100];
  const path = `M${l + a} ${l}H${r - b}A${b} ${b} 0 0 1 ${r} ${l + b}V${bottom - c}A${c} ${c} 0 0 1 ${r - c} ${bottom}H${l + d}A${d} ${d} 0 0 1 ${l} ${bottom - d}V${l + a}A${a} ${a} 0 0 1 ${l + a} ${l}Z`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w * 5}' height='${h * 5}' viewBox='0 0 ${w} ${h}' preserveAspectRatio='none'><filter id='f' x='-20%' y='-20%' width='140%' height='140%'><feGaussianBlur stdDeviation='${blur * 100}'/></filter><path d='${path}' filter='url(#f)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
/** What is in a box, with its corners, soft edge, border and shadow. `shape` is missing for text, which has none of them. */
function Framed({ place, shape, r, children }: { place: Place; shape?: number; r: number; children: ReactNode }) {
  const look = shape ? edgeStyle(place, Math.min(1, shape / r) * place.scale, Math.min(1, r / shape) * place.scale, shape) : NO_LOOK;
  return (
    <>
      <div className="recbox__edge" style={look.box}><div className="recbox__in" style={look.inner}>{children}</div></div>
      {/* Outside of what casts the shadow: only the picture has one, not the border. */}
      {look.line && <i className="recbox__line" aria-hidden style={look.line} />}
    </>
  );
}

export function Stage({ ed, rec, live }: { ed: Editor; rec: Record_; live?: { ratio: number; since: number } }) {
  const { project, studio } = ed;
  const { sources } = studio;
  const frame = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Record<string, [number, number]>>({});
  // A change of scene comes in with its movement, as on the stream.
  const { moved, move } = rec.scenes;
  const firstMove = useRef(moved);
  useEffect(() => {
    const el = frame.current;
    if (!el || moved === firstMove.current) return;
    el.classList.remove(...MOVE_CLASSES);
    if (move.kind === 'cut') return;
    el.style.setProperty('--move-ms', `${move.ms}ms`);
    void el.offsetWidth; // begins the movement again
    el.classList.add(`move--${isPlugged(move.kind) ? 'fade' : move.kind}`); // the stream and the recording have the movement of the plugin
  }, [moved]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = pictures(project).filter((t) => !t.source!.off);
  const lowest = all.at(-1);
  const sizeOf = (t: Track) => sizes[t.source!.device] ?? [16, 9];
  const filled = project.items.some((i) => i.type === 'video' || i.type === 'image');
  const r = live ? live.ratio : ratioValue(filled || !lowest ? project.ratio : ratioFor(...shapeOf(lowest.source, ...sizeOf(lowest))));
  const cut = rec.cutting ? all.find((t) => t.id === rec.cutting) : undefined;
  if (cut) return <PartOf rec={rec} track={cut} stream={sources.find((s) => s.id === cut.source!.device)?.stream} />;
  const fileOf = (id?: string) => ed.library.find((f) => f.id === id);
  const extras = rec.extras.filter((x) => !x.off && fileOf(x.media?.[0])?.kind !== 'audio');
  const ratioOf = (x: Extra) => { if (x.kind === 'web') return PAGE.shape; const m = fileOf(x.media?.[0]); return m ? m.width / m.height : undefined; };
  /** Where everything is, so what is moved can stick to it. */
  const rect = (id: string, place: Place, shape: number): Rect & { id: string } => ({ id, x: place.x, y: place.y, w: Math.min(1, shape / r) * place.scale, h: Math.min(1, r / shape) * place.scale });
  const rects = [...all.map((t) => { const [w, h] = shapeOf(t.source, ...sizeOf(t)); return rect(t.id, placeOf(project, t), w / h); }), ...extras.flatMap((x) => { const shape = ratioOf(x); return shape ? [rect(x.id, x.place, shape)] : []; })];
  const near = (id: string) => (rec.settings.snap ? rects.filter((o) => o.id !== id) : null);
  if (!all.length && !extras.length) return <Start ed={ed} rec={rec} live={!!live} />;
  return (
    <div className="recview__room" onPointerDown={() => rec.setChosen(null)}>
      <div ref={frame} className="recview__frame" style={{ width: `min(100cqw, ${r * 100}cqh)`, aspectRatio: `${r}`, background: project.background.color }}>
        {/* The list begins with the top layer, and what comes later here lies above. */}
        {[...all].reverse().map((t) => {
          const [w, h] = shapeOf(t.source, ...sizeOf(t));
          const source = sources.find((s) => s.id === t.source!.device);
          const tone = cssOf(t.source!.filters?.picture);
          const effects = t.source!.filters?.effects;
          return (
            <Box key={t.id} name={t.source!.name} frame={frame} near={near(t.id)} shape={w / h} r={r} place={placeOf(project, t)} active={!!rec.chosen && 'track' in rec.chosen && rec.chosen.track === t.id}
              locked={rec.busy} onChoose={() => rec.setChosen({ track: t.id })} onPlace={(place) => rec.editSource(t.id, { place })}>
              <Live source={source} style={{ ...inside(t), ...(tone && { filter: tone.css }), ...(effects && { visibility: 'hidden' }) }} onSize={(size) => setSizes((old) => (old[t.source!.device]?.join() === size.join() ? old : { ...old, [t.source!.device]: size }))} />
              {effects ? <EffectsLive stream={source?.stream} effects={effects} crop={t.source!.crop} tone={tone} /> : tone?.tint && <i className="recbox__tint" aria-hidden style={{ background: `rgb(${tone.tint.join(',')})` }} />}
            </Box>
          );
        })}
        {extras.map((x) => {
          return (
            <Box key={x.id} name={x.name} frame={frame} near={near(x.id)} shape={ratioOf(x)} r={r} place={x.place} active={!!rec.chosen && 'extra' in rec.chosen && rec.chosen.extra === x.id}
              locked={rec.busy} onChoose={() => rec.setChosen({ extra: x.id })} onPlace={(place) => rec.editExtra(x.id, { place })}>
              {x.kind === 'web' ? <WebLive url={x.url} /> : x.media ? <FileLive ed={ed} rec={rec} extra={x} since={live?.since} /> : <span className="recview__text" style={textCss(x)}>{x.text}</span>}
            </Box>
          );
        })}
      </div>
      {rec.counting > 0 && <span className="recview__count" role="status">{rec.counting}</span>}
    </div>
  );
}

/** Studio mode: the scene that comes next, as it will look. Only to see, not to change: change it after the switch. */
export function NextStage({ ed, rec, scene, ratio: r, onSwitch }: { ed: Editor; rec: Record_; scene: SceneOf | null; ratio: number; onSwitch(): void }) {
  const p = scene ? applyScene(ed.project, scene) : null;
  const all = p ? pictures(p).filter((t) => !t.source!.off) : [];
  const extras = (scene?.extras ?? []).filter((x) => !x.off && x.kind !== 'media');
  const fileOf = (id?: string) => ed.library.find((f) => f.id === id);
  return (
    <div className="studio__side">
      <span className="caption">{scene ? `Next: ${scene.name}` : 'Next'}</span>
      <div className="recview__room">
        {scene ? (
          <div className="recview__frame" style={{ width: `min(100cqw, ${r * 100}cqh)`, aspectRatio: `${r}`, background: ed.project.background.color }}>
            {[...all].reverse().map((t) => {
              const place = placeOf(p!, t);
              const [w, h] = shapeOf(t.source, 16, 9);
              const k = w / h;
              return (
                <div key={t.id} className="recbox is-locked" style={{ left: `${place.x * 100}%`, top: `${place.y * 100}%`, width: `${Math.min(1, k / r) * place.scale * 100}%`, height: `${Math.min(1, r / k) * place.scale * 100}%`, ...lookStyle(place) }}>
                  <Framed place={place} shape={k} r={r}><Live source={ed.studio.sources.find((s) => s.id === t.source!.device)} style={inside(t)} /></Framed>
                </div>
              );
            })}
            {extras.map((x) => {
              const file = fileOf(x.media?.[0]);
              const k = x.kind === 'web' ? PAGE.shape : file ? file.width / file.height : undefined;
              return (
                <div key={x.id} className={`recbox is-locked ${k ? '' : 'recbox--text'}`} style={{ left: `${x.place.x * 100}%`, top: `${x.place.y * 100}%`, ...lookStyle(x.place), ...(k ? { width: `${Math.min(1, k / r) * x.place.scale * 100}%`, height: `${Math.min(1, r / k) * x.place.scale * 100}%` } : {}) }}>
                  <Framed place={x.place} shape={k} r={r}>{x.kind === 'web' ? <WebLive url={x.url} /> : file ? <img className="recview__still" src={file.url} alt="" draggable={false} /> : <span className="recview__text" style={textCss(x)}>{x.text}</span>}</Framed>
                </div>
              );
            })}
          </div>
        ) : <p className="hint studio__none">Click a scene to get it ready here. The live picture does not change until you switch.</p>}
      </div>
      <Button variant="primary" icon="transitions" disabled={!scene || rec.counting > 0} onClick={onSwitch}>Switch</Button>
    </div>
  );
}

/** Shows only the chosen part, and that as large as its box. */
function inside(t: Track): CSSProperties {
  const c = cropped(t.source);
  const [w, h] = [1 - c.l - c.r, 1 - c.t - c.b];
  return { width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-c.l / w) * 100}%`, top: `${(-c.t / h) * 100}%` };
}

function Live({ source, style, onSize }: { source?: Source; style?: CSSProperties; onSize?(size: [number, number]): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = source?.stream;
  // An older CreatorCam sends nothing until it is locked, and a black picture would not say why.
  const dark = !!source?.phone?.onlyLocked && !source.phone.onAir;
  useEffect(() => { const el = video.current; if (!el || !stream) return; el.srcObject = stream; void el.play().catch(() => {}); return () => { el.srcObject = null; }; }, [stream, dark]);
  if (!stream) return <span className="recview__wait"><Icon name={SOURCE_ICON[source?.kind ?? 'camera']} size={24} />{source?.state === 'failed' ? 'Cannot be used' : 'Connecting'}</span>;
  if (dark) return <span className="recview__wait"><Icon name="phone" size={24} />Update CreatorCam on the phone to see it here</span>;
  // Without sound: it would be heard twice, or come back into the microphones.
  return <video ref={video} muted playsInline style={style} onResize={(e) => { const { videoWidth: w, videoHeight: h } = e.currentTarget; if (w && h) onSize?.([w, h]); }} />;
}

/** A page of the web as it is drawn for the stream, with its clear background. Only in the desktop app. */
function WebLive({ url }: { url?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [none, setNone] = useState(!canShowPages());
  useEffect(() => {
    if (!url || !canShowPages()) return setNone(true);
    setNone(false);
    return watchPage(url, (frame) => {
      const el = canvas.current;
      if (el) {
        if (el.width !== frame.displayWidth) el.width = frame.displayWidth;
        if (el.height !== frame.displayHeight) el.height = frame.displayHeight;
        const g = el.getContext('2d');
        g?.clearRect(0, 0, el.width, el.height);
        g?.drawImage(frame, 0, 0);
      }
      frame.close();
    });
  }, [url]);
  return none ? <span className="recview__wait"><Icon name="web" size={24} />Only in the desktop app</span> : <canvas ref={canvas} className="recview__page" width={PAGE.width} height={PAGE.height} />;
}

/** A picture, the slide of this moment, or a film that runs with the recording. */
function FileLive({ ed, rec, extra, since = 0 }: { ed: Editor; rec: Record_; extra: Extra; since?: number }) {
  const run = ed.studio.running;
  const video = useRef<HTMLVideoElement>(null);
  const [opened] = useState(() => performance.now());
  const [, tick] = useState(0);
  const now = performance.now();
  const second = since ? (now - since) / 1000 : run ? passed(run.clock, now) : (now - opened) / 1000;
  const film = extra.kind === 'media';
  useEffect(() => { if (extra.kind !== 'slides') return; const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t); }, [extra.kind]);
  const begun = since || run?.clock.begun;
  useEffect(() => { const el = video.current; if (el && begun) el.currentTime = 0; }, [begun]);
  useEffect(() => { const el = video.current; if (!el) return; if (since || (run && !rec.paused)) void el.play().catch(() => {}); else el.pause(); }, [run, rec.paused, since]);
  const file = ed.library.find((f) => f.id === (extra.kind === 'slides' ? slideAt(extra, second) : extra.media![0]));
  if (!file) return null;
  return film ? <video ref={video} src={file.url} muted playsInline loop={!!extra.loop} /> : <img className="recview__still" src={file.url} alt="" draggable={false} />;
}

function Box({ name, near, frame, shape, r, place, active, locked, onChoose, onPlace, children }: {
  name: string; /** What it sticks to. Null: it moves freely. */ near: Rect[] | null; frame: React.RefObject<HTMLDivElement | null>; /** Width by height. Without it: as large as its content. */ shape?: number; r: number; place: Place; active: boolean; locked: boolean; onChoose(): void; onPlace(p: Place): void; children: ReactNode;
}) {
  const from = useRef<{ x: number; y: number; place: Place; size: number } | null>(null);
  const start = (e: Press<HTMLElement>, sizing: boolean) => {
    if (e.button) return;
    e.stopPropagation();
    onChoose();
    if (locked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const b = frame.current!.getBoundingClientRect();
    from.current = { x: e.clientX, y: e.clientY, place, size: sizing ? Math.hypot(e.clientX - b.left - place.x * b.width, e.clientY - b.top - place.y * b.height) : 0 };
  };
  const move = (e: Press<HTMLElement>) => {
    const f = from.current;
    if (!f) return;
    e.stopPropagation();
    const b = frame.current!.getBoundingClientRect();
    if (f.size) {
      const now = Math.hypot(e.clientX - b.left - f.place.x * b.width, e.clientY - b.top - f.place.y * b.height);
      return onPlace({ ...f.place, scale: clamp((f.place.scale * now) / f.size, LEAST_SCALE, 2) });
    }
    if (Math.hypot(e.clientX - f.x, e.clientY - f.y) < 3 && place === f.place) return; // a click is no move
    const to = { ...f.place, x: clamp(f.place.x + (e.clientX - f.x) / b.width, 0, 1), y: clamp(f.place.y + (e.clientY - f.y) / b.height, 0, 1) };
    const [w, h] = shape ? [Math.min(1, shape / r) * to.scale, Math.min(1, r / shape) * to.scale] : [0, 0];
    onPlace(near && !e.altKey ? snap(to, w, h, near) : to);
  };
  const end = () => { from.current = null; };
  const size = shape ? { width: `${Math.min(1, shape / r) * place.scale * 100}%`, height: `${Math.min(1, r / shape) * place.scale * 100}%` } : {};
  return (
    <div className={`recbox ${active ? 'is-active' : ''} ${locked ? 'is-locked' : ''} ${shape ? '' : 'recbox--text'}`} style={{ left: `${place.x * 100}%`, top: `${place.y * 100}%`, ...size, ...lookStyle(place) }} tabIndex={0} role="group" aria-label={`${name} in the picture`}
      onFocus={(e) => { if (e.target === e.currentTarget && e.currentTarget.matches(':focus-visible')) onChoose(); }}
      onKeyDown={(e) => {
        const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
        if (!by || locked) return;
        e.preventDefault();
        e.stopPropagation();
        onPlace({ ...place, x: clamp(place.x + by[0], 0, 1), y: clamp(place.y + by[1], 0, 1) });
      }}
      onPointerDown={(e) => start(e, false)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <Framed place={place} shape={shape} r={r}>{children}</Framed>
      {active && !locked && <i className="recbox__grip" aria-hidden onPointerDown={(e) => start(e, true)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />}
    </div>
  );
}

/** Draws a box over the whole screen: only what is in it will be seen. The rest is recorded too, so the part can be changed later. */
function PartOf({ rec, track, stream }: { rec: Record_; track: Track; stream?: MediaStream }) {
  const [size, setSize] = useState<[number, number]>([16, 9]);
  const from = useRef<[number, number] | null>(null);
  const c = cropped(track.source);
  const at = (e: Press<HTMLElement>): [number, number] => { const b = e.currentTarget.getBoundingClientRect(); return [clamp((e.clientX - b.left) / b.width, 0, 1), clamp((e.clientY - b.top) / b.height, 0, 1)]; };
  const r = size[0] / size[1];
  const source = { id: '', name: '', kind: 'screen', picture: true, sound: false, state: 'on', stream } as Source;
  return (
    <div className="recview__room">
      <div className="recview__frame recview__part" style={{ width: `min(100cqw, ${r * 100}cqh)`, aspectRatio: `${r}` }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); }}
        onPointerMove={(e) => {
          if (!from.current) return;
          const [[ax, ay], [bx, by]] = [from.current, at(e)];
          const [l, t, right, bottom] = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
          if (right - l >= LEAST_PART && bottom - t >= LEAST_PART) rec.editSource(track.id, { crop: { l, t, r: 1 - right, b: 1 - bottom } });
        }}
        onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}>
        <Live source={source} onSize={setSize} />
        <span className="recview__hole" style={{ left: `${c.l * 100}%`, top: `${c.t * 100}%`, right: `${c.r * 100}%`, bottom: `${c.b * 100}%` }} />
      </div>
      <div className="recview__say"><span>Draw a box around the part you want to see</span><Button variant="primary" onClick={() => rec.setCutting(null)}>Done</Button></div>
    </div>
  );
}

/** Before there is a picture: the usual ways to begin. */
function Start({ ed, rec, live }: { ed: Editor; rec: Record_; live: boolean }) {
  const { sources, lookAgain } = ed.studio;
  useEffect(() => { void lookAgain(); }, [lookAgain]);
  const screen = sources.find((s) => s.kind === 'screen');
  const camera = sources.find((s) => s.kind === 'camera');
  const mic = sources.find((s) => s.kind === 'mic');
  const used = (s: Source) => rec.tracks.some((t) => t.source!.device === s.id);
  const begin = (...list: (Source | undefined)[]) => { for (const s of list) if (s && !used(s)) rec.add(s); };
  const ways: [string, string, string, boolean, () => void][] = [
    ['screen', 'Screen', 'With your microphone', !!screen, () => begin(screen, mic)],
    ['float', 'Screen and camera', 'You in the corner', !!screen && !!camera, () => begin(screen, camera, mic)],
    ['webcam', 'Camera', 'With your microphone', !!camera, () => begin(camera, mic)],
    ...(rec.last.length ? [['history', 'Same as last time', `${rec.last.length} source${rec.last.length > 1 ? 's' : ''}`, !rec.tracks.length, rec.addLast] as [string, string, string, boolean, () => void]] : []),
  ];
  return (
    <div className="recview__room">
      <div className="recview__start">
        <h2>{live ? 'What do you want to show?' : 'What do you want to record?'}</h2>
        <div className="cards recview__ways">
          {ways.map(([icon, name, note, can, go]) => <button key={name} type="button" className="card-btn" disabled={!can} onClick={go}><Icon name={icon} size={20} />{name}<small>{note}</small></button>)}
        </div>
      </div>
    </div>
  );
}
