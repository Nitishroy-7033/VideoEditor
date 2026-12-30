// What people see of the output formats: the list with its popup, the choice of a platform, and the tabs over the picture.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { Button, IconButton, MenuItem, Note, NumField, PairRow, Pop, Row, Section, Segmented, Select } from '../../editor/ui';
import { newId } from '../../model/project';
import { cleanSide, formatOf, grouped, isTall, largest, LEAST_SIDE, LONGEST_FORMAT, MOST_FORMATS, MOST_SIDE, SIZES, sizeText, tooLarge, workOf, type Format, type Formats, type Taker } from './formats';
import { setFormats } from './store';

const freeName = (list: Format[], base: string) => { let n = 1; while (list.some((f) => f.name === (n === 1 ? base : `${base} ${n}`))) n++; return n === 1 ? base : `${base} ${n}`; };

/** `check`: the button that measures the internet and the computer. `speed`: pictures of 1080p a second that this computer can do. */
export function FormatSettings({ formats, takers, fps, onFps, speed, heavy, check }: {
  formats: Formats; /** The platforms that are switched on. */ takers: Taker[]; fps: 30 | 60; onFps(fps: 30 | 60): void; speed: number | null; /** Why the internet is not enough. */ heavy?: string; check: ReactNode;
}) {
  const [form, setForm] = useState<{ old?: Format } | null>(null);
  const { list } = formats;
  const sent = grouped(formats, takers).map((g) => g.format);
  const kept = largest(sent.length ? sent : list);
  const work = workOf(sent, fps);
  return (
    <>
      <Section title="Formats">
        <div>
          {list.map((f) => (
            <div key={f.id} className="srcrow">
              <button type="button" className="srcrow__name" title={`Change ${f.name}`} onClick={() => setForm({ old: f })}><Icon name={isTall(f) ? 'phone' : 'screen'} size={14} /><span>{f.name}</span></button>
              <span className="caption">{sizeText(f)}</span>
              <IconButton icon="pencil" label={`Change ${f.name}`} size={13} onClick={() => setForm({ old: f })} />
            </div>
          ))}
        </div>
        <div className="recview__acts"><Button icon="plus" disabled={list.length >= MOST_FORMATS} onClick={() => setForm({})}>Add a format</Button></div>
        <p className="hint">Choose the format of each platform in Where to. Platforms with the same format share one picture.</p>
      </Section>
      <Section title="Frames">
        <Segmented label="Frames a second" options={['30', '60']} value={String(fps) as '30' | '60'} onChange={(v) => onFps(v === '60' ? 60 : 30)} />
        <p className="hint">The same for every format.</p>
      </Section>
      <Section title="Recording">
        <p className="hint">One recording is made, in the largest format that is sent: <b>{kept.name}, {sizeText(kept)}</b>.</p>
      </Section>
      <Section title="Load">
        {speed !== null && work > speed && <Note className="livepanel__tip" role="status">Too much for this computer: it can do about {speed} pictures of 1080p a second, and {sent.length === 1 ? 'this format needs' : `${sent.length} formats need`} {work}. Use fewer or smaller formats, or 30 frames.</Note>}
        {heavy && <Note className="livepanel__tip" role="status">{heavy}</Note>}
        {!heavy && (speed === null || work <= speed) && <p className="hint">{speed === null ? 'Each format is more work for the computer. Check it before you go live.' : 'This computer and this internet can do it.'}</p>}
        <div className="recview__acts">{check}</div>
      </Section>
      {form && <FormatDialog formats={formats} old={form.old} onClose={() => setForm(null)} />}
    </>
  );
}

