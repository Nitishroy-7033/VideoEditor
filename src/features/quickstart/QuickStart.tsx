// Starting from a video file: straight into the editor, or through "Make a Short" first.
import { useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Button } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { ratioFor, type Project } from '../../model/project';
import { makeShort, SHORT } from './makeShort';

const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(f.name);
const videoOf = (files: FileList | null | undefined) => [...(files ?? [])].find(isVideo);
const pause = () => new Promise((done) => setTimeout(done, 50));

export function useQuickStart(ed: Editor) {
  const latest = useRef(ed); // after every wait the editor is a newer one
  latest.current = ed;
  const [busy, setBusy] = useState<{ text: string; done: number } | null>(null);
  const job = useRef<AbortController | null>(null);

  const start = async (files: FileList | null | undefined, short = false) => {
    const file = videoOf(files);
    if (!file) return latest.current.say('This needs a video file');
    if (job.current) return;
    const abort = (job.current = new AbortController());
    setBusy({ text: 'Adding the video', done: 0 });
    try {
      await latest.current.newProject(short ? SHORT : undefined);
      await pause();
      const [id] = await latest.current.importFiles([file], {});
      if (!id) return;
      let media = latest.current.media.find((m) => m.id === id);
      for (let i = 0; !media && i < 100; i++) { await pause(); media = latest.current.media.find((m) => m.id === id); }
      if (!media) return;
      const name = file.name.replace(/\.\w{2,4}$/, '');
      let now: Project | undefined;
      latest.current.change((p) => (now = p)); // only reads: the same project changes nothing
      if (short && now) {
        const made = await makeShort(now, media, abort.signal, (text, done) => setBusy({ text, done }));
        if (latest.current.project.id !== made.project.id) return;
        latest.current.change(() => ({ ...made.project, name }));
        latest.current.say(made.missed.length ? `Your Short is ready. Not done: ${made.missed.join(', ')}` : 'Your Short is ready', !made.missed.length);
      } else latest.current.change((p) => ({ ...p, name, ratio: ratioFor(media.width, media.height) }));
      latest.current.setHome(false);
    } catch (e) {
      if (!abort.signal.aborted) latest.current.say(`Not made: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      job.current = null;
      setBusy(null);
    }
  };
  return { busy, start, stop: () => job.current?.abort() };
}
export type QuickStart = ReturnType<typeof useQuickStart>;

const GOOD_PARTS = 'The AI understands the video, finds its best parts and makes as many Shorts as you want';
/** The tile of the side actions: a click opens a file, a drop on it works too. `onLong`: a way that finds the good parts, where the device can do that. */
export function ShortTile({ quick, onLong }: { quick: QuickStart; onLong?: (file?: File) => void }) {
  const file = useRef<HTMLInputElement>(null);
  if (onLong) {
    return (
      <button
        type="button" className="newtile" aria-label="Make Shorts" title={GOOD_PARTS} onClick={() => onLong()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const f = videoOf(e.dataTransfer.files); if (f) onLong(f); }}
      >
        <span className="newtile__plus"><Icon name="scissors" size={20} /></span>
        <span className="newtile__text"><b>Make Shorts</b><small>The best parts of a long video</small></span>
      </button>
    );
  }
  return (
    <>
      <button
        type="button" className="newtile" aria-label="Make a Short" title="Upright, long pauses cut out, face kept in the picture, captions" onClick={() => file.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); void quick.start(e.dataTransfer.files, true); }}
      >
        <span className="newtile__plus"><Icon name="scissors" size={20} /></span>
        <span className="newtile__text"><b>Make a Short</b><small>Drop a long video here</small></span>
      </button>
      <input ref={file} type="file" accept="video/*" aria-label="Video for a Short" hidden onChange={(e) => { void quick.start(e.target.files, true); e.target.value = ''; }} />
    </>
  );
}

/** Over the whole home page, so nothing else is opened while the video is worked on. */
export function QuickBusy({ quick }: { quick: QuickStart }) {
  if (!quick.busy) return null;
  return (
    <div className="home__busy" role="alertdialog" aria-label="Working on the video">
      <b role="status">{quick.busy.text}</b>
      <progress value={quick.busy.done} max={1} aria-label={quick.busy.text} />
      <Button onClick={quick.stop}>Stop</Button>
    </div>
  );
}
