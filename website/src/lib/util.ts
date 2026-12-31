// Small helpers that every part of the website uses.
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

export const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
export const cn = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');
/** True when the visitor asked the computer for less movement. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
/** Seconds as 00:00:00. */
export const clock = (s: number) => `${two(s / 3600)}:${two((s / 60) % 60)}:${two(s % 60)}`;
/** Seconds as 00:00. */
export const short = (s: number) => `${two(s / 60)}:${two(s % 60)}`;

export type Press<T = HTMLElement> = PointerEvent<T>;
/** Follows the pointer from a press until it is let go. `move` gets the place in parts of the box, 0 to 1. */
export function follow(e: Press, move: (x: number, y: number) => void, box: HTMLElement = e.currentTarget, end?: () => void) {
  const el = e.currentTarget;
  const at = (ev: { clientX: number; clientY: number }) => {
    const r = box.getBoundingClientRect();
    move((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
  };
  const stop = () => {
    el.removeEventListener('pointermove', at);
    el.removeEventListener('pointerup', stop);
    el.removeEventListener('pointercancel', stop);
    end?.();
  };
  el.setPointerCapture(e.pointerId);
  el.addEventListener('pointermove', at);
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  at(e);
}

/** Calls `draw` for every picture of the screen while the element can be seen. `t` is in seconds. */
export function useFrame(el: RefObject<Element | null>, draw: (t: number) => void) {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let raf = 0;
    let seen = false;
    // The element can be gone one picture before the effect ends.
    const loop = (now: number) => { if (!el.current) return; latest.current(now / 1000); raf = requestAnimationFrame(loop); };
    const watch = new IntersectionObserver(([e]) => {
      if (e.isIntersecting === seen) return;
      seen = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (seen) raf = requestAnimationFrame(loop);
    });
    watch.observe(node);
    return () => { watch.disconnect(); cancelAnimationFrame(raf); };
  }, [el]);
}

/** True while the element can be seen. Timers of a demo stop when it is away. */
export function useSeen(el: RefObject<Element | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const watch = new IntersectionObserver(([e]) => setSeen(e.isIntersecting));
    watch.observe(node);
    return () => watch.disconnect();
  }, [el]);
  return seen;
}

/** Calls `tick` every `ms` while `on` is true. */
export function useTick(on: boolean, ms: number, tick: () => void) {
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => latest.current(), ms);
    return () => window.clearInterval(id);
  }, [on, ms]);
}

/** A number between 0 and 1 that is always the same for the same seed. */
export const chance = (seed: number) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
