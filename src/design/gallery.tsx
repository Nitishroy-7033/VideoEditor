// Every part of the design system: /design.html (main.tsx) and Settings > Design system. Both only in development, not in the built app.
import { useState, type ReactNode } from 'react';
import { AppLogo, Icon } from '../components/Icon';
import { FONTS, NEW_COLORS } from '../data/catalog';
import {
  Note, PinGroup,
  Button, ColorChoices, ColorField, CurveBox, GradientField, KeyTile, SwitchTile, IconButton, IconRow, KeyGraph, LevelMeter, MenuItem, NumField, PairRow, PickRow, PointCurve, Pop, Range, Row, Search, Section, Segmented, Select, ShareBar, SliderRow, Divider, SortList, SpanRow, SwitchRow, Tabs, TimeField, ToolRail,
} from '../editor/ui';
import { handlesOf } from '../model/keys';
import { CURVE, newItem, valueAt, type Stop } from '../model/project';
import { startGradient } from '../model/gradient';
import { BAND_PRESETS, cleanBand, dbAt, eqAt, hzAt, placeOfDb, placeOfHz } from '../model/eq';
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
  const [tool, setTool] = useState('basic');
  const [find, setFind] = useState('');
  const [font, setFont] = useState(FONTS[0]);
  const [curve, setCurve] = useState(CURVE);
  const [split, setSplit] = useState(100);
  const [bands, setBands] = useState(BAND_PRESETS[2].bands);
  const [band, setBand] = useState(0);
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
        <div className="grid2"><Button icon="plus">Soft</Button><Button active>Chosen</Button><Button variant="danger" icon="trash">Delete</Button><Button disabled>Disabled</Button></div>
        <div className="keybar">
          <IconButton icon="undo" label="Undo" /><IconButton icon="split" label="Split" variant="soft" /><IconButton icon="magnet" label="Snapping" active /><IconButton icon="trash" label="Delete" disabled /><IconButton icon="play" label="Play" variant="round" />
          <Pop label="Menu" button="Menu"><MenuItem icon="copy" onClick={() => {}}>Duplicate</MenuItem><MenuItem icon="eye" active onClick={() => {}}>Chosen</MenuItem><hr /><MenuItem icon="trash" onClick={() => {}}>Delete</MenuItem></Pop>
          <Pop label="More" className="ibtn" arrow={false} button={<Icon name="more" size={15} />}><MenuItem icon="copy" onClick={() => {}}>Duplicate</MenuItem></Pop>
        </div>
      </Card>
      <Card title="Tools of a screen">
        <div style={{ height: 72 }}><ToolRail label="Tools" tools={[['adjust', 'basic', 'Basic'], ['wheels', 'wheels', 'Wheels'], ['curve', 'curves', 'Curves']]} open={[tool]} onChoose={setTool} /></div>
        <div style={{ width: 72, height: 190 }}><ToolRail label="Tools in a column" tools={[['adjust', 'basic', 'Basic'], ['wheels', 'wheels', 'Wheels'], ['curve', 'curves', 'Curves']]} open={[tool]} onChoose={setTool} /></div>
      </Card>
      <Card title="Row of icons"><IconRow label="Place"><IconButton icon="placeLeft" label="Left" variant="soft" size={16} /><IconButton icon="placeCenter" label="Center" variant="soft" size={16} /><IconButton icon="placeRight" label="Right" variant="soft" size={16} /></IconRow></Card>
      <Card title="Gradient"><GradientField label="Gradient" value={gradient} onChange={setGradient} /></Card>
      <Card title="Shares of a whole"><ShareBar label="Space" parts={[{ name: 'Videos', value: 70, text: '700 MB', tone: 'video' }, { name: 'Sounds', value: 20, text: '200 MB', tone: 'audio' }, { name: 'Pictures', value: 10, text: '100 MB', tone: 'image' }]} /></Card>
      <Card title="Keys of a control desk">
        <div className="gal__keys">
          <KeyTile icon="layout" label="Break" note="Scene" onPress={() => {}} />
          <KeyTile icon="layout" label="Screen" note="Shown now" on onPress={() => {}} />
          <KeyTile icon="mute" label="Mic" note="Muted" on tone="bad" onPress={() => {}} />
          <KeyTile icon="live" label="Go live" note="Hold" hold onPress={() => {}} />
          <KeyTile icon="pause" label="Pause" note="No recording" disabled onPress={() => {}} />
        </div>
        <SwitchTile label="Screen" on onPress={() => {}} />
      </Card>
      <Card title="Line between panels"><div className="gal__divider"><Divider label="Width of the left panel" axis="x" value={split} min={40} max={200} at={`${split}px`} onChange={setSplit} /><span className="hint">{split} px</span></div></Card>
      <Card title="Curve of a movement"><CurveBox label="Speed" value={curve} onChange={setCurve} /></Card>
      <Card title="Fields">
        <Search value={find} onChange={setFind} />
        <Select label="Kind" value="a" options={[['a', 'Fade'], ['b', 'Slide']]} onChange={() => {}} />
        <Select label="Long list" value={font} fonts options={FONTS.map((f) => [f, f] as const)} onChange={setFont} />
        <div className="grid3"><NumField label="Size" caption="Size" unit="px" value={48} onChange={() => {}} /><NumField label="Turn" caption="Turn" unit="°" value={0} onChange={() => {}} /><NumField label="Speed" caption="Speed" unit="×" value={1} onChange={() => {}} /></div>
        <ColorChoices.Provider value={sample}><ColorField label="Color" value={color.toUpperCase()} onChange={setColor} /></ColorChoices.Provider>
        <Row label="Row"><Segmented label="Fit" options={['Fit', 'Fill'] as const} value={seg} onChange={setSeg} /></Row>
        <Row label="Time"><TimeField label="Start" value={value / 10} onChange={(v) => setValue(v * 10)} /></Row>
        <PickRow label="Pick row"><NumField label="Times" unit="times" min={2} value={2} onChange={() => {}} /><Button>Repeat</Button></PickRow>
        <textarea className="textarea" rows={2} aria-label="Text" placeholder="Longer text" />
      </Card>
      <Card title="Sliders and switches">
        <p className="hint">Drag a number box, its label or its unit left or right. Shift: faster, Alt: finer.</p>
        <SliderRow label="From zero" min={0} value={value} onChange={setValue} />
        <SliderRow label="Keyframes" min={0} value={value} onChange={setValue} keyed={{ state: value > 50 ? 'here' : 'other', toggle: () => setValue(value > 50 ? 20 : 80) }} />
        <SliderRow label="Both sides" value={value - 70} onChange={(v) => setValue(Math.max(0, v + 70))} />
        <SliderRow label="Temperature" tone="temp" value={0} onChange={() => {}} scale={{ read: (v) => 6500 + v * 40, write: (k) => (k - 6500) / 40, min: 2500, max: 10500, step: 50, unit: 'kelvin' }} />
        <SliderRow label="Hue" tone="hue" min={0} max={360} value={120} onChange={() => {}} />
        <SpanRow label="From and to" value={span} onChange={setSpan} />
        <div className="grid3"><NumField label="None" caption="No keyframe" unit="px" value={48} onChange={() => {}} keyed={{ state: 'none', toggle: () => {} }} /><NumField label="Other" caption="Has some" unit="px" value={48} onChange={() => {}} keyed={{ state: 'other', toggle: () => {} }} /><NumField label="Here" caption="One is here" unit="px" value={48} onChange={() => {}} keyed={{ state: 'here', toggle: () => {} }} /></div>
        <ColorField label="Color with keyframes" value={color.toUpperCase()} onChange={setColor} keyed={{ state: 'other', toggle: () => {} }} />
        <Select label="Choice with keyframes" value="a" options={[['a', 'Fade'], ['b', 'Slide']]} onChange={() => {}} keyed={{ state: 'none', toggle: () => {} }} />
        <Segmented label="Switch with keyframes" options={['Fit', 'Fill'] as const} value={seg} onChange={setSeg} keyed={{ state: 'here', toggle: () => {} }} />
        <Range look="mini" label="Small" value={value} onChange={setValue} />
        <Range fader label="Fader of a sound mixer" step="any" value={value} onChange={setValue} />
        <LevelMeter scale read={() => value / 100} />
        <SwitchRow label="Face tracking" on={on} onChange={setOn} />
        <SwitchRow label="Hand tracking" on={!on} onChange={(v) => setOn(!v)} />
      </Card>
      <Card title="Curve">
        <PointCurve label="Curve" points={points} read={curveReader(points)} onMove={(i, x, y) => setPoints(movePoint(points, i, x, y))} onAdd={(x, y) => setPoints(addPoint(points, x, y) ?? points)} onRemove={(i) => setPoints(removePoint('all', points, i))} />
        <PointCurve label="Equalizer curve" tone="sound" points={bands.map((b) => [placeOfHz(b.hz), placeOfDb(b.db)] as const)} read={(x) => placeOfDb(eqAt({ low: 0, mid: 0, high: 0, bands }, hzAt(x)))} chosen={band} onChoose={setBand} scale={['20', '200', '2k', '20k Hz']}
          onMove={(i, x, y) => setBands(bands.map((b, n) => (n === i ? cleanBand({ ...b, hz: hzAt(x), db: dbAt(y) }) : b)))} onAdd={(x, y) => setBands([...bands, cleanBand({ kind: 'bell', hz: hzAt(x), db: dbAt(y), q: 1 })])} onRemove={(i) => setBands(bands.filter((_, n) => n !== i))} />
      </Card>
      <Card title="Keyframe graph and list"><GalleryGraph /><GalleryList /></Card>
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
        <div className="cards cards--2"><button type="button" className="card-btn is-active"><Icon name="wand" />Card with a hint<small>What it does</small></button><button type="button" className="card-btn"><Icon name="sound" />Another one<small>What it does</small></button></div>
        <Note>A notice that needs a look.</Note>
        <Note bad>Something did not work.</Note>
      </Card>
    </>
  );
}

