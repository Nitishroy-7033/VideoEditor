// The scene. Its shape follows the ratio of the project. Pictures and texts can be moved, sized and turned right here.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../components/Icon';
import { SAFE_AREAS } from '../data/catalog';
import { boxOf, inPicture, itemsAt } from '../engine/draw';
import { ReframeLines } from './reframe';
import { isArea } from './subtitleTools';
import { axesOf, PLAIN_SHAPE } from '../model/arrange';
import { setSide, type Crop, type Side } from '../model/crop';
import { pictureOf } from './framePanels';
import { clearGuides, guidesOf, halfOf, snapBy } from '../model/guides';
import { maskOf } from '../model/masks';
import { clamp, editItem, isLocked, isVisual, keyTimes, lengthOf, noAuto, posed, ratioValue, sceneSize, valueAt, type Item } from '../model/project';
import { LookOver } from './colorPanels';
import { LiveStudio } from './LiveStudio';
import { PlaceRow, resetPlace } from './editPanels';
import { MaskBrush, MaskHandles, MaskPen } from './maskHandles';
import { GuideLines, RULER, Rulers, useGuidePull } from './rulers';
import { CornerHandles } from './cornerHandles';
import { TrailHandles } from './trailHandles';
import { tc, usePlaying, useTime, WHOLE, type Editor } from './useEditor';
import { rangeOf } from '../model/output';
import { PREVIEW_SIZES, type Settings } from '../model/settings';
import { IconButton, Menu, MenuItem, Pop } from './ui';

const MORPH = 450; // ms that a change of the ratio takes

type Mode = 'move' | 'scale' | 'turn';
/** Which side or corner is dragged: -1 is left and top, 1 is right and bottom, 0 is none of the two. */
type Grip = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];
interface Drag { mode: Mode; item: Item; px: number; py: number; moved: boolean; grip: Grip }
const [LEAST_ZOOM, MOST_ZOOM] = [0.1, 8];

