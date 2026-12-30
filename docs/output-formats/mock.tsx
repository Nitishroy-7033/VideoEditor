// A clickable mock of the plugin "Output formats", made with the real controls. It sends nothing and keeps nothing.
// Open it with `npm run dev`, then /docs/output-formats/mock.html. See plan.md beside it.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/design/index.css';
import './mock.css';
import { Icon } from '../../src/components/Icon';
import { applyLook } from '../../src/editor/look';
import { Button, IconButton, Note, NumField, PairRow, Row, Section, Segmented, Select, Switch } from '../../src/editor/ui';
import { DEFAULTS } from '../../src/model/settings';

applyLook(DEFAULTS);

interface Format { id: string; name: string; w: number; h: number }
interface Platform { id: string; name: string; icon: string; on: boolean; format: string; tallest: number }
const LONG = [[720, 1280, '720p'], [1080, 1920, '1080p'], [1440, 2560, '2K'], [2160, 3840, '4K']] as const;
const size = (f: Pick<Format, 'w' | 'h'>) => `${f.w} × ${f.h}`;
const largest = (list: Format[]) => list.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));

/** The same sources, with places of their own in each format. */
function Picture({ format }: { format: Format }) {
  const tall = format.h > format.w;
  return (
    <div className={`mock__pic ${tall ? 'is-tall' : ''}`} style={{ aspectRatio: `${format.w / format.h}`, width: `min(100cqw, ${(format.w / format.h) * 100}cqh)` }}>
      <div className="mock__screen"><Icon name="screen" size={28} />Screen</div>
      <div className="mock__cam"><Icon name="webcam" size={24} />Camera</div>
      <div className="mock__text">Your text</div>
    </div>
  );
}

function FormatDialog({ old, onSave, onClose }: { old?: Format; onSave(f: Format): void; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current!.showModal(); }, []);
  const [f, setF] = useState<Format>(old ?? { id: `f${Date.now()}`, name: 'Vertical 2', w: 1080, h: 1920 });
  const tall = f.h > f.w;
  const [own, setOwn] = useState(!LONG.some(([s, l]) => Math.min(f.w, f.h) === s && Math.max(f.w, f.h) === l));
  const pick = (s: number, l: number, up = tall) => setF({ ...f, w: up ? s : l, h: up ? l : s });
  return (
    <dialog ref={box} className="dialog" aria-label="Format" onCancel={onClose}>
      <div className="dialog__box">
        <header className="dialog__head"><h2>{old ? `Change ${old.name}` : 'Add a format'}</h2><IconButton icon="x" label="Close" size={16} onClick={onClose} /></header>
        <Row label="Name"><input className="textline" aria-label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Row>
        <Row label="Shape"><Segmented label="Shape" options={['Horizontal', 'Vertical']} value={tall ? 'Vertical' : 'Horizontal'} onChange={(v) => { if ((v === 'Vertical') !== tall) setF({ ...f, w: f.h, h: f.w }); }} /></Row>
        <Row label="Resolution"><Select label="Resolution" value={own ? 'own' : String(Math.min(f.w, f.h))}
          options={[...LONG.map(([s, l, n]) => [String(s), `${tall ? size({ w: s, h: l }) : size({ w: l, h: s })} (${n})`] as const), ['own', 'Own size']]}
          onChange={(v) => { const x = LONG.find(([s]) => String(s) === v); setOwn(!x); if (x) pick(x[0], x[1]); }} /></Row>
        {own && <PairRow label="Size" names={['Width', 'Height']}><NumField label="Width" min={240} max={3840} step={2} value={f.w} onChange={(w) => setF({ ...f, w })} /><NumField label="Height" min={240} max={3840} step={2} value={f.h} onChange={(h) => setF({ ...f, h })} /></PairRow>}
        <p className="hint">Each format has its own layout. A new one begins with the layout of the first format.</p>
        <div className="dialog__foot"><span className="grow" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => { onSave(f); onClose(); }}>Save</Button></div>
      </div>
    </dialog>
  );
}

