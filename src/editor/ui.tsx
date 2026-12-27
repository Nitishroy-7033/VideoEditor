// Small building blocks used by every panel, on desktop and in the phone's bottom sheet.
// This is the React side of the design system: look here before making a new control. See DESIGN.md.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/Icon';

export function IconButton({ icon, label, onClick, active, disabled, size = 18, variant = 'ghost', className = '' }: {
  icon: string; label: string; onClick?: () => void; active?: boolean; disabled?: boolean; size?: number;
  variant?: 'ghost' | 'soft' | 'round'; className?: string;
}) {
  return (
    <button
      type="button" className={`ibtn ${variant === 'ghost' ? '' : `ibtn--${variant}`} ${active ? 'is-active' : ''} ${className}`} disabled={disabled}
      aria-label={label} title={label} aria-pressed={active} onClick={onClick}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Button({ children, icon, variant = 'soft', onClick, disabled, title, className = '' }: {
  children: ReactNode; icon?: string; variant?: 'soft' | 'primary' | 'danger';
  onClick?: () => void; disabled?: boolean; title?: string; className?: string;
}) {
  return (
    <button type="button" className={`btn btn--${variant} ${className}`} onClick={onClick} disabled={disabled} title={title}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

/** A small menu at a place on the screen. It closes after a click on one of its buttons, or outside. */
export function Menu({ label, at, page, keepOpen, onClose: close, children }: {
  label: string; at: { left: number; top: number; bottom: number }; page: Document; keepOpen?: boolean; onClose(): void; children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => {
    const { style } = menu.current!;
    const view = page.defaultView!;
    const { innerWidth, innerHeight } = view;
    const { width, height } = menu.current!.getBoundingClientRect();
    style.left = `${Math.max(8, Math.min(at.left, innerWidth - width - 8))}px`;
    const below = at.bottom + 6 + height < innerHeight - 8;
    style.top = `${below ? at.bottom + 6 : Math.max(8, at.top - height - 6)}px`;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') latest.current(); };
    view.addEventListener('keydown', onKey);
    return () => view.removeEventListener('keydown', onKey);
  }, [at, page]);
  return createPortal(
    <>
      <div className="pop__scrim" onContextMenu={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => {
        // A text field in the menu saves when it loses the focus. That has to happen before it is gone.
        (e.currentTarget.ownerDocument.activeElement as HTMLElement | null)?.blur();
        close();
      }} />
      <div ref={menu} className="pop" role="menu" aria-label={label}
        onClick={(e) => { if (!keepOpen && (e.target as HTMLElement).closest('button')) close(); }}>
        {children}
      </div>
    </>, page.body);
}

/** A button that opens a small menu. */
export function Pop({ label, className = 'chipbtn', button, keepOpen, children }: {
  label: string; className?: string; button: ReactNode; keepOpen?: boolean; children: ReactNode;
}) {
  const [at, setAt] = useState<DOMRect | null>(null);
  // The panel around the button may be in another window. The menu has to open in the same one.
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} type="button" className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!at}
        onClick={(e) => setAt(e.currentTarget.getBoundingClientRect())}>
        {button}
      </button>
      {at && <Menu label={label} at={at} page={anchor.current!.ownerDocument} keepOpen={keepOpen} onClose={() => setAt(null)}>{children}</Menu>}
    </>
  );
}

export function MenuItem({ icon, children, onClick, active, disabled }: {
  icon?: string; children: ReactNode; onClick(): void; active?: boolean; disabled?: boolean;
}) {
  return (
    <button type="button" role="menuitem" className={active ? 'is-active' : ''} onClick={onClick} disabled={disabled}>
      {icon && <Icon name={icon} size={15} />} {children}
    </button>
  );
}

/** `closed`: starts closed. For things that are not needed often, so a panel stays easy to read. */
export function Section({ title, onReset, closed, children }: { title: string; onReset?: () => void; closed?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!closed);
  return (
    <section className="sect">
      <header className="sect__head">
        <h3>{title}</h3>
        <span className="sect__tools">
          {onReset && <button type="button" className="link" onClick={onReset}>Reset</button>}
          <button type="button" className="link" aria-label={`${open ? 'Close' : 'Open'} ${title}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name={open ? 'up' : 'down'} size={14} />
          </button>
        </span>
      </header>
      {open && <div className="sect__body">{children}</div>}
    </section>
  );
}

const tidy = (v: number) => Math.round(v * 100) / 100;

/** A number box that lets you type freely and corrects the value when you leave it. */
export function NumInput({ value, min = -Infinity, max = Infinity, step = 1, label, className, onChange }: {
  value: number; min?: number; max?: number; step?: number; label: string; className?: string; onChange(v: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number" className={className} aria-label={label} step={step}
      min={Number.isFinite(min) ? min : undefined} max={Number.isFinite(max) ? max : undefined}
      value={draft ?? tidy(value)}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = e.target.valueAsNumber;
        if (Number.isFinite(v) && v >= min && v <= max) onChange(v);
      }}
      onBlur={(e) => {
        const v = e.target.valueAsNumber;
        if (draft !== null && Number.isFinite(v) && (v < min || v > max)) onChange(Math.max(min, Math.min(max, v)));
        setDraft(null);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

/** A slider. The blue part starts at zero, so it goes to both sides when the lowest value is below zero. */
export function Range({ label, value, min = 0, max = 100, step = 1, onChange, onReset, tone, look, title }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange(v: number): void;
  /** Double-click. */
  onReset?(): void; tone?: 'temp' | 'tint' | 'hue'; look?: 'mini' | 'vertical'; title?: string;
}) {
  const at = (v: number) => (Math.max(0, Math.min(1, (v - min) / (max - min))) * 100);
  const [from, to] = [at(0), at(value)];
  return (
    <input
      type="range" min={min} max={max} step={step} value={value} aria-label={label} title={title}
      className={`range ${tone ? `range--${tone}` : ''} ${look ? `range--${look}` : ''}`}
      style={{ ['--a' as string]: `${Math.min(from, to)}%`, ['--b' as string]: `${Math.max(from, to)}%` }}
      onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={onReset}
    />
  );
}

/** For a value that can have keyframes: it has none, it has some at another time, or one at the playhead. */
export interface Keyed { state: 'none' | 'other' | 'here'; toggle(): void }

/** The diamond next to a value sets a keyframe for it, or takes the one here away. Gold: the value has keyframes. Filled: one of them is at the playhead. */
export function KeyButton({ label, keyed: { state, toggle } }: { label: string; keyed: Keyed }) {
  return (
    <button type="button" className={`keybtn is-${state}`} aria-pressed={state === 'here'} onClick={toggle}
      title={state === 'here' ? `Remove the keyframe of ${label}` : `Add a keyframe for ${label}`} aria-label={`Keyframe for ${label}`}><Icon name="key" size={10} /></button>
  );
}
/** A control that has no place for the diamond in itself gets it at its right side. */
export function Keyable({ label, keyed, children }: { label: string; keyed?: Keyed; children: ReactNode }) {
  return keyed ? <div className="keyable">{children}<KeyButton label={label} keyed={keyed} /></div> : children;
}

export function SliderRow({ label, value, min = -100, max = 100, step = 1, onChange, tone, keyed }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange(v: number): void; tone?: 'temp' | 'tint' | 'hue'; keyed?: Keyed;
}) {
  return (
    <div className="srow">
      <span className="srow__label">
        {label}
        {keyed && <KeyButton label={label} keyed={keyed} />}
      </span>
      <Range label={label} value={value} min={min} max={max} step={step} tone={tone} onChange={onChange} />
      <NumInput className="srow__num" label={`${label} value`} value={value} min={min} max={max} step={step} onChange={onChange} />
    </div>
  );
}

/** A lowest and a highest value on one line. When both are far right, the lowest lies on top, else none could be moved. */
export function SpanRow({ label, value: [low, high], min = 0, max = 100, onChange, keyed }: {
  label: string; value: [number, number]; min?: number; max?: number; onChange(v: [number, number]): void; keyed?: Keyed;
}) {
  const at = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <div className="srow">
      <span className="srow__label">{label}{keyed && <KeyButton label={label} keyed={keyed} />}</span>
      <span className="span" style={{ ['--a' as string]: at(low), ['--b' as string]: at(high) }}>
        <input type="range" className="range" min={min} max={max} value={low} aria-label={`${label} from`} style={{ zIndex: low > (min + max) / 2 ? 1 : undefined }} onChange={(e) => onChange([Math.min(Number(e.target.value), high - 1), high])} />
        <input type="range" className="range" min={min} max={max} value={high} aria-label={`${label} to`} onChange={(e) => onChange([low, Math.max(Number(e.target.value), low + 1)])} />
      </span>
      <output className="span__num">{Math.round(low)}–{Math.round(high)}</output>
    </div>
  );
}

/**
 * A curve that is bent with points. Drag a point, double-click adds one. A double-click or a right-click on a point takes it away.
 * Everything goes from 0 to 1. `read` gives the height of the curve, so the drawing is exactly what is used.
 */
export function PointCurve({ label, points, read, tone = 'all', onMove, onAdd, onRemove }: {
  label: string; points: readonly (readonly [number, number])[]; read(x: number): number; tone?: 'all' | 'red' | 'green' | 'blue' | 'hue';
  onMove(index: number, x: number, y: number): void; onAdd(x: number, y: number): void; onRemove(index: number): void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const spot = (e: { clientX: number; clientY: number }) => {
    const r = area.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height] as const;
  };
  const line = Array.from({ length: 129 }, (_, i) => `${i ? 'L' : 'M'}${((i / 128) * 100).toFixed(2)} ${((1 - read(i / 128)) * 100).toFixed(2)}`).join('');
  return (
    <div className={`curve curve--${tone}`} role="group" aria-label={label} onContextMenu={(e) => e.preventDefault()} onDoubleClick={(e) => onAdd(...spot(e))}>
      <div className="curve__area" ref={area}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="curve__none" d={tone === 'hue' ? 'M0 50H100' : 'M0 100L100 0'} />
          <path className="curve__line" d={line} />
        </svg>
        {points.map(([x, y], i) => (
          <button key={i} type="button" className="curve__dot" style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%` }}
            aria-label={`Point ${i + 1} of ${points.length}: ${Math.round(x * 100)}, ${Math.round(y * 100)}. Arrow keys move it, Delete takes it away`}
            onPointerDown={(e) => { if (!e.button) e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(i, ...spot(e)); }}
            onDoubleClick={(e) => { e.stopPropagation(); onRemove(i); }} onContextMenu={(e) => { e.preventDefault(); onRemove(i); }}
            onKeyDown={(e) => {
              const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, number[]>)[e.key];
              if (!by && e.key !== 'Delete' && e.key !== 'Backspace') return;
              e.preventDefault();
              e.stopPropagation(); // else the playhead moves or the clip is deleted
              if (by) onMove(i, x + by[0] * 0.01, y + by[1] * 0.01); else onRemove(i);
            }} />
        ))}
      </div>
    </div>
  );
}

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  return <button type="button" role="switch" className="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function SwitchRow({ label, on, onChange, keyed }: { label: string; on: boolean; onChange(on: boolean): void; keyed?: Keyed }) {
  return <Keyable label={label} keyed={keyed}><label className="switchrow"><span>{label}</span><Switch label={label} on={on} onChange={onChange} /></label></Keyable>;
}

