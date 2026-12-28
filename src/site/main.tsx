// The website that shows the app: site.html in development, `npm run site:build` for a server.
// The page is a timeline: scrolling moves the playhead of the strip at the bottom, and each part of the page is a clip on it.
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppLogo, AppLogoParts, Icon } from '../components/Icon';
import { ACCENTS } from '../data/catalog';
import { applyLook } from '../editor/look';
import { Button, IconButton, MenuItem, Pop } from '../editor/ui';
import { CHOICES, DEFAULTS } from '../model/settings';
import { FEATURES, PARTS, SCREENS, type Feature } from './features';
import { calm, clamp, follow, Mock } from './kit';
import { Parts } from './sections';
import '../design/index.css';
import './site.css';

/** The page as a video: so many seconds from the top to the bottom. */
const LENGTH = 90;
const FRAMES = 30;
const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
const ALL = FEATURES.flatMap((g) => g.list);
const partName = (id: string) => PARTS.find((p) => p.id === id)!.name;

/** The menu panel: every feature in its group. The side tells about the one under the pointer, a click goes to its part. */
function FeatureMenu({ go }: { go(id: string): void }) {
  const [tip, setTip] = useState<Feature>(ALL[0]);
  const show = (e: { target: EventTarget }) => {
    const name = (e.target as HTMLElement).closest('button')?.textContent?.trim();
    const found = ALL.find((f) => f.name === name);
    if (found) setTip(found);
  };
  return (
    <Pop label="Features" className="navlink" button="Features">
      <div className="mega" onPointerOver={show} onFocus={show}>
        {FEATURES.map((g) => (
          <div key={g.group} className="pop__list">
            <span className="pop__title">{g.group}</span>
            {g.list.map((f) => <MenuItem key={f.name} icon={f.icon} onClick={() => go(f.part)}>{f.name}</MenuItem>)}
          </div>
        ))}
        <aside className="mega__tip">
          <Icon name={tip.icon} size={22} />
          <b>{tip.name}</b>
          <p className="hint">{tip.line}</p>
          <span className="caption">Shown in part: {partName(tip.part)}</span>
        </aside>
      </div>
    </Pop>
  );
}

