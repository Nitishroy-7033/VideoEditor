// Small building blocks used by every panel, on desktop and in the phone's bottom sheet.
// This is the React side of the design system: look here before making a new control. See DESIGN.md.
import { Children, createContext, isValidElement, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/Icon';
import { addStop, changeStop, MOST_COLORS, removeColor, toStrip, type Gradient } from '../model/gradient';
import { LEVEL_MARKS, levelPlace, moveLevel, SILENT } from './levels';
import { token } from './look';
import { fromHsv, fromRgb, hslToHsv, hsvToHsl, isHex, toHsv, toRgb, type Three } from '../model/colors';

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

export function Button({ children, icon, variant = 'soft', active, onClick, disabled, title, className = '', drag }: {
  children: ReactNode; icon?: string; variant?: 'soft' | 'primary' | 'danger'; /** It is the chosen one, or it is switched on. */ active?: boolean;
  onClick?: () => void; disabled?: boolean; title?: string; className?: string;
  /** Makes the button something that can be dragged, for example to the timeline. */
  drag?: { draggable: boolean; onDragStart(e: React.DragEvent): void; onDragEnd(): void };
}) {
  return (
    <button type="button" className={`btn btn--${variant} ${active ? 'is-on' : ''} ${className}`} aria-pressed={active} onClick={onClick} disabled={disabled} title={title} {...drag}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

const HOLD = 1000; // ms. As long as the movement of .keytile::after in motion.css

/** A large key of a control desk, for a finger. `note` says its state in words. `hold`: it works only after a press of one second, so a touch by mistake does nothing. */
export function KeyTile({ icon, label, note, on, tone, hold, disabled, onPress }: {
  icon: string; label: string; note?: string; on?: boolean; /** Of the switched on state: chosen, or something to be careful with. */ tone?: 'accent' | 'bad'; hold?: boolean; disabled?: boolean; onPress(): void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [held, setHeld] = useState(false);
  const free = () => { clearTimeout(timer.current); setHeld(false); };
  const press = () => { if (disabled || held) return; setHeld(true); timer.current = setTimeout(() => { setHeld(false); onPress(); }, HOLD); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button type="button" className={`keytile ${on ? `is-${tone === 'bad' ? 'bad' : 'active'}` : ''} ${held ? 'is-held' : ''}`} disabled={disabled} aria-pressed={!!on} title={hold ? `Hold for one second: ${label}` : undefined}
      {...(hold ? {
        onPointerDown: (e: PointerEvent) => { if (!e.button) press(); }, onPointerUp: free, onPointerLeave: free, onPointerCancel: free, onBlur: free, onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
        onKeyDown: (e: KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); press(); } }, onKeyUp: free,
      } : { onClick: onPress })}>
      <Icon name={icon} size={20} />
      <span className="keytile__name">{label}</span>
      {note && <small>{note}</small>}
    </button>
  );
}
/** A small key inside a part of a control desk, as one scene of all scenes. */
export function SwitchTile({ icon, label, title, on, tone, onPress }: { icon?: string; label: string; title?: string; on: boolean; tone?: 'accent' | 'bad'; onPress(): void }) {
  return <button type="button" className={`keytile keytile--small ${on ? `is-${tone === 'bad' ? 'bad' : 'active'}` : ''}`} aria-pressed={on} aria-label={title} onClick={onPress}>{icon && <Icon name={icon} size={14} />}<span className="keytile__name">{label}</span></button>;
}

/** The buttons of a menu that the arrow keys go through. The clear button of a search field is not one of them. */
const stops = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter((b) => !b.closest('.search'));

/** The keys of an open menu: arrows, Home and End move, a letter jumps to the next one that starts with it, Esc closes. */
function menuKeys(e: KeyboardEvent<HTMLDivElement>, close: () => void) {
  // The menu has the keyboard while it is open. Else Space plays the video and the arrows move the playhead.
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); close(); return; }
  const el = e.target as HTMLElement;
  const all = stops(e.currentTarget);
  const go = (to: HTMLElement | undefined) => { e.preventDefault(); to?.focus(); };
  const find = e.currentTarget.querySelector<HTMLInputElement>('.search input');
  if (el === find) {
    if (e.key === 'ArrowDown') go(all[0]);
    else if (e.key === 'Enter') { e.preventDefault(); all[0]?.click(); }
    return;
  }
  const at = all.indexOf(el as HTMLButtonElement);
  if (at < 0) return; // a text field in the menu keeps its keys
  if (e.key === 'ArrowDown') go(all[(at + 1) % all.length]);
  else if (e.key === 'ArrowUp') go(at === 0 && find ? find : all[(at - 1 + all.length) % all.length]);
  else if (e.key === 'Home') go(all[0]);
  else if (e.key === 'End') go(all.at(-1));
  else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const key = e.key.toLowerCase();
    go([...all.slice(at + 1), ...all.slice(0, at + 1)].find((b) => b.textContent!.trim().toLowerCase().startsWith(key)));
  }
}

/**
 * A small menu at a place on the screen. It closes after a click on one of its buttons, or outside.
 * It is at least as wide as `at`. The keyboard starts in the search field, else on the chosen one, else on the first button,
 * and goes back to where it was when the menu closes.
 * `list`: it holds its own list (see <Select>), so it is not a menu itself. `panel`: it holds controls, not entries.
 */