/** A section with a switch: closed while it is off. */
function GalleryGraph() {
  const [stops, setStops] = useState<Stop[]>([{ at: 0, value: 20, ease: 'smooth' }, { at: 1.5, value: 80, ease: 'smooth' }, { at: 3, value: 40, ease: 'linear' }]);
  const [chosen, setChosen] = useState(0);
  const [head, setHead] = useState(1);
  const item = newItem({ type: 'image', name: '', track: '', auto: { turn: stops } });
  return (
    <KeyGraph label="Turn" long={3} points={stops.map((s) => ({ at: s.at, value: s.value as number }))} head={head} chosen={chosen} read={(at) => valueAt(item, 'turn', at)} curveOf={(i) => handlesOf(stops[i])} format={(v) => `${Math.round(v)}°`}
      onChoose={setChosen} onSeek={setHead} onMove={(i, _, value) => setStops(stops.map((s, n) => (n === i ? { ...s, value } : s)))} onCurve={(i, curve) => setStops(stops.map((s, n) => (n === i ? { ...s, ease: 'curve', curve } : s)))} />
  );
}

function GalleryList() {
  const [rows, setRows] = useState([{ id: 'a', name: 'Glow', note: '60%' }, { id: 'b', name: 'Lens', note: '20%' }]);
  const [chosen, setChosen] = useState('a');
  const [off, setOff] = useState<string[]>([]);
  return (
    <SortList label="Sorted list" chosen={chosen} onChoose={setChosen} onOff={(id, now) => setOff(now ? [...off, id] : off.filter((o) => o !== id))}
      onMove={(id, to) => { const rest = rows.filter((r) => r.id !== id); rest.splice(to, 0, rows.find((r) => r.id === id)!); setRows(rest); }}
      rows={rows.map((r) => ({ ...r, off: off.includes(r.id), menu: <MenuItem icon="trash" onClick={() => {}}>Delete</MenuItem> }))} />
  );
}

function GallerySwitchSection() {
  const [on, setOn] = useState(true);
  return <Section title="Section with a switch" on={on} onToggle={setOn} onReset={() => {}}><p className="hint">Switched off, only the head is shown.</p></Section>;
}