function Site() {
  const scroll = useRef<HTMLElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const [marks, setMarks] = useState<[start: number, long: number][]>([]);
  const [now, setNow] = useState(PARTS[0].id);
  const [playing, setPlaying] = useState(false);
  const [tone, setTone] = useState(DEFAULTS.tone);
  const [accent, setAccent] = useState<string>(DEFAULTS.accent);
  const at = useRef(now);
  at.current = now;

  useEffect(() => { applyLook({ ...DEFAULTS, tone, accent }); }, [tone, accent]);

  const go = useCallback((id: string) => {
    setPlaying(false);
    const el = scroll.current!;
    el.scrollTo({ top: el.querySelector<HTMLElement>(`#${id}`)!.offsetTop, behavior: calm() ? 'auto' : 'smooth' });
  }, []);
  const step = useCallback((by: number) => go(PARTS[clamp(PARTS.findIndex((p) => p.id === at.current) + by, 0, PARTS.length - 1)].id), [go]);

  // Scrolling tells every part how far it is in the window (--in) and how far through (--p), and moves the playhead.
  useEffect(() => {
    const el = scroll.current!;
    const parts = PARTS.map((p) => el.querySelector<HTMLElement>(`#${p.id}`)!);
    const still = calm();
    let raf = 0;
    const frame = () => {
      raf = 0;
      const view = el.clientHeight;
      const top = el.scrollTop;
      const middle = top + view / 2;
      let here = PARTS[0].id;
      parts.forEach((s, i) => {
        const from = s.offsetTop - top;
        s.style.setProperty('--in', still ? '1' : clamp((view - from) / (view * 0.7)).toFixed(3));
        s.style.setProperty('--p', clamp(-from / Math.max(1, s.offsetHeight - view)).toFixed(3));
        if (s.offsetTop <= middle) here = PARTS[i].id;
      });
      const part = middle / el.scrollHeight;
      lane.current!.style.setProperty('--play', part.toFixed(4));
      const s = part * LENGTH;
      time.current!.textContent = `${two(s / 60)}:${two(s % 60)}:${two((s % 1) * FRAMES)}`;
      setNow(here);
    };
    const ask = () => { raf ||= requestAnimationFrame(frame); };
    const measure = () => { setMarks(parts.map((s) => [s.offsetTop / el.scrollHeight, s.offsetHeight / el.scrollHeight])); ask(); };
    const sizes = new ResizeObserver(measure);
    for (const s of [el, ...parts]) sizes.observe(s);
    el.addEventListener('scroll', ask, { passive: true });
    measure();
    return () => { sizes.disconnect(); el.removeEventListener('scroll', ask); cancelAnimationFrame(raf); };
  }, []);

  // Play: the page scrolls by itself, as a video would. A turn of the wheel or a touch stops it.
  useEffect(() => {
    if (!playing) return;
    const el = scroll.current!;
    let last = performance.now();
    let top = el.scrollTop;
    let raf = requestAnimationFrame(function next(t) {
      top += ((t - last) / 1000) * (el.scrollHeight / LENGTH);
      last = t;
      el.scrollTop = top;
      if (top >= el.scrollHeight - el.clientHeight) setPlaying(false);
      else raf = requestAnimationFrame(next);
    });
    const stop = () => setPlaying(false);
    el.addEventListener('wheel', stop, { passive: true });
    el.addEventListener('touchstart', stop, { passive: true });
    return () => { cancelAnimationFrame(raf); el.removeEventListener('wheel', stop); el.removeEventListener('touchstart', stop); };
  }, [playing]);

  // The keys of the app: Space or K plays, J and L go to the part before and after.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const on = e.target instanceof Element ? e.target : document.body;
      if (e.ctrlKey || e.metaKey || e.altKey || on.closest('input, textarea, [role=menu]')) return;
      const key = e.key.toLowerCase();
      // On a button Space presses the button.
      if (key === ' ' && on.closest('button, [tabindex]')) return;
      if (key === ' ' || key === 'k') { e.preventDefault(); setPlaying((p) => !p); }
      else if (key === 'l') step(1);
      else if (key === 'j') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  const get = () => { setPlaying(false); scroll.current!.scrollTo({ top: scroll.current!.scrollHeight, behavior: calm() ? 'auto' : 'smooth' }); };

  return (
    <div className="site">
      <header className="site__bar">
        <button type="button" className="site__brand" onClick={() => go('hero')}><AppLogo size={28} /> OneClick</button>
        <nav className="site__nav" aria-label="Main">
          <FeatureMenu go={go} />
          <span className="site__more">
            <Pop label="Screens" className={`navlink ${now === 'screens' ? 'is-active' : ''}`} button="Screens">
              {SCREENS.map(([icon, id, name]) => <MenuItem key={id} icon={icon} onClick={() => go('screens')}>{name}</MenuItem>)}
            </Pop>
            <Pop label="Platforms" className={`navlink ${now === 'devices' ? 'is-active' : ''}`} button="Platforms">
              <MenuItem icon="dock" onClick={() => go('devices')}>Windows desktop</MenuItem>
              <MenuItem icon="panel" onClick={() => go('devices')}>Android phone and tablet</MenuItem>
            </Pop>
            <button type="button" className={`navlink ${now === 'private' ? 'is-active' : ''}`} onClick={() => go('private')}>Privacy</button>
            <button type="button" className={`navlink ${now === 'export' ? 'is-active' : ''}`} onClick={() => go('export')}>Export</button>
          </span>
        </nav>
        <div className="site__acts">
          <span className="site__look">
            <Pop label="Look of this page" className="ibtn" button={<Icon name="brand" size={18} />} arrow={false} keepOpen>
              <span className="pop__title">Accent</span>
              {ACCENTS.map(([hex, name]) => <MenuItem key={hex} active={accent === hex} onClick={() => setAccent(hex)}><i className="swatch" style={{ background: hex }} /> {name}</MenuItem>)}
              <hr />
              <span className="pop__title">Mode</span>
              {CHOICES.tone.map((t) => <MenuItem key={t} active={tone === t} onClick={() => setTone(t)}>{t[0].toUpperCase() + t.slice(1)}</MenuItem>)}
            </Pop>
          </span>
          <Button variant="primary" icon="update" onClick={get}>Download</Button>
        </div>
      </header>

      <main ref={scroll} className="site__scroll">
        <section id="hero" className="hero" aria-label="OneClick">
          <div className="hero__pin">
            <div className="hero__words">
              <AppLogoParts size={96} />
              <h1>Edit anything.<br />In one click.</h1>
              <p className="sec__lead">A video editor for desktop and Android. Cut, color, sound, captions and export, all on your own device.</p>
              <div className="demo__row">
                <Button variant="primary" icon="update" onClick={get}>Get OneClick</Button>
                <Button icon="play" onClick={() => setPlaying(true)}>Play this page</Button>
              </div>
              <span className="hero__hint"><Icon name="down" size={14} /> Scroll, or press Space</span>
            </div>
            <div className="hero__stage"><Mock layout="edit" build /></div>
          </div>
        </section>
        <Parts onGet={get} />
        <footer className="getit">
          <AppLogo size={56} />
          <h2>Start with one click.</h2>
          <div className="demo__row">
            <Button variant="primary" icon="dock" disabled>For Windows</Button>
            <Button icon="panel" disabled>For Android</Button>
          </div>
          <p className="hint">The download links come with the first release.</p>
        </footer>
      </main>

      <nav className="tl" aria-label="Parts of this page">
        <div className="tl__tools">
          <IconButton icon="skipBack" label="Part before (J)" onClick={() => step(-1)} />
          <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause (Space)' : 'Play this page (Space)'} variant="soft" onClick={() => setPlaying(!playing)} />
          <IconButton icon="skipFwd" label="Next part (L)" onClick={() => step(1)} />
          <span ref={time} className="tl__time">00:00:00</span>
        </div>
        <div ref={lane} className="tl__lane" onPointerDown={(e) => { setPlaying(false); follow(e, (x) => { const el = scroll.current!; el.scrollTop = clamp(x) * el.scrollHeight - el.clientHeight / 2; }, lane.current!); }}>
          {marks.length === PARTS.length && PARTS.map((p, i) => (
            // A press is taken by the lane, which goes to the exact place. The click is for the keyboard.
            <button key={p.id} type="button" className={`tl__clip mock__clip--${p.kind} ${now === p.id ? 'is-active' : ''}`} aria-label={`Go to part ${i + 1}: ${p.name}`} aria-current={now === p.id}
              style={{ left: `${marks[i][0] * 100}%`, width: `${marks[i][1] * 100}%` }} onClick={(e) => { if (!e.detail) go(p.id); }}>
              <span className="ellipsis">{p.name}</span>
            </button>
          ))}
          <i className="tl__head" />
        </div>
      </nav>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Site /></StrictMode>);
