// Another shape for the video: the choices in the export form, and the frame over the preview that shows what is seen.
import { useRef } from 'react';
import { RATIO_SHAPES } from '../data/catalog';
import type { FrameWay, Output } from '../model/output';
import { cutsOff, isReframed, regionOf } from '../model/reframe';
import { totalLength } from '../model/project';
import { textOf } from '../engine/queue';
import { useOutput } from './exports';
import { Button, ColorField, Row, Select, SliderRow } from './ui';
import { useTimeIf, type Editor } from './useEditor';

const WAYS: readonly (readonly [FrameWay, string])[] = [
  ['smart', 'Follow the person'], ['crop', 'Fill, cut the sides'], ['manual', 'Own part'], ['fit', 'All of it, black sides'], ['blur', 'All of it, blurred sides'], ['color', 'All of it, colored sides'],
];
const SAYS: Record<FrameWay, string> = {
  smart: 'Keeps faces, or else what moves, in the picture.', crop: 'Shows the middle.', manual: 'Drag the frame in the preview.', fit: 'Nothing is cut off.', blur: 'Nothing is cut off.', color: 'Nothing is cut off.',
};

/** Looks for the people once and keeps it with the project. */
export async function lookForPeople(ed: Editor) {
  if (ed.working) return;
  const job = new AbortController();
  const show = (done: number) => ed.setWorking({ text: 'Looking for the people', done, stop: () => job.abort() });
  show(0);
  try {
    const { findLooks } = await import('../engine/reframe');
    const { looks, faces } = await findLooks(ed.project, ed.media, 0, totalLength(ed.project), job.signal, show);
    ed.change((p) => ({ ...p, looks }));
    ed.say(faces ? 'The frame follows the faces' : 'No face was found. The frame follows what moves', true);
  } catch (e) {
    if (!job.signal.aborted) ed.say(`Not found: ${textOf(e)}`);
  } finally { ed.setWorking(null); }
}

export function ShapeRow({ ed, o, set }: { ed: Editor; o: Output; set(patch: Partial<Output>): void }) {
  const own = ed.project.ratio;
  const options = [['', `As the project · ${own}`] as const, ...RATIO_SHAPES.filter((r) => r !== own).map((r) => [r, r] as const), ...(o.ratio && o.ratio !== own && !RATIO_SHAPES.includes(o.ratio) ? [[o.ratio, o.ratio] as const] : [])];
  const other = !!o.ratio && o.ratio !== own;
  return (
    <>
      <Row label="Shape"><Select label="Shape" value={other ? o.ratio : ''} options={options} onChange={(ratio) => set({ ratio })} /></Row>
      {other && (
        <Row label="How it fits">
          <Select label="How it fits" value={o.frame} options={WAYS} onChange={(frame) => set({ frame: frame as FrameWay })} />
          <p className="hint">{SAYS[o.frame]} {cutsOff(o) ? 'Subtitles are placed again, so they are not cut.' : ''}</p>
          {o.frame === 'smart' && <Button icon="face" disabled={!!ed.working || !ed.total} onClick={() => void lookForPeople(ed)}>{ed.project.looks?.length ? 'Look for them again' : 'Look for them now'}</Button>}
          {o.frame === 'smart' && !ed.project.looks?.length && <p className="hint">Else it is done at the start of the export.</p>}
          {o.frame === 'color' && <ColorField label="Color of the sides" value={o.frameColor} onChange={(frameColor) => set({ frameColor })} />}
          {o.frame === 'manual' && (
            <>
              <SliderRow label="Left, right" min={0} max={100} value={o.frameX} normal={50} onChange={(frameX) => set({ frameX })} />
              <SliderRow label="Up, down" min={0} max={100} value={o.frameY} normal={50} onChange={(frameY) => set({ frameY })} />
              <SliderRow label="Nearer" min={100} max={400} value={o.frameZoom} normal={100} onChange={(frameZoom) => set({ frameZoom })} />
            </>
          )}
        </Row>
      )}
    </>
  );
}

/** Over the preview of the Export screen: what is not in the video is darker. The own part can be dragged. */
export function ReframeLines({ ed }: { ed: Editor }) {
  const [o, set] = useOutput(ed);
  const on = ed.view === 'export' && isReframed(ed.project, o) && cutsOff(o);
  const time = useTimeIf(ed.engine, on && o.frame === 'smart');
  const box = useRef<HTMLSpanElement>(null);
  const grab = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  if (!on) return null;
  const r = regionOf(ed.project, o, time);
  const own = o.frame === 'manual';
  return (
    <span className="scene__lines" ref={box}>
      <b className={`scene__area ${own ? 'scene__area--own' : ''}`} style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
        onPointerDown={(e) => { if (!own) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); grab.current = { x: e.clientX, y: e.clientY, fx: r.x + r.w / 2, fy: r.y + r.h / 2 }; }}
        onPointerMove={(e) => {
          const g = grab.current;
          if (!g) return;
          const { width, height } = box.current!.getBoundingClientRect();
          const inside = (v: number, long: number) => Math.round(Math.max(long / 2, Math.min(1 - long / 2, v)) * 1000) / 10;
          set({ frameX: inside(g.fx + (e.clientX - g.x) / width, r.w), frameY: inside(g.fy + (e.clientY - g.y) / height, r.h) });
        }}
        onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}><em>{o.ratio}</em></b>
    </span>
  );
}

