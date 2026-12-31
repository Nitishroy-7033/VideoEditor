// The shared parts of the website: effects (light that follows the pointer, tilt, running text), the frame of a part, and the controls of the demos.
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { animate, motion, useInView, useSpring } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { strip, type ClipName, type Draw } from '../lib/clips';
import { chance, clamp, cn, useFrame } from '../lib/util';
import { LogoField, type Art } from './LogoField';

/* ---------- Pictures ---------- */

/** A scene that plays by itself while it can be seen. */
export function Scene({ draw, w = 960, h = 540, className }: { draw: Draw; w?: number; h?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useFrame(canvas, (t) => draw(canvas.current!.getContext('2d')!, w, h, t));
  return <canvas ref={canvas} width={w} height={h} className={className} />;
}

/** Frames of a clip in a row, as a video lies on a timeline. */
export const Film = ({ clip, className, style, children }: { clip: ClipName | 'app'; className?: string; style?: CSSProperties; children?: ReactNode }) => (
  <div className={cn('relative overflow-hidden rounded-md bg-rise', className)} style={{ backgroundImage: strip(clip), backgroundSize: 'auto 100%', ...style }}>
    {children && <span className="absolute bottom-0.5 left-0.5 whitespace-nowrap rounded bg-black/70 px-1.5 text-[11px] font-medium leading-4 text-white">{children}</span>}
  </div>
);

const LOUD = Array.from({ length: 240 }, (_, i) => 6 + 40 * chance(i) * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.13))));
const WAVE = LOUD.map((v, i) => `M${i} ${50 - v}V${50 + v}`).join('');
/** The sound of a clip as a wave. */
export const Wave = ({ className, style, children }: { className?: string; style?: CSSProperties; children?: ReactNode }) => (
  <div className={cn('relative overflow-hidden rounded-md bg-ice/20', className)} style={style}>
    <svg aria-hidden viewBox="0 0 240 100" preserveAspectRatio="none" className="absolute inset-0 size-full"><path d={WAVE} className="stroke-ice" strokeWidth="0.55" /></svg>
    {children && <span className="absolute bottom-0.5 left-0.5 whitespace-nowrap rounded bg-black/70 px-1.5 text-[11px] font-medium leading-4 text-white">{children}</span>}
  </div>
);

/* ---------- Effects ---------- */

/** Comes in from below when it is scrolled into the window. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: 0.5, delay }}>
      {children}
    </motion.div>
  );
}

/** A card with a light that follows the pointer. It lifts under the pointer. */
export function Spot({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn('spot lift', className)}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}>
      {children}
    </div>
  );
}

/** Leans a little to the pointer, as a card in the hand. Only for a mouse. */
export function Tilt({ children, className, max = 4 }: { children: ReactNode; className?: string; max?: number }) {
  const rx = useSpring(0, { stiffness: 140, damping: 18 });
  const ry = useSpring(0, { stiffness: 140, damping: 18 });
  return (
    <motion.div className={className} style={{ rotateX: rx, rotateY: ry, transformPerspective: 1600 }}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        ry.set(((e.clientX - r.left) / r.width - 0.5) * 2 * max);
        rx.set(-((e.clientY - r.top) / r.height - 0.5) * 2 * max);
      }}
      onPointerLeave={() => { rx.set(0); ry.set(0); }}>
      {children}
    </motion.div>
  );
}

/** A line that runs to the left without an end. It stops under the pointer. */
export function Marquee({ children, seconds = 40, className }: { children: ReactNode; seconds?: number; className?: string }) {
  return (
    <div className={cn('marquee-box', className)}>
      <div className="marquee" style={{ ['--marquee-time' as string]: `${seconds}s` }}>
        <div className="flex shrink-0 items-center">{children}</div>
        <div className="flex shrink-0 items-center" aria-hidden>{children}</div>
      </div>
    </div>
  );
}

/** A number that counts up when it is seen first. */
export function Count({ to, className }: { to: number; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const seen = useInView(el, { once: true });
  useEffect(() => {
    if (!seen) return;
    const run = animate(0, to, { duration: 1.4, ease: 'easeOut', onUpdate: (v) => { if (el.current) el.current.textContent = Math.round(v).toLocaleString('en'); } });
    return () => run.stop();
  }, [seen, to]);
  return <span ref={el} className={className}>0</span>;
}

/* ---------- Frames ---------- */

/** One part of the page. Its content has a fixed width, and `Head` goes over the whole window. */
export function Part({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn('relative grid grid-cols-[minmax(1rem,1fr)_minmax(0,76rem)_minmax(1rem,1fr)] pb-16 md:grid-cols-[minmax(2rem,1fr)_minmax(0,76rem)_minmax(2rem,1fr)] md:pb-24 [&>*]:relative [&>*]:col-start-2 [&>*]:min-w-0', className)}>
      {children}
    </section>
  );
}