export function Search({ value, label = 'Search', onChange }: { value: string; label?: string; onChange(v: string): void }) {
  return (
    <div className="search">
      <Icon name="search" size={14} />
      <input placeholder={label} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && <button type="button" className="link" aria-label="Clear search" onClick={() => onChange('')}><Icon name="x" size={13} /></button>}
    </div>
  );
}

/** `used`: this one has something in it, also when another one is chosen. */
export function Segmented<T extends string>({ options, value, onChange, render, used, label, keyed }: {
  options: readonly T[]; value: T; onChange: (v: T) => void; render?: (v: T) => ReactNode; used?: (v: T) => boolean; label: string; keyed?: Keyed;
}) {
  return (
    <Keyable label={label} keyed={keyed}>
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const shown = render ? render(o) : o;
        return (
          <button
            key={o} type="button" role="radio" aria-checked={o === value} aria-label={`${label}: ${typeof shown === 'string' ? shown : o}`}
            className={`seg__opt ${o === value ? 'is-active' : ''} ${used?.(o) ? 'is-used' : ''}`} onClick={() => onChange(o)}
          >
            {shown}
          </button>
        );
      })}
    </div>
    </Keyable>
  );
}

export function Select({ value, options, onChange, label, keyed }: {
  value: string; options: readonly (readonly [string, string])[]; onChange(v: string): void; label: string; keyed?: Keyed;
}) {
  return (
    <Keyable label={label} keyed={keyed}>
    <div className="select">
      <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <Icon name="down" size={14} className="select__chev" />
    </div>
    </Keyable>
  );
}