/** For a new format, or to change one. */
function FormatDialog({ formats, old, onClose }: { formats: Formats; old?: Format; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close(); }, []);
  const { list } = formats;
  const [f, setF] = useState<Format>(() => old ?? { id: newId(), name: freeName(list, 'Vertical'), width: 1080, height: 1920 });
  const [named, setNamed] = useState(!!old);
  const usual = SIZES.find(([s, l]) => Math.min(f.width, f.height) === s && Math.max(f.width, f.height) === l);
  const [own, setOwn] = useState(!usual);
  const tall = isTall(f);
  const turn = (up: boolean) => { if (up !== tall) setF({ ...f, width: f.height, height: f.width === f.height ? cleanSide((f.height * 16) / 9) : f.width, ...(!named && { name: freeName(list, up ? 'Vertical' : 'Horizontal') }) }); };
  const save = () => {
    const next = { ...f, name: f.name.trim() || (tall ? 'Vertical' : 'Horizontal') };
    setFormats({ list: old ? list.map((x) => (x.id === old.id ? next : x)) : [...list, next] });
    onClose();
  };
  const first = old?.id === list[0].id;
  return (
    <dialog ref={box} className="dialog" aria-label={old ? `Change ${old.name}` : 'Add a format'} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <form className="dialog__box" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <header className="dialog__head"><h2>{old ? `Change ${old.name}` : 'Add a format'}</h2><IconButton icon="x" label="Close without saving" size={16} onClick={onClose} /></header>
        <Row label="Name"><input className="textline" aria-label="Name" maxLength={LONGEST_FORMAT} value={f.name} onChange={(e) => { setNamed(true); setF({ ...f, name: e.target.value }); }} /></Row>
        <Row label="Shape"><Segmented label="Shape" options={['wide', 'tall']} value={tall ? 'tall' : 'wide'} render={(v) => (v === 'tall' ? 'Vertical' : 'Horizontal')} onChange={(v) => turn(v === 'tall')} /></Row>
        <Row label="Resolution">
          <Select label="Resolution" value={own || !usual ? 'own' : String(usual[0])}
            options={[...SIZES.map(([s, l, name]) => [String(s), `${tall ? `${s} × ${l}` : `${l} × ${s}`} (${name})`] as const), ['own', 'Own size'] as const]}
            onChange={(v) => { const size = SIZES.find(([s]) => String(s) === v); setOwn(!size); if (size) setF({ ...f, width: tall ? size[0] : size[1], height: tall ? size[1] : size[0] }); }} />
        </Row>
        {(own || !usual) && (
          <PairRow label="Size" names={['Width', 'Height']}>
            <NumField label="Width" min={LEAST_SIDE} max={MOST_SIDE} step={2} value={f.width} onChange={(v) => setF({ ...f, width: cleanSide(v) })} />
            <NumField label="Height" min={LEAST_SIDE} max={MOST_SIDE} step={2} value={f.height} onChange={(v) => setF({ ...f, height: cleanSide(v) })} />
          </PairRow>
        )}
        <p className="hint">{first ? 'This is the first format. New formats begin with its layout, so it cannot be removed.' : old ? 'Its layout is changed in the picture, in its own tab.' : `It gets a layout of its own, which begins as the one of ${list[0].name}.`}</p>
        <div className="dialog__foot">
          {old && !first && <Button variant="danger" icon="trash" onClick={() => { setFormats({ list: list.filter((x) => x.id !== old.id) }); onClose(); }}>Remove</Button>}
          <span className="grow" />
          <Button onClick={onClose}>Cancel</Button>
          <button type="submit" className="btn btn--primary">Save</button>
        </div>
      </form>
    </dialog>
  );
}

/** Under a platform: which format it is sent. */
export function FormatPick({ formats, taker, busy }: { formats: Formats; taker: Taker; busy: boolean }) {
  const now = formatOf(formats, taker);
  if (busy) return <p className="hint recview__none">{now.name}, {sizeText(now)}</p>;
  return (
    <div className="livepanel__format">
      <Select label={`Format for ${taker.name}`} value={now.id} options={formats.list.map((f) => [f.id, `${f.name}, ${sizeText(f)}`] as const)} onChange={(id) => setFormats({ of: { ...formats.of, [taker.id]: id } })} />
      {tooLarge(now, taker) && <Note className="livepanel__tip" role="status">{taker.name} takes at most {taker.tallest}p. Choose a smaller format.</Note>}
    </div>
  );
}

/** Over the picture: the format whose layout is seen and changed. */
export function FormatTabs({ formats, takers, value, onChange, onCopy }: { formats: Formats; takers: Taker[]; value: Format; onChange(id: string): void; onCopy(from: Format): void }) {
  const sent = grouped(formats, takers).map((g) => g.format.id);
  if (formats.list.length < 2) return null;
  return (
    <div className="formattabs">
      <Segmented label="Format" options={formats.list.map((f) => f.id)} value={value.id} used={(id) => sent.includes(id)} render={(id) => formats.list.find((f) => f.id === id)!.name} onChange={onChange} />
      <span className="caption">{sizeText(value)}</span>
      <Pop label="Copy a layout" button="Copy layout">
        <span className="pop__title">Same layout as in</span>
        {formats.list.filter((f) => f.id !== value.id).map((f) => <MenuItem key={f.id} icon={isTall(f) ? 'phone' : 'screen'} onClick={() => onCopy(f)}>{f.name}</MenuItem>)}
      </Pop>
    </div>
  );
}
