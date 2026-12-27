// The timeline, shared by desktop and phone. Pointer events cover mouse and touch.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { PEAKS_PER_SECOND, type Media } from '../model/media';
import { addTrack, clamp, closeGapAt, closeGaps, copyTrack, endOf, HIGHEST, isLocked, isOnly, type Item, itemById, keyTimes, kindFor, lengthOf, LOWEST, moveItems, moveTrack, onlyTrack, placeItem, removeTrack, sourceAt, type Track, type TrackKind, trimLinked, updateTrack, withLinks } from '../model/project';
import { rangeOf, setRange } from '../model/output';
import { token } from './look';
import { onTime, type Editor } from './useEditor';
import { VolumeLine } from './VolumeLine';
import { Menu, MenuItem, Pop } from './ui';

export const MIN_ZOOM = 2;
export const MAX_ZOOM = 400;
const KIND_ICON: Record<TrackKind, string> = { effect: 'sparkles', text: 'text', video: 'film', audio: 'music' };
const KINDS: [TrackKind, string][] = [['video', 'Video layer'], ['text', 'Text layer'], ['effect', 'Effect layer'], ['audio', 'Audio layer']];
const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
const EDGE = 36; // pixels from the side where a drag starts to scroll
const HEIGHTS = [['Small', 26], ['Normal', undefined], ['Large', 72], ['Very large', 120]] as const;

type Drag =
  | { mode: 'seek' }
  /** `x` and `y` are places in the scrolled content, so the box grows while the timeline scrolls. */
  | { mode: 'box'; x: number; y: number; add: string[] }
  | { mode: 'height'; id: string; from: number; y: number }
  | { mode: 'l' | 'r'; id: string }
  | { mode: 'range'; side: 'from' | 'to' } // an end of the part to export
  | { mode: 'move'; id: string; grab: number; x: number; y: number };
interface Point { clientX: number; clientY: number }
interface Ghost { id: string; at: number; track: string }

