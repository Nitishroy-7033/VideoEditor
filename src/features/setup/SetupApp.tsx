// The window of the installer: what happens at the left, the features at the right. It is also the window for an update and for removing the app.
import { useEffect, useReducer, useRef, useState } from 'react';
import { AppLogo, Icon } from '../../components/Icon';
import { Button, IconButton, Note, SwitchRow } from '../../editor/ui';
import { bridge } from './bridge';
import { Leaving, Party, Picture } from './pictures';
import { SLIDES, stepTo } from './slides';
import { after, FIRST, fits, goesOn, QUIET, size, STEPS, timeLeft, words, type Hello, type State } from './state';

/** An update waits so long for the app to close by itself, before it asks. */
const PATIENCE = 4000;
/** So long the end is seen before the app opens. */
const GOODBYE = 2600;

export function SetupApp() {
  const [s, tell] = useReducer(after, FIRST);
  const [desktop, setDesktop] = useState(true);
  const [open, setOpen] = useState(true);
  const [waited, setWaited] = useState(false);
  const { hello, phase } = s;

  useEffect(() => {
    const stop = bridge.listen((t) => { if (t.type === 'hello') setDesktop(t.desktop); tell(t); });
    bridge.ask({ do: 'ready' });
    return stop;
  }, []);
  useEffect(() => { const t = window.setTimeout(() => setWaited(true), PATIENCE); return () => window.clearTimeout(t); }, []);

  const start = () => { tell({ type: 'started' }); bridge.ask({ do: 'start', desktop }); };
  // The app started this update, so it goes on by itself as soon as the app is closed.
  const auto = phase === 'start' && !!hello?.auto && !hello.running && fits(hello);
  useEffect(() => { if (auto) start(); }, [auto]);
  // Ready: the app opens after a moment.
  const leave = phase === 'done' && hello?.mode !== 'remove' && open;
  useEffect(() => {
    if (!leave) return;
    const t = window.setTimeout(() => bridge.ask({ do: 'open' }), GOODBYE);
    return () => window.clearTimeout(t);
  }, [leave]);

  return (
    <div className={`setup setup--${phase}`} onPointerDown={(e) => { if (e.button === 0 && !(e.target as Element).closest('button, .setpic, .setup__folder, label')) bridge.ask({ do: 'drag' }); }}>
      <aside className="setup__side">
        <header className="setup__brand"><AppLogo size={28} /><b>OneClick</b>{hello && <span className="setup__version">{hello.version}</span>}</header>
        {hello && <Side s={s} hello={hello} desktop={desktop} open={open} waited={waited} leaving={leave} onDesktop={setDesktop} onOpen={setOpen} onStart={start} />}
      </aside>
      <main className="setup__main">
        <div className="setup__bar">
          <div className="winbtns">
            <button type="button" aria-label="Minimize" title="Minimize" onClick={() => bridge.ask({ do: 'minimize' })}><Icon name="minus" size={12} /></button>
            <button type="button" className="winbtns__close" aria-label="Close" title={phase === 'work' ? 'You can close this when it is done' : 'Close'} disabled={phase === 'work'} onClick={() => bridge.ask({ do: 'close' })}><Icon name="x" size={12} /></button>
          </div>
        </div>
        {hello && (hello.mode === 'remove' ? <Leaving percent={s.percent} /> : phase === 'done' ? <Party /> : <Slides />)}
      </main>
    </div>
  );
}

function Side({ s, hello, desktop, open, waited, leaving, onDesktop, onOpen, onStart }: {
  s: State; hello: Hello; desktop: boolean; open: boolean; waited: boolean; leaving: boolean; onDesktop(on: boolean): void; onOpen(on: boolean): void; onStart(): void;
}) {
  const [options, setOptions] = useState(false);
  const w = words(s, hello);
  const { title, line } = w[s.phase];
  const remove = hello.mode === 'remove';
  const room = fits(hello);
  // An update that the app started waits a little for the app to close. Only then there is something to press.
  const waiting = s.phase === 'start' && hello.auto && room && !(hello.running && waited);
  return (
    <>
      <div className="setup__words" key={s.phase}>
        {s.phase === 'done' && <span className="setup__ok"><Icon name="check" size={20} /></span>}
        <h1>{title}</h1>
        <p role={s.phase === 'failed' ? 'alert' : undefined}>{line}</p>
      </div>
      <span className="grow" />

      {waiting && <p className="hint" role="status">Waiting for OneClick to close</p>}
      {s.phase === 'start' && !waiting && (
        <div className="setup__do">
          {hello.running && <Note>OneClick is open. Save your work there first: it is closed when you go on.</Note>}
          {!room && <Note bad>There is not enough room on this disk. {size(hello.need)} are needed and {size(hello.free)} are free.</Note>}
          {s.problem && <Note bad role="alert">{s.problem}</Note>}
          {options && !remove && (
            <div className="setup__options">
              <span className="caption">Folder</span>
              <div className="setup__folder"><span className="ellipsis" title={hello.folder}><bdi>{hello.folder}</bdi></span>{!hello.fixed && <Button onClick={() => bridge.ask({ do: 'browse' })}>Change</Button>}</div>
              <span className="hint">{size(hello.need)} needed{hello.free >= 0 && `, ${size(hello.free)} free`}</span>
              <SwitchRow label="Icon on the desktop" on={desktop} onChange={onDesktop} />
              <SwitchRow label="Open OneClick when done" on={open} onChange={onOpen} />
            </div>
          )}
          <Button variant={remove ? 'danger' : 'primary'} disabled={!room} onClick={onStart}>{hello.running ? `Close it and ${(w.start as { go: string }).go.toLowerCase()}` : (w.start as { go: string }).go}</Button>
          {remove
            ? <Button onClick={() => bridge.ask({ do: 'close' })}>Keep it</Button>
            : <button type="button" className="setup__more" aria-expanded={options} onClick={() => setOptions(!options)}>Options <Icon name="down" size={14} className="chev" /></button>}
          <span className="hint setup__foot">{hello.admin ? 'Windows asks for the administrator.' : remove ? '' : 'Only for you. No administrator is needed.'}</span>
        </div>
      )}
      {s.phase === 'work' && <Work s={s} hello={hello} />}
      {s.phase === 'done' && (
        <div className="setup__do">
          {leaving && <p className="hint" role="status">OneClick opens in a moment</p>}
          {!remove && <Button variant="primary" onClick={() => bridge.ask({ do: 'open' })}>Open OneClick</Button>}
          <Button onClick={() => bridge.ask({ do: 'close' })}>Close</Button>
        </div>
      )}
      {s.phase === 'failed' && (
        <div className="setup__do">
          <Button variant="primary" onClick={onStart}>Try again</Button>
          <Button onClick={() => bridge.ask({ do: 'classic' })} title={remove ? 'The plain window of Windows' : 'The plain installer without pictures'}>{remove ? 'Use the plain window' : 'Use the plain installer'}</Button>
        </div>
      )}
    </>
  );
}

