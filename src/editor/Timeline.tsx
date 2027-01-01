// The timeline, shared by desktop and phone. Pointer events cover mouse and touch.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '../components/Icon';
import { PEAKS_PER_SECOND, type Media } from '../model/media';
import { addTrack, chapterTime, clamp, closeGapAt, closeGaps, copyTrack, endOf, HIGHEST, insertItems, isLocked, removeChapter, updateChapter, isOnly, type Item, itemById, keyTimes, kindFor, lengthOf, LOWEST, moveTrack, onlyTrack, removeTrack, sourceAt, spansOf, totalLength, type Track, type TrackKind, trimLinked, updateTrack, withLinks } from '../model/project';
import { filmed } from '../model/speakers';
import { rangeOf, setRange } from '../model/output';
import { canSlip, rippleTrim, rollEdit, slideItem, slipItem } from '../model/trims';
import { token } from './look';
import { mediaItem, onTime, type Editor } from './useEditor';
import { VolumeLine } from './VolumeLine';
import { IconButton, Menu, MenuItem, Pop, Range } from './ui';
import { copyChapters } from './chapters';
import { SyncDialog, SyncDoubt, VoiceDialog } from './audioPanels';
import { SourceMenu } from './LiveStudio';
import { SpeakerDialog } from './speakerCut';
import { passed, type Clock } from '../features/record';
import { askSilenceCut, canFollow, SilenceCutHost } from '../features/silencecut';
import type { LivePart } from './studioTools';

// Pixels for each second. Far in, one frame is wider than the window; far out, hours fit in it.
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 20000;
const KIND_ICON: Record<TrackKind, string> = { effect: 'sparkles', text: 'text', video: 'film', audio: 'music' };
const KINDS: [TrackKind, string][] = [['video', 'Video layer'], ['text', 'Text layer'], ['effect', 'Effect layer'], ['audio', 'Audio layer']];
const STEPS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600, 7200];
const EDGE = 36; // pixels from the side where a drag starts to scroll
const HEIGHTS = [['Small', 26], ['Normal', undefined], ['Large', 72], ['Very large', 120]] as const;

type Drag =
  | { mode: 'seek' }
  /** `x` and `y` are places in the scrolled content, so the box grows while the timeline scrolls. */
  | { mode: 'box'; x: number; y: number; add: string[] }
  | { mode: 'height'; id: string; from: number; y: number }
  | { mode: 'l' | 'r'; id: string }
  | { mode: 'range'; side: 'from' | 'to' } // an end of the part to export
  | { mode: 'chapter'; id: string } // the start of a chapter
  | { mode: 'move'; id: string; grab: number; x: number; y: number }
  /** The slip and slide tools: `last` is the time of the pointer at the step before. */
  | { mode: 'slip' | 'slide'; id: string; last: number };
interface Point { clientX: number; clientY: number }
interface Ghost { id: string; at: number; track: string }
/**
 * Something dragged in from outside: a file of the library (`media`), something else of the library (`carry`) or files of the computer.
 * For a transition: the clip under the pointer and the end of it that is nearer.
 */
