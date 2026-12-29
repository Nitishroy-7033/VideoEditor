// "Cut by who speaks": asks which microphone belongs to which camera, listens to them, and fills the layer "Camera cut".
import { useEffect, useRef, useState } from 'react';
import { cutAngles, cutTrack } from '../model/angles';
import type { Scan } from '../model/audio';
import { updateTrack, type Project } from '../model/project';
import { clipsOf, EVERYONE, filmed, filmedSpan, followSpeakers, speakersOf, voiceOf, voices, whyNot } from '../model/speakers';
import { slowly } from './audioTools';
import { Button, IconButton, Row, Select, SliderRow } from './ui';
import type { Editor } from './useEditor';

const SHORTEST_SHOT = 2; // seconds
let lastShot = SHORTEST_SHOT;

/** What the result depends on. While it was listening, these may have been changed. */
const same = (a: Project, b: Project) => a.id === b.id && a.items === b.items && a.tracks === b.tracks;

async function cutBySpeakers(ed: Editor, was: Project, shortest: number) {
  if (cutTrack(was)?.locked) return ed.say('The layer of the camera cut is locked');
  const files = [...new Set(filmed(was).map(voiceOf).filter((v) => v !== EVERYONE).flatMap((v) => clipsOf(was, v).map((i) => i.media!)))];
  const scans = await slowly(ed, 'Listening to who speaks', async (told) => {
    const { scan } = await import('../engine/listen');
    const out = new Map<string, Scan | null>();
    for (const [i, id] of files.entries()) {
      const file = ed.media.find((m) => m.id === id && m.url);
      if (!file) throw new Error('The file of a recording is missing');
      out.set(id, await scan(file, (d) => told((i + d) / files.length)));
      told((i + 1) / files.length);
    }
    return out;
  });
  if (!scans) return;
  const [from, to] = filmedSpan(was);
  const row = followSpeakers(speakersOf(was, scans), from, shortest);
  if (!row) return ed.say('The microphones do not tell who speaks. It works best when every person has their own');
  let fits = true;
  ed.change((p) => { fits = same(p, was); return fits ? cutAngles(p, row, to) : p; });
  if (!fits) return ed.say('The project was changed in the meantime. Try again.');
  ed.studio.setOpen(false);
  ed.say(row.length > 1 ? `Cut into ${row.length} shots. Keys 1 to 9 change the camera at the playhead` : 'Only one person speaks, so one camera is seen all the time', true);
}

export function SpeakerDialog({ ed, onClose: close }: { ed: Editor; onClose(): void }) {
  const { project } = ed;
  const cameras = filmed(project);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [shot, setShot] = useState(lastShot);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const of = (t: (typeof cameras)[number]) => choice[t.id] ?? voiceOf(t);
  const chosen = cameras.reduce((p, t) => (of(t) === voiceOf(t) ? p : updateTrack(p, t.id, { voice: of(t) })), project);
  const why = whyNot(chosen);
  const go = () => {
    lastShot = shot;
    close();
    // The choice stays in the project for the next time.
    if (chosen !== project) ed.change((p) => cameras.reduce((q, t) => updateTrack(q, t.id, { voice: of(t) }), p));
    void cutBySpeakers(ed, ed.now(), shot);
  };
  return (
    <dialog ref={box} className="dialog" aria-label="Cut by who speaks" onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Cut by who speaks</h2>
          <IconButton icon="x" label="Close" size={16} onClick={close} />
        </header>
        <p className="dialog__facts">Shows the camera of the person who speaks. Choose the microphone that is nearest to each person. A camera that shows everyone is seen while several people speak.</p>
        {cameras.map((t) => (
          <Row key={t.id} label={t.source!.name}>
            <Select label={`Microphone for ${t.source!.name}`} value={of(t)} onChange={(v) => setChoice((all) => ({ ...all, [t.id]: v }))}
              options={[...(clipsOf(project, t.id).length ? [[t.id, 'Its own sound'] as const] : []), ...voices(project).map((v) => [v.id, v.source?.name ?? v.name] as const), [EVERYONE, 'Shows everyone']]} />
          </Row>
        ))}
        <SliderRow label="Shortest shot (s)" min={0.5} max={10} step={0.5} value={shot} normal={SHORTEST_SHOT} onChange={setShot} />
        {why ? <p className="note">{why}</p> : cutTrack(project) && <p className="hint">This replaces the camera cut that is there now.</p>}
        <div className="dialog__foot">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" icon="split" disabled={!!why || !!ed.working} onClick={go}>Cut</Button>
        </div>
      </div>
    </dialog>
  );
}