export function Menu({ label, at, page, keepOpen, list, panel, onClose: close, children }: {
  label: string; at: { left: number; top: number; bottom: number; width?: number }; page: Document; keepOpen?: boolean; list?: boolean; panel?: boolean; onClose(): void; children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const latest = useRef(close);
  latest.current = close;
  const back = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const { style } = menu.current!;
    const view = page.defaultView!;
    const { innerWidth, innerHeight } = view;
    style.maxHeight = ''; // measure the whole menu, also when this runs again
    if (at.width && menu.current!.offsetWidth < at.width) style.width = `${at.width}px`;
    const { width, height } = menu.current!.getBoundingClientRect();
    style.left = `${Math.max(8, Math.min(at.left, innerWidth - width - 8))}px`;
    // Below the button if it fits, else on the side with more room, and not higher than that room: then it scrolls.
    const roomBelow = innerHeight - at.bottom - 14;
    const roomAbove = at.top - 14;
    const below = height <= roomBelow || roomBelow >= roomAbove;
    style.top = style.bottom = '';
    style.maxHeight = height > (below ? roomBelow : roomAbove) ? `${below ? roomBelow : roomAbove}px` : '';
    // Above the button it hangs from its lower edge, so it stays at the button when a search makes it shorter.
    if (below) style.top = `${at.bottom + 6}px`;
    else style.bottom = `${innerHeight - at.top + 6}px`;
    // Also when the focus is somewhere else, for example after a right-click.
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') latest.current(); };
    view.addEventListener('keydown', onKey);
    return () => view.removeEventListener('keydown', onKey);
  }, [at, page]);
  useLayoutEffect(() => {
    const box = menu.current!;
    const active = page.activeElement as HTMLElement | null;
    if (!box.contains(active)) back.current = active;
    const chosen = box.querySelector<HTMLElement>('[aria-selected="true"]');
    chosen?.scrollIntoView({ block: 'nearest' });
    (box.querySelector<HTMLElement>('.search input') ?? chosen ?? stops(box)[0])?.focus({ preventScroll: true });
    return () => {
      // Only when the focus would be lost: a button of the menu may have opened something that took it.
      page.defaultView!.requestAnimationFrame(() => {
        const to = back.current;
        if (to?.isConnected && (!page.activeElement || page.activeElement === page.body)) to.focus({ preventScroll: true });
      });
    };
  }, [page]);
  return createPortal(
    <>
      <div className="pop__scrim" onContextMenu={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => {
        // A text field in the menu saves when it loses the focus. That has to happen before it is gone.
        (e.currentTarget.ownerDocument.activeElement as HTMLElement | null)?.blur();
        close();
      }} />
      <div ref={menu} className={`pop ${list ? 'pop--list' : ''}`} role={list ? undefined : panel ? 'dialog' : 'menu'} aria-label={list ? undefined : label}
        onKeyDown={(e) => menuKeys(e, close)}
        onClick={(e) => { const hit = (e.target as HTMLElement).closest('button'); if (!keepOpen && hit && !hit.closest('.search')) close(); }}>
        {children}
      </div>
    </>,
    // A dialog that covers the page, like the settings, blocks everything outside of it.
    [...page.querySelectorAll('dialog:modal')].at(-1) ?? page.body);
}

/**
 * A button that opens a small menu. It stays lit while the menu is open, and its arrow turns.
 * `arrow={false}` for a button with only an icon.
 */
export function Pop({ label, className = 'chipbtn', button, keepOpen, arrow = true, children }: {
  label: string; className?: string; button: ReactNode; keepOpen?: boolean; arrow?: boolean;
  /** As a function it gets the way to close the menu, for an entry of a menu that stays open but opens a window. */
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [at, setAt] = useState<DOMRect | null>(null);
  // The panel around the button may be in another window. The menu has to open in the same one.
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} type="button" className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!at}
        onClick={(e) => setAt(e.currentTarget.getBoundingClientRect())}>
        {button}
        {arrow && <Icon name="down" size={12} className="chev" />}
      </button>
      {at && <Menu label={label} at={at} page={anchor.current!.ownerDocument} keepOpen={keepOpen} onClose={() => setAt(null)}>{typeof children === 'function' ? children(() => setAt(null)) : children}</Menu>}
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
/**
 * A group in a panel. With `on` and `onToggle` it has a switch before its title:
 * switched off, only the head is shown, so a long panel stays short.
 */
/** The pin of one group in a <PinGroup>: null outside one, and inside a group, so only the outer group has a pin. */
const PinSlot = createContext<{ pinned: boolean; toggle(): void } | null>(null);

/**
 * Groups that can be pinned to the top of a panel. Each child is a group (a <Section>) with its own key.
 * Pinned groups come first, in the order they were pinned; the others keep their order. Kept on this device under `name`.
 */
export function PinGroup({ name, children }: { name: string; children: ReactNode }) {
  const store = `pins:${name}`;
  const [pins, setPins] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(store) ?? '[]'); } catch { return []; } });
  const toggle = (key: string) => {
    const next = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
    setPins(next);
    localStorage.setItem(store, JSON.stringify(next));
  };
  const all = Children.toArray(children).filter(isValidElement);
  // A key may carry a state after a space, as `steady on`: the pin belongs to the part before it.
  const keyOf = (c: (typeof all)[number]) => String(c.key).replace(/^\.\$/, '').split(' ')[0];
  const first = pins.map((k) => all.find((c) => keyOf(c) === k)).filter((c) => c !== undefined);
  const rest = all.filter((c) => !pins.includes(keyOf(c)));
  return <>{[...first, ...rest].map((c) => <PinSlot.Provider key={keyOf(c)} value={{ pinned: pins.includes(keyOf(c)), toggle: () => toggle(keyOf(c)) }}>{c}</PinSlot.Provider>)}</>;
}

export function Section({ title, onReset, closed, on, onToggle, children }: {
  title: string; onReset?: () => void; closed?: boolean; on?: boolean; onToggle?(on: boolean): void; children: ReactNode;
}) {
  const [open, setOpen] = useState(!closed);
  const pin = useContext(PinSlot);
  const switched = onToggle !== undefined;
  const shown = open && (!switched || !!on);
  return (
    <section className={`sect ${switched && !on ? 'is-off' : ''} ${shown ? 'is-open' : ''}`}>
      <header className="sect__head">
        {switched && <Switch label={`${title} on`} on={!!on} onChange={onToggle} />}
        <h3>{title}</h3>
        {/* The whole head opens and closes the group. The button lies over it, so the heading keeps its own name. */}
        {(!switched || on) && <button type="button" className="sect__fold" aria-label={`${open ? 'Close' : 'Open'} ${title}`} aria-expanded={open} onClick={() => setOpen(!open)} />}
        <span className="sect__tools">
          {pin && <IconButton icon="pin" className="sect__pin" label={pin.pinned ? `Unpin ${title}` : `Pin ${title} to the top`} size={13} active={pin.pinned} onClick={pin.toggle} />}
          <IconButton icon="reset" label={`Reset ${title}`} size={13} onClick={onReset} disabled={!onReset} />
        </span>
      </header>
      {shown && <div className="sect__body"><PinSlot.Provider value={null}>{children}</PinSlot.Provider></div>}
    </section>
  );
}

const tidy = (v: number) => Math.round(v * 100) / 100;

/** What a drag changes: a number, its lowest and highest value and its step. */
interface Scrubbed { value: number; min?: number; max?: number; step?: number; onChange(v: number): void; onStart?(): void }