export function Preview({ ed, onOpen, onEditText, phone }: { ed: Editor; onOpen(): void; onEditText(): void; phone?: boolean }) {
  const room = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const { previewShort: short, guides: lines, previewSnap, motion, rulers } = ed.settings;
  const edge = rulers && !phone ? RULER : 0;
  const [size, setSize] = useState(() => { const [W, H] = sceneSize(ed.project.ratio, short); return { w: 0, h: 0, W, H }; });
  const drag = useRef<Drag | null>(null);
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null }); // the lines a clip snaps to now
  const [menu, setMenu] = useState<{ x: number; y: number; id?: string; page: Document } | null>(null);
  const { project, engine } = ed;

  const shape = useRef({ w: 0, h: 0, project: '' }); // what is on the screen now
  useLayoutEffect(() => {
    const el = room.current!;
    const view = el.ownerDocument.defaultView!;
    let frame = 0;
    const target = () => {
      const r = ratioValue(project.ratio);
      const w = Math.max(1, Math.min(el.clientWidth - edge, (el.clientHeight - edge) * r));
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
  }, [project.ratio, project.id, engine, short, motion, edge]);
  useEffect(() => () => engine.setShape(null), [engine]);

  const { W, H } = size;
  const scale = sceneSize(project.ratio);
  const stage = phone ? WHOLE : ed.stage;
  const [w, h] = stage.zoom ? [scale[0] * stage.zoom, scale[1] * stage.zoom] : [size.w, size.h]; // as it is shown
  const k = w / W; // screen pixels for one scene pixel
  const [tip, setTip] = useState('');
  const pan = useStageMoves(ed, room, scene, w / scale[0], !!phone);
  const pulling = useGuidePull(ed, scene, scale);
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
      const [px, py] = inPicture(item, mediaOf(item.media), W, H, x / W, y / H);
      if (px >= 0 && px <= 1 && py >= 0 && py <= 1) return item;
    }
    return null;
  }

  const begin = (mode: Mode, item: Item, grip: Grip = [1, 1]) => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (isLocked(project, item)) return;
    const { x, y } = spot(e);
    drag.current = { mode, item, px: x, py: y, moved: false, grip };
    scene.current!.setPointerCapture(e.pointerId);
  };

  function down(e: React.PointerEvent) {
    if (e.button) return;
    const { x, y } = spot(e);
    if (ed.picking) return ed.pickColor(clamp(x / W, 0, 1), clamp(y / H, 0, 1));
    if (masks && maskOf(ed.item, ed.maskId)) return ed.setMaskId(null); // beside the mask: the next click is for the clips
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
      // The middle and the sides of the picture snap, also when the anchor point is somewhere else.
      const [hw, hh] = halfOf(box.w, box.h, box.turn, box.skewX, box.skewY);
      const own = rulers ? guidesOf(project) : { x: [], y: [] };
      const near = previewSnap ? { x: snapBy(box.x / W + nx - d.item.x, hw / W, own.x, 7 / w), y: snapBy(box.y / H + ny - d.item.y, hh / H, own.y, 7 / h) } : { x: null, y: null };
      nx += near.x?.by ?? 0;
      ny += near.y?.by ?? 0;
      setGuides({ x: near.x?.line ?? null, y: near.y?.line ?? null });
      patch = { x: clamp(nx, -0.5, 1.5), y: clamp(ny, -0.5, 1.5) };
    } else if (d.mode === 'scale' && (!d.grip[0] || !d.grip[1] || e.shiftKey)) {
      // Width and height on their own, along the sides of the picture, also when it is turned or slanted.
      const [ax, ay, bx, by] = axesOf(box);
      const all = ax * by - ay * bx;
      if (Math.abs(all) < 1e-3) return;
      const along = (px: number, py: number) => [(by * (px - cx) - bx * (py - cy)) / all, (ax * (py - cy) - ay * (px - cx)) / all];
      const [from, to] = [along(d.px, d.py), along(x, y)];
      const factor = (i: 0 | 1) => {
        if (!d.grip[i]) return 1;
        const long = i ? box.h : box.w;
        const anchor = (i ? d.item.ay : d.item.ax) ?? 0.5;
        // At the side with the anchor point it is measured from the other side.
        const base = Math.abs(from[i]) < long * 0.15 ? ((d.grip[i] < 0 ? 1 : 0) - anchor) * long : 0;
        return Math.max(0, (to[i] - base) / (from[i] - base || 1));
      };
      const least = 0.05 / d.item.scale;
      const [scaleX, scaleY] = [clamp((d.item.scaleX ?? 1) * factor(0), least, 8 / d.item.scale), clamp((d.item.scaleY ?? 1) * factor(1), least, 8 / d.item.scale)];
      patch = { scaleX, scaleY };
      setTip(`${Math.round(scaleX * d.item.scale * 100)} × ${Math.round(scaleY * d.item.scale * 100)} %`);
    } else if (d.mode === 'scale') {
      // A corner that is the anchor point itself has no distance to it. There the opposite corner tells the size.
      if (Math.hypot(d.px - cx, d.py - cy) < Math.hypot(box.w, box.h) * 0.15) { cx = 2 * box.x - d.px; cy = 2 * box.y - d.py; }
      patch = { scale: clamp((d.item.scale * Math.hypot(x - cx, y - cy)) / Math.max(1, Math.hypot(d.px - cx, d.py - cy)), 0.05, 8) };
    } else {
      const from = Math.atan2(d.py - cy, d.px - cx);
      const to = Math.atan2(y - cy, x - cx);
      let turn = d.item.turn + ((to - from) * 180) / Math.PI;
      turn = ((((turn + 180) % 360) + 360) % 360) - 180;
      if (e.shiftKey) turn = Math.round(turn / 15) * 15;
      else for (const stop of [-180, -90, 0, 90, 180]) if (Math.abs(turn - stop) < 4) turn = stop;
      patch = { turn: Math.round(turn) };
      setTip(`${Math.round(turn)}°`);
    }
    ed.change((p) => editItem(p, d.item.id, patch, engine.time), `${d.item.id}:${d.mode}`);
  }

  const up = () => {
    drag.current = null;
    setTip('');
    setGuides({ x: null, y: null });
  };

  function openMenu(e: React.MouseEvent) {
    e.preventDefault();
    if (ed.drawing || ed.picking || (e.target as HTMLElement).closest('.guide')) return;
    up(); // a long press on a touch screen has also begun a drag
    const { x, y } = spot(e);
    const id = hit(x, y)?.id;
    if (!id || !ed.selection.includes(id)) ed.setSelected(id ?? null);
    setMenu({ x: e.clientX, y: e.clientY, id, page: e.currentTarget.ownerDocument });
  }

  const masks = ed.masking && (!phone || !!ed.item?.lens) && !!ed.item?.masks; // the handles of the masks are there, not those of the clip
  return (
    <div className={`room ${edge ? 'has-rulers' : ''} ${pan.ready ? 'is-moving' : ''}`} ref={room} onPointerDownCapture={pan.down} onPointerMoveCapture={pan.move} onPointerUpCapture={pan.up} onPointerCancelCapture={pan.up}>
      {!!edge && <Rulers w={w} h={h} x={stage.x} y={stage.y} scale={scale} grip={pulling.grip} />}
      <div
        ref={scene} className={`scene ${ed.picking ? 'is-picking' : ''}`} style={{ width: w, height: h, ...(stage.zoom && { translate: `${stage.x}px ${stage.y}px` }) }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onContextMenu={openMenu}
        onDoubleClick={(e) => { const { x, y } = spot(e); if (hit(x, y)?.type === 'text') onEditText(); }}
      >
        <canvas ref={(el) => { if (el) engine.setCanvas(el); }} aria-label="Preview" />
        <ReframeLines ed={ed} />
        {isArea(lines) ? <span className="scene__lines" aria-hidden><b className="scene__area" style={{ left: `${SAFE_AREAS[lines].l * 100}%`, top: `${SAFE_AREAS[lines].t * 100}%`, right: `${SAFE_AREAS[lines].r * 100}%`, bottom: `${SAFE_AREAS[lines].b * 100}%` }}><em>{SAFE_AREAS[lines].name}</em></b></span>
          : lines !== 'none' && <span className={`scene__lines scene__lines--${lines}`} aria-hidden><i /><i /></span>}
        {rulers && !ed.drawing && !ed.picking && <GuideLines ed={ed} scale={scale} {...pulling} />}
        {guides.x !== null && <span className="scene__guide scene__guide--x" style={{ left: `${guides.x * 100}%` }} />}
        {guides.y !== null && <span className="scene__guide scene__guide--y" style={{ top: `${guides.y * 100}%` }} />}
        {ed.item && !ed.drawing && <Way ed={ed} item={ed.item} />}
        {ed.item && !ed.drawing && !(masks && maskOf(ed.item, ed.maskId)) && <Handles ed={ed} item={ed.item} k={k} W={W} H={H} begin={begin} phone={phone} />}
        {ed.item && !ed.drawing && masks && k > 0 && <MaskHandles ed={ed} item={ed.item} k={k} W={W} H={H} setTip={setTip} />}
        {ed.item && !ed.drawing && ed.trailId && !phone && k > 0 && <TrailHandles ed={ed} item={ed.item} k={k} W={W} H={H} />}
        {ed.drawing?.kind === 'crop' ? ed.item && <CropBox ed={ed} item={ed.item} k={k} W={W} H={H} />
          : ed.drawing?.kind === 'corners' ? ed.item && <CornerHandles ed={ed} item={ed.item} k={k} W={W} H={H} />
          : ed.drawing?.kind === 'mask' && ed.drawing.brush ? ed.item && <MaskBrush ed={ed} item={ed.item} k={k} W={W} H={H} wide={ed.drawing.brush.wide} />
          : ed.drawing?.kind === 'mask' && !phone ? <MaskPen ed={ed} k={k} W={W} H={H} setTip={setTip} />
          : ed.drawing && <Pen key={ed.drawing.kind} ed={ed} kind={ed.drawing.kind} />}
        <LookOver ed={ed} />
        {ed.settings.frameMeter && <FrameMeter ed={ed} />}
        {!project.items.length && (
          <button type="button" className="scene__empty" onPointerDown={(e) => e.stopPropagation()} onClick={onOpen}>
            {phone ? (
              <>
                <span className="scene__plus"><Icon name="plus" size={20} /></span>
                <b>Add a video</b>
                <span>Tap to pick videos, photos or sound</span>
              </>
            ) : (
              <>
                <b>Import a video to start</b>
                <span>or drop files anywhere in this window</span>
              </>
            )}
          </button>
        )}
      </div>
      {tip && <p className="scene__note">{tip}</p>}
      {ed.peek && !ed.studio.open && <MediaPeek key={ed.peek.id} ed={ed} />}
      {ed.studio.open && !ed.recordView && <LiveStudio ed={ed} />}
      {menu && (
        <Menu label={menu.id ? 'Clip in the picture' : 'Preview'} at={{ left: menu.x, top: menu.y, bottom: menu.y }} page={menu.page} onClose={() => setMenu(null)}>
          {menu.id ? <PictureMenu ed={ed} onEditText={onEditText} /> : <SceneMenu ed={ed} phone={phone} />}
        </Menu>
      )}
    </div>
  );
}

