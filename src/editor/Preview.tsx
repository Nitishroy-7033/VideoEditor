// The scene. Its shape follows the ratio of the project. Pictures and texts can be moved, sized and turned right here.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { boxOf, inPicture, itemsAt } from '../engine/draw';
import { setSide, type Crop, type Side } from '../model/crop';
import { pictureOf } from './framePanels';
import { clamp, editItem, isLocked, isVisual, keyTimes, lengthOf, posed, ratioValue, sceneSize, valueAt, type Item } from '../model/project';
import { LookOver } from './colorPanels';
import { useTime, type Editor } from './useEditor';

const MORPH = 450; // ms that a change of the ratio takes

type Mode = 'move' | 'scale' | 'turn';
interface Drag { mode: Mode; item: Item; px: number; py: number; moved: boolean }

export function Preview({ ed, onOpen, onEditText }: { ed: Editor; onOpen(): void; onEditText(): void }) {
  const room = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const { previewShort: short, guides: lines, previewSnap, motion } = ed.settings;
  const [size, setSize] = useState(() => { const [W, H] = sceneSize(ed.project.ratio, short); return { w: 0, h: 0, W, H }; });
  const drag = useRef<Drag | null>(null);
  const [guides, setGuides] = useState({ x: false, y: false });
  const { project, engine } = ed;

  const shape = useRef({ w: 0, h: 0, project: '' }); // what is on the screen now
  useLayoutEffect(() => {
    const el = room.current!;
    const view = el.ownerDocument.defaultView!;
    let frame = 0;
    const target = () => {
      const r = ratioValue(project.ratio);
      const w = Math.min(el.clientWidth, el.clientHeight * r);
      return { w, h: w / r };
    };
    const put = (w: number, h: number, scene: [number, number]) => {
      shape.current = { w, h, project: project.id };
      engine.setShape(scene);
      setSize({ w, h, W: scene[0], H: scene[1] });
    };
    const jump = () => {
      const { w, h } = target();
      put(Math.floor(w), Math.floor(h), sceneSize(project.ratio, short));
    };
    const from = shape.current;
    const to = target();
    const same = from.w > 0 && Math.abs(from.w / from.h - to.w / to.h) < 0.01;
    // Only a new ratio of the same project moves. Another project, or the first picture, is there at once.
    if (!from.w || same || from.project !== project.id || !motion || view.matchMedia('(prefers-reduced-motion: reduce)').matches) jump();
    else {
      const start = view.performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, now - start) / MORPH);
        if (t === 1) { frame = 0; return jump(); }
        const e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2; // slow, fast, slow
        const end = target();
        const w = from.w + (end.w - from.w) * e;
        const h = from.h + (end.h - from.h) * e;
        // The frame and the drawing have to change in the same screen update.
        flushSync(() => put(w, h, sceneSize(w / h, short)));
        frame = view.requestAnimationFrame(step);
      };
      frame = view.requestAnimationFrame(step);
    }
    const watch = new ResizeObserver(() => { if (!frame) jump(); });
    watch.observe(el);
    return () => { view.cancelAnimationFrame(frame); watch.disconnect(); };
  }, [project.ratio, project.id, engine, short, motion]);
  useEffect(() => () => engine.setShape(null), [engine]);

  const { W, H } = size;
  const k = size.w / W; // screen pixels for one scene pixel
  const mediaOf = (id?: string) => ed.media.find((m) => m.id === id);

  /** The place of the pointer in the scene, in scene pixels. */
  const spot = (e: { clientX: number; clientY: number }) => {
    const r = scene.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };

  function hit(x: number, y: number): Item | null {
    for (const { item: plain, time } of itemsAt(project, engine.time).reverse()) {
      if (!isVisual(plain) || time !== engine.time) continue;
      const item = posed(plain, time); // as it is drawn now
      const b = boxOf(item, mediaOf(item.media), W, H);
      if (!b) continue;
      const a = (-b.turn * Math.PI) / 180;
      const dx = (x - b.x) * Math.cos(a) - (y - b.y) * Math.sin(a);
      const dy = (x - b.x) * Math.sin(a) + (y - b.y) * Math.cos(a);
      if (Math.abs(dx) <= b.w / 2 && Math.abs(dy) <= b.h / 2) return item;
    }
    return null;
  }

  const begin = (mode: Mode, item: Item) => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (isLocked(project, item)) return;
    const { x, y } = spot(e);
    drag.current = { mode, item, px: x, py: y, moved: false };
    scene.current!.setPointerCapture(e.pointerId);
  };

  function down(e: React.PointerEvent) {
    if (e.button) return;
    const { x, y } = spot(e);
    if (ed.picking) return ed.pickColor(clamp(x / W, 0, 1), clamp(y / H, 0, 1));
    const found = hit(x, y);
    if (found && (e.ctrlKey || e.shiftKey)) return ed.toggleSelected(found.id);
    ed.setSelected(found?.id ?? null);
    if (found) begin('move', found)(e);
  }

  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const { x, y } = spot(e);
    if (!d.moved && Math.hypot(x - d.px, y - d.py) * k < 3) return;
    d.moved = true;
    // The anchor point stays where it is.
    let cx = d.item.x * W;
    let cy = d.item.y * H;
    const box = boxOf(d.item, mediaOf(d.item.media), W, H)!;
    let patch: Partial<Item>;
    if (d.mode === 'move') {
      let nx = d.item.x + (x - d.px) / W;
      let ny = d.item.y + (y - d.py) / H;
      // The middle of the picture snaps, also when the anchor point is somewhere else.
      const [mx, my] = [0.5 - box.x / W + d.item.x, 0.5 - box.y / H + d.item.y];
      const near = { x: previewSnap && Math.abs(nx - mx) * size.w < 7, y: previewSnap && Math.abs(ny - my) * size.h < 7 };
      if (near.x) nx = mx;
      if (near.y) ny = my;
      setGuides(near);
      patch = { x: clamp(nx, -0.5, 1.5), y: clamp(ny, -0.5, 1.5) };
    } else if (d.mode === 'scale') {
      // A corner that is the anchor point itself has no distance to it. There the opposite corner tells the size.
      if (Math.hypot(d.px - cx, d.py - cy) < Math.hypot(box.w, box.h) * 0.15) { cx = 2 * box.x - d.px; cy = 2 * box.y - d.py; }
      patch = { scale: clamp((d.item.scale * Math.hypot(x - cx, y - cy)) / Math.max(1, Math.hypot(d.px - cx, d.py - cy)), 0.05, 8) };
    } else {
      const from = Math.atan2(d.py - cy, d.px - cx);
      const to = Math.atan2(y - cy, x - cx);
      let turn = d.item.turn + ((to - from) * 180) / Math.PI;
      turn = ((((turn + 180) % 360) + 360) % 360) - 180;
      for (const stop of [-180, -90, 0, 90, 180]) if (Math.abs(turn - stop) < 4) turn = stop;
      patch = { turn: Math.round(turn) };
    }
    ed.change((p) => editItem(p, d.item.id, patch, engine.time), `${d.item.id}:${d.mode}`);
  }

  const up = () => {
    drag.current = null;
    setGuides({ x: false, y: false });
  };

  return (
    <div className="room" ref={room}>
      <div
        ref={scene} className={`scene ${ed.picking ? 'is-picking' : ''}`} style={{ width: size.w, height: size.h }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onDoubleClick={(e) => { const { x, y } = spot(e); if (hit(x, y)?.type === 'text') onEditText(); }}
      >
        <canvas ref={(el) => { if (el) engine.setCanvas(el); }} aria-label="Preview" />
        {lines !== 'none' && <span className={`scene__lines scene__lines--${lines}`} aria-hidden><i /><i /></span>}
        {guides.x && <span className="scene__guide scene__guide--x" />}
        {guides.y && <span className="scene__guide scene__guide--y" />}
        {ed.item && !ed.drawing && <Way ed={ed} item={ed.item} />}
        {ed.item && !ed.drawing && <Handles ed={ed} item={ed.item} k={k} W={W} H={H} begin={begin} />}
        {ed.drawing?.kind === 'crop' ? ed.item && <CropBox ed={ed} item={ed.item} k={k} W={W} H={H} />
          : ed.drawing && <Pen key={ed.drawing.kind} ed={ed} kind={ed.drawing.kind} />}
        <LookOver ed={ed} />
        {!project.items.length && (
          <button type="button" className="scene__empty" onPointerDown={(e) => e.stopPropagation()} onClick={onOpen}>
            <b>Import a video to start</b>
            <span>or drop files anywhere in this window</span>
          </button>
        )}
      </div>
    </div>
  );
}