export function Timeline({ ed, variant }: { ed: Editor; variant: 'desktop' | 'mobile' }) {
  const { project, engine, zoom, settings } = ed;
  const head = variant === 'desktop' ? 128 : 48;
  const scroller = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const lanes = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<Drag | null>(null);
  const pointer = useRef<(Point & { moved: boolean; fromX: number; fromY: number }) | null>(null);
  const roll = useRef(0); // the frame that scrolls during a drag
  const [menu, setMenu] = useState<{ x: number; y: number; time: number; track: string; clip?: string; page: Document } | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [view, setView] = useState({ left: 0, width: 1000 }); // the visible part, so long projects stay fast

  const held = ghost && itemById(project, ghost.id);
  // It grows while a clip is dragged to the end, so there is always more room.
  const span = Math.max(ed.total + 5, held ? ghost.at + lengthOf(held) + 5 : 0, (view.width - head) / zoom);
  const width = span * zoom;

  const look = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    // In steps, so a small scroll does not draw everything again.
    const left = Math.floor(el.scrollLeft / 200) * 200;
    setView((v) => (v.left === left && v.width === el.clientWidth ? v : { left, width: el.clientWidth }));
  }, []);
  useEffect(() => {
    look();
    const watch = new ResizeObserver(look);
    watch.observe(scroller.current!);
    return () => watch.disconnect();
  }, [look]);

  // The playhead moves without React. While playing, the timeline follows it.
  const showHead = useCallback(() => {
    const x = engine.time * zoom;
    const el = scroller.current;
    if (!el || !playhead.current) return;
    playhead.current.style.transform = `translateX(${x}px)`;
    // Outside the lanes it would lie over the layer buttons.
    const seen = x >= el.scrollLeft - 1 && x <= el.scrollLeft + el.clientWidth - head + 1;
    playhead.current.style.visibility = seen ? '' : 'hidden';
    if (clock.current) clock.current.textContent = label(engine.time, 0.1);
  }, [engine, zoom, head]);
  useLayoutEffect(() => {
    const show = () => {
      showHead();
      const x = engine.time * zoom;
      const el = scroller.current;
      if (!el || !engine.playing || drag.current || settings.follow === 'off') return;
      const room = el.clientWidth - head;
      if (settings.follow === 'center') { el.scrollLeft = x - room / 2; return; }
      if (x < el.scrollLeft || x > el.scrollLeft + room - 30) el.scrollLeft = x - room * 0.15;
    };
    show();
    return onTime(engine, show);
  }, [engine, zoom, head, showHead, settings.follow]);
  useEffect(() => () => cancelAnimationFrame(roll.current), []);
  // Another screen makes a new timeline. It opens where the playhead and the selected clip are.
  useLayoutEffect(() => {
    const el = scroller.current!;
    const x = engine.time * zoom;
    if (x > el.clientWidth - head) el.scrollLeft = x - (el.clientWidth - head) / 2;
    const clip = el.querySelector('.clip.is-selected')?.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    if (clip && clip.bottom > box.bottom) el.scrollTop += clip.bottom - box.top - el.clientHeight + 4;
  }, []);

  // A new zoom keeps the playhead where it is on the screen, when it is visible.
  const before = useRef(zoom);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || before.current === zoom) return;
    const x = engine.time * before.current - el.scrollLeft;
    const visible = x >= 0 && x <= el.clientWidth - head;
    el.scrollLeft = visible ? engine.time * zoom - x : (el.scrollLeft / before.current) * zoom;
    before.current = zoom;
    look();
  }, [zoom, engine, head, look]);

  const { setZoom } = ed;
  useEffect(() => {
    const el = scroller.current!;
    const wheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey || e.metaKey || (settings.wheel === 'zoom' && !e.shiftKey);
      if (!zooming) {
        if (settings.wheel !== 'sideways' || e.shiftKey || !e.deltaY) return;
        e.preventDefault();
        el.scrollLeft += e.deltaY;
        return;
      }
      e.preventDefault();
      setZoom((z) => clamp(z * Math.exp(-e.deltaY / 300), MIN_ZOOM, MAX_ZOOM));
    };
    el.addEventListener('wheel', wheel, { passive: false }); // React's own listener cannot stop the page zoom
    return () => el.removeEventListener('wheel', wheel);
  }, [setZoom, settings.wheel]);

  const timeAt = (clientX: number) => {
    const el = scroller.current!;
    return Math.max(0, (clientX - el.getBoundingClientRect().left - head + el.scrollLeft) / zoom);
  };
  const trackAt = (clientY: number, kind: TrackKind) =>
    project.tracks.find((t) => {
      const r = lanes.current.get(t.id)?.getBoundingClientRect();
      return t.kind === kind && !t.locked && r && clientY >= r.top - 3 && clientY <= r.bottom + 3;
    })?.id;

  /** Moves a time to the nearest edge, marker or playhead. `length` also tries the other end of a clip. */
  function snap(time: number, own: string | null, length = 0): number {
    const skip = (id: string) => id === own || (!!own && movers(own).includes(id));
    if (!settings.snap) return time;
    const stops = [0, ...project.markers, ...(own ? [engine.time] : []), ...project.items.filter((i) => !skip(i.id)).flatMap((i) => [i.at, endOf(i)])];
    let best = settings.snapPixels / zoom;
    let found = time;
    let line: number | null = null;
    for (const s of stops) {
      for (const edge of length ? [0, length] : [0]) {
        const d = Math.abs(time + edge - s);
        if (d < best && s - edge >= 0) { best = d; found = s - edge; line = s; }
      }
    }
    setSnapAt(line);
    return found;
  }

  /** The clips that move with this one: the other selected ones, and all that are linked. */
  const movers = (id: string) => withLinks(project, ed.selection.includes(id) ? ed.selection : [id]);
  const several = (id: string) => ed.selection.length > 1 && ed.selection.includes(id);
  /** How far the whole group can go: the first clip stops at 0. */
  const groupBy = (g: Ghost) => {
    const first = Math.min(...project.items.filter((i) => going.includes(i.id)).map((i) => i.at));
    return Math.max(-first, g.at - itemById(project, g.id)!.at);
  };

  const going = ghost ? movers(ghost.id) : [];

  function move(e: Point) {
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'height') {
      const height = clamp(Math.round(d.from + e.clientY + scroller.current!.scrollTop - d.y), LOWEST, HIGHEST);
      return ed.change((p) => updateTrack(p, d.id, { height }), `${d.id}:height`);
    }
    if (d.mode === 'box') {
      const r = body.current!.getBoundingClientRect();
      const [fromX, fromY] = [d.x + r.left, d.y + r.top];
      if (!box && Math.hypot(e.clientX - fromX, e.clientY - fromY) < 4) return;
      const lane = scroller.current!.getBoundingClientRect().left + head;
      const [l, right] = [Math.min(fromX, Math.max(lane, e.clientX)), Math.max(fromX, e.clientX)];
      const [t, b] = [Math.min(fromY, e.clientY), Math.max(fromY, e.clientY)];
      setBox({ left: l - r.left, top: t - r.top, width: right - l, height: b - t });
      const lanesIn = new Set(project.tracks.filter((x) => { const q = lanes.current.get(x.id)!.getBoundingClientRect(); return q.bottom > t && q.top < b; }).map((x) => x.id));
      const found = project.items.filter((i) => lanesIn.has(i.track) && i.at < (right - r.left - head) / zoom && endOf(i) > (l - r.left - head) / zoom).map((i) => i.id);
      return ed.select([...new Set([...d.add, ...found])]);
    }
    const time = timeAt(e.clientX);
    if (d.mode === 'seek') return engine.seek(Math.min(time, ed.total));
    if (d.mode === 'move') {
      const item = itemById(project, d.id);
      if (!item) return;
      if (!ghost && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      const at = snap(Math.max(0, time - d.grab), d.id, lengthOf(item));
      return setGhost({ id: d.id, at, track: several(d.id) ? item.track : trackAt(e.clientY, kindFor(item.type)) ?? ghost?.track ?? item.track });
    }
    if (d.mode === 'range') { const at = snap(time, 'range'); return ed.change((p) => setRange(p, d.side, at), 'range'); }
    const to = snap(time, d.id);
    ed.change((p) => trimLinked(p, d.id, d.mode as 'l' | 'r', to), `${d.id}:trim`);
  }

  // The scrolling below runs between two drawings, so it needs the newest version of this.
  const latestMove = useRef(move);
  latestMove.current = move;

  function onMove(e: React.PointerEvent) {
    const p = pointer.current;
    if (!drag.current || !p) return;
    p.clientX = e.clientX;
    p.clientY = e.clientY;
    if (!p.moved && Math.hypot(e.clientX - p.fromX, e.clientY - p.fromY) >= 4) {
      p.moved = true;
      let last = performance.now();
      const tick = (now: number) => {
        roll.current = requestAnimationFrame(tick);
        const el = scroller.current;
        const d = drag.current;
        const seconds = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!el || !d) return;
        const r = el.getBoundingClientRect();
        // The further out, the faster.
        const push = (at: number, low: number, high: number) => (at < low + EDGE ? at - low - EDGE : at > high - EDGE ? at - high + EDGE : 0) * 14 * settings.edgeSpeed * seconds;
        const [x, y] = [el.scrollLeft, el.scrollTop];
        if (d.mode === 'height') return; // the layer would grow without end
        el.scrollLeft += push(p.clientX, r.left + head, r.left + el.clientWidth);
        if (d.mode === 'move' || d.mode === 'box') el.scrollTop += push(p.clientY, r.top + 26, r.top + el.clientHeight);
        if (el.scrollLeft !== x || el.scrollTop !== y) latestMove.current(p);
      };
      roll.current = requestAnimationFrame(tick);
    }
    move(e);
  }

  function up(e: React.PointerEvent) {
    cancelAnimationFrame(roll.current);
    pointer.current = null;
    scroller.current!.classList.remove('is-seeking');
    const d = drag.current;
    if (d?.mode === 'box' && !box && !d.add.length) { ed.setSelected(null); engine.seek(Math.min(timeAt(e.clientX), ed.total)); }
    // A click on one of several selected clips, without moving it, selects only that one.
    if (d?.mode === 'move' && !ghost && several(d.id)) ed.setSelected(d.id);
    if (d?.mode === 'move' && ghost && going.length > 1) {
      const by = groupBy(ghost);
      const other = ghost.track !== itemById(project, ghost.id)?.track;
      if (by || other) ed.change((p) => moveItems(p, going, by, ghost));
    } else if (d?.mode === 'move' && ghost) {
      const { id, at, track } = ghost;
      ed.change((p) => {
        const item = itemById(p, id);
        return item && (item.at !== at || item.track !== track) ? placeItem(p, { ...item, at, track }) : p;
      });
    }
    drag.current = null;
    setGhost(null);
    setBox(null);
    setSnapAt(null);
    ed.settle();
  }

  const grab = (e: React.PointerEvent, next: Drag) => {
    e.stopPropagation();
    drag.current = next;
    pointer.current = { clientX: e.clientX, clientY: e.clientY, fromX: e.clientX, fromY: e.clientY, moved: false };
    if (next.mode === 'seek') scroller.current!.classList.add('is-seeking');
    scroller.current!.setPointerCapture(e.pointerId);
  };

  function clipDown(e: React.PointerEvent, item: Item, locked: boolean) {
    if (e.button) return;
    e.stopPropagation();
    const time = timeAt(e.clientX);
    if (ed.tool === 'cut') return ed.splitOne(item.id, time);
    // With a finger the first tap selects; only a selected clip is dragged, so the timeline can still be scrolled.
    if (e.pointerType === 'touch' && ed.selected !== item.id) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return ed.toggleSelected(item.id);
    if (!several(item.id)) ed.setSelected(item.id);
    if (movers(item.id).some((id) => { const i = itemById(project, id)!; return i.link && i.link === item.link && isLocked(project, i); }) && !locked) return ed.say('A linked clip is on a locked layer');
    if (!locked) grab(e, { mode: 'move', id: item.id, grab: time - item.at, x: e.clientX, y: e.clientY });
  }

  function openMenu(e: React.MouseEvent, track: string, clip?: string) {
    e.preventDefault();
    e.stopPropagation();
    if (drag.current) return;
    if (clip && !ed.selection.includes(clip)) ed.setSelected(clip);
    setMenu({ x: e.clientX, y: e.clientY, time: timeAt(e.clientX), track, clip, page: e.currentTarget.ownerDocument });
  }

  function drop(e: React.DragEvent) {
    const id = e.dataTransfer.getData('text/x-media');
    const files = [...e.dataTransfer.files];
    if (!id && !files.length) return;
    e.preventDefault();
    e.stopPropagation();
    const at = snap(timeAt(e.clientX), null);
    setSnapAt(null);
    if (id) {
      const m = ed.library.find((x) => x.id === id);
      if (m) ed.addMedia(id, at, trackAt(e.clientY, m.kind === 'audio' ? 'audio' : 'video'));
    } else {
      void ed.importFiles(files, { at, track: trackAt(e.clientY, 'video') });
    }
  }

  const partners = withLinks(project, ed.selection);
  const range = ed.view === 'export' && ed.exportWhat === 'range' && variant === 'desktop' ? rangeOf(project) : null;
  const step = STEPS.find((s) => s * zoom >= 70) ?? 3600;
  const first = Math.floor(view.left / zoom / step);
  const marks = Array.from({ length: Math.ceil((view.width + 200) / zoom / step) + 1 }, (_, i) => (first + i) * step).filter((m) => m <= span);

  return (
    <div
      ref={scroller} className={`tl tl--${variant} ${ed.tool === 'cut' ? 'is-cutting' : ''} ${ed.view === 'audio' && variant === 'desktop' ? 'is-sound' : ''} ${settings.film ? '' : 'no-film'} ${settings.waves ? '' : 'no-waves'}`}
      style={{ ['--head' as string]: `${head}px`, ...(settings.rowHeight && { ['--row' as string]: `${settings.rowHeight}px` }) }}
      onScroll={() => { look(); showHead(); }} onPointerMove={onMove} onPointerUp={up} onPointerCancel={up}
      onDragOver={(e) => e.preventDefault()} onDrop={drop}
    >
      <div ref={body} className="tl__body" style={{ width: width + head }}>
        <div className="tl__cornerrow">
          <div className="tl__corner">
            <Pop label="Add layer" className="tl__addlayer" button={<><Icon name="plus" size={14} />{variant === 'desktop' && ' Layer'}</>}>
              {KINDS.map(([kind, name]) => (
                <MenuItem key={kind} icon={KIND_ICON[kind]} onClick={() => ed.change((p) => addTrack(p, kind))}>{name}</MenuItem>
              ))}
            </Pop>
            {variant === 'desktop' && (
              <Pop label="Height of all layers" className="tl__addlayer" button={<Icon name="height" size={13} />}>
                {HEIGHTS.map(([name, height]) => (
                  <MenuItem key={name} active={project.tracks.every((t) => t.height === height)}
                    onClick={() => ed.change((p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, height })) }))}>{name}</MenuItem>
                ))}
              </Pop>
            )}
          </div>
        </div>
        <div className="tl__top">
          <div className="tl__ruler" style={{ width }} onPointerDown={(e) => { grab(e, { mode: 'seek' }); engine.seek(Math.min(timeAt(e.clientX), ed.total)); }}>
            {marks.map((m) => <span key={m} className="tl__mark" style={{ left: m * zoom }}>{label(m, step)}</span>)}
            {range && (
              <span className="tl__range" style={{ left: range.from * zoom, width: (range.to - range.from) * zoom }}>
                {(['from', 'to'] as const).map((side) => (
                  <i key={side} className={`tl__rangeend is-${side}`} title={`${side === 'from' ? 'Start' : 'End'} of the export: ${label(range[side], 0.1)}`} onPointerDown={(e) => { if (!e.button) grab(e, { mode: 'range', side }); }} />
                ))}
              </span>
            )}
            {project.markers.map((m) => (
              <button key={m} type="button" className="tl__marker" style={{ left: m * zoom }} title={`Marker at ${label(m, 0.1)}`}
                aria-label={`Go to marker at ${label(m, 0.1)}`} onPointerDown={(e) => { e.stopPropagation(); engine.seek(m); }} onClick={() => engine.seek(m)} />
            ))}
          </div>
        </div>

        {project.tracks.map((track, index) => (
          <div key={track.id} className={`tl__row tl__row--${track.kind} ${track.hidden ? 'is-hidden' : ''} ${track.locked ? 'is-locked' : ''} ${(track.height ?? 0) >= 56 ? 'is-tall' : ''}`}
            style={track.height ? { height: track.height } : undefined}>
            <Head ed={ed} track={track} index={index} variant={variant}
              onResize={(e) => { if (!e.button) grab(e, { mode: 'height', id: track.id, from: lanes.current.get(track.id)!.offsetHeight, y: e.clientY + scroller.current!.scrollTop }); }} />
            <div
              ref={(el) => { if (el) lanes.current.set(track.id, el); else lanes.current.delete(track.id); }}
              className="tl__lane" style={{ width }} onContextMenu={(e) => openMenu(e, track.id)}
              onPointerDown={(e) => {
                // With a mouse: a box around clips. With a finger the timeline scrolls.
                if (e.button || e.pointerType !== 'mouse' || e.target !== e.currentTarget) return;
                const r = body.current!.getBoundingClientRect();
                grab(e, { mode: 'box', x: e.clientX - r.left, y: e.clientY - r.top, add: e.ctrlKey || e.shiftKey ? ed.selection : [] });
              }}
              onClick={(e) => { if (e.target === e.currentTarget) { ed.setSelected(null); engine.seek(Math.min(timeAt(e.clientX), ed.total)); } }}
            >
              {project.items.filter((i) => (ghost?.id === i.id ? ghost.track : i.track) === track.id).map((i) => (
                <Clip key={i.id} item={i} at={!ghost || !going.includes(i.id) || track.locked ? i.at : going.length > 1 ? i.at + groupBy(ghost) : ghost.at}
                  zoom={zoom} view={view} moving={going.includes(i.id)} height={track.height ?? (settings.rowHeight || 40)} linked={!ed.selection.includes(i.id) && partners.includes(i.id)}
                  onMenu={(e) => openMenu(e, track.id, i.id)}
                  media={ed.media.find((m) => m.id === i.media)} selected={ed.selection.includes(i.id)} alone={ed.selection.length === 1} locked={track.locked} mobile={variant === 'mobile'} sound={ed.view === 'audio' && variant === 'desktop' ? ed : undefined}
                  onDown={(e) => clipDown(e, i, track.locked)} onTap={() => { if (ed.tool !== 'cut') ed.setSelected(i.id); }}
                  onKey={(at) => { ed.setSelected(i.id); engine.pause(); engine.seek(i.at + at); }}
                  onEdge={(e, side) => { if (!e.button) grab(e, { mode: side, id: i.id }); }} />
              ))}
            </div>
          </div>
        ))}

        {box && <div className="tl__box" style={box} />}
        {snapAt !== null && snapAt * zoom >= (scroller.current?.scrollLeft ?? 0) && <div className="tl__snap" style={{ left: head + snapAt * zoom }} />}
        <div className="tl__clipper"><div ref={playhead} className="tl__playhead"><span className="tl__knob" onPointerDown={(e) => { if (!e.button) grab(e, { mode: 'seek' }); }}><span ref={clock} className="tl__clock" /></span></div></div>
      </div>
      {menu && (
        <Menu label={menu.clip ? 'Clip' : 'Layer'} at={{ left: menu.x, top: menu.y, bottom: menu.y }} page={menu.page} onClose={() => setMenu(null)}>
          {menu.clip ? <ClipMenu ed={ed} time={menu.time} /> : (
            <>
              <MenuItem icon="plus" onClick={() => { engine.seek(Math.min(menu.time, ed.total)); ed.paste(); }}>Paste here</MenuItem>
              <MenuItem icon="shrink" disabled={closeGapAt(project, menu.track, menu.time) === project} onClick={() => ed.change((p) => closeGapAt(p, menu.track, menu.time))}>Close this gap</MenuItem>
              <MenuItem icon="cursor" disabled={!project.items.some((i) => i.track === menu.track)} onClick={() => ed.select(project.items.filter((i) => i.track === menu.track).map((i) => i.id))}>Select all clips of this layer</MenuItem>
            </>
          )}
        </Menu>
      )}
    </div>
  );
}