function Mock() {
  const [formats, setFormats] = useState<Format[]>([{ id: 'h', name: 'Horizontal', w: 1920, h: 1080 }, { id: 'v', name: 'Vertical', w: 1080, h: 1920 }, { id: 't', name: 'Twitch 720p', w: 1280, h: 720 }]);
  const [platforms, setPlatforms] = useState<Platform[]>([
    { id: 'y', name: 'YouTube', icon: 'live', on: true, format: 'h', tallest: 2160 }, { id: 'f', name: 'Facebook', icon: 'share', on: true, format: 'h', tallest: 1080 },
    { id: 'i', name: 'Instagram', icon: 'camera', on: true, format: 'v', tallest: 1080 }, { id: 't', name: 'Twitch', icon: 'live', on: false, format: 't', tallest: 1080 },
  ]);
  const [shown, setShown] = useState('h');
  const [form, setForm] = useState<{ old?: Format } | null>(null);
  const now = formats.find((f) => f.id === shown) ?? formats[0];
  const used = formats.filter((f) => platforms.some((p) => p.on && p.format === f.id));
  const copy = largest(used.length ? used : formats);
  const set = (id: string, more: Partial<Platform>) => setPlatforms(platforms.map((p) => (p.id === id ? { ...p, ...more } : p)));
  return (
    <main className="mock">
      <section className="recview__side mock__stage" aria-label="Preview">
        <header className="screen__head"><h2>Preview</h2><span className="grow" />
          <div className="mock__tabs"><Segmented label="Format" options={formats.map((f) => f.id)} value={now.id} render={(id) => formats.find((f) => f.id === id)!.name} onChange={setShown} /></div></header>
        <div className="mock__room"><Picture format={now} /></div>
        <footer className="livepanel__sent"><p className="hint">{size(now)}. Move a source here and it moves in {now.name} only.</p><Button icon="copy">Copy layout from…</Button></footer>
      </section>
      <div className="mock__col">
        <section className="recview__side livepanel" aria-label="Where to">
          <header className="screen__head"><h2>Where to</h2><span className="grow" /><IconButton icon="plus" label="Add a platform" /></header>
          <div className="livepanel__body"><div className="livepanel__list">
            {platforms.map((p) => {
              const f = formats.find((x) => x.id === p.format)!;
              return (
                <div key={p.id} className="mock__plat">
                  <div className={`srcrow ${p.on ? '' : 'is-off'}`}><button type="button" className="srcrow__name"><Icon name={p.icon} size={14} /><span>{p.name}</span></button><Switch label={p.name} on={p.on} onChange={(on) => set(p.id, { on })} /></div>
                  {p.on && <div className="mock__pick"><Select label={`Format for ${p.name}`} value={p.format} options={formats.map((x) => [x.id, `${x.name}, ${size(x)}`] as const)} onChange={(format) => set(p.id, { format })} /></div>}
                  {p.on && Math.min(f.w, f.h) > p.tallest && <Note className="livepanel__tip">{p.name} takes at most {p.tallest}p. Choose a smaller format.</Note>}
                </div>
              );
            })}
          </div></div>
          <footer className="livepanel__sent"><p className="hint">{used.length === 1 ? '1 format is' : `${used.length} formats are`} sent</p><Button icon="sliders">Stream settings</Button></footer>
        </section>
      </div>
      <section className="recview__side livepanel" aria-label="Stream settings">
        <header className="screen__head"><h2>Stream settings</h2></header>
        <div className="livepanel__body">
          <Section title="Formats">
            <div>{formats.map((f) => (
              <div key={f.id} className="srcrow"><button type="button" className="srcrow__name" onClick={() => setForm({ old: f })}><Icon name={f.h > f.w ? 'phone' : 'screen'} size={14} /><span>{f.name}</span></button>
                <span className="caption">{size(f)}</span><IconButton icon="pencil" label={`Change ${f.name}`} size={13} onClick={() => setForm({ old: f })} /></div>
            ))}</div>
            <div className="recview__acts"><Button icon="plus" onClick={() => setForm({})}>Add a format</Button></div>
          </Section>
          <Section title="Recording">
            <p className="hint">One recording is made, in the largest format that is sent: <b>{copy.name}, {size(copy)}</b>.</p>
          </Section>
          <Section title="Load">
            <p className="hint">Each format is drawn and encoded by itself. Platforms with the same format share one.</p>
            {used.length > 2 && <Note className="livepanel__tip">3 formats are a lot of work for this computer. Check your internet and computer first.</Note>}
          </Section>
        </div>
      </section>
      {form && <FormatDialog old={form.old} onClose={() => setForm(null)} onSave={(f) => setFormats(formats.some((x) => x.id === f.id) ? formats.map((x) => (x.id === f.id ? f : x)) : [...formats, f])} />}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Mock />);
