// Every part of the design system: /design.html (main.tsx) and Settings > Design system. Both only in development, not in the built app.
import { useState, type ReactNode } from 'react';
import { AppLogo, Icon } from '../components/Icon';
import { FONTS, NEW_COLORS } from '../data/catalog';
import { PinGroup,
  Button, ColorChoices, ColorField, CurveBox, GradientField, IconButton, IconRow, MenuItem, NumField, PairRow, PickRow, PointCurve, Pop, Range, Row, Search, Section, Segmented, Select, ShareBar, SliderRow, SpanRow, SwitchRow, Tabs,
} from '../editor/ui';
import { CURVE } from '../model/project';
import { startGradient } from '../model/gradient';
import { addPoint, curveReader, movePoint, removePoint, type Point } from '../model/grade';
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

const sample = (): [string, string[]][] => [['Brand colors', NEW_COLORS.brand]];

/** All cards, in the look the page has now. They change nothing outside: the color fields show a color of their own. */
export function DesignParts({ accent }: { accent: string }) {
  const [color, setColor] = useState(accent);
  const [on, setOn] = useState(true);
  const [value, setValue] = useState(40);
  const [seg, setSeg] = useState<'Fit' | 'Fill'>('Fit');
  const [tab, setTab] = useState('clip');
  const [find, setFind] = useState('');
  const [font, setFont] = useState(FONTS[0]);
  const [curve, setCurve] = useState(CURVE);
  const [gradient, setGradient] = useState(() => startGradient(NEW_COLORS.edge, NEW_COLORS.shape));
  const [span, setSpan] = useState<[number, number]>([20, 80]);
  const [points, setPoints] = useState<Point[]>([[0, 0], [0.3, 0.2], [0.7, 0.8], [1, 1]]);
  return (
    <>
      {COLORS.map(([title, pattern]) => (
        <Card key={title} title={title}>
          <div className="gal__colors">{names(pattern).map((n) => <div key={n}><i style={{ background: `var(${n})` }} /><span className="mono">{n}</span></div>)}</div>
        </Card>
      ))}
      <Card title="App logo"><div className="grid2"><AppLogo size={22} /><AppLogo size={48} /><span className="hint">OneClick. public/logo.svg, in the top bar of the home page and the editor</span></div></Card>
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
          <Pop label="Menu" button="Menu"><MenuItem icon="copy" onClick={() => {}}>Duplicate</MenuItem><MenuItem icon="eye" active onClick={() => {}}>Chosen</MenuItem><hr /><MenuItem icon="trash" onClick={() => {}}>Delete</MenuItem></Pop>
          <Pop label="More" className="ibtn" arrow={false} button={<Icon name="more" size={15} />}><MenuItem icon="copy" onClick={() => {}}>Duplicate</MenuItem></Pop>
        </div>
      </Card>
      <Card title="Row of icons"><IconRow label="Place"><IconButton icon="placeLeft" label="Left" variant="soft" size={16} /><IconButton icon="placeCenter" label="Center" variant="soft" size={16} /><IconButton icon="placeRight" label="Right" variant="soft" size={16} /></IconRow></Card>
      <Card title="Gradient"><GradientField label="Gradient" value={gradient} onChange={setGradient} /></Card>
      <Card title="Shares of a whole"><ShareBar label="Space" parts={[{ name: 'Videos', value: 70, text: '700 MB', tone: 'video' }, { name: 'Sounds', value: 20, text: '200 MB', tone: 'audio' }, { name: 'Pictures', value: 10, text: '100 MB', tone: 'image' }]} /></Card>
      <Card title="Curve of a movement"><CurveBox label="Speed" value={curve} onChange={setCurve} /></Card>
      <Card title="Fields">
        <Search value={find} onChange={setFind} />
        <Select label="Kind" value="a" options={[['a', 'Fade'], ['b', 'Slide']]} onChange={() => {}} />
        <Select label="Long list" value={font} fonts options={FONTS.map((f) => [f, f] as const)} onChange={setFont} />
        <div className="grid3"><NumField label="Size" caption="Size" unit="px" value={48} onChange={() => {}} /><NumField label="Turn" caption="Turn" unit="°" value={0} onChange={() => {}} /><NumField label="Speed" caption="Speed" unit="×" value={1} onChange={() => {}} /></div>
        <ColorChoices.Provider value={sample}><ColorField label="Color" value={color.toUpperCase()} onChange={setColor} /></ColorChoices.Provider>
        <Row label="Row"><Segmented label="Fit" options={['Fit', 'Fill'] as const} value={seg} onChange={setSeg} /></Row>
        <PickRow label="Pick row"><NumField label="Times" unit="times" min={2} value={2} onChange={() => {}} /><Button>Repeat</Button></PickRow>
        <textarea className="textarea" rows={2} aria-label="Text" placeholder="Longer text" />
      </Card>
      <Card title="Sliders and switches">
        <p className="hint">Drag a number box, its label or its unit left or right. Shift: faster, Alt: finer.</p>
        <SliderRow label="From zero" min={0} value={value} onChange={setValue} />
        <SliderRow label="Keyframes" min={0} value={value} onChange={setValue} keyed={{ state: value > 50 ? 'here' : 'other', toggle: () => setValue(value > 50 ? 20 : 80) }} />
        <SliderRow label="Both sides" value={value - 70} onChange={(v) => setValue(Math.max(0, v + 70))} />
        <SliderRow label="Temperature" tone="temp" value={0} onChange={() => {}} />
        <SliderRow label="Hue" tone="hue" min={0} max={360} value={120} onChange={() => {}} />
        <SpanRow label="From and to" value={span} onChange={setSpan} />
        <div className="grid3"><NumField label="None" caption="No keyframe" unit="px" value={48} onChange={() => {}} keyed={{ state: 'none', toggle: () => {} }} /><NumField label="Other" caption="Has some" unit="px" value={48} onChange={() => {}} keyed={{ state: 'other', toggle: () => {} }} /><NumField label="Here" caption="One is here" unit="px" value={48} onChange={() => {}} keyed={{ state: 'here', toggle: () => {} }} /></div>
        <ColorField label="Color with keyframes" value={color.toUpperCase()} onChange={setColor} keyed={{ state: 'other', toggle: () => {} }} />
        <Select label="Choice with keyframes" value="a" options={[['a', 'Fade'], ['b', 'Slide']]} onChange={() => {}} keyed={{ state: 'none', toggle: () => {} }} />
        <Segmented label="Switch with keyframes" options={['Fit', 'Fill'] as const} value={seg} onChange={setSeg} keyed={{ state: 'here', toggle: () => {} }} />
        <Range look="mini" label="Small" value={value} onChange={setValue} />
        <SwitchRow label="Face tracking" on={on} onChange={setOn} />
        <SwitchRow label="Hand tracking" on={!on} onChange={(v) => setOn(!v)} />
      </Card>
      <Card title="Curve">
        <PointCurve label="Curve" points={points} read={curveReader(points)} onMove={(i, x, y) => setPoints(movePoint(points, i, x, y))} onAdd={(x, y) => setPoints(addPoint(points, x, y) ?? points)} onRemove={(i) => setPoints(removePoint('all', points, i))} />
      </Card>
      <Card title="Panel parts">
        <Tabs tabs={[['panel', 'clip', 'Clip'], ['key', 'move', 'Animate'], ['volume', 'audio', 'Sound']]} value={tab} onChange={setTab} />
        <Section title="Section" onReset={() => {}}><p className="hint">Groups controls that belong together.</p></Section>
        <PinGroup name="gallery">
          <Section key="a" title="Pinned to the top"><p className="hint">In a PinGroup every section has a pin. Pinned ones come first.</p></Section>
          <Section key="b" title="Another section"><p className="hint">Pin it and it moves up.</p></Section>
        </PinGroup>
        <GallerySwitchSection />
        <SliderRow label="Zoom" min={5} max={400} value={140} onChange={() => {}} normal={100} />
        <PairRow label="Position" onReset={() => {}}><NumField label="X" unit="%" value={50} onChange={() => {}} /><NumField label="Y" unit="%" value={50} onChange={() => {}} /></PairRow>
        <Row label="Mode" tools onReset={() => {}}><Select label="Mode" value="a" options={[['a', 'Normal'], ['b', 'Screen']]} onChange={() => {}} /></Row>
        <div className="cards cards--3"><button type="button" className="card-btn is-active"><Icon name="sparkles" />Chosen</button><button type="button" className="card-btn"><Icon name="transitions" />Card</button><button type="button" className="card-btn" disabled><Icon name="x" />Disabled</button></div>
        <p className="note">A notice that needs a look.</p>
        <p className="note note--bad">Something did not work.</p>
      </Card>
    </>
  );
}

/** A section with a switch: closed while it is off. */
function GallerySwitchSection() {
  const [on, setOn] = useState(true);
  return <Section title="Section with a switch" on={on} onToggle={setOn} onReset={() => {}}><p className="hint">Switched off, only the head is shown.</p></Section>;
}