/** Zoom and movement of the preview: Ctrl and the wheel, the wheel alone, and dragging with Space or the middle button. `now`: the zoom as it is shown. */
function useStageMoves(ed: Editor, room: React.RefObject<HTMLDivElement | null>, scene: React.RefObject<HTMLDivElement | null>, now: number, off: boolean) {
  const [ready, setReady] = useState(false); // Space is held
  const from = useRef<{ x: number; y: number; stage: typeof ed.stage } | null>(null);
  const used = useRef(false);
  const latest = useRef({ ed, now });
  latest.current = { ed, now };
  /** Part of the picture always stays in view. */
  const kept = (zoom: number, x: number, y: number) => {
    const el = room.current!;
    const [w, h] = sceneSize(latest.current.ed.project.ratio);
    const most = (long: number, space: number) => Math.max(0, (long * zoom + space) / 2 - 60);
    const [mx, my] = [most(w, el.clientWidth), most(h, el.clientHeight)];
    return { zoom, x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
  };
  useEffect(() => {
    if (off) return;
    const el = room.current!;
    const view = el.ownerDocument.defaultView!;
    const wheel = (e: WheelEvent) => {
      if (e.target !== el && !scene.current?.contains(e.target as Node)) return; // the live studio or a file lies over it
      const { ed: now, now: zoom } = latest.current;
      const zooming = e.ctrlKey || e.metaKey;
      if (!zooming && !now.stage.zoom) return; // all of it is there, so there is nothing to move
      e.preventDefault();
      const { x, y } = now.stage;
      if (!zooming) return now.setStage(kept(zoom, x - (e.shiftKey ? e.deltaY : e.deltaX), y - (e.shiftKey ? 0 : e.deltaY)));
      const next = clamp(zoom * Math.exp(-e.deltaY / 400), LEAST_ZOOM, MOST_ZOOM);
      // What is under the pointer stays there.
      const r = scene.current!.getBoundingClientRect();
      const [px, py] = [e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)];
      now.setStage(kept(next, x + px * (1 - next / zoom), y + py * (1 - next / zoom)));
    };
    let over = false;
    const enter = () => { over = true; };
    const leave = () => { over = false; };
    // Space plays. Over a zoomed picture it plays when it is let go, unless the picture was moved with it.
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !over || !latest.current.ed.stage.zoom || (e.target as HTMLElement).closest?.('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) { used.current = false; setReady(true); }
    };
    let held = false;
    const track = (e: KeyboardEvent) => { if (e.code === 'Space') held = over && !!latest.current.ed.stage.zoom; };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !held) return;
      held = false;
      e.preventDefault();
      setReady(false);
      from.current = null;
      if (!used.current) latest.current.ed.engine.toggle();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    view.addEventListener('keydown', down, true);
    view.addEventListener('keydown', track, true);
    view.addEventListener('keyup', up, true);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      view.removeEventListener('keydown', down, true);
      view.removeEventListener('keydown', track, true);
      view.removeEventListener('keyup', up, true);
    };
  }, [off]);
  return {
    ready,
    down: (e: React.PointerEvent) => {
      if (off || !ed.stage.zoom || !(ready || e.button === 1)) return;
      e.preventDefault();
      e.stopPropagation();
      used.current = true;
      from.current = { x: e.clientX, y: e.clientY, stage: ed.stage };
      room.current!.setPointerCapture(e.pointerId);
    },
    move: (e: React.PointerEvent) => {
      const f = from.current;
      if (!f) return;
      e.stopPropagation();
      ed.setStage(kept(f.stage.zoom!, f.stage.x + e.clientX - f.x, f.stage.y + e.clientY - f.y));
    },
    up: () => { from.current = null; },
  };
}