/** The top of a part, with the look of the first screen: large words in the field of shapes, and a picture of the part made of the same shapes.
 *  The field fades out at the upper edge of the demo. */
export function Head({ eyebrow, title, lead, center, art, flip }: { eyebrow: string; title: ReactNode; lead?: ReactNode; center?: boolean; art?: Art; flip?: boolean }) {
  return (
    <LogoField quiet art={art} className="col-[1/-1]! -mb-32">
      <div className={cn('relative mx-auto grid max-w-7xl items-center gap-8 px-4 pb-44 pt-24 md:px-8 md:pb-48 md:pt-32', art && (flip ? 'md:grid-cols-[240px_1fr] md:gap-14 lg:grid-cols-[304px_1fr]' : 'md:grid-cols-[1fr_240px] md:gap-14 lg:grid-cols-[1fr_304px]'))}>
        {art && <div data-logo className={cn('aspect-square w-32 md:w-full', !flip && 'md:order-last')} />}
        <div data-words className={cn('w-full', center && 'mx-auto max-w-3xl text-center')}>
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="mt-4 text-4xl font-bold leading-[1.12] sm:text-5xl xl:text-6xl">{title}</h2>
          {lead && <p className={cn('mt-5 max-w-2xl text-base leading-relaxed text-fog md:text-lg', center && 'mx-auto')}>{lead}</p>}
        </div>
      </div>
    </LogoField>
  );
}

/** The frame of an app window. It is Ocean, as the app is dark on a light page. */
export function Window({ title, bar, children, className }: { title: string; bar?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('studio overflow-hidden rounded-2xl border border-edge bg-deck shadow-2xl shadow-shade/30', className)}>
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 border-b border-edge bg-rise/50 px-4 py-1.5">
        <span className="flex gap-1.5" aria-hidden>
          <i className="size-2.5 rounded-full bg-snow/25" /><i className="size-2.5 rounded-full bg-snow/25" /><i className="size-2.5 rounded-full bg-snow/25" />
        </span>
        <span className="truncate font-mono text-xs text-dim">{title}</span>
        <span className="ml-auto flex items-center gap-2">{bar}</span>
      </div>
      {children}
    </div>
  );
}

/** A small title inside a panel of a demo. */
export const Label = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p className={cn('font-mono text-[11px] uppercase tracking-[0.14em] text-dim', className)}>{children}</p>
);

/** Things the app can do, each with an icon. */
export function Points({ list, className }: { list: readonly (readonly [LucideIcon, string])[]; className?: string }) {
  return (
    <ul className={cn('grid gap-3', className)}>
      {list.map(([Icon, text]) => (
        <li key={text} className="flex items-start gap-3 text-sm leading-relaxed text-fog">
          <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-pick/10 text-pick"><Icon size={14} /></span>
          {text}
        </li>
      ))}
    </ul>
  );
}

/** A dot that tells a state. It blinks while something runs. */
export const Dot = ({ tone = 'live', blink }: { tone?: 'live' | 'go' | 'sun' | 'dim'; blink?: boolean }) => (
  <i className={cn('inline-block size-2 shrink-0 rounded-full', { live: 'bg-coral', go: 'bg-ice', sun: 'bg-fog', dim: 'bg-dim' }[tone], blink && 'animate-blink')} />
);

/* ---------- Controls ---------- */

type BtnLook = 'main' | 'soft' | 'live' | 'quiet';
const LOOKS: Record<BtnLook, string> = {
  main: 'shine bg-coral text-on-coral shadow-[0_10px_24px_-12px] shadow-coral hover:-translate-y-0.5 hover:shadow-[0_16px_28px_-12px]',
  soft: 'border border-edge bg-rise/70 text-snow hover:border-pick/60 hover:bg-rise',
  live: 'shine bg-coral text-on-coral shadow-[0_10px_24px_-12px] shadow-coral hover:-translate-y-0.5 hover:shadow-[0_16px_28px_-12px]',
  quiet: 'text-fog hover:bg-rise hover:text-snow',
};

