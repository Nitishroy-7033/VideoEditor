// The volume of a clip as a line on the timeline of the Audio screen, with its keyframes and the grips of the fades.
import { useRef, type PointerEvent } from 'react';
import { fadeShape, LOUDEST, moveStop } from '../model/audio';
import { clamp, lengthOf, removeStop, setStop, updateItem, valueAt, type Item } from '../model/project';
import { giveWay } from '../engine/sound';
import type { Editor } from './useEditor';

/** The line keeps this much away from the upper and the lower side, in percent of the height. */
const PAD = 10;
const placeOf = (volume: number) => PAD + (1 - volume / LOUDEST) * (100 - 2 * PAD);
/** 100% is easy to hit again. */
const nice = (v: number) => clamp(Math.abs(v - 1) < 0.04 ? 1 : Math.round(v * 100) / 100, 0, LOUDEST);
const GRIP = 16; // pixels from the corner, so the edge for trimming stays free

/** Where the pointer was taken, the left side of the clip there, and the clip as it was. */
interface Held { x: number; y: number; left: number; from: Item; height: number }

/** `from` and `to`: the visible part of the clip, in its own pixels. */
export function VolumeLine({ ed, item, zoom, from, to, locked }: { ed: Editor; item: Item; zoom: number; from: number; to: number; locked: boolean }) {
  const held = useRef<Held | null>(null);
  const last = useRef({ time: 0, x: 0 });
  const length = lengthOf(item);
  const width = length * zoom;
  const stops = item.auto?.volume ?? [];

  const put = (next: Item, group?: string) => ed.change((p) => updateItem(p, item.id, { volume: next.volume, auto: next.auto, fadeIn: next.fadeIn, fadeOut: next.fadeOut }), group && `${item.id}:${group}`);
  const up = () => { if (held.current) { held.current = null; ed.settle(); } };
  /** What is dragged keeps the pointer itself, so the timeline does not move the clip. */
  const drag = (group: string, down: (e: PointerEvent, box: DOMRect) => boolean | void, move: (h: Held, dx: number, volume: number) => Item) => (locked ? {} : {
    onPointerDown: (e: PointerEvent) => {
      if (e.button || ed.tool === 'cut' || e.ctrlKey || e.metaKey || e.shiftKey) return; // with a key held the timeline selects the clip
      const box = e.currentTarget.closest('.clip')!.getBoundingClientRect();
      if (down(e, box)) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (ed.selected !== item.id || ed.selection.length > 1) ed.setSelected(item.id);
      held.current = { x: e.clientX, y: e.clientY, left: box.left, from: item, height: (box.height * (100 - 2 * PAD)) / 100 };
    },
    onPointerMove: (e: PointerEvent) => {
      const h = held.current;
      if (!h) return;
      e.stopPropagation();
      if (Math.hypot(e.clientX - h.x, e.clientY - h.y) < 2) return;
      put(move(h, (e.clientX - h.x) / zoom, ((h.y - e.clientY) / h.height) * LOUDEST), group);
    },
    onPointerUp: up, onPointerCancel: up,
  });
  /** A second click in the same place. The browser cannot tell, because the first one may have selected the clip. */
  const twice = (e: PointerEvent) => {
    const again = e.timeStamp - last.current.time < 400 && Math.abs(e.clientX - last.current.x) < 5;
    last.current = again ? { time: 0, x: 0 } : { time: e.timeStamp, x: e.clientX };
    return again;
  };

  const line = drag('line', (e, box) => {
    if (!twice(e) && !e.altKey) return;
    e.stopPropagation();
    const time = item.at + clamp((e.clientX - box.left) / zoom, 0, length);
    if (ed.selected !== item.id) ed.setSelected(item.id);
    put(setStop(item, 'volume', time, nice(valueAt(item, 'volume', time))));
    return true;
  }, ({ from: was, x, left }, _dx, by) => {
    const all = was.auto?.volume;
    if (!all?.length) return { ...was, volume: nice(was.volume + by) };
    // Between two keyframes both of them move, and with them the line that is held.
    const at = (x - left) / zoom;
    const next = all.findIndex((s) => s.at > at);
    const own = next < 0 ? [all.length - 1] : next === 0 ? [0] : [next - 1, next];
    return { ...was, auto: { ...was.auto, volume: all.map((s, n) => (own.includes(n) ? { ...s, value: nice(s.value + by) } : s)) } };
  });

  const point = (n: number) => drag(`point${n}`, (e) => {
    if (!twice(e)) return;
    e.stopPropagation();
    remove(n);
    return true;
  }, ({ from: was }, dx, by) => { const s = was.auto!.volume[n]; return moveStop(was, n, s.at + dx, nice(s.value + by)); });
  const remove = (n: number) => { if (!locked) put(removeStop(item, 'volume', item.at + stops[n].at)); };

  const most = Math.min(10, length);
  const fade = (key: 'fadeIn' | 'fadeOut') => drag(key, () => {}, ({ from: was }, dx) => ({ ...was, [key]: Math.round(clamp(was[key] + (key === 'fadeIn' ? dx : -dx), 0, most) * 100) / 100 }));

  // The way of the line, in the pixels of the visible part. Between two keyframes it can be a curve.
  const edges = [from, ...stops.map((s) => s.at * zoom).filter((x) => x > from && x < to), to];
  const steps = stops.length > 1 ? edges.flatMap((x, i) => (i ? Array.from({ length: 12 }, (_, k) => edges[i - 1] + ((x - edges[i - 1]) * (k + 1)) / 12) : [x])) : [from, to];
  const path = `M${steps.map((x) => `${(x - from).toFixed(1)} ${placeOf(valueAt(item, 'volume', item.at + x / zoom)).toFixed(2)}`).join('L')}`;
  // How loud it is while it gives way to others.
  const ducks = !!item.duck || !!item.auto?.duck;
  const mediaOf = (id?: string) => ed.media.find((m) => m.id === id);
  const way = ducks && `M${Array.from({ length: Math.ceil((to - from) / 4) + 1 }, (_, i) => Math.min(to, from + i * 4)).map((x) => { const time = item.at + x / zoom; return `${(x - from).toFixed(1)} ${placeOf(valueAt(item, 'volume', time) * giveWay(ed.project, item, time, mediaOf)).toFixed(2)}`; }).join('L')}`;
  const shade = (seconds: number, side: 'in' | 'out') => {
    const wide = Math.min(seconds, length) * zoom;
    const x = (k: number) => (side === 'in' ? k * wide : width - k * wide) - from;
    return `M${x(0)} 0${Array.from({ length: 13 }, (_, i) => `L${x(i / 12)} ${100 - 100 * fadeShape(i / 12)}`).join('')}Z`;
  };
  const roomy = width > 100; // else there is no place for them next to the name
  return (
    <>
      <svg className="volline" style={{ left: from, width: to - from }} viewBox={`0 0 ${Math.max(1, to - from)} 100`} preserveAspectRatio="none" aria-hidden>
        {item.fadeIn > 0 && <path className="volline__fade" d={shade(item.fadeIn, 'in')} />}
        {item.fadeOut > 0 && <path className="volline__fade" d={shade(item.fadeOut, 'out')} />}
        {way && <path className="volline__way" d={way} />}
        <path className="volline__line" d={path} />
        {!locked && (
          <path className="volline__hit" d={path} {...line}>
            <title>Drag for the volume, double-click for a keyframe</title>
          </path>
        )}
      </svg>
      {stops.map((s, n) => s.at * zoom >= from - 8 && s.at * zoom <= to + 8 && (
        <span key={n} className="volline__point" style={{ left: s.at * zoom, top: `${placeOf(s.value)}%` }} title={`${Math.round(s.value * 100)}%. Drag to move it, right-click to remove it.`} {...point(n)}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); remove(n); }} />
      ))}
      {!locked && roomy && (
        <>
          <span className="volline__grip" style={{ left: clamp(item.fadeIn * zoom, GRIP, width - GRIP) }} title="Drag to fade in" {...fade('fadeIn')} />
          <span className="volline__grip" style={{ left: clamp(width - item.fadeOut * zoom, GRIP, width - GRIP) }} title="Drag to fade out" {...fade('fadeOut')} />
        </>
      )}
    </>
  );
}
