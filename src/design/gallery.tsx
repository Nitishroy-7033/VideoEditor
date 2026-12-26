// Every part of the design system on one page: `npm run dev`, then /design.html. It is not in the built app.
import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon } from '../components/Icon';
import { ACCENTS } from '../data/catalog';
import { applyLook } from '../editor/look';
import {
  Button, ColorField, CurveBox, IconButton, MenuItem, NumField, Pop, Range, Row, Search, Section, Segmented, Select, SliderRow, SpanRow, SwitchRow, Tabs,
} from '../editor/ui';
import { addPoint, curveReader, movePoint, removePoint, type Point } from '../model/grade';
import { CHOICES, DEFAULTS } from '../model/settings';
import './index.css';
import tokens from './tokens.css?raw';
import './gallery.css';

/** The names come from the file itself, so a new token shows up here by itself. */
const names = (start: RegExp) => [...new Set([...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]))].filter((n) => start.test(n));
const COLORS = [
  ['Surfaces', /^--(app|inset|panel|panel-head|raised|line|line-strong|stage)$/], ['Text', /^--(text|ink)/],
  ['Meaning', /^--(accent|on-accent|accent-soft|channel-red|channel-green|channel-blue|primary|primary-hover|value|ok|warn|bad|bad-fill)$/], ['Clips and layers', /^--(clip|kind)-/],
] as const;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="gal__card"><header className="screen__head"><h2>{title}</h2></header><div className="pad stack">{children}</div></section>;
}

function Gallery() {
  const [tone, setTone] = useState(DEFAULTS.tone);
  const [accent, setAccent] = useState(DEFAULTS.accent);
  const [on, setOn] = useState(true);
  const [value, setValue] = useState(40);
  const [seg, setSeg] = useState<'Fit' | 'Fill'>('Fit');
  const [tab, setTab] = useState('clip');
  const [find, setFind] = useState('');
  const [span, setSpan] = useState<[number, number]>([20, 80]);
  const [curve, setCurve] = useState<Point[]>([[0, 0], [0.3, 0.2], [0.7, 0.8], [1, 1]]);
  applyLook({ ...DEFAULTS, tone, accent });
  return (
    <main className="gal">
      <header className="gal__head">
        <h1>Design system</h1>
        <Segmented label="Background" options={CHOICES.tone} value={tone} onChange={setTone} />
        <Select label="Main color" value={accent} options={ACCENTS} onChange={setAccent} />
      </header>
      {COLORS.map(([title, pattern]) => (
        <Card key={title} title={title}>
          <div className="gal__colors">{names(pattern).map((n) => <div key={n}><i style={{ background: `var(${n})` }} /><span className="mono">{n}</span></div>)}</div>
        </Card>
      ))}
      <Card title="Type">
        {names(/^--type-/).map((n) => <span key={n} style={{ fontSize: `var(${n})` }}>{n} <span className="mono">00:12:04</span></span>)}
        <span className="caption">Caption above a group</span>
        <p className="hint">A hint explains one control in one sentence.</p>
      </Card>
      <Card title="Buttons">
        <Button variant="primary" icon="export">One main button</Button>
        <div className="grid2"><Button icon="plus">Soft</Button><Button className="is-on">Chosen</Button><Button variant="danger" icon="trash">Delete</Button><Button disabled>Disabled</Button></div>
        <div className="keybar">
          <IconButton icon="undo" label="Undo" /><IconButton icon="split" label="Split" variant="soft" /><IconButton icon="magnet" label="Snapping" active /><IconButton icon="trash" label="Delete" disabled /><IconButton icon="play" label="Play" variant="round" />
          <Pop label="Menu" button={<>Menu <Icon name="down" size={12} /></>}><MenuItem icon="copy" onClick={() => {}}>Duplicate</MenuItem><MenuItem icon="eye" active onClick={() => {}}>Chosen</MenuItem><hr /><MenuItem icon="trash" onClick={() => {}}>Delete</MenuItem></Pop>
        </div>
      </Card>
      <Card title="Fields">
        <Search value={find} onChange={setFind} />
        <Select label="Kind" value="a" options={[['a', 'Fade'], ['b', 'Slide']]} onChange={() => {}} />
        <div className="grid3"><NumField label="Size" caption="Size" unit="px" value={48} onChange={() => {}} /><NumField label="Turn" caption="Turn" unit="°" value={0} onChange={() => {}} /><NumField label="Speed" caption="Speed" unit="×" value={1} onChange={() => {}} /></div>
        <ColorField label="Color" value={accent.toUpperCase()} onChange={setAccent} />
        <Row label="Row"><Segmented label="Fit" options={['Fit', 'Fill'] as const} value={seg} onChange={setSeg} /></Row>
        <textarea className="textarea" rows={2} aria-label="Text" placeholder="Longer text" />
      </Card>
      <Card title="Sliders and switches">
        <SliderRow label="From zero" min={0} value={value} onChange={setValue} />
        <SliderRow label="Keyframes" min={0} value={value} onChange={setValue} keyed={{ state: value > 50 ? 'here' : 'other', toggle: () => setValue(value > 50 ? 20 : 80) }} />
        <SliderRow label="Both sides" value={value - 70} onChange={(v) => setValue(Math.max(0, v + 70))} />
        <SliderRow label="Temperature" tone="temp" value={0} onChange={() => {}} />
        <SliderRow label="Hue" tone="hue" min={0} max={360} value={120} onChange={() => {}} />
        <SpanRow label="From and to" value={span} onChange={setSpan} />
        <Range look="mini" label="Small" value={value} onChange={setValue} />
        <SwitchRow label="Face tracking" on={on} onChange={setOn} />
        <SwitchRow label="Hand tracking" on={!on} onChange={(v) => setOn(!v)} />
      </Card>
      <Card title="Curve">
        <CurveBox label="Curve" points={curve} read={curveReader(curve)} onMove={(i, x, y) => setCurve(movePoint(curve, i, x, y))} onAdd={(x, y) => setCurve(addPoint(curve, x, y) ?? curve)} onRemove={(i) => setCurve(removePoint('all', curve, i))} />
      </Card>
      <Card title="Panel parts">
        <Tabs tabs={[['panel', 'clip', 'Clip'], ['key', 'move', 'Animate'], ['volume', 'audio', 'Sound']]} value={tab} onChange={setTab} />
        <Section title="Section" onReset={() => {}}><p className="hint">Groups controls that belong together.</p></Section>
        <div className="cards cards--3"><button type="button" className="card-btn is-active"><Icon name="sparkles" />Chosen</button><button type="button" className="card-btn"><Icon name="transitions" />Card</button><button type="button" className="card-btn" disabled><Icon name="x" />Disabled</button></div>
        <p className="note">A notice that needs a look.</p>
        <p className="note note--bad">Something did not work.</p>
      </Card>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Gallery /></StrictMode>);
