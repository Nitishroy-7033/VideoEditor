// Tools for masks that lie over the picture: the outline with its handles, and the pen that draws a new one. Desktop only.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { boxOf, itemsAt } from '../engine/draw';
import { axesOf } from '../model/arrange';
import { bent, changeMask, maskOf, shapeLine, shownMasks } from '../model/masks';
import { clamp, editItem, isLocked, posed, type Item, type Mask, type MaskPoint } from '../model/project';
import { useTime, type Editor } from './useEditor';

type P = [number, number];
const put = (m: DOMMatrix, x: number, y: number): P => { const p = m.transformPoint({ x, y }); return [p.x, p.y]; };
const css = ({ a, b, c, d, e, f }: DOMMatrix) => `matrix(${a} ${b} ${c} ${d} ${e} ${f})`;
/** From the box of a mask, -1 to 1, to a picture of w by h around 0, 0. */
const maskIn = (m: Mask, w: number, h: number) => new DOMMatrix().translate((m.x - 0.5) * w, (m.y - 0.5) * h).rotate(m.turn).scale((m.w * w) / 2, (m.h * h) / 2);
const SIDES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const;
const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
const cursorOf = (from: P, to: P) => CURSORS[Math.round(((((Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI + 360) % 180) / 45)) % 4];

/** A place to grab. Its size on the screen is always the same: `px` is one pixel of the screen. */
export function Dot({ at: [x, y], px, name, round, gold, small, cursor = 'move', onDown }: { at: P; px: number; name: string; round?: boolean; gold?: boolean; small?: boolean; cursor?: string; onDown?(e: PointerEvent): void }) {
  const s = (small ? 8 : 11) * px;
  return (
    <g className={`maskdot ${gold ? 'is-gold' : ''}`} style={{ cursor }} onPointerDown={onDown} data-handle={name}>
      <title>{name}</title>
      <circle cx={x} cy={y} r={(small ? 8 : 12) * px} />
      <rect x={x - s / 2} y={y - s / 2} width={s} height={s} rx={round ? s / 2 : 2 * px} strokeWidth={px} />
    </g>
  );
}

/** The outlines of all masks of the selected clip, and the handles of the chosen one. `k`: screen pixels for one of the scene. */
export function MaskHandles({ ed, item: plain, k, W, H, setTip }: { ed: Editor; item: Item; k: number; W: number; H: number; setTip(text: string): void }) {
  const time = useTime(ed.engine);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<((p: P, e: PointerEvent) => void) | null>(null);
  const last = useRef({ point: -1, at: 0 });
  const item = posed(plain, time);
  const shown = itemsAt(ed.project, Math.min(time, ed.total - 0.001)).some((d) => d.item.id === item.id);
  // An effect has no picture of its own: its masks lie in the scene.
  const b = !shown ? null : item.type === 'effect' ? { x: W / 2, y: H / 2, w: W, h: H, turn: 0 } : boxOf(item, ed.media.find((m) => m.id === item.media), W, H);
  if (!b || !item.masks) return null;
  const px = 1 / k;
  const clip = new DOMMatrix([...axesOf(b), b.x, b.y]).scale(item.flipX && item.type !== 'effect' ? -1 : 1, item.flipY && item.type !== 'effect' ? -1 : 1);
  const back = clip.inverse();
  if (Number.isNaN(back.a)) return null; // slanted until it is only a line
  const mask = maskOf(item, ed.maskId);
  const locked = isLocked(ed.project, item);

  const at = (e: { clientX: number; clientY: number }): P => { const r = svg.current!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  const grab = (move: (p: P, from: P, e: PointerEvent) => void) => (e: PointerEvent) => {
    if (e.button) return;
    e.stopPropagation();
    if (locked) return;
    const from = at(e);
    svg.current!.setPointerCapture(e.pointerId);
    drag.current = (p, now) => { if (Math.hypot(p[0] - from[0], p[1] - from[1]) * k > 2 || now.type !== 'pointermove') move(p, from, now); };
  };
  const drop = () => { drag.current = null; setTip(''); };
  /** Everything counts from the clip as it was when the handle was grabbed. */
  const set = (id: string, patch: Partial<Mask>, tip = '') => { ed.change((p) => editItem(p, item.id, changeMask(item, id, patch), time), `${item.id}:mask`); setTip(tip); };

  const line = (m: Mask) => css(clip.multiply(maskIn(m, b.w, b.h)));
  const moved = (m: Mask) => grab((p, from) => { const [a, c] = [put(back, ...from), put(back, ...p)]; set(m.id, { x: m.x + (c[0] - a[0]) / b.w, y: m.y + (c[1] - a[1]) / b.h }); });

  const handles = (m: Mask) => {
    const full = clip.multiply(maskIn(m, b.w, b.h));
    const [middle, top, low] = [put(full, 0, 0), put(full, 0, -1), put(full, 0, 1)];
    const away = Math.hypot(top[0] - middle[0], top[1] - middle[1]) || 1;
    const beyond = (from: P, far: number): P => [from[0] + ((from[0] - middle[0]) / away) * far * px, from[1] + ((from[1] - middle[1]) / away) * far * px];
    const [soft, turn] = [beyond(top, 26 + m.feather * 0.8), beyond(low, 26)];
    const size = (sx: number, sy: number) => {
      const own = clip.multiply(new DOMMatrix().translate((m.x - 0.5) * b.w, (m.y - 0.5) * b.h).rotate(m.turn)).inverse();
      return grab((p, _from, e) => {
        const [x, y] = put(own, ...p);
        let w = sx ? Math.max(0.01, (Math.abs(x) * 2) / b.w) : m.w;
        let h = sy ? Math.max(0.01, (Math.abs(y) * 2) / b.h) : m.h;
        if (sx && sy && !e.shiftKey) { const f = Math.max(w / m.w, h / m.h); w = m.w * f; h = m.h * f; }
        set(m.id, { w: Math.min(4, w), h: Math.min(4, h) }, `${Math.round(w * 100)} × ${Math.round(h * 100)} %`);
      });
    };
    const turned = grab((p, from, e) => {
      const angle = (q: P) => Math.atan2(q[1] - middle[1], q[0] - middle[0]) * (180 / Math.PI);
      const mirror = clip.a * clip.d - clip.b * clip.c < 0 ? -1 : 1; // in a flipped picture it turns the other way
      let to = m.turn + (angle(p) - angle(from)) * mirror;
      to = ((((to + 180) % 360) + 360) % 360) - 180;
      to = e.shiftKey ? Math.round(to / 15) * 15 : Math.round(to);
      set(m.id, { turn: to }, `${to}°`);
    });
    const softer = grab((p, from) => {
      const far = ((p[0] - from[0]) * (top[0] - middle[0]) + (p[1] - from[1]) * (top[1] - middle[1])) / away / px;
      const feather = Math.round(clamp(m.feather + far / 0.8, 0, 100));
      set(m.id, { feather }, `Soft edge ${feather}`);
    });
    const { points } = m;
    const into = full.inverse();
    const bend = (i: number, to: MaskPoint) => set(m.id, { points: points!.map((q, n) => (n === i ? to : q)) });
    const half = m.shape === 'half';
    return (
      <>
        <path className="masklines__edge" d={shapeLine(m)} transform={css(full)} onPointerDown={moved(m)} data-handle="Mask" />
        {!half && <polygon className="masklines__box" points={([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => put(full, x, y).join()).join(' ')} />}
        <line x1={top[0]} y1={top[1]} x2={soft[0]} y2={soft[1]} />
        <line x1={low[0]} y1={low[1]} x2={turn[0]} y2={turn[1]} />
        {!half && SIDES.filter(([x, y]) => m.shape !== 'path' || (x && y)).map(([x, y]) => (
          <Dot key={`${x}${y}`} at={put(full, x, y)} px={px} small={!x || !y} cursor={cursorOf(middle, put(full, x, y))} onDown={size(x, y)}
            name={x && y ? 'Size of the mask. Shift: width and height on their own' : x ? 'Width of the mask' : 'Height of the mask'} />
        ))}
        <Dot at={soft} px={px} name="Soft edge" round cursor="ns-resize" onDown={softer} />
        <Dot at={turn} px={px} name="Turn the mask. Shift: steps of 15°" round gold cursor="grab" onDown={turned} />
        {m.shape === 'path' && points?.map((q, i) => {
          const [x, y, hx = 0, hy = 0] = q;
          const [ahead, behind] = [put(full, x + hx, y + hy), put(full, x - hx, y - hy)];
          const curve = (sign: 1 | -1) => grab((p) => { const [cx, cy] = put(into, ...p); bend(i, [x, y, (cx - x) * sign, (cy - y) * sign]); });
          return (
            <g key={i}>
              {!!(hx || hy) && (
                <>
                  <line x1={ahead[0]} y1={ahead[1]} x2={behind[0]} y2={behind[1]} />
                  <Dot at={ahead} px={px} name="Bends the line" round small onDown={curve(1)} />
                  <Dot at={behind} px={px} name="Bends the line" round small onDown={curve(-1)} />
                </>
              )}
              <Dot at={put(full, x, y)} px={px} name="Point. Double-click: corner or curve" gold onDown={(e) => {
                const twice = last.current.point === i && e.timeStamp - last.current.at < 400;
                last.current = { point: twice ? -1 : i, at: e.timeStamp };
                if (!twice || locked) return grab((p) => { const [cx, cy] = put(into, ...p); bend(i, hx || hy ? [cx, cy, hx, hy] : [cx, cy]); })(e);
                e.stopPropagation();
                const [before, after] = [points[(i + points.length - 1) % points.length], points[(i + 1) % points.length]];
                bend(i, hx || hy ? [x, y] : [x, y, (after[0] - before[0]) / 5, (after[1] - before[1]) / 5]);
              }} />
            </g>
          );
        })}
      </>
    );
  };

  return (
    <svg ref={svg} className="masklines" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Masks in the picture"
      onPointerMove={(e) => drag.current?.(at(e), e)} onPointerUp={drop} onPointerCancel={drop}>
      {(ed.outlines || !mask) && shownMasks(item).filter((m) => m !== mask && m.shape !== 'person').map((m) => (
        <path key={m.id} className="masklines__other" d={shapeLine(m)} transform={line(m)} onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); ed.setMaskId(m.id); }}><title>{m.name}</title></path>
      ))}
      {mask && !mask.off && mask.shape !== 'person' && handles(mask)}
    </svg>
  );
}