/**
 * Drag left or right to change a number: one step for each 2 pixels, with Shift 10 times faster, with Alt 10 times finer.
 * Gives the handlers for the thing that is grabbed: a number box, its label or its unit.
 * A click without a move does not change anything: it puts the cursor in a number box, so it can still be typed in.
 * A box that has the focus is being typed in, so a drag there selects text as usual.
 */
export function useScrub(scrubbed: Scrubbed) {
  const latest = useRef(scrubbed);
  latest.current = scrubbed;
  const typing = (el: HTMLElement) => el instanceof HTMLInputElement && el === el.ownerDocument.activeElement;
  return {
    className: 'scrub',
    // Else the box gets the focus at once, and the drag would select its text.
    onMouseDown: (e: { button: number; currentTarget: HTMLElement; preventDefault(): void }) => { if (!e.button && !typing(e.currentTarget)) e.preventDefault(); },
    onPointerDown(e: PointerEvent<HTMLElement>) {
      const el = e.currentTarget;
      if (e.button || typing(el)) return;
      e.preventDefault();
      const page = el.ownerDocument;
      const view = page.defaultView!;
      const { min = -Infinity, max = Infinity } = latest.current;
      const start = e.clientX;
      let last = start;
      let now = latest.current.value;
      let moved = false;
      const move = (m: globalThis.PointerEvent) => {
        if (m.pointerId !== e.pointerId) return;
        if (!moved) {
          if (Math.abs(m.clientX - start) < 3) return; // a click that shook a little
          moved = true;
          page.documentElement.classList.add('is-scrubbing');
          latest.current.onStart?.();
        }
        const { step = 1, onChange } = latest.current;
        const by = step * (m.shiftKey ? 10 : m.altKey ? 0.1 : 1);
        now = Math.max(min, Math.min(max, now + ((m.clientX - last) / 2) * by));
        last = m.clientX;
        // To whole steps, without the tiny errors of decimal numbers.
        const places = Math.max(0, Math.ceil(-Math.log10(by) - 1e-9));
        onChange(Math.max(min, Math.min(max, Number((Math.round(now / by) * by).toFixed(places)))));
      };
      const end = (u: globalThis.PointerEvent) => {
        if (u.pointerId !== e.pointerId) return;
        view.removeEventListener('pointermove', move);
        view.removeEventListener('pointerup', end);
        view.removeEventListener('pointercancel', end);
        page.documentElement.classList.remove('is-scrubbing');
        if (!moved && u.type === 'pointerup' && el instanceof HTMLInputElement) { el.focus(); el.select(); }
      };
      view.addEventListener('pointermove', move);
      view.addEventListener('pointerup', end);
      view.addEventListener('pointercancel', end);
    },
  };
}

