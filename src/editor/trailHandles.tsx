// The way of a followed thing over the picture: its line, its box now, and a dot to put it right by hand.
import { useRef, type PointerEvent } from 'react';
import { boxOf, inPicture, itemsAt } from '../engine/draw';
import { isLocked, posed, sourceAt, type Item } from '../model/project';
import { fixTrail, spotAt, trailOf, type Trail } from '../model/trails';
import { Dot } from './maskHandles';
import { cropped, inFile, placesOf } from './trailPlaces';
import { useTime, type Editor } from './useEditor';

const NEAR = 1; // seconds of the way that show before and after the playhead

export function TrailHandles({ ed, item, k, W, H }: { ed: Editor; item: Item; k: number; W: number; H: number }) {
  const time = useTime(ed.engine);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ trail: Trail; dx: number; dy: number } | null>(null);
  const trail = trailOf(item, ed.trailId);
  const file = ed.media.find((m) => m.id === item.media);
  const shown = itemsAt(ed.project, Math.min(time, ed.total - 0.001)).some((d) => d.item.id === item.id);
  if (!trail || !file || !shown) return null;
  const now = posed(item, time);
  const source = sourceAt(item, time - item.at);
  const spot = spotAt(trail, source);
  const box = boxOf(now, file, W, H)!;
  const near = trail.spots.filter((s) => Math.abs(s[0] - source) <= NEAR);
  const line = placesOf(item, file, near, false, W, H);
  const middle = spot && placesOf(item, file, [spot], false, W, H)[0];
  const [, , cw, ch] = cropped(now);
  const at = (e: PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const down = (e: PointerEvent) => {
    if (e.button || !middle || isLocked(ed.project, item)) return;
    e.stopPropagation();
    ed.engine.pause();
    svg.current!.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    drag.current = { trail, dx: middle.x - x, dy: middle.y - y };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = at(e);
    const [px, py] = inPicture(now, file, W, H, x + d.dx, y + d.dy);
    ed.editTrail(item.id, fixTrail(d.trail, source, ...inFile(now, file, source, px, py)), `${item.id}:trail`);
  };
  const drop = () => { drag.current = null; };
  return (
    <svg ref={svg} className="masklines" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label={`Way of ${trail.name}`} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
      {line.length > 1 && <path d={`M${line.map((s) => `${s.x * W} ${s.y * H}`).join('L')}`} />}
      {spot && middle && (
        <>
          <rect className="masklines__track" x={-(spot[3] / cw) * box.w / 2} y={-(spot[4] / ch) * box.h / 2} width={(spot[3] / cw) * box.w} height={(spot[4] / ch) * box.h} transform={`translate(${middle.x * W} ${middle.y * H}) rotate(${box.turn})`} />
          <Dot at={[middle.x * W, middle.y * H]} px={1 / k} name="Track" round gold onDown={down} />
        </>
      )}
    </svg>
  );
}
