// The picture of the studio: sources lie on top of each other, each at its place. A source can be chosen, dragged and sized.
import { useRef, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Draw } from '../lib/clips';
import { clamp, cn, follow, type Press } from '../lib/util';
import { Scene } from './kit';

/** A place in the picture, in parts of its width and height. */
export interface Box { x: number; y: number; w: number; h: number }
export interface Source {
  id: string; name: string; icon: LucideIcon;
  /** A moving picture, or `node` for words and other things of the page. */
  draw?: Draw; node?: ReactNode;
  /** The picture is upright, as from a phone. */
  upright?: boolean; round?: boolean;
}
export type Places = Record<string, Box | undefined>;

const SMALLEST = 0.14;

export function Stage({ sources, places, chosen, onChoose, onPlace, ratio = 16 / 9, look, glide, className, children }: {
  /** The first one lies at the back. */
  sources: readonly Source[]; places: Places; chosen?: string; onChoose?(id?: string): void;
  /** With it, sources can be dragged and sized. */
  onPlace?(id: string, box: Box): void;
  ratio?: number;
  /** A CSS filter for the whole picture, as a look for the colors. */
  look?: string;
  /** Sources move to a new place and do not jump. */
  glide?: boolean; className?: string; children?: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);

  const drag = (e: Press, id: string, b: Box) => {
    e.stopPropagation();
    onChoose?.(id);
    if (!onPlace) return;
    setHeld(true);
    let from: [number, number] | null = null;
    follow(e, (px, py) => {
      from ??= [px - b.x, py - b.y];
      onPlace(id, { ...b, x: clamp(px - from[0], 0, 1 - b.w), y: clamp(py - from[1], 0, 1 - b.h) });
    }, stage.current!, () => setHeld(false));
  };
  const size = (e: Press, id: string, b: Box) => {
    e.stopPropagation();
    setHeld(true);
    follow(e, (px) => {
      const w = clamp(px - b.x, SMALLEST, 1 - b.x);
      const h = w * (b.h / b.w); // the shape is kept
      if (b.y + h <= 1) onPlace!(id, { ...b, w, h });
    }, stage.current!, () => setHeld(false));
  };
  const on = chosen && onPlace ? places[chosen] : undefined;

  return (
    <div ref={stage} className={cn('studio relative w-full select-none overflow-hidden rounded-xl bg-black', className)} style={{ aspectRatio: ratio, containerType: 'size' }} onPointerDown={() => onChoose?.(undefined)}>
      <div className="absolute inset-0" style={{ filter: look }}>
        {sources.map((s) => {
          const b = places[s.id];
          if (!b) return null;
          return (
            <div key={s.id} onPointerDown={(e) => drag(e, s.id, b)}
              className={cn('absolute overflow-hidden', s.round && 'rounded-full', onPlace && 'cursor-grab touch-none active:cursor-grabbing', glide && !held && 'transition-all duration-500 ease-out',
                chosen === s.id && 'outline-2 -outline-offset-2 outline-ice')}
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}>
              {s.draw ? <Scene draw={s.draw} w={s.upright ? 540 : 960} h={s.upright ? 960 : 540} className="pointer-events-none size-full object-cover" /> : s.node}
            </div>
          );
        })}
      </div>
      {on && chosen && (
        <i aria-hidden onPointerDown={(e) => size(e, chosen, on)} className="absolute z-10 size-4 cursor-nwse-resize touch-none rounded-full border-2 border-ink bg-ice"
          style={{ left: `calc(${(on.x + on.w) * 100}% - 12px)`, top: `calc(${(on.y + on.h) * 100}% - 12px)` }} />
      )}
      {children}
    </div>
  );
}

/** The place of a small picture in a corner. */
export const corner = (w: number, at: 'br' | 'bl' | 'tr' | 'tl' = 'br', ratio = 16 / 9, pictureRatio = 16 / 9): Box => {
  const h = (w * ratio) / pictureRatio;
  const gap = 0.03;
  return { w, h, x: at.endsWith('r') ? 1 - w - gap : gap, y: at.startsWith('b') ? 1 - h - gap * ratio : gap * ratio };
};
export const FULL: Box = { x: 0, y: 0, w: 1, h: 1 };