/** How large the preview is shown. 100 %: one pixel of the video on one of the screen. */
export function ZoomMenu({ ed }: { ed: Editor }) {
  const { stage, setStage } = ed;
  return (
    <Pop label="Zoom of the preview" button={stage.zoom ? `${Math.round(stage.zoom * 100)}%` : 'Fit'}>
      <div className="pop__title">Zoom of the preview</div>
      <MenuItem active={!stage.zoom} onClick={() => setStage(WHOLE)}>Fit</MenuItem>
      {[0.5, 1, 2, 4].map((zoom) => <MenuItem key={zoom} active={stage.zoom === zoom} onClick={() => setStage({ zoom, x: 0, y: 0 })}>{zoom * 100}%</MenuItem>)}
    </Pop>
  );
}

/** A right-click on a clip in the picture. */
function PictureMenu({ ed, onEditText }: { ed: Editor; onEditText(): void }) {
  const { item } = ed;
  if (!item) return null;
  const locked = isLocked(ed.project, item);
  const one = ed.selection.length < 2;
  const picture = item.type === 'video' || item.type === 'image';
  const fit = (to: Item['fit']) => ed.edit({ ...noAuto(item, 'x', 'y', 'scale', 'scaleX', 'scaleY', 'skewX', 'skewY', 'fit'), ...PLAIN_SHAPE, fit: to, x: 0.5, y: 0.5, ax: undefined, ay: undefined, scale: 1 });
  return (
    <>
      {one && item.type === 'text' && <><MenuItem icon="pencil" disabled={locked} onClick={onEditText}>Edit text</MenuItem><hr /></>}
      <MenuItem icon="copy" onClick={ed.copy}>Copy</MenuItem>
      <MenuItem icon="paste" onClick={ed.paste}>Paste</MenuItem>
      <MenuItem icon="copy" onClick={ed.duplicate}>Duplicate</MenuItem>
      {one && !locked && item.type !== 'effect' && (
        <>
          <hr />
          <span className="pop__title">Place</span>
          <PlaceRow ed={ed} item={posed(item, ed.engine.time)} />
          {picture && <MenuItem icon="ratio" onClick={() => fit('fit')}>Fit: show all of it</MenuItem>}
          {picture && <MenuItem icon="expand" onClick={() => fit('fill')}>Fill the picture</MenuItem>}
          <MenuItem icon="reset" onClick={() => resetPlace(ed, item)}>Reset place and size</MenuItem>
        </>
      )}
      <hr />
      <MenuItem icon="trash" disabled={locked} onClick={() => ed.remove()}>Delete</MenuItem>
    </>
  );
}

