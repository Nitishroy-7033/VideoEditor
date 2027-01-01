// The dialog of "Cut by silence": which clip to follow, how quiet and how long a silence is, how much of it stays, and remove or keep.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Scan } from '../../model/audio';
import { itemById, type Project } from '../../model/project';
import { Button, clockOf, IconButton, Note, Row, Segmented, Select, SliderRow } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import {
  allSilent, canFollow, clearSilent, cutEverywhere, NORMAL_BELOW, NORMAL_PAD, NORMAL_SHORTEST, silencesOf, silentIds, silentSeconds, type SilenceMode,
} from './silence';

/* ---------- Open and closed ---------- */

/** undefined: closed. A string: open, with this clip to follow. null: open, the dialog picks a clip. */
let asked: string | null | undefined;
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };

/** Opens the dialog. The clip, when there is one, is followed first. */
export function askSilenceCut(id?: string | null) { asked = id ?? null; tell(); }
const closeSilenceCut = () => { asked = undefined; tell(); };

/** Put once in the timeline. Shows the dialog while it is asked for. */
export function SilenceCutHost({ ed }: { ed: Editor }) {
  const open = useSyncExternalStore(listen, () => asked);
  return open === undefined ? null : <SilenceCutDialog ed={ed} first={open} onClose={closeSilenceCut} />;
}

/* ---------- Finder ---------- */

const followable = (p: Project) => p.items.filter(canFollow);

/** The entries of the finder. */
export function silenceFinds(ed: Editor) {
  const { project } = ed;
  const marked = silentIds(project);
  return [
    ...(followable(project).length && !ed.working ? [{ id: 'silence', group: 'Edit', name: 'Cut by silence', words: 'pause quiet gap dead air jump cut remove', run: () => askSilenceCut(ed.item && canFollow(ed.item) ? ed.item.id : null) }] : []),
    ...(marked.length ? [
      { id: 'silence-select', group: 'Edit', name: 'Select silent parts', words: 'gold marked pause quiet', run: () => ed.select(silentIds(ed.now())) },
      { id: 'silence-clear', group: 'Edit', name: 'Remove gold marks of silence', words: 'clear unmark pause quiet', run: () => ed.change(clearSilent) },
    ] : []),
  ];
}

/* ---------- Dialog ---------- */

/** The last choices stay for the next time. */
const last = { below: NORMAL_BELOW, shortest: NORMAL_SHORTEST, pad: NORMAL_PAD, mode: 'remove' as SilenceMode };
const MODES = ['remove', 'keep'] as const;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function SilenceCutDialog({ ed, first, onClose: close }: { ed: Editor; first: string | null; onClose(): void }) {
  const { project } = ed;
  const clips = followable(project);
  const [id, setId] = useState(() => (first && itemById(project, first) ? first : clips[0]?.id ?? ''));
  const [below, setBelow] = useState(last.below);
  const [shortest, setShortest] = useState(last.shortest);
  const [pad, setPad] = useState(last.pad);
  const [mode, setMode] = useState(last.mode);
  const [scan, setScan] = useState<Scan | null | undefined>();
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const item = itemById(project, id);
  const media = ed.media.find((m) => m.id === item?.media);
  useEffect(() => {
    let here = true;
    setScan(undefined);
    if (media?.url) void import('../../engine/listen').then((m) => m.scan(media)).then((s) => { if (here) setScan(s); }, () => { if (here) setScan(null); });
    return () => { here = false; };
  }, [media?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const cuts = useMemo(() => (item && scan ? silencesOf(item, scan.peak, below, shortest, pad) : []), [item, scan, below, shortest, pad]);
  const whole = !!item && cuts.length > 0 && allSilent(item, cuts);
  const locked = project.tracks.filter((t) => t.locked && project.items.some((i) => i.track === t.id));
  const layerOf = (track: string) => project.tracks.find((t) => t.id === track)?.name ?? '';
  const options = clips.map((c) => [c.id, `${c.name} · ${layerOf(c.track)} · ${clockOf(c.at)}`] as const);

  const status = !item ? 'There is no clip with sound.' : !media?.url ? 'The file of this clip is missing.' : scan === undefined ? 'Listening to the clip …' : scan === null ? 'This clip has no sound.'
    : whole ? 'All of it is quieter than this.' : !cuts.length ? 'No silence found.'
    : mode === 'remove' ? `${plural(cuts.length, 'silence')}: the video gets ${silentSeconds(cuts).toFixed(1)} s shorter.`
    : `${plural(cuts.length, 'silence')}, ${silentSeconds(cuts).toFixed(1)} s. They stay on the timeline with a gold mark.`;

  const go = () => {
    Object.assign(last, { below, shortest, pad, mode });
    let kept: string[] = [];
    ed.change((p) => { const done = cutEverywhere(p, cuts, mode); kept = done.silent; return done.project; });
    close();
    if (mode === 'keep') {
      ed.select(kept);
      ed.say(`${plural(cuts.length, 'silence')} marked in gold and selected. Press Delete to remove them, or delete only some`, true);
    } else ed.say(`${plural(cuts.length, 'silence')} cut out of all layers`, true);
  };

  return (
    <dialog ref={box} className="dialog" aria-label="Cut by silence" onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Cut by silence</h2>
          <IconButton icon="x" label="Close" size={16} onClick={close} />
        </header>
        <p className="dialog__facts">Listens to one clip and cuts every layer where it is quiet, so all clips stay in step.</p>
        <Row label="Follow">
          <Select label="Clip whose sound decides the cuts" value={id} options={options} onChange={setId} />
        </Row>
        <SliderRow label="Below dB" min={-60} max={-20} value={below} normal={NORMAL_BELOW} onChange={setBelow} />
        <SliderRow label="Silence of at least s" min={0.2} max={10} step={0.1} value={shortest} normal={NORMAL_SHORTEST} onChange={setShortest} />
        <SliderRow label="Keep at start and end s" min={0} max={5} step={0.1} value={pad} normal={NORMAL_PAD} onChange={setPad} />
        <Segmented label="Silent parts" options={MODES} value={mode} onChange={setMode} render={(m) => (m === 'remove' ? 'Remove them' : 'Keep, mark in gold')} />
        <p className="hint" role="status">{status}</p>
        {locked.length > 0 && <Note>{`Locked layers are not cut: ${locked.map((t) => t.name).join(', ')}. They can get out of step.`}</Note>}
        <div className="dialog__foot">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" icon="scissors" disabled={!cuts.length || whole || !!ed.working} onClick={go}>{mode === 'remove' ? 'Cut out silence' : 'Cut and mark'}</Button>
        </div>
      </div>
    </dialog>
  );
}