type Point = [x: number, y: number];
const lineOf = (points: Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x * 100} ${y * 100}`).join(' ');

/** Lies over the picture while something is drawn: a box, a way, or a shape as one line or corner by corner. */
function Pen({ ed, kind }: { ed: Editor; kind: 'mask' | 'path' | 'follow' }) {
  const [points, setPoints] = useState<Point[]>([]);
  const stroke = useRef<{ from: Point; far: boolean } | null>(null);
  const [next, setNext] = useState<Point | null>(null); // where the next corner would be
  const at = (e: React.PointerEvent): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
  };
  /** Pixels on the screen between two places. */
  const apart = (e: React.PointerEvent, a: Point, b: Point) => { const r = e.currentTarget.getBoundingClientRect(); return Math.hypot((a[0] - b[0]) * r.width, (a[1] - b[1]) * r.height); };
  const finish = (all: Point[]) => {
    const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
    const large = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 0.02;
    if (large && all.length > (kind === 'mask' ? 2 : 1)) ed.drawn(all); else setPoints([]);
  };
  const box = kind === 'follow' && points.length === 2 ? [points[0], [points[1][0], points[0][1]] as Point, points[1], [points[0][0], points[1][1]] as Point] : points;
  const shown = next && kind === 'mask' && points.length ? [...points, next] : box;
  return (
    <svg className="scene__draw" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Draw here"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button) return;
        const p = at(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        if (kind === 'mask' && points.length > 2 && apart(e, p, points[0]) < 12) return finish(points);
        stroke.current = { from: p, far: false };
        setPoints(kind === 'mask' ? [...points, p] : [p]);
      }}
      onPointerMove={(e) => {
        const p = at(e);
        const s = stroke.current;
        if (!s) return points.length ? setNext(p) : undefined;
        if (!s.far && apart(e, p, s.from) < 6) return;
        s.far = true;
        setNext(null);
        if (kind === 'follow') setPoints([s.from, p]);
        else if (apart(e, p, points.at(-1)!) > 4) setPoints([...points, p]);
      }}
      onPointerUp={() => {
        const s = stroke.current;
        stroke.current = null;
        if (s?.far) finish(points); else if (kind !== 'mask') setPoints([]);
      }}
      onPointerCancel={() => { stroke.current = null; setPoints([]); }}
      onDoubleClick={(e) => { e.stopPropagation(); if (kind === 'mask') finish(points); }}
    >
      <path className={kind === 'path' ? 'is-open' : ''} d={shown.length ? `${lineOf(shown)}${kind === 'path' ? '' : ' Z'}` : ''} />
    </svg>
  );
}

const MANY = 24; // more keyframes than this are from a tracker, and their dots would hide the picture
/** The way that a clip with keyframes takes. A dot is a keyframe; a click goes there. */
function Way({ ed, item }: { ed: Editor; item: Item }) {
  const long = lengthOf(item);
  const keys = useMemo(() => keyTimes(item, ['x', 'y']), [item]);
  const place = (at: number): Point => [valueAt(item, 'x', item.at + at), valueAt(item, 'y', item.at + at)];
  const points = useMemo(() => (keys.length > 1 ? Array.from({ length: 81 }, (_, i) => place((long * i) / 80)) : []), [item, keys, long]);
  if (!points.some(([x, y]) => Math.abs(x - points[0][0]) + Math.abs(y - points[0][1]) > 0.01)) return null;
  return (
    <>
      <svg className="scene__way" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><path d={lineOf(points)} /></svg>
      {keys.length <= MANY && keys.map((at, i) => {
        const [x, y] = place(at);
        return (
          <button key={at} type="button" className="scene__stop" aria-label={`Go to keyframe ${i + 1}`} style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            onPointerDown={(e) => e.stopPropagation()} onClick={() => { ed.engine.pause(); ed.engine.seek(item.at + clamp(at, 0, long - 1e-3)); }} />
        );
      })}
    </>
  );
}

function Handles({ ed, item: plain, k, W, H, begin }: {
  ed: Editor; item: Item; k: number; W: number; H: number; begin(mode: Mode, item: Item): (e: React.PointerEvent) => void;
}) {
  const time = useTime(ed.engine);
  const item = posed(plain, time);
  const shown = itemsAt(ed.project, Math.min(time, ed.total - 0.001)).some((d) => d.item.id === item.id);
  const b = shown ? boxOf(item, ed.media.find((m) => m.id === item.media), W, H) : null;
  if (!b) return null;
  return (
    <>
    <div className="handles" style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, transform: `translate(-50%, -50%) rotate(${b.turn}deg)` }}>
      {!isLocked(ed.project, item) && (
        <>
          {['tl', 'tr', 'bl', 'br'].map((c) => <span key={c} className={`handles__dot--${c}`} onPointerDown={begin('scale', item)} />)}
          <span className="handles__turn" title="Turn" onPointerDown={begin('turn', item)} />
        </>
      )}
    </div>
    {item.ax !== undefined && <span className="scene__anchor" style={{ left: item.x * W * k, top: item.y * H * k }} aria-hidden />}
    </>
  );
}

const CROP_HANDLES = ['l', 'r', 't', 'b', 'tl', 'tr', 'bl', 'br'] as const;
type CropHandle = (typeof CROP_HANDLES)[number];

/** Crop by dragging: each edge and corner of the picture moves its side of the crop. */
function CropBox({ ed, item: plain, k, W, H }: { ed: Editor; item: Item; k: number; W: number; H: number }) {
  const time = useTime(ed.engine);
  const item = posed(plain, time);
  const media = ed.media.find((m) => m.id === item.media);
  const start = useRef<{ item: Item; handle: CropHandle; p: [number, number] } | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter') ed.setDrawing(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [ed]);
  const shown = itemsAt(ed.project, Math.min(time, ed.total - 0.001)).some((d) => d.item.id === item.id);
  const b = shown ? boxOf(item, media, W, H) : null;
  if (!b) return <p className="scene__note">Move the playhead onto the clip to crop it</p>;
  const at = (e: React.PointerEvent, of: Item) => {
    const r = (e.currentTarget as Element).closest('.scene')!.getBoundingClientRect();
    return inPicture(of, media, W, H, (e.clientX - r.left) / k / W, (e.clientY - r.top) / k / H);
  };
  const begin = (handle: CropHandle) => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button || isLocked(ed.project, item)) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    start.current = { item, handle, p: at(e, item) };
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const [px, py] = at(e, s.item);
    const c = s.item.crop;
    const dx = (px - s.p[0]) * (1 - c.l - c.r); // from parts of the cropped picture to parts of the whole file
    const dy = (py - s.p[1]) * (1 - c.t - c.b);
    const rule = { ratio: s.item.cropRatio, picture: pictureOf(ed, s.item) };
    // With a kept shape a corner moves only its side; the other direction follows by itself.
    const flip: Record<string, Side> = { l: s.item.flipX ? 'r' : 'l', r: s.item.flipX ? 'l' : 'r', t: s.item.flipY ? 'b' : 't', b: s.item.flipY ? 't' : 'b' };
    const sides = (rule.ratio && s.handle.length === 2 ? [s.handle[1]] : [...s.handle]).map((h) => flip[h]);
    const wanted: Crop = { l: c.l + dx, r: c.r - dx, t: c.t + dy, b: c.b - dy };
    const crop = sides.reduce((now, side) => setSide(now, side, wanted[side], rule), c);
    ed.change((p) => editItem(p, s.item.id, { crop }, ed.engine.time), `${s.item.id}:crop`);
  };
  const end = () => { start.current = null; };
  return (
    <div className="scene__catch" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); ed.setDrawing(null); }}>
      <div className="cropbox" style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, transform: `translate(-50%, -50%) rotate(${b.turn}deg)` }}>
        <i className="cropbox__third" aria-hidden />
        {CROP_HANDLES.map((h) => (
          <span key={h} className={`cropbox__h cropbox__h--${h}`} onPointerDown={begin(h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
        ))}
      </div>
    </div>
  );
}