function Work({ s, hello }: { s: State; hello: Hello }) {
  const from = useRef(performance.now());
  const [shown, setShown] = useState(0);
  const [left, setLeft] = useState('');
  const goal = useRef(0);
  const since = useRef(performance.now());
  if (goal.current !== s.percent) { goal.current = s.percent; since.current = performance.now(); }
  // The number runs after the real one, so it does not jump.
  useEffect(() => {
    const still = () => (performance.now() - since.current) / 1000;
    const t = window.setInterval(() => setShown((v) => Math.max(v, v + (goesOn(goal.current, still()) - v) * 0.12)), 50);
    const l = window.setInterval(() => setLeft(still() > QUIET ? 'Still working. Windows may be checking the files' : timeLeft(goal.current, (performance.now() - from.current) / 1000)), 1500);
    return () => { window.clearInterval(t); window.clearInterval(l); };
  }, []);
  return (
    <div className="setup__work">
      <ol className="setup__steps">
        {STEPS[hello.mode].map((name, i) => (
          <li key={name} className={i < s.step ? 'is-done' : i === s.step ? 'is-now' : ''} aria-current={i === s.step ? 'step' : undefined}>
            <span className="setup__dot">{i < s.step && <Icon name="check" size={12} />}</span>{name}
          </li>
        ))}
      </ol>
      <div className="setup__percent"><b>{Math.floor(shown)}</b>%</div>
      <div className="setup__progress" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(s.percent)}><i style={{ width: `${shown}%` }} /></div>
      <span className="hint">{left || 'Working'}</span>
    </div>
  );
}

function Slides() {
  const [now, setNow] = useState(0);
  const [way, setWay] = useState(1);
  const [hold, setHold] = useState(false);
  const { id, title, line, more, seconds } = SLIDES[now];
  const go = (to: number, by = to > now ? 1 : -1) => { setWay(by); setNow(to); };
  useEffect(() => {
    if (hold) return;
    const t = window.setTimeout(() => go(stepTo(now, 1), 1), seconds * 1000);
    return () => window.clearTimeout(t);
  }, [now, hold]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (by) go(stepTo(now, by), by);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [now]);
  return (
    <section className={`slides ${hold ? 'is-held' : ''}`} aria-label="What OneClick can do" aria-roledescription="carousel">
      <nav className="slides__line" aria-label="Features">
        {SLIDES.map((x, i) => (
          <button key={x.id} type="button" className={`slides__clip setclip--${x.kind} ${i === now ? 'is-now' : i < now ? 'is-done' : ''}`} aria-label={x.title} aria-current={i === now} title={x.title} onClick={() => go(i)}>
            {i === now && <i style={{ animationDuration: `${seconds}s` }} />}
          </button>
        ))}
      </nav>
      <div className="slides__one" key={id} style={{ '--way': way } as React.CSSProperties}>
        <div className="setpic"><Picture id={id} /></div>
        <h2>{title}</h2>
        <p>{line}</p>
        <ul>{more.map(([icon, text]) => <li key={text}><Icon name={icon} size={14} /> {text}</li>)}</ul>
      </div>
      <div className="slides__do">
        <IconButton icon="skipBack" label="Feature before" size={16} onClick={() => go(stepTo(now, -1), -1)} />
        <IconButton icon={hold ? 'play' : 'pause'} label={hold ? 'Go on' : 'Stay here'} size={16} onClick={() => setHold(!hold)} />
        <IconButton icon="skipFwd" label="Next feature" size={16} onClick={() => go(stepTo(now, 1), 1)} />
      </div>
    </section>
  );
}
