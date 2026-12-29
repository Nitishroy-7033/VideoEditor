// The four corners of a picture over the preview. Each can be pulled to another place.
import { useEffect, useRef, type PointerEvent } from 'react';
import { inPicture, itemsAt, onScene } from '../engine/draw';
import { cornerPoints, FLAT, isFace } from '../model/corners';
import { editItem, isLocked, posed, type Item } from '../model/project';
import { Dot } from './maskHandles';
import { useTime, type Editor } from './useEditor';

const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

export function CornerHandles({ ed, item: plain, k, W, H }: { ed: Editor; item: Item; k: number; W: number; H: number }) {
  const time = useTime(ed.engine);
  const item = posed(plain, time);
  const media = ed.media.find((m) => m.id === item.media);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ item: Item; corner: number } | null>(null);
  const { setDrawing } = ed;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter') setDrawing(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [setDrawing]);
  if (!itemsAt(ed.project, Math.min(time, ed.total - 0.001)).some((d) => d.item.id === item.id)) return <p className="scene__note">Move the playhead onto the clip to pull its corners</p>;
  const points = cornerPoints(item.corners).map(([x, y]) => { const [sx, sy] = onScene(item, media, W, H, x, y); return [sx * W, sy * H] as [number, number]; });
  const down = (corner: number) => (e: PointerEvent) => {
    e.stopPropagation();
    if (e.button || isLocked(ed.project, item)) return;
    ed.engine.pause();
    svg.current!.setPointerCapture(e.pointerId);
    drag.current = { item, corner };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = svg.current!.getBoundingClientRect();
    const [x, y] = inPicture(d.item, media, W, H, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    const corners = [...(d.item.corners ?? FLAT)];
    corners[d.corner * 2] = x - (d.corner === 1 || d.corner === 2 ? 1 : 0);
    corners[d.corner * 2 + 1] = y - (d.corner > 1 ? 1 : 0);
    if (isFace(corners)) ed.change((p) => editItem(p, d.item.id, { corners }, ed.engine.time), `${d.item.id}:corners`);
  };
  const end = () => { drag.current = null; };
  return (
    <div className="scene__catch" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); setDrawing(null); }}>
      <svg ref={svg} className="masklines" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Corners of the picture" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        <polygon className="masklines__box" points={points.map((p) => p.join()).join(' ')} />
        {points.map((p, i) => <Dot key={NAMES[i]} at={p} px={1 / k} name={NAMES[i]} gold onDown={down(i)} />)}
      </svg>
    </div>
  );
}
