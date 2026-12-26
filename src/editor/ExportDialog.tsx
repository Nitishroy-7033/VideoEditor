// The export window (Ctrl + E), and all of the export on the phone. It adds to the same queue as the Export screen.
import { useEffect, useRef, useState } from 'react';
import { Bar, ExportForm, progressText, QueueList, StartQueue } from './exportPanels';
import { useQueue } from './exports';
import { Button, IconButton } from './ui';
import type { Editor } from './useEditor';

export function ExportDialog({ ed }: { ed: Editor }) {
  const queue = useQueue();
  const [watched, setWatched] = useState<string[]>([]); // what was started here
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const jobs = queue.jobs.filter((j) => watched.includes(j.id));
  const failed = jobs.find((j) => j.state === 'failed');
  const job = jobs.find((j) => j.state !== 'failed' && j.state !== 'stopped');
  const ready = queue.finished.filter((f) => watched.includes(f.id));
  const close = () => ed.setExporting(false); // the export goes on without this window
  const at = job ? 'work' : ready.length && !failed && ready.length + jobs.length === watched.length ? 'done' : 'form';
  return (
    <dialog ref={box} className="dialog" aria-label="Export video" onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Export video</h2>
          <IconButton icon="x" label="Close" size={16} onClick={close} />
        </header>
        {at === 'form' && (
          <>
            {failed && <p className="note note--bad" role="alert">The export did not work: {failed.error}.</p>}
            {queue.jobs.length > 0 && <QueueList />}
            <StartQueue />
            <ExportForm ed={ed} onNow={setWatched} />
          </>
        )}
        {job && (
          <>
            {watched.length > 1 && <p className="dialog__facts">File {ready.length + 1} of {watched.length}</p>}
            <Bar job={job} />
            <p className="dialog__facts" role="status">{job.state === 'waiting' ? 'Waits for the export before it' : progressText(job)}</p>
            <div className="grid2">
              <Button onClick={() => { for (const j of jobs) if (j.state === 'waiting') queue.remove(j.id); if (queue.current && watched.includes(queue.current.id)) queue.cancel(queue.current.id); }}>Cancel</Button>
              <Button onClick={close}>Go on editing</Button>
            </div>
          </>
        )}
        {at === 'done' && (
          <>
            <p className="dialog__facts" role="status">{ready.length > 1 ? `Your ${ready.length} videos are ready.` : 'Your video is ready.'}<br /><span className="dialog__place">{ready[0].place}</span></p>
            <div className="grid2">
              {queue.canReveal(ready[0].id) ? <Button icon="folder" onClick={() => queue.reveal(ready[0].id)}>Show in folder</Button> : <span />}
              <Button variant="primary" onClick={close}>Done</Button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