interface Coming { at: number; track?: string; media?: string; carry?: boolean; clip?: string; side?: 'tIn' | 'tOut' }
/** Something of the library, other than a file, that can be dragged to the timeline: a text, effect, sticker, sound, transition. */
export interface Carry {
  /** The clip it makes, to show where it goes. Without it the place is shown as a line. */
  item?: Item;
  /** A transition goes on the clip under the pointer, at the nearer end. */
  transition?: string;
  /** An effect goes on the clip under the pointer. Without one it becomes a layer: `item`. */
  effect?: string;
  /** Puts it there. `track` is the layer under the pointer. */
  drop?(at: number, track?: string): void;
}
/** What is being dragged from the library. The browser does not tell what is dragged before the drop. */
export const carried: { media: string; carry: Carry | null } = { media: '', carry: null };
const OUTSIDE = 600; // pixels beside the visible part where clips are made too, so a scroll finds them ready
const COMING = 'coming'; // the id of the clip that shows where a file of the library will go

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
  const [coming, setComing] = useState<Coming | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [chapterMenu, setChapterMenu] = useState<{ x: number; y: number; id: string; page: Document } | null>(null);
  const [syncing, setSyncing] = useState(false); // the window to sync the selected clips
  const [naming, setNaming] = useState<string | null>(null); // the chapter whose name is typed in the lane
  const [view, setView] = useState({ left: 0, width: 1000 }); // the visible part, so long projects stay fast

  const going = ghost ? movers(ghost.id) : [];
  const comingMedia = coming?.media ? ed.library.find((m) => m.id === coming.media) : undefined;
  const carriedItem = coming?.carry && !coming.clip ? carried.carry?.item : undefined;
  const comingItem = coming && comingMedia ? { ...mediaItem(project, comingMedia, { at: coming.at, track: coming.track, now: engine.time, stillLength: settings.stillLength }), id: COMING }
    : coming && carriedItem ? { ...carriedItem, at: coming.at, track: coming.track ?? '', id: COMING } : null;
  const comingClip = coming?.clip ? itemById(project, coming.clip) : undefined;
  // While something is dragged the layers show how they will be after the drop: clips in the way move to the right.
  const shown = ghost ? insertItems(project, placed(ghost)) : comingItem ? insertItems(project, [comingItem]) : project;
  /** Where the dragged clip starts, shown in the ruler. */
  const dropAt = (ghost || comingItem ? itemById(shown, ghost ? ghost.id : COMING)?.at : undefined) ?? coming?.at;
  const { running } = ed.studio;
  const [liveEnd, setLiveEnd] = useState(0); // how far the recording that runs has come
  // It grows while a clip is dragged to the end, so there is always more room.
  const span = Math.max(ed.total + 5, running ? liveEnd + 10 : 0, totalLength(shown) + 5, (view.width - head) / zoom);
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

  // The recording that runs is followed, as long as its end is in sight.
  useEffect(() => {
    if (!running) return setLiveEnd(0);
    let before = running.at;
    const el = scroller.current;
    const wide = () => (el ? el.clientWidth - head : 0);
    if (el && (before * zoom < el.scrollLeft || before * zoom > el.scrollLeft + wide() - 60)) requestAnimationFrame(() => { el.scrollLeft = before * zoom - wide() * 0.15; });
    const tick = () => {
      const end = running.at + passed(running.clock, performance.now());
      setLiveEnd(end);
      const right = el ? el.scrollLeft + wide() - 30 : 0;
      if (el && before * zoom <= right && end * zoom > right && !drag.current) requestAnimationFrame(() => { el.scrollLeft = end * zoom - wide() * 0.6; });
      before = end;
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [head, running, zoom]);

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

  /** The unlocked layer of this kind nearest to the pointer, for a drop over a layer of another kind. */
  const nearestTrack = (clientY: number, kind: TrackKind) => {
    const gap = (id: string) => { const r = lanes.current.get(id)?.getBoundingClientRect(); return r ? Math.abs(clientY - (r.top + r.bottom) / 2) : Infinity; };
    return project.tracks.filter((t) => t.kind === kind && !t.locked).sort((a, b) => gap(a.id) - gap(b.id))[0]?.id;
  };

  /** Moves a time to the nearest edge, marker or playhead. `length` also tries the other end of a clip. */
  function snap(time: number, own: string | null, length = 0): number {
    const skip = (id: string) => id === own || (!!own && movers(own).includes(id));
    if (!settings.snap) return time;
    const stops = [0, ...project.markers, ...(project.chapters ?? []).filter((c) => c.id !== own).map((c) => c.at), ...(own ? [engine.time] : []), ...project.items.filter((i) => !skip(i.id)).flatMap((i) => [i.at, endOf(i)])];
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
  function movers(id: string) { return withLinks(project, ed.selection.includes(id) ? ed.selection : [id]); }
  const several = (id: string) => ed.selection.length > 1 && ed.selection.includes(id);
  /** How far the whole group can go: the first clip stops at 0. */
  function groupBy(g: Ghost) {
    const first = Math.min(...project.items.filter((i) => going.includes(i.id)).map((i) => i.at));
    return Math.max(-first, g.at - itemById(project, g.id)!.at);
  }
  /** The dragged clips at the place where they would be let go. Clips on locked layers stay. */
  function placed(g: Ghost): Item[] {
    const by = groupBy(g);
    return project.items.filter((i) => going.includes(i.id) && !isLocked(project, i)).map((i) => ({ ...i, at: i.at + by, track: i.id === g.id ? g.track : i.track }));
  }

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
    if (d.mode === 'chapter') { const at = snap(time, d.id); return ed.change((p) => updateChapter(p, d.id, { at }), `${d.id}:chapter`); }
    if (d.mode === 'slip' || d.mode === 'slide') {
      const by = time - d.last;
      d.last = time;
      return ed.change((p) => (d.mode === 'slip' ? slipItem(p, d.id, by) : slideItem(p, d.id, by)), `${d.id}:${d.mode}`);
    }
    const to = snap(time, d.id);
    const side = d.mode as 'l' | 'r';
    const trim = ed.tool === 'ripple' ? rippleTrim : ed.tool === 'roll' ? rollEdit : trimLinked;
    ed.change((p) => trim(p, d.id, side, to), `${d.id}:trim`);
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
    if (d?.mode === 'move' && ghost) {
      // The clips go exactly where the preview showed them. Clips in the way move to the right.
      const list = placed(ghost);
      if (list.some((i) => { const was = itemById(project, i.id); return was && (was.at !== i.at || was.track !== i.track); })) ed.change((p) => insertItems(p, list));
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
    if (locked) return;
    if (ed.tool === 'slip' && !canSlip(item)) return ed.say('Only a video or sound clip without a speed curve can slip');
    if (ed.tool === 'slip' || ed.tool === 'slide') return grab(e, { mode: ed.tool, id: item.id, last: time });
    grab(e, { mode: 'move', id: item.id, grab: time - item.at, x: e.clientX, y: e.clientY });
  }

  function openMenu(e: React.MouseEvent, track: string, clip?: string) {
    e.preventDefault();
    e.stopPropagation();
    if (drag.current) return;
    if (clip && !ed.selection.includes(clip)) ed.setSelected(clip);
    setMenu({ x: e.clientX, y: e.clientY, time: timeAt(e.clientX), track, clip, page: e.currentTarget.ownerDocument });
  }

  /** The unlocked layer under the pointer, of any kind. */
  const laneAt = (clientY: number) => project.tracks.find((t) => {
    const r = lanes.current.get(t.id)?.getBoundingClientRect();
    return !t.locked && r && clientY >= r.top - 3 && clientY <= r.bottom + 3;
  })?.id;

  /** Where a dragged file would go. The start of the clip is at the pointer. Near a side the timeline scrolls. */
  function where(e: React.DragEvent): Coming | null {
    const types = [...e.dataTransfer.types];
    const media = types.includes('text/x-media') ? carried.media : '';
    const m = media ? ed.library.find((x) => x.id === media) : undefined;
    const carry = types.includes('text/x-carry') ? carried.carry : null;
    if (!m && !carry && !types.includes('Files')) return null;
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    const push = (at: number, low: number, high: number) => (at < low + EDGE ? at - low - EDGE : at > high - EDGE ? at - high + EDGE : 0) * 0.7 * settings.edgeSpeed;
    el.scrollLeft += push(e.clientX, r.left + head, r.left + el.clientWidth);
    el.scrollTop += push(e.clientY, r.top + 26, r.top + el.clientHeight);
    if (carry?.transition) {
      const time = timeAt(e.clientX);
      const lane = laneAt(e.clientY);
      const clip = project.items.find((i) => i.track === lane && i.type !== 'audio' && i.type !== 'effect' && i.at <= time && endOf(i) > time);
      if (!clip) return { at: time, carry: true };
      const side = time < clip.at + lengthOf(clip) / 2 ? 'tIn' : 'tOut';
      return { at: side === 'tIn' ? clip.at : endOf(clip), track: lane, carry: true, clip: clip.id, side };
    }
    if (carry?.effect) {
      const time = timeAt(e.clientX);
      const lane = laneAt(e.clientY);
      const clip = project.items.find((i) => i.track === lane && i.type !== 'audio' && i.at <= time && endOf(i) > time);
      if (clip) return { at: clip.at, track: lane, carry: true, clip: clip.id };
    }
    const item = carry?.item;
    const length = m ? (m.kind === 'image' ? settings.stillLength : m.duration) : item ? lengthOf(item) : 0;
    const at = snap(timeAt(e.clientX), null, length);
    const kind = m ? (m.kind === 'audio' ? 'audio' : 'video') : item ? kindFor(item.type) : null;
    const track = (kind ? trackAt(e.clientY, kind) ?? (item ? nearestTrack(e.clientY, kind) : undefined) : laneAt(e.clientY)) ?? coming?.track;
    return { at, track, media: m?.id, carry: !!carry || undefined };
  }

  function dragOver(e: React.DragEvent) {
    const next = where(e);
    if (!next) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (next.at !== coming?.at || next.track !== coming?.track || next.media !== coming?.media || next.clip !== coming?.clip || next.side !== coming?.side) setComing(next);
  }

  function dragLeave(e: React.DragEvent) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setComing(null);
    setSnapAt(null);
  }

  function drop(e: React.DragEvent) {
    const id = e.dataTransfer.getData('text/x-media');
    const files = [...e.dataTransfer.files];
    const carry = e.dataTransfer.types.includes('text/x-carry') ? carried.carry : null;
    const place = where(e) ?? coming;
    setComing(null);
    setSnapAt(null);
    if ((!id && !files.length && !carry) || !place) return;
    e.preventDefault();
    e.stopPropagation();
    if (carry?.transition) {
      if (place.clip && place.side) ed.dropTransition(place.clip, carry.transition, place.side);
      else ed.say('Drop a transition on a video, picture or text clip');
    } else if (carry?.effect && place.clip) ed.addEffectTo(place.clip, carry.effect);
    else if (carry) carry.drop?.(place.at, place.track);
    else if (id) ed.addMedia(id, place.at, place.track, {}, true);
    else void ed.importFiles(files, { at: place.at, track: place.track, insert: true });
  }

  const partners = new Set(withLinks(project, ed.selection));
  const chosen = new Set(ed.selection);
  const files = new Map(ed.media.map((m) => [m.id, m]));
  // Only clips near the visible part are made. A chosen or dragged one always is, because something may hold on to it.
  const [left, right] = [(view.left - OUTSIDE) / zoom, (view.left + view.width + OUTSIDE) / zoom];
  const { ends } = spansOf(shown.items);
  const rows = new Map<string, Item[]>();
  shown.items.forEach((i, n) => {
    if ((i.at > right || ends[n] < left) && !chosen.has(i.id) && !going.includes(i.id) && i.id !== COMING) return;
    const row = rows.get(i.track);
    if (row) row.push(i); else rows.set(i.track, [i]);
  });

  // What a clip can ask for. These stay the same functions, so a clip is only drawn again when it changed itself.
  const newest = useRef<ClipActs>(null!);
  newest.current = {
    menu: (e, i) => openMenu(e, i.track, i.id),
    down: (e, i, locked) => clipDown(e, i, locked),
    tap: (i) => { if (ed.tool !== 'cut') ed.setSelected(i.id); },
    key: (i, at) => { ed.setSelected(i.id); engine.pause(); engine.seek(i.at + at); },
    edge: (e, i, side) => { if (!e.button) grab(e, { mode: side, id: i.id }); },
  };
  const acts = useMemo<ClipActs>(() => ({
    menu: (...a) => newest.current.menu(...a), down: (...a) => newest.current.down(...a), tap: (...a) => newest.current.tap(...a),
    key: (...a) => newest.current.key(...a), edge: (...a) => newest.current.edge(...a),
  }), []);
  const range = ed.view === 'export' && ed.exportWhat === 'range' && variant === 'desktop' ? rangeOf(project) : null;
  const step = STEPS.find((s) => s * zoom >= 70) ?? 14400;
  const first = Math.floor(view.left / zoom / step);
  const marks = Array.from({ length: Math.ceil((view.width + 200) / zoom / step) + 1 }, (_, i) => (first + i) * step).filter((m) => m <= span);

  return (
    <div
      ref={scroller} className={`tl tl--${variant} ${ed.tool === 'cut' ? 'is-cutting' : ''} ${ed.tool === 'slip' || ed.tool === 'slide' ? 'is-sliding' : ''} ${ed.view === 'audio' && variant === 'desktop' ? 'is-sound' : ''} ${settings.film ? '' : 'no-film'} ${settings.waves ? '' : 'no-waves'}`}
      style={{ ['--head' as string]: `${head}px`, ...(settings.rowHeight && { ['--row' as string]: `${settings.rowHeight}px` }) }}
      onScroll={() => { look(); showHead(); }} onPointerMove={onMove} onPointerUp={up} onPointerCancel={up}
      onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}
    >
      <div ref={body} className="tl__body" style={{ width: width + head }}>
        <div className="tl__cornerrow">
          <div className="tl__corner">
            <Pop label="Add layer" className="tl__addlayer" arrow={false} button={<><Icon name="plus" size={14} />{variant === 'desktop' && ' Layer'}</>}>
              {KINDS.map(([kind, name]) => (
                <MenuItem key={kind} icon={KIND_ICON[kind]} onClick={() => ed.change((p) => addTrack(p, kind))}>{name}</MenuItem>
              ))}
            </Pop>
            {variant === 'desktop' && (
              <Pop label="Height of all layers" className="tl__addlayer" arrow={false} button={<Icon name="height" size={13} />}>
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
            {engine.readyParts().map((r) => <span key={r.from} className="tl__ready" style={{ left: r.from * zoom, width: (r.to - r.from) * zoom }} />)}
            {range && (
              <span className="tl__range" style={{ left: range.from * zoom, width: (range.to - range.from) * zoom }}>
                {(['from', 'to'] as const).map((side) => (
                  <i key={side} className={`tl__rangeend is-${side}`} title={`${side === 'from' ? 'Start' : 'End'} of the export: ${label(range[side], 0.1)}`} onPointerDown={(e) => { if (!e.button) grab(e, { mode: 'range', side }); }} />
                ))}
              </span>
            )}
            {dropAt !== undefined && <span className="tl__droptime" style={{ left: dropAt * zoom }}>{label(dropAt, 0.1)}</span>}
            {project.markers.map((m) => (
              <button key={m} type="button" className="tl__marker" style={{ left: m * zoom }} title={`Marker at ${label(m, 0.1)}`}
                aria-label={`Go to marker at ${label(m, 0.1)}`} onPointerDown={(e) => { e.stopPropagation(); engine.seek(m); }} onClick={() => engine.seek(m)} />
            ))}
            {(project.chapters ?? []).map((c, i) => (
              <button key={c.id} type="button" className="tl__chapterflag" style={{ left: c.at * zoom }} title={`Chapter ${i + 1}: ${c.title.trim() || 'Untitled'}`}
                aria-label={`Go to chapter ${i + 1}`} onPointerDown={(e) => { e.stopPropagation(); engine.seek(c.at); }} onClick={() => engine.seek(c.at)}>{i + 1}</button>
            ))}
          </div>
        </div>

        {project.tracks.map((track, index) => (
          <div key={track.id} className={`tl__row tl__row--${track.kind} ${track.hidden ? 'is-hidden' : ''} ${track.locked ? 'is-locked' : ''} ${(track.height ?? 0) >= 56 ? 'is-tall' : ''}`}
            style={track.height ? { height: track.height } : undefined}>
            <Head ed={ed} track={track} index={index} variant={variant} onMenu={(e) => openMenu(e, track.id)}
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
              {(rows.get(track.id) ?? []).map((i) => (
                <Clip key={i.id} item={i} at={i.at}
                  zoom={zoom} view={view} moving={going.includes(i.id) || i.id === COMING} height={track.height ?? (settings.rowHeight || 40)} linked={!chosen.has(i.id) && partners.has(i.id)}
                  media={i.media ? files.get(i.media) : undefined} selected={chosen.has(i.id)} alone={ed.selection.length === 1 && chosen.has(i.id)} locked={track.locked} mobile={variant === 'mobile'} sound={ed.view === 'audio' && variant === 'desktop' ? ed : undefined}
                  clock={i.caption ? engine : undefined} acts={acts} />
              ))}
              {running && ed.studio.parts.filter((x) => x.track === track.id).map((x) => <LiveClip key={x.id} part={x} run={running} zoom={zoom} view={view} height={track.height ?? (settings.rowHeight || 40)} />)}
              {ed.voiceLive?.track === track.id && <LiveVoice takes={ed.voiceTakes} zoom={zoom} />}
              {coming && !comingItem && !coming.clip && coming.track === track.id && <span className="tl__drop" style={{ left: coming.at * zoom }} />}
              {comingClip && !coming?.side && comingClip.track === track.id && <span className="tl__droptrans" style={{ left: comingClip.at * zoom, width: lengthOf(comingClip) * zoom }} />}
              {comingClip && coming?.side && comingClip.track === track.id && (() => {
                const seconds = comingClip[coming.side]?.seconds ?? Math.min(settings.transition, lengthOf(comingClip) / 2);
                const from = coming.side === 'tIn' ? comingClip.at : endOf(comingClip) - seconds;
                return <span className="tl__droptrans" style={{ left: from * zoom, width: seconds * zoom }} />;
              })()}
            </div>
          </div>
        ))}

        {settings.chapterLane && (
          <div className="tl__row tl__row--chapter">
            <div className="tl__head">
              <IconButton icon="chapter" label="Mark a chapter at the playhead (Shift + M)" size={14} onClick={ed.chapter} />
              {variant === 'desktop' && <span className="tl__lanename">Chapters</span>}
              {variant === 'desktop' && <IconButton icon="copy" label="Copy the chapters for YouTube" size={14} disabled={!project.chapters?.length} onClick={() => void copyChapters(ed)} />}
              <IconButton icon="x" label="Hide the chapter lane" size={14} onClick={() => ed.setSettings({ chapterLane: false })} />
            </div>
            <div className="tl__lane" style={{ width }} onDoubleClick={(e) => { if (e.target === e.currentTarget) { engine.seek(Math.min(timeAt(e.clientX), ed.total)); ed.chapter(); } }}
              onClick={(e) => { if (e.target === e.currentTarget) engine.seek(Math.min(timeAt(e.clientX), ed.total)); }}>
              {!project.chapters?.length && <span className="tl__lanehint">Move the playhead and press the flag or Shift + M to mark a chapter</span>}
              {(project.chapters ?? []).map((c, i, all) => {
                const end = all[i + 1]?.at ?? Math.max(ed.total, c.at + 1);
                const name = c.title.trim() || 'Untitled';
                return (
                  <div key={c.id} className={`chapter ${naming === c.id ? 'is-naming' : ''}`} style={{ left: c.at * zoom, width: Math.max(4, (end - c.at) * zoom) }}
                    title={`${chapterTime(c.at)} ${name}. Double-click to rename, drag the left edge to move`}
                    onClick={(e) => { e.stopPropagation(); engine.seek(c.at); }} onDoubleClick={(e) => { e.stopPropagation(); setNaming(c.id); }}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setChapterMenu({ x: e.clientX, y: e.clientY, id: c.id, page: e.currentTarget.ownerDocument }); }}>
                    <span className="chapter__edge" title="Drag to move the start" onPointerDown={(e) => { if (!e.button) grab(e, { mode: 'chapter', id: c.id }); }} />
                    <span className="chapter__num">{i + 1}</span>
                    {naming === c.id ? (
                      <input className="chapter__input" aria-label="Name of the chapter" defaultValue={c.title} maxLength={100} autoFocus
                        onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}
                        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(null); }}
                        onBlur={(e) => { const title = e.target.value.trim(); if (naming === c.id && title !== c.title) ed.change((p) => updateChapter(p, c.id, { title })); setNaming(null); }} />
                    ) : <span className="chapter__name">{name}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {box && <div className="tl__box" style={box} />}
        {snapAt !== null && snapAt * zoom >= (scroller.current?.scrollLeft ?? 0) && <div className="tl__snap" style={{ left: head + snapAt * zoom }} />}
        <div className="tl__clipper"><div ref={playhead} className="tl__playhead"><span className="tl__knob" onPointerDown={(e) => { if (!e.button) grab(e, { mode: 'seek' }); }}><span ref={clock} className="tl__clock" /></span></div></div>
      </div>
      {menu && (
        <Menu label={menu.clip ? 'Clip' : 'Layer'} at={{ left: menu.x, top: menu.y, bottom: menu.y }} page={menu.page} onClose={() => setMenu(null)}>
          {menu.clip ? <ClipMenu ed={ed} time={menu.time} onSync={() => setSyncing(true)} /> : (
            <>
              <MenuItem icon="plus" onClick={() => { engine.seek(Math.min(menu.time, ed.total)); ed.paste(); }}>Paste here</MenuItem>
              <MenuItem icon="shrink" disabled={closeGapAt(project, menu.track, menu.time) === project} onClick={() => ed.change((p) => closeGapAt(p, menu.track, menu.time))}>Close this gap</MenuItem>
              <MenuItem icon="cursor" disabled={!project.items.some((i) => i.track === menu.track)} onClick={() => ed.select(project.items.filter((i) => i.track === menu.track).map((i) => i.id))}>Select all clips of this layer</MenuItem>
              <hr />
              <MenuItem icon="trash" disabled={!!project.tracks.find((t) => t.id === menu.track)?.locked} onClick={() => ed.change((p) => removeTrack(p, menu.track))}>Delete layer</MenuItem>
              <MenuItem icon="trash" disabled={!project.tracks.some((t) => !t.locked && !project.items.some((i) => i.track === t.id))} onClick={() => ed.change((p) => ({ ...p, tracks: p.tracks.filter((t) => t.locked || p.items.some((i) => i.track === t.id)) }))}>Delete all empty layers</MenuItem>
            </>
          )}
        </Menu>
      )}
      {chapterMenu && (() => {
        const c = project.chapters?.find((x) => x.id === chapterMenu.id);
        return c && (
          <Menu label="Chapter" at={{ left: chapterMenu.x, top: chapterMenu.y, bottom: chapterMenu.y }} page={chapterMenu.page} onClose={() => setChapterMenu(null)}>
            <MenuItem icon="pencil" onClick={() => setNaming(c.id)}>Rename</MenuItem>
            <MenuItem icon="pencil" onClick={() => ed.setChapterNew(c.id)}>Edit in the chapter list</MenuItem>
            <MenuItem icon="target" onClick={() => ed.change((p) => updateChapter(p, c.id, { at: engine.time }))}>Move start to the playhead</MenuItem>
            <MenuItem icon="copy" onClick={() => void copyChapters(ed)}>Copy all for YouTube</MenuItem>
            <hr />
            <MenuItem icon="trash" onClick={() => ed.change((p) => removeChapter(p, c.id))}>Delete chapter</MenuItem>
          </Menu>
        );
      })()}
      {syncing && <SyncDialog ed={ed} onClose={() => setSyncing(false)} />}
      {ed.studio.asking && <SpeakerDialog ed={ed} onClose={() => ed.studio.setAsking(false)} />}
      <SilenceCutHost ed={ed} />
      {ed.doubt && <SyncDoubt ed={ed} doubt={ed.doubt} />}
      {ed.voiceAsk && <VoiceDialog ed={ed} onClose={() => ed.setVoiceAsk(false)} />}
    </div>
  );
}

/** Right-click on a clip. It works on everything that is selected. */
function ClipMenu({ ed, time, onSync }: { ed: Editor; time: number; onSync(): void }) {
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
      {!one && (
        <>
          <hr />
          <MenuItem icon="magnet" onClick={onSync}>Sync clips…</MenuItem>
          <hr />
        </>
      )}
      {!one && <MenuItem icon="merge" disabled={!!ed.working} onClick={() => void ed.merge()}>Merge into one clip</MenuItem>}
      {one && item.merged && <MenuItem icon="unmerge" onClick={ed.takeApart}>Take apart</MenuItem>}
      {one && canFollow(item) && <MenuItem icon="scissors" disabled={!!ed.working} onClick={() => askSilenceCut(item.id)}>Cut by silence…</MenuItem>}
      <hr />
      {one && (
        <>
          <span className="pop__title">Save as preset</span>
          {item.type !== 'audio' && <MenuItem icon="film" onClick={() => void ed.presets.keep('look')}>Clip look</MenuItem>}
          {item.type === 'audio' && <MenuItem icon="sound" onClick={() => void ed.presets.keep('look')}>Sound settings</MenuItem>}
          {item.type === 'text' && <MenuItem icon="text" onClick={() => void ed.presets.keep('text')}>Text style</MenuItem>}
          {item.type !== 'audio' && <MenuItem icon="sparkles" onClick={() => void ed.presets.keep('effects')}>Effects</MenuItem>}
          <MenuItem icon="bookmark" onClick={() => void ed.presets.keep('clip')}>Whole clip</MenuItem>
          <hr />
        </>
      )}
      {one && item.type === 'video' && <MenuItem icon="freeze" onClick={() => void ed.freeze()}>Freeze at the playhead (F)</MenuItem>}
      {one && sound && <MenuItem icon="reverse" disabled={!!ed.working} onClick={() => void ed.reverse()}>{item.forward ? 'Play forward' : 'Reverse'}</MenuItem>}
      {one && item.type === 'video' && <MenuItem icon="detach" onClick={ed.detach}>Put sound on its own layer</MenuItem>}
      {sound && <MenuItem icon={item.volume ? 'mute' : 'volume'} onClick={() => ed.editAll({ volume: item.volume ? 0 : 1 }, (i) => i.type === 'video' || i.type === 'audio')}>{item.volume ? 'Mute' : 'Unmute'}</MenuItem>}
      <MenuItem icon="trash" onClick={() => ed.remove(false)}>Delete, keep the space (Delete)</MenuItem>
      <MenuItem icon="shrink" onClick={() => ed.remove(true)}>Delete and move later clips up (Backspace)</MenuItem>
    </>
  );
}

function Head({ ed, track, index, variant, onResize, onMenu }: { ed: Editor; track: Track; index: number; variant: 'desktop' | 'mobile'; onResize(e: React.PointerEvent): void; onMenu(e: React.MouseEvent): void }) {
  const own = ed.project.items.filter((i) => i.track === track.id);
  const only = isOnly(ed.project, track.id);
  const [linking, setLinking] = useState<{ at: DOMRect; page: Document } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const { source } = track;
  const there = source && ed.studio.sources.some((s) => s.id === source.device && s.state !== 'failed');
  const set = (patch: Partial<Track>) => ed.change((p) => updateTrack(p, track.id, patch));
  const sound = track.kind === 'audio' || track.kind === 'video';
  const toggle = (key: 'locked' | 'hidden' | 'muted', icon: string, on: string, off: string) => (
    <button type="button" className={`ibtn ${track[key] ? 'is-off' : ''}`} aria-pressed={track[key]}
      aria-label={`${track[key] ? off : on} ${track.name}`} title={`${track[key] ? off : on} ${track.name}`} onClick={() => set({ [key]: !track[key] })}>
      <Icon name={icon} size={14} />
    </button>
  );
  return (
    <div className="tl__head" ref={box} onContextMenu={onMenu}>
      {variant === 'desktop' && (
        <>
          {toggle('locked', track.locked ? 'lock' : 'unlock', 'Lock', 'Unlock')}
          {track.kind === 'audio' ? <span className="ibtn" /> : toggle('hidden', track.hidden ? 'eyeOff' : 'eye', 'Hide', 'Show')}
          {sound ? toggle('muted', track.muted ? 'mute' : 'volume', 'Mute', 'Unmute') : <span className="ibtn" />}
        </>
      )}
      <Pop label={`Options for ${track.name}`} className="ibtn" arrow={false} button={<><Icon name={KIND_ICON[track.kind]} size={variant === 'desktop' ? 14 : 18} />{source && <i className={`tl__source ${there ? 'is-there' : ''}`} title={`Records from ${source.name}${there ? '' : ', not connected'}`} />}</>}>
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
        {sound && !track.cut && <MenuItem icon="live" disabled={!!ed.studio.running} onClick={() => setLinking({ at: box.current!.getBoundingClientRect(), page: box.current!.ownerDocument })}>{source ? `Records from ${source.name}…` : 'Record from a device…'}</MenuItem>}
        {(track.cut || track.source?.picture) && <MenuItem icon="split" disabled={!!ed.studio.running || !!ed.working || filmed(ed.project).length < 2} onClick={() => ed.studio.setAsking(true)}>Cut by who speaks…</MenuItem>}
        <MenuItem icon={only ? 'eye' : 'eyeOff'} disabled={ed.project.tracks.length < 2} onClick={() => ed.change((p) => onlyTrack(p, track.id))}>{only ? 'Show all layers' : 'Show only this layer'}</MenuItem>
        <MenuItem icon="cursor" disabled={!own.length} onClick={() => ed.select(own.map((i) => i.id))}>Select all clips</MenuItem>
        <MenuItem icon="shrink" disabled={!own.length || track.locked} onClick={() => ed.change((p) => closeGaps(p, track.id))}>Close all gaps</MenuItem>
        <MenuItem icon="copy" onClick={() => ed.change((p) => copyTrack(p, track.id))}>Duplicate layer</MenuItem>
        <hr />
        <MenuItem icon="up" disabled={index === 0} onClick={() => ed.change((p) => moveTrack(p, track.id, -1))}>Move up</MenuItem>
        <MenuItem icon="down" disabled={index === ed.project.tracks.length - 1} onClick={() => ed.change((p) => moveTrack(p, track.id, 1))}>Move down</MenuItem>
        <MenuItem icon="trash" disabled={track.locked} onClick={() => ed.change((p) => removeTrack(p, track.id))}>Delete layer</MenuItem>
      </Pop>
      {linking && <SourceMenu ed={ed} track={track} {...linking} onClose={() => setLinking(null)} />}
      {variant === 'desktop' && sound && ed.view === 'audio' && (
        <span className="tl__gain"><Range label={`Layer volume: ${track.name}`} title="Volume of the layer. Double-click for normal" max={2} step={0.01} value={track.volume ?? 1}
          onChange={(volume) => ed.change((p) => updateTrack(p, track.id, { volume }), `${track.id}:volume`)} onReset={() => set({ volume: undefined })} /></span>
      )}
      {/* A layer that records from a source shows the name of that source, so you see which camera is on which layer. */}
      {variant === 'desktop' && <span className="tl__name" title={source ? `${source.name} on ${track.name}` : track.name}>{source ? source.name : track.name}</span>}
      <span className="tl__resize" title="Drag to change the height, double-click for the normal height" data-resize={track.name}
        onPointerDown={onResize} onDoubleClick={() => set({ height: undefined })} />
    </div>
  );
}

interface ClipActs {
  menu(e: React.MouseEvent, item: Item): void; down(e: React.PointerEvent, item: Item, locked: boolean): void; tap(item: Item): void;
  key(item: Item, at: number): void; edge(e: React.PointerEvent, item: Item, side: 'l' | 'r'): void;
}

const Clip = memo(function Clip({ item, at, zoom, view, moving, media, selected, alone, locked, mobile, sound, height, linked, clock, acts }: {
  item: Item; at: number; zoom: number; view: { left: number; width: number }; moving: boolean; media?: Media; selected: boolean; alone: boolean; locked: boolean; mobile: boolean; sound?: Editor; height: number; linked: boolean;
  /** Only for subtitles: lights the one under the playhead. */ clock?: Editor['engine']; acts: ClipActs;
}) {
  const now = useSyncExternalStore((fn) => (clock ? onTime(clock, fn) : () => {}), () => !!clock && clock.time >= item.at - 1e-3 && clock.time < endOf(item) - 1e-3);
  const left = at * zoom;
  const width = Math.max(4, lengthOf(item) * zoom);
  // The visible part of this clip, in its own pixels.
  const from = clamp(view.left - 100 - left, 0, width);
  const to = clamp(view.left + view.width + 300 - left, 0, width);
  const picture = item.type === 'video' || item.type === 'image';
  const name = item.text?.content.split('\n')[0] || item.name;
  return (
    <div
      className={`clip clip--${item.type === 'image' ? 'video' : item.type} ${selected ? 'is-selected' : ''} ${moving ? 'is-moving' : ''} ${linked ? 'is-linked' : ''} ${now ? 'is-now' : ''} ${item.silent ? 'is-silent' : ''}`} onContextMenu={(e) => acts.menu(e, item)}
      style={{ left, width }} data-item={item.id} title={name} onPointerDown={(e) => acts.down(e, item, locked)} onClick={(e) => { e.stopPropagation(); if ((e.nativeEvent as PointerEvent).pointerType !== 'mouse') acts.tap(item); }}
    >
      {picture && to > from && <Film item={item} media={media} zoom={zoom} from={from} to={to} height={height} />}
      {(item.type === 'audio' || item.type === 'video') && to > from && !!media?.peaks.length && <Wave item={item} peaks={media.peaks} sides={media.sides} zoom={zoom} from={from} to={to} />}
      {item.type === 'text' || item.type === 'effect' ? (
        <span className="clip__label"><span className="clip__ico"><Icon name={KIND_ICON[item.type]} size={12} /></span><span className="clip__text">{name}</span></span>
      ) : (!mobile || item.type === 'audio') && <span className="clip__tag">{name}{item.ramp ? ' · ramp' : Math.abs(item.speed - 1) > 0.001 && ` · ${Math.round(item.speed * 100) / 100}×`}</span>}
      {item.link && <span className="clip__link" title="Linked"><Icon name="link" size={11} /></span>}
      {item.tIn && <span className="clip__fade" style={{ width: Math.min(width, item.tIn.seconds * zoom) }} />}
      {item.tOut && <span className="clip__fade clip__fade--out" style={{ width: Math.min(width, item.tOut.seconds * zoom) }} />}
      {sound && (item.type === 'audio' || item.type === 'video') && to > from && <VolumeLine ed={sound} item={item} zoom={zoom} from={from} to={to} locked={locked} />}
      {(item.auto || item.ramp) && keyTimes(item, sound && Object.keys(item.auto ?? {}).filter((path) => path !== 'volume')).map((at) => at > -0.001 && at * zoom <= width + 0.5 && (
        <button key={at} type="button" className="clip__key" style={{ left: at * zoom }} title="Keyframe" aria-label={`Keyframe at ${label(item.at + at, 0.1)}`}
          onPointerDown={(e) => { if (!e.button) { e.stopPropagation(); acts.key(item, Math.min(at, lengthOf(item) - 0.001)); } }} onClick={(e) => e.stopPropagation()} />
      ))}
      {selected && alone && !locked && (
        <>
          <span className="clip__handle clip__handle--l" onPointerDown={(e) => acts.edge(e, item, 'l')} />
          <span className="clip__handle clip__handle--r" onPointerDown={(e) => acts.edge(e, item, 'r')} />
        </>
      )}
    </div>
  );
});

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

const SHOTS = 120; // pictures of a clip that is recorded. When there are more, every second one goes
/** A device while it is recorded: the clip grows, and pictures of it come in. */
function LiveClip({ part, run, zoom, view, height }: { part: LivePart; run: { at: number; clock: Clock }; zoom: number; view: { left: number; width: number }; height: number }) {
  const [, tick] = useState(0);
  const film = useRef<{ shots: string[]; every: number; shape: number }>({ shots: [], every: 1, shape: 16 / 9 });
  const over = part.long !== undefined;
  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(timer);
  }, [over]);
  const { stream, picture, at } = part;
  useEffect(() => {
    if (!picture || over) return;
    const el = document.createElement('video');
    el.muted = true;
    el.srcObject = stream;
    void el.play().catch(() => {});
    const canvas = document.createElement('canvas');
    const timer = setInterval(() => {
      const f = film.current;
      const now = run.at + passed(run.clock, performance.now()) - at;
      if (!el.videoWidth || now < f.shots.length * f.every) return;
      f.shape = el.videoWidth / el.videoHeight;
      canvas.height = 72;
      canvas.width = Math.round(72 * f.shape);
      canvas.getContext('2d')!.drawImage(el, 0, 0, canvas.width, canvas.height);
      const shot = canvas.toDataURL('image/webp', 0.6);
      while (f.shots.length * f.every <= now) f.shots.push(shot);
      if (f.shots.length > SHOTS) { f.shots = f.shots.filter((_, i) => i % 2 === 0); f.every *= 2; }
    }, 250);
    return () => { clearInterval(timer); el.srcObject = null; };
  }, [stream, picture, over, run, at]);
  const long = part.long ?? Math.max(0, run.at + passed(run.clock, performance.now()) - at);
  const width = Math.max(2, long * zoom);
  const { shots, every, shape } = film.current;
  const wide = Math.round(clamp(height * shape, 40, 240));
  const from = clamp(view.left - 100 - at * zoom, 0, width);
  const to = clamp(view.left + view.width + 300 - at * zoom, 0, width);
  const tiles = [];
  if (shots.length) for (let i = Math.floor(from / wide); i * wide < to; i++) tiles.push(<img key={i} src={shots[Math.min(shots.length - 1, Math.floor((((i + 0.5) * wide) / zoom) / every))]} alt="" draggable={false} style={{ left: i * wide, width: wide }} />);
  return (
    <span className={`clip clip--${picture ? 'video' : 'audio'} clip--live`} style={{ left: at * zoom, width }} aria-label={`${part.name}, ${over ? 'recorded' : 'recording'}`}>
      {!!tiles.length && <span className="clip__film">{tiles}</span>}
      <span className="clip__live">{!over && <i />}{part.name}</span>
    </span>
  );
}

/** The voice over while it is recorded: each take grows from where it started, with its wave, as the sound comes in. */
function LiveVoice({ takes, zoom }: { takes: { current: { at: number; peaks: number[] }[] }; zoom: number }) {
  const [, setCount] = useState(0);
  useEffect(() => {
    let frame = 0;
    const tick = () => { setCount(takes.current.reduce((n, t) => n + t.peaks.length + 1, 0)); frame = requestAnimationFrame(tick); };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [takes]);
  return <>{takes.current.map((t, i) => <LiveTake key={i} at={t.at} peaks={t.peaks} count={t.peaks.length} zoom={zoom} last={i === takes.current.length - 1} />)}</>;
}

function LiveTake({ at, peaks, count, zoom, last }: { at: number; peaks: number[]; count: number; zoom: number; last: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = Math.max(2, Math.ceil((count / PEAKS_PER_SECOND) * zoom));
  useEffect(() => {
    const canvas = ref.current!;
    canvas.width = width;
    canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = token('--wave');
    for (let x = 0; x < width; x += 3) {
      const a = Math.floor((x / zoom) * PEAKS_PER_SECOND);
      const b = Math.max(a + 1, Math.floor(((x + 3) / zoom) * PEAKS_PER_SECOND));
      let top = 0;
      for (let i = a; i < b; i++) top = Math.max(top, peaks[i] ?? 0);
      const h = Math.max(1, Math.min(1, top) * 32);
      ctx.fillRect(x, 16 - h / 2, 2, h);
    }
  }, [width, zoom, peaks, count]);
  return (
    <span className="clip clip--audio clip--live" style={{ left: at * zoom, width }} aria-label="Voice over, recording">
      <canvas ref={ref} className="clip__wave" style={{ left: 0, width }} />
      {last && <span className="clip__live"><i />Recording</span>}
    </span>
  );
}

/** `sides`: a stereo sound gets a line for the left side and one for the right side below it. */
function Wave({ item, peaks, sides, zoom, from, to }: { item: Item; peaks: number[]; sides?: [number[], number[]]; zoom: number; from: number; to: number }) {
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
      const lines = sides ?? [peaks];
      const high = 32 / lines.length;
      lines.forEach((line, n) => {
        let top = 0;
        for (let i = a; i < a + Math.max(1, perBar); i++) top = Math.max(top, line[i] ?? 0);
        const h = Math.max(1, Math.min(1, top * volume) * (sides ? high - 1 : high));
        ctx.fillRect(x, high * (n + 0.5) - h / 2, 2, h);
      });
    }
  }, [width, from, peaks, sides, zoom, start, speed, volume, type, ramp]);
  return <canvas ref={ref} className="clip__wave" style={{ left: from, width }} />;
}

function label(s: number, step: number) {
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${String(m).padStart(2, '0')}:${step < 1 ? sec.toFixed(step < 0.5 && step !== 0.1 ? 2 : 1).padStart(step < 0.5 && step !== 0.1 ? 5 : 4, '0') : String(Math.round(sec)).padStart(2, '0')}`;
}
