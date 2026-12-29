// Shared parts of the website: a clock for moving pictures, the frame of one part of the page, and the small copy of the editor.
import { useEffect, useRef, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { Icon } from '../components/Icon';
import { drawScene, type SceneKind } from '../data/scenes';

export const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Press<T = HTMLElement> = PointerEvent<T>;
/** Follows the pointer from a press until it is let go. `move` gets the place in parts of the element, 0 to 1. */
export function follow(e: Press, move: (x: number, y: number) => void, box: HTMLElement = e.currentTarget) {
  const el = e.currentTarget;
  const at = (ev: { clientX: number; clientY: number }) => {
    const r = box.getBoundingClientRect();
    move((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
  };
  const end = () => { el.removeEventListener('pointermove', at); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
  el.setPointerCapture(e.pointerId);
  el.addEventListener('pointermove', at);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  at(e);
}

/** Calls `draw` for every picture of the screen while the element can be seen. `t` is in seconds. */
export function useFrame(el: RefObject<Element | null>, draw: (t: number) => void) {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    let raf = 0;
    let seen = false;
    const loop = (now: number) => { latest.current(now / 1000); raf = requestAnimationFrame(loop); };
    const watch = new IntersectionObserver(([e]) => {
      if (e.isIntersecting === seen) return;
      seen = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (seen) raf = requestAnimationFrame(loop);
    });
    watch.observe(el.current!);
    return () => { watch.disconnect(); cancelAnimationFrame(raf); };
  }, [el]);
}

export const SCENE_W = 640;
export const SCENE_H = 360;

/** A scene that plays by itself. */
export function SceneCanvas({ kind = 'sunset' }: { kind?: SceneKind }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useFrame(canvas, (t) => drawScene(canvas.current!.getContext('2d')!, SCENE_W, SCENE_H, t, kind));
  return <canvas ref={canvas} width={SCENE_W} height={SCENE_H} />;
}

/** One part of the page: words on one side, something to try on the other. */
export function Part({ id, no, title, lead, points, flip, demo, children }: {
  id: string; no: string; title: string; lead: string; points: readonly (readonly [icon: string, text: string])[]; flip?: boolean; demo: string; children: ReactNode;
}) {
  return (
    <section id={id} className={`sec ${flip ? 'sec--flip' : ''}`} aria-labelledby={`${id}-title`}>
      <div className="sec__copy">
        <span className="sec__no">{no}</span>
        <h2 id={`${id}-title`}>{title}</h2>
        <p className="sec__lead">{lead}</p>
        <ul className="sec__list">{points.map(([icon, text]) => <li key={text}><Icon name={icon} size={16} /> {text}</li>)}</ul>
      </div>
      <div className="demo">
        <header className="demo__head"><h3>{demo}</h3><span className="caption">Try it</span></header>
        <div className="demo__body">{children}</div>
      </div>
    </section>
  );
}

type Rect = readonly [x: number, y: number, w: number, h: number];
const PANELS = {
  library: ['folder', 'Library'], preview: ['play', 'Preview'], props: ['sliders', 'Properties'], timeline: ['film', 'Timeline'], mixer: ['volume', 'Mixer'],
  meters: ['sound', 'Meters'], wheels: ['wheels', 'Color wheels'], scopes: ['curve', 'Scopes'], fx: ['sparkles', 'Effects'], queue: ['log', 'Queue'], tools: ['scissors', 'Tools'],
} as const;
type Panel = keyof typeof PANELS;
export type Layout = 'edit' | 'audio' | 'color' | 'effects' | 'subtitles' | 'export' | 'phone';

/** Where each panel is in a layout, in parts of a hundred. The screens of the app, and the phone. */
const LAYOUTS: Record<Layout, Partial<Record<Panel, Rect>>> = {
  edit: { library: [0, 0, 22, 61], preview: [23, 0, 54, 61], props: [78, 0, 22, 61], timeline: [0, 63, 100, 37] },
  audio: { mixer: [0, 0, 40, 61], preview: [41, 0, 37, 61], meters: [79, 0, 21, 61], timeline: [0, 63, 100, 37] },
  color: { preview: [0, 0, 60, 57], scopes: [61, 0, 39, 57], wheels: [0, 59, 60, 41], timeline: [61, 59, 39, 41] },
  effects: { fx: [0, 0, 26, 61], preview: [27, 0, 46, 61], props: [74, 0, 26, 61], timeline: [0, 63, 100, 37] },
  subtitles: { library: [0, 0, 34, 61], preview: [35, 0, 39, 61], props: [75, 0, 25, 61], timeline: [0, 63, 100, 37] },
  export: { props: [0, 0, 30, 100], preview: [31, 0, 69, 55], queue: [31, 57, 69, 43] },
  phone: { preview: [0, 0, 100, 40], timeline: [0, 41, 100, 37], tools: [0, 79, 100, 21] },
};
const AWAY: Rect = [40, 40, 20, 20];
const BARS = [72, 48, 86, 60, 38, 78, 54];
/** The clips of the small timeline: lane, start and length in parts of a hundred, kind. */
const CLIPS = [[0, 4, 30, 'text'], [0, 52, 22, 'text'], [1, 0, 38, 'video'], [1, 39, 27, 'video'], [1, 67, 31, 'video'], [2, 12, 44, 'effect'], [3, 0, 60, 'audio'], [3, 62, 36, 'audio']] as const;

function inside(panel: Panel) {
  if (panel === 'preview') return <div className="mock__body mock__body--pic"><SceneCanvas /></div>;
  if (panel === 'timeline') return (
    <div className="mock__body">
      {[0, 1, 2, 3].map((lane) => (
        <div key={lane} className="mock__lane">
          {CLIPS.filter((c) => c[0] === lane).map(([, at, long, kind]) => <i key={at} className={`mock__clip mock__clip--${kind}`} style={{ left: `${at}%`, width: `${long}%` }} />)}
        </div>
      ))}
    </div>
  );
  if (panel === 'wheels') return <div className="mock__body mock__body--row">{[0, 1, 2].map((n) => <i key={n} className="mock__wheel" />)}</div>;
  if (panel === 'meters' || panel === 'mixer') return <div className="mock__body mock__body--row">{BARS.map((v, n) => <i key={n} className="mock__level" style={{ height: `${v}%` }} />)}</div>;
  return <div className="mock__body">{BARS.map((v, n) => <i key={n} className="mock__bar" style={{ width: `${v}%` }} />)}</div>;
}

/** A small copy of the editor. Its panels move to their places when the layout changes. `build`: they come in from the sides with `--b`. */
export function Mock({ layout, build }: { layout: Layout; build?: boolean }) {
  return (
    <div className={`mock ${build ? 'mock--build' : ''}`} aria-hidden>
      {(Object.keys(PANELS) as Panel[]).map((panel) => {
        const [x, y, w, h] = LAYOUTS[layout][panel] ?? AWAY;
        return (
          <div key={panel} className={`mock__p mock__p--${panel} ${LAYOUTS[layout][panel] ? '' : 'is-off'}`} style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}>
            <div className="mock__head"><Icon name={PANELS[panel][0]} size={12} /> {PANELS[panel][1]}</div>
            {inside(panel)}
          </div>
        );
      })}
    </div>
  );
}