const HELP_LINES: Record<Settings['guides'], string> = { none: 'None', thirds: 'Thirds', center: 'Middle', safe: 'Safe area', shorts: SAFE_AREAS.shorts.name, reels: SAFE_AREAS.reels.name, tiktok: SAFE_AREAS.tiktok.name };
/** A right-click beside every clip. */
function SceneMenu({ ed, phone }: { ed: Editor; phone?: boolean }) {
  const { rulers, guides } = ed.settings;
  const own = guidesOf(ed.project);
  return (
    <>
      <MenuItem icon="paste" onClick={ed.paste}>Paste</MenuItem>
      <hr />
      <span className="pop__title">Help lines</span>
      {(Object.keys(HELP_LINES) as Settings['guides'][]).map((g) => <MenuItem key={g} active={guides === g} onClick={() => ed.setSettings({ guides: g })}>{HELP_LINES[g]}</MenuItem>)}
      {!phone && (
        <>
          <hr />
          <MenuItem icon="ruler" onClick={() => ed.setSettings({ rulers: !rulers })}>{rulers ? 'Hide rulers and guide lines' : 'Show rulers and guide lines'}</MenuItem>
          <MenuItem icon="trash" disabled={!own.x.length && !own.y.length} onClick={() => ed.change(clearGuides)}>Remove all guide lines</MenuItem>
        </>
      )}
    </>
  );
}