/** Paints a mask: every line that is drawn becomes a part of it. */
export function MaskBrush({ ed, item: plain, k, W, H, wide }: { ed: Editor; item: Item; k: number; W: number; H: number; wide: number }) {
  const time = useTime(ed.engine);
  const svg = useRef<SVGSVGElement>(null);
  const [line, setLine] = useState<P[]>([]);
  const [here, setHere] = useState<P | null>(null);
  const item = posed(plain, time);
  const b = item.type === 'effect' ? { w: W, h: H } : boxOf(item, ed.media.find((m) => m.id === item.media), W, H);
  const thick = (wide / 100) * Math.min(b?.w ?? W, b?.h ?? H);
  const at = (e: PointerEvent): P => { const r = svg.current!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  return (
    <svg ref={svg} className="scene__draw scene__draw--brush" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Paint here"
      onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setLine([at(e)]); }}
      onPointerMove={(e) => {
        const p = at(e);
        setHere(p);
        const last = line.at(-1);
        if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) * k > 3) setLine([...line, p]);
      }}
      onPointerUp={() => { if (line.length) ed.drawn(line.map(([x, y]) => [x / W, y / H])); setLine([]); }}
      onPointerCancel={() => setLine([])} onPointerLeave={() => setHere(null)}>
      <rect className="scene__away" x={-W * 5} y={-H * 5} width={W * 11} height={H * 11} />
      {line.length > 0 && <path d={`M${line.map((p) => p.join(' ')).join('L')}h.01`} style={{ strokeWidth: thick }} />}
      {here && <circle cx={here[0]} cy={here[1]} r={thick / 2} />}
    </svg>
  );
}

