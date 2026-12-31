// The page: a bar at the top that follows the scroll, then the parts from the start to the download.
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useSpring } from 'motion/react';
import { Download, Menu, X } from 'lucide-react';
import { NAV } from './data/content';
import { cn } from './lib/util';
import { Edit } from './sections/Edit';
import { Flow } from './sections/Flow';
import { Hero } from './sections/Hero';
import { Live } from './sections/Live';
import { Features, GetIt, Private, Roadmap, Who } from './sections/More';
import { Phones } from './sections/Phones';
import { Plugins } from './sections/Plugins';
import { Record } from './sections/Record';
import { Btn } from './ui/kit';

/** The part of the page that is in the middle of the window now. */
function useHere() {
  const [here, setHere] = useState('');
  useEffect(() => {
    const parts = NAV.map(([id]) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    // A part that leaves the middle clears its mark, so no link stays lit above the first part or below the last.
    const watch = new IntersectionObserver((seen) => {
      for (const e of seen) setHere((now) => (e.isIntersecting ? e.target.id : now === e.target.id ? '' : now));
    }, { rootMargin: '-45% 0px -50% 0px' });
    for (const p of parts) watch.observe(p);
    return () => watch.disconnect();
  }, []);
  return here;
}

function Bar() {
  const here = useHere();
  const [open, setOpen] = useState(false);
  const { scrollY, scrollYProgress } = useScroll();
  // Below the top of the page the bar gets narrower and floats.
  const [small, setSmall] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setSmall(y > 80));
  const done = useSpring(scrollYProgress, { stiffness: 160, damping: 30 });
  return (
    <>
      <motion.div aria-hidden className="fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-coral" style={{ scaleX: done }} />
      <div className="fixed inset-x-0 top-3 z-40 px-3 md:px-6">
        <nav aria-label="Main" className={cn('glass mx-auto flex h-14 items-center gap-2 rounded-2xl px-3 transition-[max-width,box-shadow] duration-500 ease-out md:px-4', small ? 'max-w-5xl shadow-xl shadow-shade/20' : 'max-w-7xl')}>
          <a href="#top" className="flex items-center gap-2.5 rounded-lg pr-2 font-display text-lg font-bold"><img src="./logo.svg" alt="" width={30} height={30} className="rounded-lg" /> OneClick</a>
          <ul className="ml-4 hidden items-center lg:flex">
            {NAV.map(([id, name]) => (
              <li key={id}>
                <a href={`#${id}`} aria-current={here === id ? 'true' : undefined} className={cn('relative flex h-9 items-center rounded-lg px-3 text-sm transition-colors', here === id ? 'font-medium text-snow' : 'text-fog hover:text-snow')}>
                  {here === id && <motion.span layoutId="nav-here" className="absolute inset-x-3 bottom-0.5 h-0.5 rounded-full bg-coral" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
                  <span className="relative">{name}</span>
                </a>
              </li>
            ))}
          </ul>
          <span className="grow" />
          <Btn look="main" small icon={Download} href="#download">Download</Btn>
          <button type="button" aria-label={open ? 'Close the menu' : 'Open the menu'} aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-11 place-items-center rounded-xl text-fog hover:bg-rise hover:text-snow lg:hidden">
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </nav>
        <AnimatePresence>
          {open && (
            <motion.ul initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="glass mx-auto mt-2 grid max-w-7xl grid-cols-2 gap-1 rounded-2xl p-2 lg:hidden">
              {NAV.map(([id, name]) => (
                <li key={id}><a href={`#${id}`} onClick={() => setOpen(false)} className={cn('flex h-11 items-center rounded-xl px-4 text-sm', here === id ? 'bg-pick text-on-pick' : 'text-fog hover:bg-rise hover:text-snow')}>{name}</a></li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

export function App() {
  return (
    <>
      <a href="#record" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-pick focus:text-on-pick focus:px-4 focus:py-2">Go to the demos</a>
      <Bar />
      <Hero />
      <main>
        <Flow />
        <Who />
        <Record />
        <Live />
        <Phones />
        <Edit />
        <Plugins />
        <Features />
        <Private />
        <Roadmap />
      </main>
      <GetIt />
    </>
  );
}