export function NumField({ value, unit, caption, label, min, max, step, onChange, keyed }: {
  value: number; unit?: string; caption?: string; label: string; min?: number; max?: number; step?: number; onChange(v: number): void; keyed?: Keyed;
}) {
  return (
    <div className="nfield">
      <span className="nfield__box">
        <NumInput label={label} value={value} min={min} max={max} step={step} onChange={onChange} />
        {unit && <em>{unit}</em>}
        {keyed && <KeyButton label={label} keyed={keyed} />}
      </span>
      {caption && <span className="nfield__cap">{caption}</span>}
    </div>
  );
}

export function ColorField({ value, label, onChange, keyed }: { value: string; label: string; onChange(v: string): void; keyed?: Keyed }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="swatchbox">
      <span className="swatch" style={{ background: value }}>
        <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      </span>
      <input
        className="mono swatchbox__hex" aria-label={`${label} hex`} value={draft ?? value} spellCheck={false}
        onChange={(e) => { setDraft(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toUpperCase()); }}
        onBlur={() => setDraft(null)}
      />
      {keyed ? <KeyButton label={label} keyed={keyed} /> : <em>hex</em>}
    </div>
  );
}

type Handles = [x1: number, y1: number, x2: number, y2: number];
/** How a movement speeds up and slows down: from the left bottom to the right top, with two handles. */
export function CurveBox({ label, value, onChange }: { label: string; value: Handles; onChange(v: Handles): void }) {
  const box = useRef<SVGSVGElement>(null);
  const [x1, y1, x2, y2] = value.map((v, i) => (i % 2 ? 100 - v * 100 : v * 100));
  const put = (n: 0 | 1, x: number, y: number) => {
    const next = [...value] as Handles;
    next[n * 2] = tidy(Math.max(0, Math.min(1, x)));
    next[n * 2 + 1] = tidy(Math.max(-0.3, Math.min(1.3, y)));
    onChange(next);
  };
  const handle = (n: 0 | 1) => ({
    tabIndex: 0, role: 'slider', 'aria-label': `${label}: ${n ? 'end' : 'start'}`, 'aria-valuenow': value[n * 2 + 1], 'aria-valuetext': `${value[n * 2]}, ${value[n * 2 + 1]}`,
    onPointerDown: (e: React.PointerEvent) => e.currentTarget.setPointerCapture(e.pointerId),
    onPointerMove: (e: React.PointerEvent) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(box.current!.getScreenCTM()!.inverse());
      put(n, at.x / 100, 1 - at.y / 100);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      const step = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation(); // the arrows also move the playhead
      put(n, value[n * 2] + step[0], value[n * 2 + 1] + step[1]);
    },
  });
  return (
    <svg ref={box} className="curvebox" viewBox="-8 -38 116 176" role="group" aria-label={label}>
      <rect width={100} height={100} />
      <path className="curvebox__arm" d={`M0 100 L${x1} ${y1} M100 0 L${x2} ${y2}`} />
      <path className="curvebox__line" d={`M0 100 C${x1} ${y1} ${x2} ${y2} 100 0`} />
      <circle cx={x1} cy={y1} r={5} {...handle(0)} />
      <circle cx={x2} cy={y2} r={5} {...handle(1)} />
    </svg>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="frow">
      <span className="frow__label">{label}</span>
      <div className="frow__ctl">{children}</div>
    </div>
  );
}

/** A choice with the button that uses it. */
export function PickRow({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return <div className="pickrow"><span className="srow__label" title={title}>{label}</span>{children}</div>;
}

export function Tabs({ tabs, value, onChange }: { tabs: readonly (readonly [icon: string, id: string, name?: string])[]; value: string; onChange(v: string): void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([icon, id, name]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id}
          className={`tabs__tab ${value === id ? 'is-active' : ''}`} onClick={() => onChange(id)}>
          <Icon name={icon} size={14} /> <span>{name ?? id}</span>
        </button>
      ))}
    </div>
  );
}