/** Right-click on a clip. It works on everything that is selected. */
function ClipMenu({ ed, time }: { ed: Editor; time: number }) {
  const { item } = ed;
  if (!item) return null;
  const one = ed.selection.length < 2;
  const sound = item.type === 'video' || item.type === 'audio';
  const inside = time > item.at && time < endOf(item);
  return (
    <>
      <MenuItem icon="split" disabled={!one || !inside} onClick={() => ed.splitOne(item.id, time)}>Cut here</MenuItem>
      <MenuItem icon="split" onClick={ed.split}>Cut at the playhead (S)</MenuItem>
      <hr />
      <MenuItem icon="copy" onClick={ed.copy}>Copy (Ctrl + C)</MenuItem>
      <MenuItem icon="copy" onClick={ed.duplicate}>Duplicate (Ctrl + D)</MenuItem>
      <MenuItem icon={ed.linked ? 'unlink' : 'link'} disabled={one && !ed.linked} onClick={ed.link}>{ed.linked ? 'Unlink' : 'Link'} (Ctrl + L)</MenuItem>
      {!one && <MenuItem icon="merge" disabled={!!ed.working} onClick={() => void ed.merge()}>Merge into one clip</MenuItem>}
      {one && item.merged && <MenuItem icon="unmerge" onClick={ed.takeApart}>Take apart</MenuItem>}
      <hr />
      {one && item.type === 'video' && <MenuItem icon="freeze" onClick={() => void ed.freeze()}>Freeze at the playhead (F)</MenuItem>}
      {one && sound && <MenuItem icon="reverse" disabled={!!ed.working} onClick={() => void ed.reverse()}>{item.forward ? 'Play forward' : 'Reverse'}</MenuItem>}
      {one && item.type === 'video' && <MenuItem icon="detach" onClick={ed.detach}>Put sound on its own layer</MenuItem>}
      {sound && <MenuItem icon={item.volume ? 'mute' : 'volume'} onClick={() => ed.editAll({ volume: item.volume ? 0 : 1 }, (i) => i.type === 'video' || i.type === 'audio')}>{item.volume ? 'Mute' : 'Unmute'}</MenuItem>}
      <MenuItem icon="trash" onClick={() => ed.remove(false)}>Delete</MenuItem>
      <MenuItem icon="shrink" onClick={() => ed.remove(true)}>Delete and close the gap</MenuItem>
    </>
  );
}

