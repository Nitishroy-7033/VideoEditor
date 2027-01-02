// The window "Make Shorts": choose a long video, see what the AI found in it, and make the Shorts that are wanted.
import { useEffect, useRef, useState } from 'react';
import { LANGUAGES } from '../../data/catalog';
import { Button, IconButton, Note, NumField, Row, Segmented, Select, Switch } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { kindOf, readMedia, type Media } from '../../model/media';
import { brainState, canThink, getBrain } from './brain';
import { gb } from './BrainStorage';
import { findShorts, listen, type FoundShort, type Known } from './find';
import { makeShorts } from './make';
import { clock, LENGTHS, type Length } from './pick';

const MOST = 10;
const NAMED = LANGUAGES.filter(([code]) => code);
const lengthOfShort = (s: FoundShort) => s.times.reduce((n, [a, b]) => n + b - a, 0);

/** `open` is missing where the AI cannot run: on a phone and in a browser. */
export function useShorts(ed: Editor) {
  const [now, setNow] = useState<{ file?: File } | null>(null);
  return {
    open: canThink() ? (file?: File) => setNow({ file }) : undefined,
    dialog: now && <ShortsDialog ed={ed} first={now.file} onClose={() => setNow(null)} />,
  };
}

function ShortsDialog({ ed, first, onClose }: { ed: Editor; first?: File; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);
  const url = useRef('');
  const known = useRef<Known | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [count, setCount] = useState(5);
  const [length, setLength] = useState<Length>('30-60');
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState<{ text: string; done: number } | null>(null);
  const [toGet, setToGet] = useState(0); // bytes, while it asks for the download
  const [found, setFound] = useState<FoundShort[] | null>(null);
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const [play, setPlay] = useState<FoundShort | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const forget = () => { known.current = null; setFound(null); setPlay(null); setNote(''); setError(''); setToGet(0); };
  /** One job at a time. What goes wrong is shown in the window. */
  const work = async (run: (signal: AbortSignal) => Promise<void>) => {
    if (job.current) return;
    const abort = (job.current = new AbortController());
    setError(''); setNote(''); setPlay(null);
    try { await run(abort.signal); } catch (e) {
      if (!abort.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally { job.current = null; setBusy(null); }
  };
  const told = (text: string, done: number) => setBusy({ text, done });

  const choose = (f?: File) => {
    if (!f) return;
    if (kindOf(f) !== 'video') return setError('This needs a video file');
    void work(async () => {
      told('Opening the video', 0);
      const got = await readMedia(f, (id, change) => setMedia((m) => (m?.id === id ? { ...m, ...change } : m)));
      if (got.kind !== 'video') { URL.revokeObjectURL(got.url); throw new Error('There is no picture in this file'); }
      URL.revokeObjectURL(url.current);
      url.current = got.url;
      forget();
      setFile(f);
      setMedia(got);
    });
  };

  useEffect(() => {
    box.current?.showModal();
    choose(first);
    return () => { job.current?.abort(); URL.revokeObjectURL(url.current); };
    // Only when the window opens.
  }, []);

  /** `others`: what was found before stays out. */
  const find = (others: boolean) => void work(async (signal) => {
    if (!media) return;
    const state = await brainState();
    if (!state.ready) return setToGet(state.left);
    if (!known.current) known.current = await listen(media, language, signal, told);
    if (!others) known.current = { ...known.current, taken: [] };
    const got = await findShorts(media, known.current, { count, length, language }, signal, told);
    known.current = got.known;
    if (!got.shorts.length) return setNote(others ? 'There are no other strong parts in this video' : 'No strong part was found in this video');
    setFound(got.shorts);
    // A Short with a picture that shows nothing is there, but not chosen.
    setOff(new Set(got.shorts.filter((s) => s.bad).map((s) => s.id)));
    if (got.shorts.length < count) setNote(`Only ${got.shorts.length} strong part${got.shorts.length === 1 ? '' : 's'} found`);
  });
  const download = () => {
    void work(async (signal) => { await getBrain(signal, told); setToGet(0); }).then(async () => { if ((await brainState()).ready) find(false); });
  };
  const chosen = found?.filter((s) => !off.has(s.id)) ?? [];
  const make = () => void work(async (signal) => {
    if (!media || !file || !known.current) return;
    try {
      const { made, missed } = await makeShorts(media, file, chosen, known.current.said, signal, told);
      ed.say(`${made.length === 1 ? 'Your Short is ready as its own project' : `${made.length} Shorts are ready, each as its own project`}${missed.length ? `. Not done: ${missed.join(', ')}` : ''}`, !missed.length);
      onClose();
    } finally { await ed.listProjects(); }
  });

  return (
    <dialog ref={box} className="dialog shorts" aria-label="Make Shorts" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Make Shorts</h2>
          {!busy && <IconButton icon="x" label="Close" size={16} onClick={onClose} />}
        </header>
        <div className="aitool__drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
          <span className="shorts__file">{media ? `${media.name} (${clock(media.duration)})` : 'Drop a long video here.'}</span>
          <Button icon="openFile" disabled={!!busy} onClick={() => input.current?.click()}>{media ? 'Choose another' : 'Choose a video'}</Button>
          <input ref={input} type="file" hidden accept="video/*" aria-label="Long video" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <fieldset className="shorts__ask" disabled={!!busy}>
          <Row label="How many Shorts"><NumField label="How many Shorts" value={count} min={1} max={MOST} step={1} onChange={(v) => setCount(Math.round(v))} /></Row>
          <Row label="Length"><Segmented label="Length" options={LENGTHS} value={length} render={(l) => `${l} s`} onChange={setLength} /></Row>
          <Row label="Spoken in"><Select label="Spoken in" value={language} options={[['', 'Find it out'], ...NAMED]} onChange={(v) => { setLanguage(v); forget(); }} /></Row>
        </fieldset>

        {found && !busy && (
          <>
            {play && media && <Preview key={play.id} url={media.url} short={play} onEnd={() => setPlay(null)} />}
            <p className="dialog__facts" role="status">{found.length} Short{found.length === 1 ? '' : 's'} found. Play or switch off any.</p>
            <ul className="shorts__list">
              {found.map((s) => (
                <li key={s.id}>
                  <Switch label={`Make "${s.title}"`} on={!off.has(s.id)} onChange={(on) => setOff((o) => { const n = new Set(o); if (on) n.delete(s.id); else n.add(s.id); return n; })} />
                  <span className="shorts__what">
                    <b>{s.title}</b>
                    <small>{[`Starts at ${clock(s.times[0][0])}`, s.times.length > 1 && `${s.times.length} parts joined`, s.why].filter(Boolean).join('. ')}</small>
                    {s.bad && <small>There is almost nothing to see in the picture, so it is switched off</small>}
                  </span>
                  <span className="shorts__num" title="Score, 0 to 100">{s.score}</span>
                  <span className="shorts__num">{clock(lengthOfShort(s))}</span>
                  <IconButton icon={play?.id === s.id ? 'stop' : 'play'} label={play?.id === s.id ? `Stop "${s.title}"` : `Play "${s.title}"`} size={14} onClick={() => setPlay(play?.id === s.id ? null : s)} />
                </li>
              ))}
            </ul>
          </>
        )}
        {busy && (
          <>
            <p className="dialog__facts" role="status">{busy.text}{busy.done > 0 ? `: ${Math.round(busy.done * 100)}%` : ''}</p>
            <progress className="dialog__bar" max={1} value={busy.done} aria-label={busy.text} />
          </>
        )}
        {!busy && toGet > 0 && <p className="dialog__facts">The AI that understands the video is not on this computer yet. It is a {gb(toGet)} download, once. It needs about 5 GB of free memory while it works. Your videos never leave this computer.</p>}
        {note && !busy && <Note>{note}</Note>}
        {error && !busy && <Note bad>{error}</Note>}
        <div className="dialog__foot">
          {busy ? <Button onClick={() => job.current?.abort()}>Stop</Button>
            : toGet > 0 ? (
              <>
                <Button onClick={() => setToGet(0)}>Not now</Button>
                <Button variant="primary" icon="cloud" onClick={download}>Download {gb(toGet)}</Button>
              </>
            ) : found ? (
              <>
                <Button onClick={() => find(false)}>Find again</Button>
                <Button onClick={() => find(true)}>Find others</Button>
                <Button variant="primary" icon="scissors" disabled={!chosen.length} onClick={make}>Make {chosen.length} Short{chosen.length === 1 ? '' : 's'}</Button>
              </>
            ) : <Button variant="primary" icon="sparkles" disabled={!media} onClick={() => find(false)}>Find the best parts</Button>}
        </div>
      </div>
    </dialog>
  );
}

/** Plays the parts of one Short one after the other, from the long video. */
function Preview({ url, short, onEnd }: { url: string; short: FoundShort; onEnd(): void }) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = el.current!;
    let part = 0;
    let frame = 0;
    v.currentTime = short.times[0][0];
    void v.play().catch(() => {});
    const look = () => {
      // While it jumps to the next part, the time is still the old one.
      if (!v.seeking && v.currentTime >= short.times[part][1]) {
        if (++part >= short.times.length) return onEnd();
        v.currentTime = short.times[part][0];
      }
      frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
    // A new Short gets a new player.
  }, []);
  return <video ref={el} className="shorts__play" src={url} playsInline aria-label={`Preview of "${short.title}"`} onEnded={onEnd} />;
}
