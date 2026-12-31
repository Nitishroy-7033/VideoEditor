// The AI tools of the home page. A click opens one tool alone: choose a file, it works, then save the result or edit it.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { LANGUAGES } from '../../data/catalog';
import * as T from '../../editor/subtitleTools';
import { Button, IconButton, Note, Row, Select } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { endOf, type Item } from '../../model/project';
import { cuesIn, subtitleTracks } from '../../model/subtitles';
import { dubTrack, speak, toWav, VOICES, type VoiceId } from '../aimodels';
import { askFor, fits, toolOf, TOOLS, type ToolId } from './tools';

const pause = (ms = 60) => new Promise((done) => setTimeout(done, ms));
const NAMED = LANGUAGES.filter(([code]) => code);
type Done = { save: string; run(): Promise<void> } | null;

/** The row of tiles. */
export function AiToolRow({ ed }: { ed: Editor }) {
  const [open, setOpen] = useState<ToolId | null>(null);
  return (
    <section className="home__section" aria-labelledby="home-ai">
      <h3 id="home-ai" className="caption">AI tools</h3>
      <div className="home__shapes">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className="newtile newtile--shape aitile" title={t.note} onClick={() => setOpen(t.id)}>
            <span className="aitile__icon"><Icon name={t.icon} size={16} /></span>
            <span className="newtile__text"><b>{t.name}</b><small>{t.note}</small></span>
          </button>
        ))}
      </div>
      {open && <ToolDialog ed={ed} id={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function ToolDialog({ ed, id, onClose }: { ed: Editor; id: ToolId; onClose(): void }) {
  const tool = toolOf(id);
  const latest = useRef(ed); // after every wait the editor is a newer one
  latest.current = ed;
  const L = () => latest.current;
  const box = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [voice, setVoice] = useState<VoiceId>('af_heart');
  const [lang, setLang] = useState(T.subtitleChoices().language || '');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done>(null);
  const [error, setError] = useState('');
  const [made, setMade] = useState('');
  useEffect(() => { box.current?.showModal(); }, []);

  /** Waits until the slow job of the editor is over. */
  const settle = async () => {
    for (let i = 0; i < 20 && !L().working; i++) await pause();
    while (L().working) await pause(200);
    await pause();
  };
  /** A new project with the file, the same way as a video dropped on the home page. */
  const withFile = async (f: File) => {
    await L().newProject();
    await pause();
    const [mid] = await L().importFiles([f], {});
    if (!mid) throw new Error('The file could not be opened');
    for (let i = 0; i < 100 && !L().project.items.some((x) => x.media === mid); i++) await pause();
    L().change((p) => ({ ...p, name: `${tool.name}: ${f.name.replace(/\.\w{2,4}$/, '')}` }));
    await pause();
  };
  const sounding = (i: Item) => i.type === 'video' || i.type === 'audio';
  const saveVideo = { save: 'Save the video', run: async () => { await import('../../editor/exports').then((x) => x.addExport(L(), true)); } };

  const run = async () => {
    setBusy(true); setError(''); setDone(null);
    try {
      if (id === 'voice') {
        const { sound, rate } = await speak(text, voice, 1, (d) => L().setWorking({ text: 'Making the voice', done: d }));
        L().setWorking(null);
        const wav = new File([toWav(sound, rate) as BlobPart], 'Voice.wav', { type: 'audio/wav' });
        setMade('The voice is ready.');
        setDone({ save: 'Save the sound', run: () => L().saveAs('Voice.wav', wav) });
        setFile(wav);
        return;
      }
      if (!file) return;
      await withFile(file);
      if (id === 'captions' || id === 'dub') {
        T.choose({ part: 'all', language: lang });
        T.listenNow(L());
        await settle();
        const main = subtitleTracks(L().project).find((t) => !t.from);
        if (!main) throw new Error(T.subtitleChoices().failed?.text ?? 'No speech was found');
        if (id === 'captions') {
          setMade(`${cuesIn(L().project, main.id).length} subtitles are written.`);
          setDone({ save: 'Save SRT file', run: () => T.saveSubtitles(L(), [subtitleTracks(L().project).find((t) => !t.from)!], 'srt') });
          return;
        }
        const from = main.lang || lang || 'hi';
        if (!from.startsWith('en')) {
          T.translateTo(L(), from, 'en');
          await settle();
        }
        const en = subtitleTracks(L().project).find((t) => (t.lang ?? '').startsWith('en'));
        if (!en) throw new Error(T.subtitleChoices().failed?.text ?? 'The subtitles were not translated');
        const lines = cuesIn(L().project, en.id).map((c) => ({ text: c.text?.content ?? '', at: c.at, end: endOf(c) }));
        const count = await dubTrack(L(), { id: en.id, name: 'English', lang: 'en', lines }, voice, 'lower');
        if (!count) throw new Error('No voice was made');
        setMade(`${count} lines are spoken in English. The old voice is lower.`);
        setDone(saveVideo);
        return;
      }
      if (id === 'cutout') {
        L().change((p) => ({ ...p, items: p.items.map((i) => (i.type === 'video' ? { ...i, person: { mode: 'remove' as const, amount: 50, soft: 30, by: 'best' as const } } : i)) }));
        setMade('The background is removed. Behind the people it is empty, so it shows black in a video.');
      } else {
        L().change((p) => ({ ...p, items: p.items.map((i) => (sounding(i) ? { ...i, denoise: 100, denoiseBy: 'best' as const } : i)) }));
        setMade('The noise is taken out with the best AI model.');
      }
      setDone(saveVideo);
    } catch (e) {
      const m = (e as Error).message;
      if (m !== 'Not downloaded') setError(m);
    } finally {
      L().setWorking(null);
      setBusy(false);
    }
  };

  const edit = async () => {
    if (id === 'voice' && file) {
      await L().newProject();
      await pause();
      const [mid] = await L().importFiles([file], {});
      if (mid) L().addMedia(mid, 0);
    }
    onClose();
    L().setHome(false);
  };
  const choose = (f?: File) => {
    if (!f) return;
    if (!fits(tool, f)) return setError(`This needs ${tool.file === 'video' ? 'a video' : 'a video or a sound'} file`);
    setError(''); setDone(null); setMade(''); setFile(f);
  };
  const work = ed.working;
  const ready = id === 'voice' ? !!text.trim() : !!file;
  return (
    <dialog ref={box} className="dialog aitool" aria-label={tool.name} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>{tool.name}</h2>
          {!busy && <IconButton icon="x" label="Close" size={16} onClick={onClose} />}
        </header>
        {id === 'voice' ? (
          <textarea className="textarea" rows={5} aria-label="Script to read" placeholder="Write or paste the text that the voice reads." value={text} disabled={busy} onChange={(e) => { setText(e.target.value); setDone(null); }} />
        ) : (
          <div className="aitool__drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
            <Button icon="openFile" disabled={busy} onClick={() => input.current?.click()}>{file ? 'Choose another file' : askFor(tool)}</Button>
            <span className="hint">{file ? file.name : 'Or drop it here.'}</span>
            <input ref={input} type="file" hidden aria-label={askFor(tool)} accept={tool.file === 'video' ? 'video/*' : 'video/*,audio/*'} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        )}
        {(id === 'captions' || id === 'dub') && <Row label="Spoken in"><Select label="Spoken in" value={lang} options={[['', 'Find it out'], ...NAMED]} onChange={setLang} /></Row>}
        {(id === 'voice' || id === 'dub') && <Row label="Voice"><Select label="Voice" value={voice} options={VOICES.map(([v, n, what]) => [v, `${n} (${what})`] as const)} onChange={(v) => setVoice(v as VoiceId)} /></Row>}
        {busy && work && (
          <>
            <p className="dialog__facts" role="status">{work.text}{work.done > 0 ? `: ${Math.round(work.done * 100)}%` : ''}</p>
            <progress className="dialog__bar" max={1} value={work.done} aria-label={work.text} />
          </>
        )}
        {made && <p className="dialog__facts" role="status">{made}</p>}
        {error && <Note bad>{error}</Note>}
        <p className="hint">{HINTS[id]}</p>
        <div className="dialog__foot">
          {done ? (
            <>
              <Button icon="pencil" onClick={() => void edit()}>Open in the editor</Button>
              <Button variant="primary" icon="export" onClick={() => void done.run()}>{done.save}</Button>
            </>
          ) : <Button variant="primary" icon="sparkles" disabled={!ready || busy} onClick={() => void run()}>{busy ? 'Working' : START[id]}</Button>}
        </div>
      </div>
    </dialog>
  );
}

const START: Record<ToolId, string> = { voice: 'Make voice', captions: 'Write captions', cutout: 'Remove background', clean: 'Clean the voice', dub: 'Dub to English' };
const HINTS: Record<ToolId, string> = {
  voice: 'English voices. The first time it downloads the voice model (92 MB) once.',
  captions: 'Runs on this device. The first time it downloads the speech model once.',
  cutout: 'Uses the best model for people (7 MB, downloaded once).',
  clean: 'Uses the best noise model (34 MB, downloaded once). Works on video and sound.',
  dub: 'Writes what is said, translates it to English and reads each line at its own time. The first time it downloads the models once.',
};