function Head({ ed, track, index, variant, onResize }: { ed: Editor; track: Track; index: number; variant: 'desktop' | 'mobile'; onResize(e: React.PointerEvent): void }) {
  const own = ed.project.items.filter((i) => i.track === track.id);
  const only = isOnly(ed.project, track.id);
  const set = (patch: Partial<Track>) => ed.change((p) => updateTrack(p, track.id, patch));
  const sound = track.kind === 'audio' || track.kind === 'video';
  const toggle = (key: 'locked' | 'hidden' | 'muted', icon: string, on: string, off: string) => (
    <button type="button" className={`ibtn ${track[key] ? 'is-off' : ''}`} aria-pressed={track[key]}
      aria-label={`${track[key] ? off : on} ${track.name}`} title={`${track[key] ? off : on} ${track.name}`} onClick={() => set({ [key]: !track[key] })}>
      <Icon name={icon} size={14} />
    </button>
  );
  return (
    <div className="tl__head">
      {variant === 'desktop' && (
        <>
          {toggle('locked', track.locked ? 'lock' : 'unlock', 'Lock', 'Unlock')}
          {track.kind === 'audio' ? <span className="ibtn" /> : toggle('hidden', track.hidden ? 'eyeOff' : 'eye', 'Hide', 'Show')}
          {sound ? toggle('muted', track.muted ? 'mute' : 'volume', 'Mute', 'Unmute') : <span className="ibtn" />}
        </>
      )}
      <Pop label={`Options for ${track.name}`} className="ibtn" button={<Icon name={KIND_ICON[track.kind]} size={variant === 'desktop' ? 14 : 18} />}>
        <input className="pop__name" aria-label="Name of the layer" defaultValue={track.name} maxLength={40}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
          onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== track.name) set({ name }); }} />
        {variant === 'mobile' && (
          <>
            <MenuItem icon="lock" onClick={() => set({ locked: !track.locked })}>{track.locked ? 'Unlock' : 'Lock'}</MenuItem>
            {track.kind !== 'audio' && <MenuItem icon="eye" onClick={() => set({ hidden: !track.hidden })}>{track.hidden ? 'Show' : 'Hide'}</MenuItem>}
            {sound && <MenuItem icon="volume" onClick={() => set({ muted: !track.muted })}>{track.muted ? 'Unmute' : 'Mute'}</MenuItem>}
          </>
        )}
        <div className="pop__row" role="group" aria-label="Height">
          {HEIGHTS.map(([name, height]) => <button key={name} type="button" className={track.height === height ? 'is-active' : ''} onClick={() => set({ height })}>{name}</button>)}
        </div>
        <MenuItem icon={only ? 'eye' : 'eyeOff'} disabled={ed.project.tracks.length < 2} onClick={() => ed.change((p) => onlyTrack(p, track.id))}>{only ? 'Show all layers' : 'Show only this layer'}</MenuItem>
        <MenuItem icon="cursor" disabled={!own.length} onClick={() => ed.select(own.map((i) => i.id))}>Select all clips</MenuItem>
        <MenuItem icon="shrink" disabled={!own.length || track.locked} onClick={() => ed.change((p) => closeGaps(p, track.id))}>Close all gaps</MenuItem>
        <MenuItem icon="copy" onClick={() => ed.change((p) => copyTrack(p, track.id))}>Duplicate layer</MenuItem>
        <hr />
        <MenuItem icon="up" disabled={index === 0} onClick={() => ed.change((p) => moveTrack(p, track.id, -1))}>Move up</MenuItem>
        <MenuItem icon="down" disabled={index === ed.project.tracks.length - 1} onClick={() => ed.change((p) => moveTrack(p, track.id, 1))}>Move down</MenuItem>
        <MenuItem icon="trash" disabled={track.locked} onClick={() => ed.change((p) => removeTrack(p, track.id))}>Delete layer</MenuItem>
      </Pop>
      {variant === 'desktop' && <span className="tl__name" title={track.name}>{track.name}</span>}
      <span className="tl__resize" title="Drag to change the height, double-click for the normal height" data-resize={track.name}
        onPointerDown={onResize} onDoubleClick={() => set({ height: undefined })} />
    </div>
  );
}

