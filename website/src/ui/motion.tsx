// Movement of the page. Each part of the page uses one of these moves at most, and no two parts next to each other use the same one.
// Several parts use none. A visitor who asked for less movement gets the page without these moves.
import { useRef, type ReactNode } from 'react';
import { motion, useAnimationFrame, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform, useVelocity } from 'motion/react';
import { cn } from '../lib/util';

/* ---------- Things that move with the scroll ---------- */

/** A large thing that stands up while it comes into the window: it starts leaning back, smaller and pale. */
export function ScrollIn({ children, className }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: box, offset: ['start 0.98', 'start 0.42'] });
  const p = useSpring(scrollYProgress, { stiffness: 160, damping: 28, mass: 0.4 });
  const rotateX = useTransform(p, [0, 1], [16, 0]);
  const scale = useTransform(p, [0, 1], [0.88, 1]);
  const y = useTransform(p, [0, 1], [70, 0]);
  const opacity = useTransform(p, [0, 0.6], [0.25, 1]);
  return (
    <div ref={box} className={className} style={{ perspective: 1500 }}>
      <motion.div style={still ? undefined : { rotateX, scale, y, opacity, transformOrigin: '50% 100%' }}>{children}</motion.div>
    </div>
  );
}

/** A large thing behind a cover. When it is seen, the cover draws back to the right behind a coral line, as a picture that goes on air. Once.
 *  The cover lies over the thing and does not clip it, so a picture below already runs when it comes into view. */
export function Wipe({ children, className }: { children: ReactNode; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const seen = useInView(el, { once: true, margin: '0px 0px -30% 0px' });
  const still = useReducedMotion();
  const move = { duration: 1.1, ease: [0.65, 0, 0.2, 1] as const };
  if (still) return <div className={className}>{children}</div>;
  return (
    <div ref={el} className={cn('relative', className)}>
      {children}
      <motion.i aria-hidden initial={false} animate={{ clipPath: seen ? 'inset(0% 0% 0% 100% round 16px)' : 'inset(0% 0% 0% 0% round 16px)' }} transition={move}
        className="studio pointer-events-none absolute inset-0 bg-deck" />
      <motion.i aria-hidden initial={false} animate={seen ? { left: '100%', opacity: [0, 1, 1, 0] } : { left: '0%', opacity: 0 }}
        transition={{ left: move, opacity: { duration: move.duration, times: [0, 0.06, 0.9, 1] } }}
        className="pointer-events-none absolute inset-y-0 w-1 rounded-full bg-coral shadow-[0_0_18px_2px] shadow-coral" />
    </div>
  );
}

/** One of two things that come together from the sides when they are seen. Once. */
export function Side({ from, children, className }: { from: 'left' | 'right'; children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, x: from === 'left' ? -90 : 90 }} whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true, margin: '0px 0px -22% 0px' }} transition={{ type: 'spring', stiffness: 70, damping: 17 }}>{children}</motion.div>
  );
}

/** One row of a list. It falls open from its top edge when it is seen, each row a little later than the row before. Once. */
export function Fold({ i, children }: { i: number; children: ReactNode }) {
  return (
    <motion.div style={{ transformOrigin: '50% 0%', transformPerspective: 900 }} initial={{ opacity: 0, rotateX: -80 }} whileInView={{ opacity: 1, rotateX: 0 }}
      viewport={{ once: true, margin: '0px 0px -8% 0px' }} transition={{ duration: 0.5, delay: 0.07 * i, ease: [0.2, 0.7, 0.2, 1] }}>{children}</motion.div>
  );
}

/* ---------- Words that run with the scroll ---------- */

const wrap = (low: number, high: number, v: number) => low + ((((v - low) % (high - low)) + (high - low)) % (high - low));

/** A line of large words that runs by itself. It runs faster and leans while the page scrolls, and it turns around when the scroll does. */
export function Run({ children, speed = 2, className }: { children: ReactNode; /** Percent of its length in a second. Below zero runs to the right. */ speed?: number; className?: string }) {
  const still = useReducedMotion();
  const at = useMotionValue(0);
  const { scrollY } = useScroll();
  const fast = useSpring(useVelocity(scrollY), { damping: 50, stiffness: 400 });
  const push = useTransform(fast, [-1500, 0, 1500], [-5, 0, 5], { clamp: false });
  const skewX = useTransform(fast, [-2500, 2500], [10, -10]);
  const way = useRef(1);
  useAnimationFrame((_, delta) => {
    if (still) return;
    const p = push.get();
    if (p < -0.05) way.current = -1; else if (p > 0.05) way.current = 1;
    at.set(at.get() - (way.current + p) * speed * (Math.min(delta, 60) / 1000));
  });
  const x = useTransform(at, (v) => `${wrap(-50, 0, v)}%`);
  return (
    <div className={cn('overflow-hidden', className)}>
      <motion.div className="flex w-max" style={{ x, skewX: still ? 0 : skewX }}>
        <div className="flex shrink-0 items-center">{children}</div>
        <div className="flex shrink-0 items-center" aria-hidden>{children}</div>
      </motion.div>
    </div>
  );
}

/* ---------- Waves ---------- */

const WAVE = `M0 40 ${Array.from({ length: 8 }, (_, i) => `Q${i * 360 + 90} 4 ${i * 360 + 180} 40 T${(i + 1) * 360} 40`).join(' ')} V80 H0 Z`;

/** The edge of an Ocean band: three waves that move at different speeds. It is a child of the band and lies on its edge. `flip` puts it under the band. */
export function Waves({ flip, className }: { flip?: boolean; className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 h-10 overflow-hidden text-deck md:h-16', flip ? 'top-full -mt-px rotate-180' : 'bottom-full -mb-px', className)}>
      {([[22, 0.35, 0], [15, 0.6, 30], [10, 1, 62]] as const).map(([seconds, opacity, lift]) => (
        <svg key={seconds} viewBox="0 0 2880 80" preserveAspectRatio="none" className="absolute bottom-0 left-0 h-full w-[200%] animate-wave" style={{ ['--wave-time' as string]: `${seconds}s`, opacity, height: `${100 - lift * 0.5}%` }}>
          <path d={WAVE} fill="currentColor" />
        </svg>
      ))}
    </div>
  );
}