/** A number box that lets you type freely and corrects the value when you leave it. Dragging it left or right changes the value (see useScrub). */
export function NumInput({ value, min = -Infinity, max = Infinity, step = 1, label, className = '', onChange }: {
  value: number; min?: number; max?: number; step?: number; label: string; className?: string; onChange(v: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useScrub({ value, min, max, step, onChange });
  return (
    <input
      {...scrub} type="number" className={`${scrub.className} ${className}`} aria-label={label} step={step}
      title="Drag left or right to change it. Shift: faster, Alt: finer"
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
export function Range({ label, value, min = 0, max = 100, step = 1, onChange, onReset, tone, look, fader, title, says }: {
  label: string; value: number; min?: number; max?: number; step?: number | 'any'; onChange(v: number): void;
  /** Double-click. */
  onReset?(): void; tone?: 'temp' | 'tint' | 'hue'; look?: 'mini' | 'vertical'; title?: string;
  /** The thick one of a sound mixer, with a mark in the middle for the normal volume. */
  fader?: boolean;
  /** What a screen reader says instead of the number. */
  says?: string;
}) {
  const at = (v: number) => (Math.max(0, Math.min(1, (v - min) / (max - min))) * 100);
  const [from, to] = [at(0), at(value)];
  return (
    <input
      type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={says} title={title}
      className={`range ${tone ? `range--${tone}` : ''} ${look ? `range--${look}` : ''} ${fader ? 'range--fader' : ''}`}
      style={{ ['--a' as string]: `${Math.min(from, to)}%`, ['--b' as string]: `${Math.max(from, to)}%` }}
      onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={onReset}
    />
  );
}

/** How loud a sound is, from -60 to 0 dB. The bar moves with every picture of the screen, and a line stays at the loudest moment. */
export function LevelMeter({ read, upright, scale, onHold }: {
  /** The loudest moment of the sound just now, from 0 to 1. Asked for every picture. */
  read(): number; upright?: boolean;
  /** Shows the dB numbers next to it. */
  scale?: boolean;
  /** Gets the place of the line in dB, when it changes. */
  onHold?(db: number): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ read, onHold });
  now.current = { read, onHold };
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d')!;
    // A panel can move to a window of its own, so the window is asked for again each time.
    const view = () => el.ownerDocument.defaultView ?? window;
    let [state, before, drawn, told] = [SILENT, performance.now(), '', NaN];
    let [paint, painted]: [CanvasGradient | null, number] = [null, 0];
    let [frame, asked] = [0, view()];
    const next = () => { asked = view(); frame = asked.requestAnimationFrame(tick); };
    const tick = () => {
      next();
      const time = performance.now();
      state = moveLevel(state, now.current.read(), (time - before) / 1000);
      before = time;
      if (state.hold !== told) now.current.onHold?.(told = state.hold);
      const [w, h] = [Math.round(el.clientWidth * asked.devicePixelRatio), Math.round(el.clientHeight * asked.devicePixelRatio)];
      if (!w || !h) return;
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; paint = null; }
      // The colors can change in the settings while it runs.
      if (!paint || time - painted > 1000) {
        paint = upright ? ctx.createLinearGradient(0, h, 0, 0) : ctx.createLinearGradient(0, 0, w, 0);
        for (const [at, color] of [[0, '--ok'], [0.62, '--ok'], [0.8, '--warn'], [0.96, '--bad']] as const) paint.addColorStop(at, token(color));
        [painted, drawn] = [time, ''];
      }
      const long = upright ? h : w;
      const [bar, line] = [levelPlace(state.level) * long, levelPlace(state.hold) * long];
      const picture = `${bar.toFixed(1)} ${line.toFixed(1)}`;
      if (picture === drawn) return;
      drawn = picture;
      const fill = (from: number, size: number) => (upright ? ctx.fillRect(0, h - from - size, w, size) : ctx.fillRect(from, 0, size, h));
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = paint;
      ctx.globalAlpha = 0.16;
      fill(0, long);
      ctx.globalAlpha = 1;
      fill(0, bar);
      const thick = 2 * asked.devicePixelRatio;
      if (line > 0) fill(Math.max(0, line - thick), thick);
    };
    next();
    return () => asked.cancelAnimationFrame(frame);
  }, [upright]);
  return (
    <span className={`level ${upright ? 'level--upright' : ''}`} title="Loudness" aria-hidden>
      <canvas ref={canvas} />
      {scale && <span className="level__scale">{LEVEL_MARKS.map((db) => <span key={db}>{`${db}`.replace('-', '−')}</span>)}</span>}
    </span>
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

/** The last column of a row: puts its value back. Empty when the row has no normal value, so all rows stay in line. */
export function RowReset({ label, onReset }: { label: string; onReset?: () => void }) {
  return onReset === undefined ? <span className="row__noreset" /> : <IconButton icon="reset" label={`Reset ${label}`} size={13} className="row__reset" onClick={onReset} />;
}

/** Another way to write the number of a slider, when it does not go up evenly, as kelvin. */
export interface Scale { read(value: number): number; write(shown: number): number; min: number; max: number; step: number; unit: string }

export function SliderRow({ label, value, min = -100, max = 100, step = 1, onChange, tone, keyed, normal, scale }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange(v: number): void; tone?: 'temp' | 'tint' | 'hue'; keyed?: Keyed;
  /** The value that the reset at the end of the row puts back. Without it the row has no reset. */
  normal?: number;
  /** The box shows and takes these numbers, and the slider keeps its own. */
  scale?: Scale;
}) {
  const box = scale
    ? { value: scale.read(value), min: scale.min, max: scale.max, step: scale.step, onChange: (v: number) => onChange(scale.write(v)) }
    : { value, min, max, step, onChange };
  return (
    <div className="srow">
      <span className="srow__label">
        <ScrubText {...box}>{label}</ScrubText>
      </span>
      <Range label={label} value={value} min={min} max={max} step={step} tone={tone} onChange={onChange} says={scale && `${box.value} ${scale.unit}`} />
      <NumInput className="srow__num" label={`${label} value`} {...box} />
      {keyed ? <KeyButton label={label} keyed={keyed} /> : <span className="srow__nokey" />}
      <RowReset label={label} onReset={normal === undefined ? undefined : () => onChange(normal)} />
    </div>
  );
}

/** Two numbers of one thing on one line, as X and Y of a place: label at the left, the two boxes after it, each with its letter. */
export function PairRow({ label, names = ['X', 'Y'], keyed, onReset, children }: {
  label: string; names?: [string, string]; keyed?: Keyed; onReset?: () => void; children: ReactNode;
}) {
  return (
    <div className={`pairrow ${names.some((n) => n.length > 1) ? 'pairrow--words' : ''}`}>
      <span className="pairrow__label">{label}</span>
      <div className="pairrow__pair">
        {Children.toArray(children).map((child, i) => <span key={i} className="pairrow__cell"><em>{names[i]}</em>{child}</span>)}
      </div>
      {keyed ? <KeyButton label={label} keyed={keyed} /> : <span className="srow__nokey" />}
      <RowReset label={label} onReset={onReset} />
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
 * With `onChoose` one point is the chosen one, for controls next to the curve. `scale`: words under it, from left to right.
 */
export function PointCurve({ label, points, read, tone = 'all', chosen, onChoose, name, scale, behind, onMove, onAdd, onRemove }: {
  label: string; points: readonly (readonly [number, number])[]; read(x: number): number; tone?: 'all' | 'red' | 'green' | 'blue' | 'hue' | 'level' | 'sound';
  chosen?: number; onChoose?(index: number): void; name?(index: number): string; scale?: readonly string[];
  /** Something to see behind the curve, as how often each brightness is in the picture. */
  behind?: ReactNode;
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
        {behind && <div className="curve__behind" aria-hidden>{behind}</div>}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="curve__none" d={tone === 'hue' || tone === 'level' || tone === 'sound' ? 'M0 50H100' : 'M0 100L100 0'} />
          <path className="curve__line" d={line} />
        </svg>
        {points.map(([x, y], i) => (
          <button key={i} type="button" className={`curve__dot ${i === chosen ? 'is-active' : ''}`} aria-pressed={onChoose && i === chosen} onFocus={() => onChoose?.(i)} style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%` }}
            aria-label={`Point ${i + 1} of ${points.length}: ${name?.(i) ?? `${Math.round(x * 100)}, ${Math.round(y * 100)}`}. Arrow keys move it, Delete takes it away`}
            onPointerDown={(e) => { if (!e.button) { e.currentTarget.setPointerCapture(e.pointerId); onChoose?.(i); } }}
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
      {scale && <div className="curve__scale" aria-hidden>{scale.map((s) => <span key={s}>{s}</span>)}</div>}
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

type Choice = readonly [id: string, name: string];
/** A list with more choices than this gets a search field. */
const LONG_LIST = 9;

/**
 * A field that opens a list to choose one of many. The list looks like the menus of the app, not like the one of the computer.
 * Arrow keys open it and move in it, a letter jumps to the next choice that starts with it, Enter picks, Esc closes.
 * Long lists start in a search field.
 */
export function Select({ value, options, onChange, label, keyed, fonts }: {
  value: string; options: readonly Choice[]; onChange(v: string): void; label: string; keyed?: Keyed;
  /** The choices are fonts: each name is written in its own. */
  fonts?: boolean;
}) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const field = useRef<HTMLButtonElement>(null);
  const list = useId();
  const open = () => setAt(field.current!.getBoundingClientRect());
  return (
    <Keyable label={label} keyed={keyed}>
      <button ref={field} type="button" className="select" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={!!at}
        aria-controls={at ? list : undefined} onClick={open}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); open(); } }}>
        <span className="select__value" style={fonts ? { fontFamily: `"${value}"` } : undefined}>{options.find(([id]) => id === value)?.[1] ?? ''}</span>
        <Icon name="down" size={14} className="chev" />
      </button>
      {at && (
        <Menu label={label} at={at} page={field.current!.ownerDocument} list onClose={() => setAt(null)}>
          <Choices id={list} label={label} value={value} options={options} fonts={fonts} onPick={onChange} />
        </Menu>
      )}
    </Keyable>
  );
}

function Choices({ id, label, value, options, fonts, onPick }: { id: string; label: string; value: string; options: readonly Choice[]; fonts?: boolean; onPick(v: string): void }) {
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const shown = words ? options.filter(([, name]) => name.toLowerCase().includes(words)) : options;
  return (
    <>
      {options.length > LONG_LIST && <Search value={find} onChange={setFind} />}
      <div id={id} className="pop__list" role="listbox" aria-label={label}>
        {shown.map(([v, name]) => (
          <button key={v} type="button" role="option" aria-selected={v === value} data-value={v} className={v === value ? 'is-active' : ''} onClick={() => onPick(v)}>
            <span style={fonts ? { fontFamily: `"${v}"` } : undefined}>{name}</span>
            {v === value && <Icon name="check" size={14} />}
          </button>
        ))}
        {!shown.length && <p className="hint pop__none">Nothing found</p>}
      </div>
    </>
  );
}

/** A label or a unit that changes its number when it is dragged left or right, like the number box itself. */
export function ScrubText({ as: Tag = 'span', className = '', title, children, ...scrubbed }: Scrubbed & { as?: 'span' | 'em' | 'b'; className?: string; title?: string; children: ReactNode }) {
  const scrub = useScrub(scrubbed);
  return <Tag {...scrub} className={`${scrub.className} ${className}`} title={title}>{children}</Tag>;
}

/** The time of the playhead. Dragging it left or right moves the playhead one frame for each 2 pixels, with Shift 10 frames. */
export function ScrubTime({ time, total, onSeek, onStart, children }: { time: number; total: number; onSeek(s: number): void; onStart(): void; children: ReactNode }) {
  return (
    <ScrubText as="b" value={time} min={0} max={total} step={1 / 30} onChange={onSeek} onStart={onStart}
      title="Drag left or right to move the playhead frame by frame. Shift: faster">{children}</ScrubText>
  );
}

export function NumField({ value, unit, caption, label, min, max, step, onChange, keyed }: {
  value: number; unit?: string; caption?: string; label: string; min?: number; max?: number; step?: number; onChange(v: number): void; keyed?: Keyed;
}) {
  return (
    <div className="nfield">
      <span className="nfield__box">
        <NumInput label={label} value={value} min={min} max={max} step={step} onChange={onChange} />
        {unit && <ScrubText as="em" value={value} min={min} max={max} step={step} onChange={onChange}>{unit}</ScrubText>}
        {keyed && <KeyButton label={label} keyed={keyed} />}
      </span>
      {caption && <ScrubText className="nfield__cap" value={value} min={min} max={max} step={step} onChange={onChange}>{caption}</ScrubText>}
    </div>
  );
}

/** A time as people write it, like 1:05.40. */
export const clockOf = (s: number) => {
  const n = Math.round(Math.max(0, s) * 100);
  return `${Math.floor(n / 6000)}:${String(Math.floor(n / 100) % 60).padStart(2, '0')}.${String(n % 100).padStart(2, '0')}`;
};
/** Reads 65.4, 1:05.4 and 0:01:05,4. NaN when it is no time. */
export const readClock = (text: string) => (/^\s*(\d+:){0,2}\d+([.,]\d*)?\s*$/.test(text) ? text.replace(',', '.').split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : NaN);

/** An exact time. It can be typed, and dragged like every number. */
export function TimeField({ value, label, min = 0, max = Infinity, onChange }: { value: number; label: string; min?: number; max?: number; onChange(v: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useScrub({ value, min, max, step: 0.01, onChange });
  const done = () => {
    const v = draft === null ? NaN : readClock(draft);
    if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)));
    setDraft(null);
  };
  return (
    <input
      {...scrub} type="text" inputMode="decimal" className={`${scrub.className} timefield`} aria-label={label} title="Drag left or right to change it. Shift: faster, Alt: finer"
      value={draft ?? clockOf(value)} onChange={(e) => setDraft(e.target.value)} onBlur={done}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

/** The colors the picker offers below its numbers: a title and colors for each group. Asked for when the picker opens. */
export const ColorChoices = createContext<() => (readonly [title: string, colors: readonly string[]])[]>(() => []);

/** A color: its dot opens the picker, and the code can be typed. */
export function ColorField({ value, label, onChange, keyed }: { value: string; label: string; onChange(v: string): void; keyed?: Keyed }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const field = useRef<HTMLDivElement>(null);
  return (
    <div ref={field} className="swatchbox">
      <button type="button" className="swatch" aria-label={label} title="Choose a color" aria-haspopup="dialog" aria-expanded={!!at} style={{ background: value }}
        onClick={() => setAt(field.current!.getBoundingClientRect())} />
      <input
        className="mono swatchbox__hex" aria-label={`${label} hex`} value={draft ?? value} spellCheck={false}
        onChange={(e) => { setDraft(e.target.value); if (isHex(e.target.value)) onChange(e.target.value.toUpperCase()); }}
        onBlur={() => setDraft(null)}
      />
      {keyed ? <KeyButton label={label} keyed={keyed} /> : <em>hex</em>}
      {at && (
        <Menu label="Choose a color" at={at} page={field.current!.ownerDocument} keepOpen panel onClose={() => setAt(null)}>
          <Picker value={isHex(value) ? value.toUpperCase() : fromHsv([0, 0, 0])} onChange={onChange} />
        </Menu>
      )}
    </div>
  );
}

/** Colors that go over into each other. A click on the strip adds a color, its dots can be dragged, and the chosen one is changed below. */
export function GradientField({ value: g, label, onChange, keyed }: { value: Gradient; label: string; onChange(g: Gradient): void; keyed?: Keyed }) {
  const [chosen, setChosen] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const at = Math.min(chosen, g.stops.length - 1);
  const stop = g.stops[at];
  const place = (x: number) => { const r = strip.current!.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100))); };
  const move = (i: number, to: number) => onChange(changeStop(g, i, { at: Math.max(0, Math.min(100, to)) }));
  const remove = (i: number) => { onChange(removeColor(g, i)); setChosen(0); };
  return (
    <div className="gradient" role="group" aria-label={label}>
      <Keyable label={label} keyed={keyed}>
        <div ref={strip} className="gradient__strip" style={{ background: toStrip(g) }} title={g.stops.length < MOST_COLORS ? 'Click to add a color' : undefined}
          onClick={(e) => { if (e.target !== e.currentTarget) return; const next = addStop(g, place(e.clientX)); if (next) { onChange(next); setChosen(next.stops.length - 1); } }}>
          {g.stops.map((s, i) => (
            <button key={i} type="button" className={`gradient__dot ${i === at ? 'is-active' : ''}`} style={{ left: `${s.at}%`, background: s.color }} aria-pressed={i === at}
              aria-label={`Color ${i + 1} at ${s.at} percent. Arrow keys move it, Delete takes it away`}
              onPointerDown={(e) => { setChosen(i); if (!e.button) e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId) && place(e.clientX) !== s.at) move(i, place(e.clientX)); }}
              onKeyDown={(e) => {
                const by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[e.key];
                if (!by && e.key !== 'Delete' && e.key !== 'Backspace') return;
                e.preventDefault();
                e.stopPropagation(); // else the playhead moves or the clip is deleted
                if (by) move(i, s.at + by * (e.shiftKey ? 10 : 1)); else remove(i);
              }} />
          ))}
        </div>
      </Keyable>
      <div className="colorline">
        <ColorField label={`${label}, color ${at + 1}`} value={stop.color} onChange={(color) => onChange(changeStop(g, at, { color }))} />
        <NumField label="Place of the color" unit="%" min={0} max={100} value={stop.at} onChange={(to) => move(at, to)} />
        <IconButton icon="trash" label="Remove this color" size={14} disabled={g.stops.length < 3} onClick={() => remove(at)} />
      </div>
      <Segmented label={`${label}, shape`} options={['line', 'circle'] as const} value={g.shape} onChange={(shape) => onChange({ ...g, shape })} render={(s) => (s === 'line' ? 'Line' : 'Circle')} />
      {g.shape === 'line' && <SliderRow label="Angle" min={0} max={360} value={g.angle} normal={90} onChange={(angle) => onChange({ ...g, angle })} />}
    </div>
  );
}

/** One line of a `<SortList>`. `note` is a small word at its end, `menu` its `<MenuItem>`s. */
export interface SortRow { id: string; name: string; icon?: ReactNode; note?: string; off?: boolean; menu?: ReactNode }
/** A list that is worked through from the top: each line can be switched off, chosen, and dragged to another place by its grip. */
export function SortList({ label, rows, chosen, onChoose, onOff, onMove }: {
  label: string; rows: readonly SortRow[]; chosen: string | null; onChoose(id: string): void; onOff(id: string, off: boolean): void;
  /** `to`: its new place in the list. */
  onMove(id: string, to: number): void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; from: number; to: number } | null>(null);
  const placeAt = (y: number, from: number) => {
    const tops = [...list.current!.children].map((c) => c.getBoundingClientRect());
    return tops.filter((r, i) => i !== from && y > r.top + r.height / 2).length;
  };
  const keys = (e: KeyboardEvent, id: string, at: number) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    if (rows[at + by]) onMove(id, at + by);
  };
  return (
    <ul className={`sortlist ${drag ? 'is-dragging' : ''}`} aria-label={label} ref={list}>
      {rows.map((r, i) => {
        const edge = !drag || drag.to === drag.from || drag.id === r.id ? '' : i === drag.to ? (drag.to > drag.from ? 'is-after' : 'is-before') : '';
        return (
          <li key={r.id} className={`sortlist__row ${r.id === chosen ? 'is-active' : ''} ${r.off ? 'is-off' : ''} ${drag?.id === r.id ? 'is-moved' : ''} ${edge}`}>
            <button type="button" className="sortlist__grip" aria-label={`Move ${r.name}`} title="Drag to another place, or use the arrow keys" disabled={rows.length < 2} onKeyDown={(e) => keys(e, r.id, i)}
              onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: r.id, from: i, to: i }); }}
              onPointerMove={(e) => { if (drag) { const to = placeAt(e.clientY, drag.from); if (to !== drag.to) setDrag({ ...drag, to }); } }}
              onPointerUp={() => { if (drag && drag.to !== drag.from) onMove(drag.id, drag.to); setDrag(null); }}
              onPointerCancel={() => setDrag(null)}>
              <Icon name="grip" size={12} />
            </button>
            <IconButton icon={r.off ? 'eyeOff' : 'eye'} size={14} label={r.off ? `Switch on ${r.name}` : `Switch off ${r.name}`} onClick={() => onOff(r.id, !r.off)} />
            <button type="button" className="sortlist__name" aria-pressed={r.id === chosen} onClick={() => onChoose(r.id)}>
              {r.icon}
              <span className="ellipsis">{r.name}</span>
              {r.note && <small>{r.note}</small>}
            </button>
            {r.menu && <Pop label={`More for ${r.name}`} className="ibtn" arrow={false} button={<Icon name="more" size={14} />}>{r.menu}</Pop>}
          </li>
        );
      })}
    </ul>
  );
}

/** How a whole is shared out: one bar with a part for each, and their names and amounts below. The color never stands alone, the name is next to it. */
export function ShareBar({ label, parts }: { label: string; parts: readonly { name: string; value: number; text: string; tone: 'video' | 'audio' | 'image' | 'copy' | 'other' }[] }) {
  const all = parts.reduce((n, p) => n + p.value, 0) || 1;
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="share" role="group" aria-label={label}>
      <div className="share__bar" aria-hidden>{shown.map((p) => <i key={p.name} className={`share__part share__part--${p.tone}`} style={{ flexGrow: p.value / all }} />)}</div>
      <ul className="share__list">
        {shown.map((p) => <li key={p.name}><i className={`share__part share__part--${p.tone}`} /><span>{p.name}</span><b>{p.text}</b><em>{p.value / all < 0.01 ? '<1' : Math.round((p.value / all) * 100)}%</em></li>)}
      </ul>
    </div>
  );
}

const NUMBERS = { RGB: [['Red', 255], ['Green', 255], ['Blue', 255]], HSL: [['Hue', 360], ['Saturation', 100], ['Lightness', 100]] } as const;
type Numbers = keyof typeof NUMBERS;
let lastNumbers: Numbers = 'RGB'; // the picker opens with the numbers used last
/** The pipette of Chrome and Electron. Other browsers do not have it. */
type Dropper = new () => { open(): Promise<{ sRGBHex: string }> };

function Picker({ value, onChange }: { value: string; onChange(v: string): void }) {
  const [kept, setKept] = useState(() => toHsv(value));
  const [numbers, setNumbers] = useState(lastNumbers);
  const [groups] = useState(useContext(ColorChoices)); // fixed while it is open, else it fills up during a drag
  const area = useRef<HTMLDivElement>(null);
  // Black and grey have no hue. The one from before is kept as long as the color is the same.
  const hsv = fromHsv(kept) === value ? kept : toHsv(value);
  const [h, s, v] = hsv;
  const set = (next: Three) => { setKept(next); onChange(fromHsv(next)); };
  const go = (x: number, y: number) => set([h, Math.max(0, Math.min(100, x)), Math.max(0, Math.min(100, y))]);
  const spot = (e: PointerEvent) => { const r = area.current!.getBoundingClientRect(); go(((e.clientX - r.left) / r.width) * 100, (1 - (e.clientY - r.top) / r.height) * 100); };
  const shown: Three = numbers === 'RGB' ? toRgb(value) : hsvToHsl(hsv);
  const type = (i: number, n: number) => {
    const next = [...shown] as Three;
    next[i] = n;
    set(numbers === 'RGB' ? toHsv(fromRgb(next)) : hslToHsv(next));
  };
  const Dropper = (window as { EyeDropper?: Dropper }).EyeDropper;
  return (
    <div className="picker">
      <div ref={area} className="picker__area" style={{ backgroundColor: fromHsv([h, 100, 100]) }}
        onMouseDown={(e) => e.preventDefault() /* the dot keeps the focus: losing it would end the step for undo */}
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); spot(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) spot(e); }}>
        <button type="button" className="picker__dot" style={{ left: `${s}%`, top: `${100 - v}%` }}
          role="slider" aria-label="Saturation and brightness" aria-valuenow={Math.round(s)} aria-valuetext={`Saturation ${Math.round(s)}, brightness ${Math.round(v)}`}
          onKeyDown={(e) => {
            const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, number[]>)[e.key];
            if (!by) return;
            e.preventDefault();
            e.stopPropagation(); // else the menu moves the focus
            go(s + by[0] * (e.shiftKey ? 10 : 1), v + by[1] * (e.shiftKey ? 10 : 1));
          }} />
      </div>
      <div className="picker__line">
        <Range label="Hue of the color" tone="hue" min={0} max={360} value={Math.round(h)} onChange={(n) => set([n, s, v])} />
        {Dropper && <IconButton icon="dropper" label="Take a color from the screen" size={15} onClick={() => void new Dropper().open().then((c) => onChange(c.sRGBHex.toUpperCase()), () => { /* stopped with Esc */ })} />}
      </div>
      <Segmented label="Numbers" options={['RGB', 'HSL'] as const} value={numbers} onChange={(n) => { lastNumbers = n; setNumbers(n); }} />
      <div className="grid3">
        {NUMBERS[numbers].map(([name, max], i) => <NumField key={name} label={name} caption={name} min={0} max={max} value={Math.round(shown[i])} onChange={(n) => type(i, n)} />)}
      </div>
      {groups.map(([title, colors]) => colors.length > 0 && (
        <div key={title} role="group" aria-label={title}>
          <span className="caption">{title}</span>
          <div className="picker__colors">
            {colors.map((c) => <button key={c} type="button" title={c} aria-label={c} aria-pressed={c === value} style={{ background: c }} onClick={() => onChange(c)} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Buttons with an icon that belong together and share the whole width, as the places in the picture. */
export function IconRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="iconrow" role="group" aria-label={label}>{children}</div>;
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

const [GRAPH_W, GRAPH_H] = [300, 150];
/**
 * A value over the time, with its keyframes as points. Drag a point to change its time and value. The two points beside a chosen part have handles for its curve.
 * `read` gives the value at a time, `curveOf` the handles after a point, or null when the value jumps there. With `speed` the line shows how fast the value changes.
 */
export function KeyGraph({ label, long, points, read, curveOf, chosen, head, speed, format, onChoose, onMove, onCurve, onSeek, disabled }: {
  label: string; long: number; points: readonly { at: number; value: number }[]; read(at: number): number; curveOf(index: number): Handles | null;
  chosen: number; head: number; speed?: boolean; format(v: number): string;
  onChoose(index: number): void; onMove(index: number, at: number, value: number): void; onCurve(index: number, v: Handles): void; onSeek(at: number): void; disabled?: boolean;
}) {
  const box = useRef<SVGSVGElement>(null);
  const held = useRef<{ low: number; high: number; dx: number; dy: number } | null>(null); // the scale stays while a point is dragged
  const count = 200;
  const step = long / count;
  const line = Array.from({ length: count + 1 }, (_, i) => (speed ? (read(Math.min(long, (i + 0.5) * step)) - read(Math.max(0, (i - 0.5) * step))) / (Math.min(long, (i + 0.5) * step) - Math.max(0, (i - 0.5) * step)) : read(i * step)));
  const all = speed ? [...line, 0] : [...line, ...points.map((p) => p.value)];
  const [least, most] = [Math.min(...all), Math.max(...all)];
  const pad = (most - least) * 0.15 || Math.abs(most) * 0.25 || 1;
  const { low, high } = held.current ?? { low: least - pad, high: most + pad };
  const X = (at: number) => (at / long) * GRAPH_W;
  const Y = (v: number) => GRAPH_H - ((v - low) / (high - low)) * GRAPH_H;
  const place = (e: { clientX: number; clientY: number }) => {
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(box.current!.getScreenCTM()!.inverse());
    return { at: (at.x / GRAPH_W) * long, value: low + (1 - at.y / GRAPH_H) * (high - low) };
  };
  const drag = (from: { at: number; value: number }, start: () => void, move: (at: number, value: number) => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button) return;
      e.stopPropagation();
      start();
      if (disabled) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = place(e);
      held.current = { low, high, dx: from.at - p.at, dy: from.value - p.value };
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!held.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const p = place(e);
      move(p.at + held.current.dx, p.value + held.current.dy);
    },
    onLostPointerCapture: () => { held.current = null; },
  });
  // The handles of the part before and after the chosen point.
  const parts = speed ? [] : [chosen - 1, chosen].filter((i) => i >= 0 && i < points.length - 1 && chosen >= 0);
  return (
    <svg ref={box} className="keygraph" viewBox={`-6 -6 ${GRAPH_W + 12} ${GRAPH_H + 12}`} role="group" aria-label={label} onPointerDown={(e) => { if (!e.button) onSeek(Math.max(0, Math.min(long, place(e).at))); }}>
      <rect width={GRAPH_W} height={GRAPH_H} />
      {low < 0 && high > 0 && <path className="keygraph__zero" d={`M0 ${Y(0)}H${GRAPH_W}`} />}
      <path className="keygraph__line" d={`M${line.map((v, i) => `${X(i * step).toFixed(2)} ${Y(v).toFixed(2)}`).join('L')}`} />
      {head >= 0 && head <= long && <path className="keygraph__head" d={`M${X(head)} 0V${GRAPH_H}`} />}
      {parts.map((i) => {
        const [a, b, curve] = [points[i], points[i + 1], curveOf(i)];
        if (!curve || b.at <= a.at) return null;
        const [time, rise] = [b.at - a.at, b.value - a.value];
        return ([0, 1] as const).map((n) => {
          const from = n ? b : a;
          const to = { at: a.at + curve[n * 2] * time, value: a.value + curve[n * 2 + 1] * rise };
          const put = (at: number, value: number) => {
            const next = [...curve] as Handles;
            next[n * 2] = tidy(Math.max(0, Math.min(1, (at - a.at) / time)));
            if (rise) next[n * 2 + 1] = tidy(Math.max(-0.3, Math.min(1.3, (value - a.value) / rise)));
            onCurve(i, next);
          };
          return (
            <g key={`${i}-${n}`}>
              <path className="keygraph__arm" d={`M${X(from.at)} ${Y(from.value)}L${X(to.at)} ${Y(to.value)}`} />
              <circle className="keygraph__handle" cx={X(to.at)} cy={Y(to.value)} r={4} role="button" aria-label={`${label}: ${n ? 'end' : 'start'} of the curve ${i + 1}`} {...drag(to, () => {}, put)} />
            </g>
          );
        });
      })}
      {points.map((p, i) => {
        const y = speed ? GRAPH_H : Y(p.value);
        return (
          <circle key={i} className={`keygraph__point ${i === chosen ? 'is-active' : ''}`} cx={X(p.at)} cy={y} r={5} tabIndex={0} role="slider" aria-label={`${label}: keyframe ${i + 1}`} aria-valuenow={p.value} aria-valuetext={format(p.value)}
            {...drag({ at: p.at, value: speed ? 0 : p.value }, () => onChoose(i), (at, value) => onMove(i, at, speed ? p.value : value))} onFocus={() => onChoose(i)}
            onKeyDown={(e) => {
              const go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
              if (!go || disabled) return;
              e.preventDefault();
              e.stopPropagation(); // the arrows also move the playhead
              onMove(i, p.at + go[0] / 30, p.value + (go[1] * (high - low)) / 50);
            }}><title>{format(p.value)}</title></circle>
        );
      })}
      {([[high, 10], [low, GRAPH_H - 3]] as const).map(([v, y]) => <text key={y} x={4} y={y}>{format(v)}{speed && '/s'}</text>)}
    </svg>
  );
}

/** Label and control. With `tools` the row also has the columns of the diamond and the reset, in line with the sliders. */
export function Row({ label, children, tools, keyed, onReset }: { label: string; children: ReactNode; tools?: boolean; keyed?: Keyed; onReset?: () => void }) {
  const cols = tools || keyed || onReset;
  return (
    <div className={`frow ${cols ? 'frow--tools' : ''}`}>
      <span className="frow__label">{label}</span>
      <div className="frow__ctl">{children}</div>
      {cols && (keyed ? <KeyButton label={label} keyed={keyed} /> : <span className="srow__nokey" />)}
      {cols && <RowReset label={label} onReset={onReset} />}
    </div>
  );
}

/** A line between two panels, to drag their size. `axis` x: it moves left and right. `value` is the size it changes, `sign` -1 when dragging right makes it smaller. Arrow keys move it too. */
export function Divider({ label, axis, value, min, max, sign = 1, at, onChange }: { label: string; axis: 'x' | 'y'; value: number; min: number; max: number; sign?: 1 | -1; /** Its place in the screen, from the left or the top. */ at: string; onChange(v: number): void }) {
  const fit = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  return (
    <div role="separator" tabIndex={0} aria-label={label} title={label} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}
      className={`divider divider--${axis}`} style={axis === 'x' ? { left: at } : { top: at }}
      onPointerDown={(e) => {
        e.preventDefault();
        const from = axis === 'x' ? e.clientX : e.clientY;
        const start = value;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        el.classList.add('is-dragging');
        const move = (m: globalThis.PointerEvent) => onChange(fit(start + sign * ((axis === 'x' ? m.clientX : m.clientY) - from)));
        const up = () => { el.classList.remove('is-dragging'); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      }}
      onKeyDown={(e) => {
        const step = (e.shiftKey ? 40 : 10) * sign;
        const d = { ArrowLeft: -step, ArrowUp: -step, ArrowRight: step, ArrowDown: step }[e.key];
        if (d === undefined) return;
        e.preventDefault();
        onChange(fit(value + d));
      }} />
  );
}

/** A choice with the button that uses it. */
export function PickRow({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return <div className="pickrow"><span className="srow__label" title={title}>{label}</span>{children}</div>;
}

/** The tools of a screen. They stand below each other in a tall panel and beside each other in a wide one. More than one can be open. */
export function ToolRail({ label, tools, open, onChoose }: { label: string; tools: readonly (readonly [icon: string, id: string, name: string])[]; open: readonly string[]; onChoose(id: string): void }) {
  return (
    <div className="rail">
      <div className="rail__list" role="toolbar" aria-label={label}>
        {tools.map(([icon, id, name]) => (
          <button key={id} type="button" className="rail__tool" aria-pressed={open.includes(id)} onClick={() => onChoose(id)}><Icon name={icon} size={18} /><span>{name}</span></button>
        ))}
      </div>
    </div>
  );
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

/** A message inside a panel. `bad`: something did not work. */
export function Note({ children, bad, className = '', role }: { children: ReactNode; bad?: boolean; className?: string; role?: string }) {
  return (
    <div className={`note ${bad ? 'note--bad' : ''} ${className}`} role={role}>
      <Icon name={bad ? 'error' : 'warn'} size={14} />
      <span>{children}</span>
    </div>
  );
}