function Clip({ item, at, zoom, view, moving, media, selected, alone, locked, mobile, sound, height, linked, onDown, onTap, onKey, onEdge, onMenu }: {
  item: Item; at: number; zoom: number; view: { left: number; width: number }; moving: boolean; media?: Media; selected: boolean; alone: boolean; locked: boolean; mobile: boolean; sound?: Editor; height: number; linked: boolean;
  onMenu(e: React.MouseEvent): void; onDown(e: React.PointerEvent): void; onTap(): void; onKey(at: number): void; onEdge(e: React.PointerEvent, side: 'l' | 'r'): void;
}) {
  const left = at * zoom;
  const width = Math.max(4, lengthOf(item) * zoom);
  // The visible part of this clip, in its own pixels.
  const from = clamp(view.left - 100 - left, 0, width);
  const to = clamp(view.left + view.width + 300 - left, 0, width);
  const picture = item.type === 'video' || item.type === 'image';
  const name = item.text?.content.split('\n')[0] || item.name;
  return (
    <div
      className={`clip clip--${item.type === 'image' ? 'video' : item.type} ${selected ? 'is-selected' : ''} ${moving ? 'is-moving' : ''} ${linked ? 'is-linked' : ''}`} onContextMenu={onMenu}
      style={{ left, width }} data-item={item.id} title={name} onPointerDown={onDown} onClick={(e) => { e.stopPropagation(); if ((e.nativeEvent as PointerEvent).pointerType !== 'mouse') onTap(); }}
    >
      {picture && to > from && <Film item={item} media={media} zoom={zoom} from={from} to={to} height={height} />}
      {(item.type === 'audio' || item.type === 'video') && to > from && !!media?.peaks.length && <Wave item={item} peaks={media.peaks} zoom={zoom} from={from} to={to} />}
      {item.type === 'text' || item.type === 'effect' ? (
        <span className="clip__label"><span className="clip__ico"><Icon name={KIND_ICON[item.type]} size={12} /></span><span className="clip__text">{name}</span></span>
      ) : (!mobile || item.type === 'audio') && <span className="clip__tag">{name}{item.ramp ? ' · ramp' : item.speed !== 1 && ` · ${Math.round(item.speed * 100) / 100}×`}</span>}
      {item.link && <span className="clip__link" title="Linked"><Icon name="link" size={11} /></span>}
      {item.tIn && <span className="clip__fade" style={{ width: Math.min(width, item.tIn.seconds * zoom) }} />}
      {item.tOut && <span className="clip__fade clip__fade--out" style={{ width: Math.min(width, item.tOut.seconds * zoom) }} />}
      {sound && (item.type === 'audio' || item.type === 'video') && to > from && <VolumeLine ed={sound} item={item} zoom={zoom} from={from} to={to} locked={locked} />}
      {(item.auto || item.ramp) && keyTimes(item, sound && Object.keys(item.auto ?? {}).filter((path) => path !== 'volume')).map((at) => at > -0.001 && at * zoom <= width + 0.5 && (
        <button key={at} type="button" className="clip__key" style={{ left: at * zoom }} title="Keyframe" aria-label={`Keyframe at ${label(item.at + at, 0.1)}`}
          onPointerDown={(e) => { if (!e.button) { e.stopPropagation(); onKey(Math.min(at, lengthOf(item) - 0.001)); } }} onClick={(e) => e.stopPropagation()} />
      ))}
      {selected && alone && !locked && (
        <>
          <span className="clip__handle clip__handle--l" onPointerDown={(e) => onEdge(e, 'l')} />
          <span className="clip__handle clip__handle--r" onPointerDown={(e) => onEdge(e, 'r')} />
        </>
      )}
    </div>
  );
}