/** The quality of the preview, and rendering it, so a heavy project plays smoothly. On a phone it is only an icon. */
export function QualityMenu({ ed, phone }: { ed: Editor; phone?: boolean }) {
  const { previewShort: short, autoQuality } = ed.settings;
  const off = !!ed.working || !ed.total;
  const parts = ed.engine.readyParts();
  const part = ed.selection.length ? 'Render the selected clips' : rangeOf(ed.project) ? 'Render the marked part' : null;
  const whole = parts.some((r) => r.from <= 0 && r.to >= ed.total - 0.01);
  return (
    <Pop label="Preview quality" className={phone ? 'ibtn' : undefined} arrow={!phone} button={phone ? <Icon name="speed" size={16} /> : `${short}p`}>
      <div className="pop__title">Preview quality</div>
      {Object.entries(PREVIEW_SIZES).map(([size, name]) => (
        <MenuItem key={size} active={Number(size) === short} onClick={() => ed.setSettings({ previewShort: Number(size) })}>{name}, {size}p</MenuItem>
      ))}
      <MenuItem icon="speed" onClick={() => ed.setSettings({ autoQuality: !autoQuality })}>{autoQuality ? 'Automatic quality is on' : 'Automatic quality is off'}</MenuItem>
      <hr />
      <div className="pop__title">Smooth playback</div>
      <MenuItem icon="play" disabled={off} onClick={() => void ed.makeSmooth(true)}>{whole ? 'Render the preview again' : 'Render the preview'}</MenuItem>
      {part && <MenuItem icon="play" disabled={off} onClick={() => void ed.makeSmooth()}>{part}</MenuItem>}
    </Pop>
  );
}