export function Btn({ look = 'soft', small, icon: Icon, active, href, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: BtnLook; small?: boolean; icon?: LucideIcon; active?: boolean; /** With it, the button is a link. */ href?: string }) {
  const names = cn('inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[0.97] disabled:opacity-45 disabled:shadow-none disabled:hover:translate-y-0 disabled:active:scale-100',
    small ? 'h-9 px-3 text-[13px] pointer-coarse:h-11' : 'h-11 px-5 text-sm', LOOKS[look], active && 'border-pick bg-pick/15 text-snow', className);
  const inside = <>{Icon && <Icon size={small ? 15 : 17} />}{children}</>;
  if (href) return <a href={href} className={names}>{inside}</a>;
  return <button type="button" {...rest} aria-pressed={active} className={names}>{inside}</button>;
}

export function Switch({ on, onChange, label, hint }: { on: boolean; onChange(on: boolean): void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="group flex min-h-9 w-full items-center gap-3 rounded-lg text-left pointer-coarse:min-h-11">
      <span className="min-w-0 grow">
        <span className="block text-sm text-snow">{label}</span>
        {hint && <span className="block text-xs leading-snug text-dim">{hint}</span>}
      </span>
      <span className={cn('relative h-6 w-11 shrink-0 rounded-full border transition-colors', on ? 'border-ice/60 bg-ice/25' : 'border-edge bg-rise')}>
        <span className={cn('absolute top-0.5 size-[18px] rounded-full transition-all', on ? 'left-[22px] bg-ice' : 'left-0.5 bg-dim')} />
      </span>
    </button>
  );
}

export function Slider({ label, value, min = 0, max = 100, step = 1, onChange, tone, show }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange(v: number): void; tone?: string; show?: (v: number) => string;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-fog">{label}</span>
        <span className="font-mono text-xs text-snow">{show ? show(value) : value}</span>
      </span>
      <input type="range" className="slider" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%`, ...(tone ? { ['--tone' as string]: tone } : {}) }} />
    </label>
  );
}

/** One of a few. The mark slides to the chosen one. */
export function Seg<T extends string>({ options, value, onChange, label, small, className }: {
  options: readonly (NoInfer<T> | readonly [NoInfer<T>, string])[]; value: T; onChange(v: NoInfer<T>): void; label: string; small?: boolean; className?: string;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex max-w-full flex-wrap rounded-xl border border-edge bg-ink/70 p-1', className)}>
      {options.map((o) => {
        const [key, name] = typeof o === 'string' ? [o, o] : o;
        const on = key === value;
        return (
          <button key={key} type="button" role="radio" aria-checked={on} onClick={() => onChange(key)}
            className={cn('relative rounded-lg font-medium transition-colors', small ? 'h-7 px-2.5 text-xs pointer-coarse:h-10' : 'h-9 px-3.5 text-[13px] pointer-coarse:h-10', on ? 'text-on-pick' : 'text-fog hover:text-snow')}>
            {on && <motion.span layoutId={id} className="absolute inset-0 rounded-lg bg-pick" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            <span className="relative">{name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** How loud something is now. `level` is asked for every picture of the screen, so no loudness is kept in React state. */
export function Meter({ level, tall, className }: { level(t: number): number; tall?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const now = useRef(0);
  useFrame(box, (t) => {
    const v = clamp(level(t));
    now.current = v > now.current ? v : Math.max(v, now.current - 0.025);
    const rest = `${((1 - now.current) * 100).toFixed(1)}%`;
    bar.current!.style.clipPath = tall ? `inset(${rest} 0 0 0)` : `inset(0 ${rest} 0 0)`;
  });
  return (
    <div ref={box} className={cn('relative overflow-hidden rounded-full bg-edge', tall ? 'h-full w-1.5' : 'h-1.5 w-full', className)}>
      <div ref={bar} className={cn('absolute inset-0 from-ice via-ice via-75% to-coral', tall ? 'bg-linear-to-t' : 'bg-linear-to-r')} />
    </div>
  );
}

/** A made-up loudness: a voice that speaks in words, or music that keeps going. */
export const voice = (t: number, seed = 0) => Math.max(0, Math.sin(t * 2.1 + seed) * 0.5 + 0.35) * (0.55 + 0.45 * Math.abs(Math.sin(t * 13 + seed * 3)));
export const music = (t: number, seed = 0) => 0.5 + 0.22 * Math.sin(t * 7.3 + seed) + 0.14 * Math.sin(t * 17.1 + seed * 2);