function Film({ item, media, zoom, from, to, height }: { item: Item; media?: Media; zoom: number; from: number; to: number; height: number }) {
  if (!media?.frames.length) return null;
  // On a higher layer the pictures are wider too, so less of them is cut off.
  const TILE = Math.round(clamp(height * (media.width / media.height || 1), 56, 240));
  const tiles = [];
  for (let i = Math.floor(from / TILE); i * TILE < to; i++) {
    const time = sourceAt(item, ((i + 0.5) * TILE) / zoom);
    const n = media.duration ? clamp(Math.floor((time / media.duration) * media.frames.length), 0, media.frames.length - 1) : 0;
    tiles.push(<img key={i} src={media.frames[n]} alt="" draggable={false} style={{ left: i * TILE, width: TILE }} />);
  }
  return <span className="clip__film">{tiles}</span>;
}

function Wave({ item, peaks, zoom, from, to }: { item: Item; peaks: number[]; zoom: number; from: number; to: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = Math.ceil(to - from);
  const { start, speed, volume, type, ramp } = item;
  useEffect(() => {
    const canvas = ref.current!;
    canvas.width = width;
    canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = token('--wave');
    for (let x = 0; x < width; x += 3) {
      const a = Math.floor(sourceAt(item, (from + x) / zoom) * PEAKS_PER_SECOND);
      const perBar = sourceAt(item, (from + x + 3) / zoom) * PEAKS_PER_SECOND - a;
      let top = 0;
      for (let i = a; i < a + Math.max(1, perBar); i++) top = Math.max(top, peaks[i] ?? 0);
      const h = Math.max(1, Math.min(1, top * volume) * 32);
      ctx.fillRect(x, 16 - h / 2, 2, h);
    }
  }, [width, from, peaks, zoom, start, speed, volume, type, ramp]);
  return <canvas ref={ref} className="clip__wave" style={{ left: from, width }} />;
}

function label(s: number, step: number) {
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${String(m).padStart(2, '0')}:${step < 1 ? sec.toFixed(step < 0.5 && step !== 0.1 ? 2 : 1).padStart(step < 0.5 && step !== 0.1 ? 5 : 4, '0') : String(Math.round(sec)).padStart(2, '0')}`;
}
