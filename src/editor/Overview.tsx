// The whole project as a thin strip under the layers. The frame is the part that the timeline shows. Drag to look somewhere else.
import { memo, useEffect, useRef, useState } from 'react';
import type { Project } from '../model/project';
import { endOf } from '../model/project';
import { MAX_ZOOM, MIN_ZOOM } from './Timeline';
import { tc, useTime, type Editor } from './useEditor';

/** A lower timeline than this has no room for the strip: the layers need it, as on the screen Color. */
const LOW = 220;
const pc = (part: number) => `${part * 100}%`;

export function Overview({ ed }: { ed: Editor }) {
  const own = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ from: 0, seconds: 0, low: false });
  const { zoom, setZoom, total, engine, project } = ed;
  const timeline = () => own.current?.closest('.tlcard')?.querySelector<HTMLElement>('.tl') ?? null;
  /** Seconds that fit beside the names of the layers. */
  const room = (tl: HTMLElement) => tl.clientWidth - (tl.querySelector<HTMLElement>('.tl__corner')?.offsetWidth ?? 0);
  useEffect(() => {
    const tl = timeline();
    if (!tl) return;
    const look = () => setView((v) => { const next = { from: tl.scrollLeft / zoom, seconds: room(tl) / zoom, low: tl.parentElement!.clientHeight < LOW }; return v.from === next.from && v.seconds === next.seconds && v.low === next.low ? v : next; });
    look();
    const watch = new ResizeObserver(look);
    watch.observe(tl);
    watch.observe(tl.parentElement!);
    tl.addEventListener('scroll', look, { passive: true });
    return () => { watch.disconnect(); tl.removeEventListener('scroll', look); };
  }, [zoom, total > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const drag = useRef<{ grip: 'view' | 'from' | 'to'; by: number; from: number; to: number } | null>(null);
  if (!total) return null;
  const timeAt = (x: number) => { const r = own.current!.getBoundingClientRect(); return ((x - r.left) / r.width) * total; };
  const show = (from: number) => { const tl = timeline(); if (tl) tl.scrollLeft = Math.max(0, from) * zoom; };
  const [from, to] = [Math.min(view.from, total), Math.min(view.from + view.seconds, total)];
  return (
    <div ref={own} className="overview" hidden={view.low} role="group" aria-label="Overview of the project" title="Drag to look at another part. Drag a side of the frame to zoom. Double-click to put the playhead there"
      onPointerDown={(e) => {
        if (e.button) return;
        const at = timeAt(e.clientX);
        const grip = (e.target as HTMLElement).dataset.grip as 'from' | 'to' | undefined;
        const inside = at >= from && at <= to;
        if (!grip && !inside) show(at - view.seconds / 2);
        drag.current = { grip: grip ?? 'view', by: inside ? at - view.from : view.seconds / 2, from, to };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        const tl = timeline();
        if (!d || !tl) return;
        const at = Math.max(0, Math.min(total, timeAt(e.clientX)));
        if (d.grip === 'view') return show(at - d.by);
        const [a, b] = d.grip === 'from' ? [Math.min(at, d.to - 0.1), d.to] : [d.from, Math.max(at, d.from + 0.1)];
        const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, room(tl) / (b - a)));
        setZoom(next);
        requestAnimationFrame(() => { tl.scrollLeft = a * next; });
      }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      onDoubleClick={(e) => engine.seek(Math.max(0, Math.min(total, timeAt(e.clientX))))}
    >
      <Clips project={project} total={total} />
      <span className="overview__view" style={{ left: pc(from / total), width: pc(Math.max(0, to - from) / total) }}><i data-grip="from" /><i data-grip="to" /></span>
      <Head ed={ed} />
    </div>
  );
}

const Clips = memo(function Clips({ project, total }: { project: Project; total: number }) {
  return (
    <span className="overview__clips" aria-hidden>
      {/* Empty layers would only make the others thinner. */}
      {project.tracks.filter((t) => project.items.some((i) => i.track === t.id)).map((t) => (
        <span key={t.id} className="overview__row">
          {project.items.filter((i) => i.track === t.id).map((i) => <i key={i.id} className={`overview__clip overview__clip--${i.type}`} style={{ left: pc(i.at / total), width: pc((endOf(i) - i.at) / total) }} />)}
        </span>
      ))}
    </span>
  );
});

function Head({ ed }: { ed: Editor }) {
  const time = useTime(ed.engine);
  return <span className="overview__head" style={{ left: pc(Math.min(1, time / ed.total)) }} title={tc(time)} />;
}