/** How smooth it plays. It reads the numbers now and then, so it costs nothing itself. */
function FrameMeter({ ed }: { ed: Editor }) {
  const { engine } = ed;
  const playing = usePlaying(engine);
  const [, look] = useState(0);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => look((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, [playing]);
  const { fps, late, scale } = engine.pace;
  return (
    <span className="scene__meter" title="Pictures a second, pictures that came too late, and the quality">
      {fps ? `${Math.round(fps)} fps · ${late} late · ${Math.round((playing ? scale : 1) * 100)}%` : 'Play to measure'}
    </span>
  );
}

/**
 * A file of the library over the preview: skimmed while the mouse is on its card, played after a click.
 * The video of the project comes back with Esc, the close button, or when the project plays.
 */
function MediaPeek({ ed }: { ed: Editor }) {
  const peek = ed.peek!;
  const m = ed.library.find((x) => x.id === peek.id);
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const playing = usePlaying(ed.engine);
  const { setPeek } = ed;
  useEffect(() => { if (playing) setPeek(null); }, [playing, setPeek]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPeek(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [setPeek]);
  useEffect(() => { // skimming: the picture of the time under the mouse
    const el = player.current;
    if (el && !peek.play && Number.isFinite(peek.at)) { el.pause(); el.currentTime = peek.at; }
  }, [peek.at, peek.play]);
  useEffect(() => { if (peek.play) void player.current?.play().catch(() => {}); }, [peek.play]);
  if (!m?.url) return null;
  const src = m.proxyUrl ?? m.url;
  return (
    <div className="peek" aria-label={`${m.name} in the preview`}>
      {m.kind === 'image' && <img className="peek__picture" src={m.url} alt={m.name} />}
      {m.kind === 'video' && <video ref={player} className="peek__picture" src={src} muted={!peek.play} controls={peek.play} playsInline preload="auto" />}
      {m.kind === 'audio' && (
        <div className="peek__sound">
          <Icon name="music" size={32} />
          <audio ref={player} src={src} controls={peek.play} preload="auto" />
        </div>
      )}
      <div className="peek__head">
        <b className="ellipsis" title={m.name}>{m.name}</b>
        {!peek.play && m.kind !== 'image' && <span className="peek__time">{tc(peek.at, false)}</span>}
        {peek.play && <IconButton icon="plus" label="Add to the timeline at the playhead" size={14} onClick={() => { setPeek(null); ed.addMedia(m.id); }} />}
        {peek.play && <IconButton icon="x" label="Back to the video (Esc)" size={14} onClick={() => setPeek(null)} />}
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

const GRIPS: [string, Grip][] = [['tl', [-1, -1]], ['tr', [1, -1]], ['bl', [-1, 1]], ['br', [1, 1]]];
const SIDE_GRIPS: [string, Grip, string][] = [['t', [0, -1], 'Height'], ['r', [1, 0], 'Width'], ['b', [0, 1], 'Height'], ['l', [-1, 0], 'Width']];
/** The turn and the slant of a box around its middle. */
const placeOf = (b: { turn: number; skewX?: number; skewY?: number }) => `translate(-50%, -50%) matrix(${axesOf(b).join()}, 0, 0)`;

function Handles({ ed, item: plain, k, W, H, begin, phone }: {
  ed: Editor; item: Item; k: number; W: number; H: number; phone?: boolean; begin(mode: Mode, item: Item, grip?: Grip): (e: React.PointerEvent) => void;
}) {
  const time = useTime(ed.engine);
  const item = posed(plain, time);
  const shown = itemsAt(ed.project, Math.min(time, ed.total - 0.001)).some((d) => d.item.id === item.id);
  const b = shown ? boxOf(item, ed.media.find((m) => m.id === item.media), W, H) : null;
  if (!b) return null;
  // A slanted box has handles that are not slanted.
  const slant = b.skewX || b.skewY ? new DOMMatrix([...axesOf({ turn: 0, skewX: b.skewX, skewY: b.skewY }), 0, 0]).inverse() : null;
  const straight = slant && !Number.isNaN(slant.a) ? { transform: `matrix(${slant.a}, ${slant.b}, ${slant.c}, ${slant.d}, 0, 0)` } : undefined;
  return (
    <>
    <div className="handles" style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, transform: placeOf(b) }}>
      {!isLocked(ed.project, item) && (
        <>
          {!phone && SIDE_GRIPS.map(([c, grip, name]) => <span key={c} className={`handles__side handles__side--${c}`} style={straight} title={name} onPointerDown={begin('scale', item, grip)} />)}
          {GRIPS.map(([c, grip]) => <span key={c} className={`handles__dot--${c}`} style={straight} title={phone ? undefined : 'Size. Shift: width and height on their own'} onPointerDown={begin('scale', item, grip)} />)}
          <span className="handles__turn" style={straight} title={phone ? 'Turn' : 'Turn. Shift: steps of 15°'} onPointerDown={begin('turn', item)} />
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
      <div className="cropbox" style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, transform: placeOf(b) }}>
        <i className="cropbox__third" aria-hidden />
        {CROP_HANDLES.map((h) => (
          <span key={h} className={`cropbox__h cropbox__h--${h}`} onPointerDown={begin(h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
        ))}
      </div>
    </div>
  );
}
