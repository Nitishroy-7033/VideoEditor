// Rulers at the preview and the own guide lines of the project. A line is pulled out of a ruler, moved in the picture, and pulled back out to remove it.
import { useMemo, useRef, useState, type RefObject } from 'react';
import { guidesOf, setGuide, type Way } from '../model/guides';
import type { Editor } from './useEditor';

/** The room that a ruler takes, in pixels. The same as --space-20. */
export const RULER = 20;
interface Pull { way: Way; index: number | null; at: number }

/** One line that is being pulled, from a ruler or from its place. `scene`: the box of the picture. */
export function useGuidePull(ed: Editor, scene: RefObject<HTMLElement | null>, scale: [number, number]) {
  const [pull, setPull] = useState<Pull | null>(null);
  const live = useRef<Pull | null>(null);
  const put = (p: Pull | null) => { live.current = p; setPull(p); };
  const place = (e: React.PointerEvent, way: Way) => {
    const r = scene.current!.getBoundingClientRect();
    const [at, size, pixels] = way === 'x' ? [e.clientX - r.left, r.width, scale[0]] : [e.clientY - r.top, r.height, scale[1]];
    // Whole pixels of the video, and the exact middle when it is near.
    return Math.abs(at - size / 2) < 4 ? 0.5 : Math.round((at / size) * pixels) / pixels;
  };
  /** The pointer events for whatever a line is pulled from. */
  const grip = (way: Way, index: number | null) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      if (e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      put({ way, index, at: place(e, way) });
    },
    onPointerMove: (e: React.PointerEvent) => { if (live.current) { e.stopPropagation(); put({ ...live.current, at: place(e, way) }); } },
    onPointerUp: () => {
      const p = live.current;
      put(null);
      if (p) ed.change((q) => (p.index !== null && guidesOf(q)[p.way][p.index] === p.at ? q : setGuide(q, p.way, p.index, p.at)));
    },
    onPointerCancel: () => put(null),
  });
  return { pull, grip };
}
type Puller = ReturnType<typeof useGuidePull>;

const STEPS = [10, 20, 50, 100, 200, 500, 1000];
function Scale({ way, length, pixels, by }: { way: Way; length: number; pixels: number; by: number }) {
  const marks = useMemo(() => {
    const step = STEPS.find((s) => (s * length) / pixels >= 44) ?? 2000;
    return Array.from({ length: Math.floor((pixels / step) * 5) + 1 }, (_, i) => [(i * step) / 5, i % 5 === 0] as const);
  }, [length, pixels]);
  return (
    <span className="ruler__scale" style={way === 'x' ? { width: length, left: by } : { height: length, top: by }} aria-hidden>
      {marks.map(([at, large]) => <i key={at} className={large ? 'is-large' : ''} style={{ [way === 'x' ? 'left' : 'top']: `${(at / pixels) * 100}%` }}>{large && <b>{at}</b>}</i>)}
    </span>
  );
}

/** `x` and `y`: how far the scene is moved away from the middle. The upper ruler counts from left to right and gives lying lines, the left one gives standing lines. */
export function Rulers({ w, h, x, y, scale, grip }: { w: number; h: number; x: number; y: number; scale: [number, number]; grip: Puller['grip'] }) {
  return (
    <>
      <div className="ruler ruler--top" title="Pull down for a guide line" {...grip('y', null)}><Scale way="x" length={w} pixels={scale[0]} by={x} /></div>
      <div className="ruler ruler--left" title="Pull to the right for a guide line" {...grip('x', null)}><Scale way="y" length={h} pixels={scale[1]} by={y} /></div>
      <span className="ruler__corner" />
    </>
  );
}

export function GuideLines({ ed, scale, pull, grip }: { ed: Editor; scale: [number, number] } & Puller) {
  const all = guidesOf(ed.project);
  const text = (way: Way, at: number) => `${Math.round(at * scale[way === 'x' ? 0 : 1])} px`;
  const place = (way: Way, at: number) => ({ [way === 'x' ? 'left' : 'top']: `${at * 100}%` });
  return (
    <>
      {(['x', 'y'] as const).flatMap((way) => all[way].map((at, i) => {
        const now = pull?.way === way && pull.index === i ? pull.at : at;
        return (
          <button key={`${way}${i}`} type="button" className={`guide guide--${way} ${now === at ? '' : 'is-moving'}`} style={place(way, now)}
            aria-label={`Guide line at ${text(way, at)}. Arrow keys move it, Delete takes it away`} {...grip(way, i)}
            onDoubleClick={(e) => { e.stopPropagation(); ed.change((p) => setGuide(p, way, i, -1)); }}
            onKeyDown={(e) => {
              const by = ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>)[e.key];
              if (!by && e.key !== 'Delete' && e.key !== 'Backspace') return;
              e.preventDefault();
              e.stopPropagation(); // else the playhead moves or the clip is deleted
              const to = Math.max(0, Math.min(1, at + (by * (e.shiftKey ? 10 : 1)) / scale[way === 'x' ? 0 : 1]));
              ed.change((p) => setGuide(p, way, i, by ? to : -1), by ? 'guide' : null);
            }}>
            {now !== at && <span>{text(way, now)}</span>}
          </button>
        );
      }))}
      {pull?.index === null && <span className={`guide guide--${pull.way} is-moving`} style={place(pull.way, pull.at)}><span>{text(pull.way, pull.at)}</span></span>}
    </>
  );
}
