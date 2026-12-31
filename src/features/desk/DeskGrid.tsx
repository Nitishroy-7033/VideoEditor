// The grid of the phone desk, to use and to edit. In edit mode a part is dragged to move it, its corner changes the size, and the cross removes it.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Icon } from '../../components/Icon';
import { Button, IconButton } from '../../editor/ui';
import { add, GRID, movedTo, put, sizedTo, startSide, type Kind, type Side, type Tile } from './grid';
import { choicesOf, DeskPart, nameOf, type DeskData } from './parts';

export function DeskGrid({ side, tiles, data, onChange, say, chosen, onChoose }: { side: Side; tiles: Tile[]; data: DeskData; /** With it the parts can be moved, and do nothing else. */ onChange?(tiles: Tile[]): void; say(text: string): void; /** The part whose properties are open. */ chosen?: string | null; onChoose?(id: string): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; size: boolean; to: Tile; dx: number; dy: number } | null>(null);
  const [wide, high] = GRID[side];

  const drop = (to: Tile) => { const next = put(tiles, to); if (next) onChange!(next); else say('No room here'); };
  const grab = (e: PointerEvent<HTMLElement>, t: Tile) => {
    if (!onChange || e.button || (e.target as Element).closest('.deskgrid__off, .deskgrid__set')) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.focus();
    el.setPointerCapture(e.pointerId);
    const size = !!(e.target as Element).closest('.deskgrid__size');
    const r = box.current!.getBoundingClientRect();
    const [x0, y0] = [e.clientX, e.clientY];
    let to = t;
    const move = (m: globalThis.PointerEvent) => {
      const [dx, dy] = [m.clientX - x0, m.clientY - y0];
      const cells = [Math.round((dx / r.width) * wide), Math.round((dy / r.height) * high)] as const;
      to = size ? sizedTo(t, ...cells, side) : movedTo(t, ...cells, side);
      setDrag({ id: t.id, size, to, dx, dy });
    };
    const end = (m: globalThis.PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      setDrag(null);
      if (m.type === 'pointerup' && (to.x !== t.x || to.y !== t.y || to.w !== t.w || to.h !== t.h)) drop(to);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  const keys = (e: KeyboardEvent, t: Tile) => {
    if (e.target !== e.currentTarget) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step) { e.preventDefault(); drop((e.shiftKey ? sizedTo : movedTo)(t, step[0], step[1], side)); }
    if (e.key === 'Enter') { e.preventDefault(); onChoose?.(t.id); }
    if (e.key === 'Delete') onChange!(tiles.filter((x) => x.id !== t.id));
  };
  const place = (t: Tile) => ({ gridArea: `${t.y + 1} / ${t.x + 1} / span ${t.h} / span ${t.w}` });

  return (
    <div ref={box} className={`deskgrid deskgrid--${side} ${onChange ? 'is-edit' : ''}`}>
      {onChange && Array.from({ length: wide * high }, (_, i) => <i key={i} className="deskgrid__cell" style={{ gridArea: `${Math.floor(i / wide) + 1} / ${(i % wide) + 1}` }} />)}
      {tiles.map((t) => {
        const own = drag?.id === t.id ? drag : null;
        const name = nameOf(t, data.view);
        return (
          <div key={t.id} className={`deskgrid__tile ${own ? 'is-dragged' : ''} ${t.id === chosen && onChange ? 'is-chosen' : ''}`} data-tone={t.set?.tone} style={{ ...place(own?.size ? own.to : t), ...(own && !own.size && { transform: `translate(${own.dx}px, ${own.dy}px)` }) }}
            {...(onChange && { tabIndex: 0, role: 'group', 'aria-label': `${name}. Arrow keys move it, with Shift they change its size, Enter opens its properties, Delete removes it`, onPointerDown: (e: PointerEvent<HTMLElement>) => grab(e, t), onKeyDown: (e: KeyboardEvent) => keys(e, t) })}>
            <div className="deskgrid__part" inert={!!onChange}><DeskPart tile={t} data={data} /></div>
            {onChange && <IconButton className="deskgrid__set" icon="settings" size={14} label={`Properties of ${name}`} onClick={() => onChoose?.(t.id)} />}
            {onChange && <IconButton className="deskgrid__off" icon="x" size={14} label={`Remove ${name}`} onClick={() => onChange(tiles.filter((x) => x.id !== t.id))} />}
            {onChange && <span className="deskgrid__size"><Icon name="cornerBR" size={14} /></span>}
          </div>
        );
      })}
    </div>
  );
}

/** Add and Start layout, for the bar above the grid. */
export function DeskTools({ side, tiles, data, onChange, say }: { side: Side; tiles: Tile[]; data: DeskData; onChange(tiles: Tile[]): void; say(text: string): void }) {
  const [adding, setAdding] = useState(false);
  const take = (kind: string, of?: string) => {
    const next = add(tiles, kind as Kind, side, of);
    setAdding(false);
    if (next) onChange(next); else say('No room. Remove a part or make one smaller');
  };
  return (
    <>
      <Button icon="plus" active={adding} onClick={() => setAdding(!adding)}>Add</Button>
      <Button icon="reset" onClick={() => { setAdding(false); onChange(startSide(side)); }}>Start layout</Button>
      {adding && (
        <section className="desksheet" aria-label="Add a part">
          <header className="screen__head"><h2>Add a part</h2><span className="grow" /><IconButton icon="x" size={16} label="Close" onClick={() => setAdding(false)} /></header>
          <div className="desksheet__list">{choicesOf(data.view).map((c) => <Button key={`${c.kind}:${c.of ?? ''}`} icon={c.icon} onClick={() => take(c.kind, c.of)}>{c.name}</Button>)}</div>
        </section>
      )}
    </>
  );
}