/** Draws a new mask. A click sets a corner, a drag a curve, and a click on the first point closes it. With Alt it follows the pointer in one line. */
export function MaskPen({ ed, k, W, H, setTip }: { ed: Editor; k: number; W: number; H: number; setTip(text: string): void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [points, setPoints] = useState<MaskPoint[]>([]); // places in the scene, 0 to 1
  const [next, setNext] = useState<P | null>(null);
  const stroke = useRef<{ free: boolean; from: P } | null>(null);
  const at = (e: PointerEvent): P => { const r = svg.current!.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const apart = (a: MaskPoint, b: MaskPoint) => Math.hypot((a[0] - b[0]) * W, (a[1] - b[1]) * H) * k;
  const finish = (all: MaskPoint[]) => {
    const wide = (i: 0 | 1) => Math.max(...all.map((p) => p[i])) - Math.min(...all.map((p) => p[i]));
    if (all.length > 2 && Math.max(wide(0), wide(1)) > 0.02) ed.drawn(all); else setPoints([]);
  };
  useEffect(() => {
    setTip('Click: corner. Drag: curve. Click the first point or press Enter to close. Hold Alt to draw one free line');
    return () => setTip('');
  }, [setTip]);
  const latest = useRef({ points, finish });
  latest.current = { points, finish };
  useEffect(() => {
    const view = svg.current!.ownerDocument.defaultView!;
    const key = (e: KeyboardEvent) => {
      const { points: all, finish: end } = latest.current;
      if (!all.length || (e.key !== 'Enter' && e.key !== 'Backspace')) return;
      e.preventDefault();
      e.stopPropagation(); // else Backspace deletes the clip
      if (e.key === 'Enter') end(all); else setPoints(all.slice(0, -1));
    };
    view.addEventListener('keydown', key, true);
    return () => view.removeEventListener('keydown', key, true);
  }, []);
  const scene = (all: MaskPoint[]) => bent(all.map(([x, y, hx, hy]): MaskPoint => [x * W, y * H, (hx ?? 0) * W, (hy ?? 0) * H]), false);
  return (
    <svg ref={svg} className="scene__draw" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Draw here"
      onPointerDown={(e) => {
        if (e.button) return;
        e.stopPropagation();
        const p = at(e);
        // The second click of a double-click ends it too.
        if (points.length > 2 && (apart(p, points[0]) < 12 || apart(p, points.at(-1)!) < 3)) return finish(points);
        e.currentTarget.setPointerCapture(e.pointerId);
        stroke.current = { free: e.altKey, from: p };
        setNext(null);
        setPoints(e.altKey ? [p] : [...points, p]);
      }}
      onPointerMove={(e) => {
        const p = at(e);
        const s = stroke.current;
        if (!s) return points.length ? setNext(p) : undefined;
        if (s.free) { if (apart(p, points.at(-1)!) > 4) setPoints([...points, p]); }
        else setPoints([...points.slice(0, -1), apart(p, s.from) > 5 ? [...s.from, p[0] - s.from[0], p[1] - s.from[1]] : [...s.from]]);
      }}
      onPointerUp={() => { const s = stroke.current; stroke.current = null; if (s?.free) finish(points); }}
      onPointerCancel={() => { stroke.current = null; setPoints([]); }}>
      <rect className="scene__away" x={-W * 5} y={-H * 5} width={W * 11} height={H * 11} />
      <path d={points.length ? scene(next ? [...points, next] : points) : ''} />
      {points.map(([x, y, hx = 0, hy = 0], i) => (
        <g key={i} className="masklines">
          {!!(hx || hy) && <line x1={(x + hx) * W} y1={(y + hy) * H} x2={(x - hx) * W} y2={(y - hy) * H} />}
          {(points.length < 40) && <Dot at={[x * W, y * H]} px={1 / k} name="" gold={!i} cursor="crosshair" />}
        </g>
      ))}
    </svg>
  );
}
