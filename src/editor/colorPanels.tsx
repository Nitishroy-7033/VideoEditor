// Everything of the Color screen: the adjust panel, the wheels, the curves, and the ways to look at the picture.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { FILTERS, lookCss } from '../data/catalog';
import { hasLut, recolor, wheelColor } from '../engine/chroma';
import {
  addPoint, cleanGrade, curveReader, FALSE_COLORS, gradeChange, HUE_CURVES, hueReader, isHueCurve, isIdle, movePoint, NO_GRADE, removePoint, SKIN, startCurve, takesGrade, ungraded, VALUE_CURVES, withCurve,
  type CurveKey, type Grade, type Only, type Point,
} from '../model/grade';
import { LUT_GROUPS, READY_LOOKS } from '../model/lut';
import { noAuto, NO_WHEEL, NO_WHEELS, posed, type Adjust, type Item, type Wheel, type Wheels } from '../model/project';
import { PinGroup, Button, IconButton, Keyable, KeyButton, MenuItem, PointCurve, Pop, Range, Section, Segmented, SliderRow, SpanRow, type Keyed } from './ui';
import { keyedOf, tc, useTimeIf, type Editor } from './useEditor';

/* ---------- Adjust ---------- */

export function AdjustPanel({ ed, item }: { ed: Editor; item: Item }) {
  const a = item.adjust;
  const slider = (key: keyof Adjust, label: string, rest: { min?: number; max?: number; tone?: 'temp' | 'tint' | 'hue' } = {}) => (
    <SliderRow label={label} value={Math.round(a[key] ?? 0)} onChange={(v) => ed.edit({ adjust: { ...a, [key]: v } }, `adjust-${key}`)} keyed={keyedOf(ed, item, `adjust.${key}`)} {...rest} />
  );
  const reset = (...keys: (keyof Adjust)[]) => () => ed.edit({ ...noAuto(item, ...keys.map((k) => `adjust.${k}`)), adjust: { ...a, ...Object.fromEntries(keys.map((k) => [k, 0])) } });
  const thumb = ed.media.find((m) => m.id === item.media)?.frames[0];
  const text = item.type === 'text';
  return (
    <div className="panel-body">
      <header className="panel-head">
        <h2>Adjust Colors</h2>
        <button type="button" className="link" onClick={() => ed.edit({ ...gradeChange(item, NO_GRADE), ...noAuto(ungraded(item), 'opacity'), opacity: 1 })}>Reset all</button>
      </header>
      <PinGroup name="adjust">
      {!text && (
        <div className="grid2">
          <Button icon="wand" title="Sets exposure and the highlights wheel for the whole clip, so that grey is grey in the picture at the playhead" disabled={ed.color.busy} onClick={() => void ed.color.auto()}>Auto color</Button>
          <MatchMenu ed={ed} item={item} />
        </div>
      )}
      {!text && (
        <Section title="White Balance" onReset={reset('temperature', 'tint')}>
          <div className="srow">
            <span className="srow__label">Color</span>
            <span className="hint">{ed.picking === 'neutral' ? 'Click something grey or white in the picture' : ''}</span>
            <IconButton icon="dropper" label="Pick a neutral color in the picture" size={15} active={ed.picking === 'neutral'} onClick={() => ed.setPicking(ed.picking === 'neutral' ? false : 'neutral')} />
          </div>
          {slider('temperature', 'Temperature', { tone: 'temp' })}
          {slider('tint', 'Tint', { tone: 'tint' })}
        </Section>
      )}
      <Section title="Tone" onReset={reset('exposure', 'brightness', 'contrast', 'highlights', 'shadows', 'whites', 'blacks')}>
        {slider('exposure', 'Exposure')}
        {slider('brightness', 'Brightness')}
        {slider('contrast', 'Contrast')}
        {!text && (
          <>
            {slider('highlights', 'Highlights')}
            {slider('shadows', 'Shadows')}
            {slider('whites', 'Whites')}
            {slider('blacks', 'Blacks')}
          </>
        )}
      </Section>
      <Section title="Color" onReset={reset('saturation', 'vibrance', 'hue')}>
        {slider('saturation', 'Saturation')}
        {!text && slider('vibrance', 'Vibrance')}
        {slider('hue', 'Hue', { min: 0, max: 360, tone: 'hue' })}
      </Section>
      {!text && <OnlySection ed={ed} item={item} />}
      <Section title="Detail" closed onReset={() => ed.edit({ ...noAuto(item, 'adjust.sharpness', 'adjust.blur', 'opacity'), opacity: 1, adjust: { ...a, sharpness: 0, blur: 0 } })}>
        {slider('sharpness', 'Sharpness', { min: 0 })}
        {slider('blur', 'Blur', { min: 0 })}
        <SliderRow label="Opacity" min={0} max={100} value={Math.round(item.opacity * 100)} onChange={(v) => ed.edit({ opacity: v / 100 }, 'opacity')} keyed={keyedOf(ed, item, 'opacity')} />
      </Section>
      {!text && <LutSection ed={ed} item={item} thumb={thumb} />}
      {!text && <PresetSection ed={ed} />}
      <Section title="Filters" onReset={() => ed.edit({ ...noAuto(item, 'filterAmount'), filter: 'none', filterAmount: 1 })}>
        {item.filter !== 'none' && (
          <SliderRow label="Strength" min={0} max={100} value={Math.round(item.filterAmount * 100)} onChange={(v) => ed.edit({ filterAmount: v / 100 }, 'filterAmount')} keyed={keyedOf(ed, item, 'filterAmount')} />
        )}
        <div className="filters">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={item.filter === f.id} className={`filter ${item.filter === f.id ? 'is-active' : ''}`} onClick={() => ed.edit(f.id === 'none' ? { ...noAuto(item, 'filterAmount'), filter: 'none', filterAmount: item.filterAmount } : { filter: f.id })}>
              <span className="filter__img" style={{ filter: lookCss(f.id) || undefined, backgroundImage: thumb ? `url(${thumb})` : undefined }} />
              <span>{f.name}</span>
            </button>
          ))}
        </div>
        {!text && item.filter !== 'none' && (
          <Button onClick={() => { ed.change((p) => ({ ...p, items: p.items.map((i) => (takesGrade(i) && i.id !== item.id ? { ...i, ...noAuto(i, 'filterAmount'), filter: item.filter, filterAmount: item.filterAmount } : i)) })); ed.say('Filter used on all clips', true); }}>
            Use on all clips
          </Button>
        )}
      </Section>
      </PinGroup>
    </div>
  );
}

function MatchMenu({ ed, item }: { ed: Editor; item: Item }) {
  const others = ed.project.items.filter((i) => takesGrade(i) && i.id !== item.id).sort((a, b) => a.at - b.at);
  const { stills, matchTo } = ed.color;
  return (
    <Pop label="Match the colors to another picture" className="btn btn--soft" button={<><Icon name="link" size={16} /> Match to…</>}>
      {others.length > 0 && <span className="pop__title">Clips</span>}
      {others.map((i) => <MenuItem key={i.id} icon={i.type === 'image' ? 'image' : 'film'} disabled={ed.color.busy} onClick={() => void matchTo({ clip: i.id })}>{i.name} at {tc(i.at, false)}</MenuItem>)}
      {stills.length > 0 && <span className="pop__title">Stills</span>}
      {stills.map((s) => <MenuItem key={s.id} icon="stills" disabled={ed.color.busy} onClick={() => void matchTo({ still: s.id })}>{s.name}</MenuItem>)}
      {!others.length && !stills.length && <span className="pop__title">Add another clip or save a still first</span>}
    </Pop>
  );
}

/* ---------- One color only ---------- */

function OnlySection({ ed, item }: { ed: Editor; item: Item }) {
  const { only, ...others } = item.grade ?? {};
  const clear = () => { ed.color.setChosen(false); ed.setPicking(false); ed.edit({ ...noAuto(item, 'grade.only'), grade: cleanGrade(others) }); };
  return <Section title="One color only" closed onReset={only && clear}><OnlyBody ed={ed} item={item} /></Section>;
}

function OnlyBody({ ed, item }: { ed: Editor; item: Item }) {
  const { only, ...others } = item.grade ?? {};
  const { chosen, setChosen } = ed.color;
  const picking = ed.picking === 'only';
  const set = (patch: Partial<Only>, group: string) => ed.edit({ grade: { ...others, only: { ...only!, ...patch } } }, `only-${group}`);
  // It is only meant for a short look, so it ends when the group is closed.
  useEffect(() => () => setChosen(false), [item.id]);
  const pick = () => { setChosen(false); ed.setPicking(picking ? false : 'only'); };
  return (
    <>
      <div className="grid3">
        <Button icon="dropper" className={picking ? 'is-on' : ''} title="Click a color in the picture" onClick={pick}>Pick</Button>
        <Button title="Chooses the colors of skin" onClick={() => { ed.setPicking(false); ed.edit({ ...noAuto(item, ...['hue', 'width', 'sat', 'light', 'soft'].map((k) => `grade.only.${k}`)), grade: { ...others, only: { ...SKIN, toHue: only?.toHue ?? 0, toSat: only?.toSat ?? 0, toLight: only?.toLight ?? 0 } } }); }}>Skin</Button>
        <Button icon="eye" disabled={!only} className={chosen ? 'is-on' : ''} title="Show the selection: everything else is grey" onClick={() => setChosen(!chosen)}>Show</Button>
      </div>
      {picking && <p className="hint">Click a color in the picture.</p>}
      {!only && !picking && <p className="hint">Changes only one color, for example the sky or the skin.</p>}
      {only && (
        <>
          <SliderRow label="Color" tone="hue" min={0} max={360} value={Math.round(only.hue)} onChange={(hue) => set({ hue }, 'hue')} keyed={keyedOf(ed, item, 'grade.only.hue')} />
          <SliderRow label="Width" min={1} max={180} value={Math.round(only.width)} onChange={(width) => set({ width }, 'width')} keyed={keyedOf(ed, item, 'grade.only.width')} />
          <SpanRow label="Saturated" value={only.sat} onChange={(sat) => set({ sat }, 'sat')} keyed={keyedOf(ed, item, 'grade.only.sat')} />
          <SpanRow label="Bright" value={only.light} onChange={(light) => set({ light }, 'light')} keyed={keyedOf(ed, item, 'grade.only.light')} />
          <SliderRow label="Soft edge" min={0} max={100} value={Math.round(only.soft)} onChange={(soft) => set({ soft }, 'soft')} keyed={keyedOf(ed, item, 'grade.only.soft')} />
          <h4 className="caption">Change it</h4>
          <SliderRow label="Shift hue" min={-180} max={180} value={Math.round(only.toHue)} onChange={(toHue) => set({ toHue }, 'toHue')} keyed={keyedOf(ed, item, 'grade.only.toHue')} />
          <SliderRow label="Strength" value={Math.round(only.toSat)} onChange={(toSat) => set({ toSat }, 'toSat')} keyed={keyedOf(ed, item, 'grade.only.toSat')} />
          <SliderRow label="Lightness" value={Math.round(only.toLight)} onChange={(toLight) => set({ toLight }, 'toLight')} keyed={keyedOf(ed, item, 'grade.only.toLight')} />
        </>
      )}
    </>
  );
}

/* ---------- LUTs and presets ---------- */

/** The picture of the clip with each look, small. */
export function useLutPictures(thumb: string | undefined, ids: string[]) {
  const [made, setMade] = useState<Record<string, string>>({});
  const list = ids.join();
  useEffect(() => {
    if (!thumb) return setMade({});
    let gone = false;
    const img = new Image();
    img.src = thumb;
    img.decode().then(() => {
      if (gone) return;
      setMade(Object.fromEntries(list.split(',').map((id) => [id, recolor(img, img.naturalWidth, img.naturalHeight, undefined, undefined, { grade: { lut: { id, amount: 1 } } })?.toDataURL() ?? thumb])));
    }, () => {});
    return () => { gone = true; };
  }, [thumb, list]);
  return made;
}

function LutSection(props: { ed: Editor; item: Item; thumb?: string }) {
  const { ed, item } = props;
  const { lut: _, ...others } = item.grade ?? {};
  return (
    <Section title="LUTs" closed onReset={item.grade?.lut && (() => ed.edit({ ...noAuto(item, 'grade.lut'), grade: cleanGrade(others) }))}>
      <LutList {...props} others={others} />
    </Section>
  );
}

function LutList({ ed, item, thumb, others }: { ed: Editor; item: Item; thumb?: string; others: Grade }) {
  const { luts, importLut, removeLut } = ed.color;
  const lut = item.grade?.lut;
  const file = useRef<HTMLInputElement>(null);
  const all = [...READY_LOOKS, ...luts];
  const pictures = useLutPictures(thumb, all.map((l) => l.id));
  const own = luts.find((l) => l.id === lut?.id);
  const choose = (id: string) => ed.edit({ grade: { ...others, lut: { id, amount: lut?.amount ?? 1 } } });
  return (
    <>
      {lut && !hasLut(lut.id) && <p className="hint">The LUT of this clip is not on this device. Import it again and choose it.</p>}
      {lut && <SliderRow label="Amount" min={0} max={100} value={Math.round(lut.amount * 100)} onChange={(v) => ed.edit({ grade: { ...others, lut: { ...lut, amount: v / 100 } } }, 'lut-amount')} keyed={keyedOf(ed, item, 'grade.lut.amount')} />}
      {[...(luts.length ? [['Your LUTs', luts] as const] : []), ...LUT_GROUPS.map((g) => [g, READY_LOOKS.filter((l) => l.group === g)] as const)].map(([group, list]) => (
        <div key={group} className="stack">
          <span className="caption">{group}</span>
          <div className="filters">
            {list.map((l) => (
              <button key={l.id} type="button" aria-pressed={lut?.id === l.id} title={l.name} className={`filter ${lut?.id === l.id ? 'is-active' : ''}`} onClick={() => choose(l.id)}>
                <span className="filter__img" style={{ backgroundImage: pictures[l.id] ? `url(${pictures[l.id]})` : undefined }} />
                <span className="ellipsis">{l.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="grid2">
        <Button icon="plus" title="Files with .cube at the end" onClick={() => file.current?.click()}>Import LUT</Button>
        {own && <Button icon="trash" title="Clips that use it keep it" onClick={() => removeLut(own.id)}>Remove</Button>}
      </div>
      <input ref={file} type="file" accept=".cube" hidden aria-label="LUT file" onChange={async (e) => {
        const [picked] = e.target.files ?? [];
        e.target.value = '';
        const made = picked && await importLut(picked);
        if (made) choose(made.id);
      }} />
    </>
  );
}

function PresetSection({ ed }: { ed: Editor }) {
  const [name, setName] = useState('');
  const { presets, savePreset, applyGrade, removeSaved } = ed.color;
  const save = () => { if (name.trim()) { void savePreset(name.trim()); setName(''); } };
  return (
    <Section title="Presets" closed>
      <form className="ownlayout" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input className="textline" aria-label="Preset name" placeholder="Name for these colors" value={name} onChange={(e) => setName(e.target.value)} />
        <Button disabled={!name.trim()} onClick={save}>Save</Button>
      </form>
      {presets.map((s) => (
        <div key={s.id} className="prow">
          <button type="button" className="prow__open" title="Use these colors" onClick={() => applyGrade(s)}>
            <span className="prow__img" style={{ backgroundImage: s.picture ? `url(${s.picture})` : undefined }} />
            <span className="prow__text"><b>{s.name}</b></span>
          </button>
          <IconButton icon="trash" label={`Delete ${s.name}`} size={13} onClick={() => void removeSaved(s.id)} />
        </div>
      ))}
      <p className="hint">Keeps all colors of the clip on this device, for every project.</p>
    </Section>
  );
}

/* ---------- Color wheels ---------- */

const PARTS = [['low', 'Shadows'], ['mid', 'Midtones'], ['high', 'Highlights'], ['all', 'Everything']] as const;

/** The clip that the panel works on, as it is at the playhead. Without one: what to do. */
function useGradedClip(ed: Editor): { clip: Item } | { none: string } {
  const { item } = ed;
  const time = useTimeIf(ed.engine, !!item?.auto);
  if (!item || !takesGrade(item)) return { none: 'Select a video or picture on the timeline to change its colors.' };
  if (ed.project.tracks.find((t) => t.id === item.track)?.locked) return { none: 'This layer is locked. Unlock it on the timeline.' };
  return { clip: posed(item, time) };
}
const Nothing = ({ title, text }: { title: string; text: string }) => <div className="screen"><header className="screen__head"><h2>{title}</h2></header><p className="screen__none">{text}</p></div>;

export function ColorWheels({ ed }: { ed: Editor }) {
  const now = useGradedClip(ed);
  if ('none' in now) return <Nothing title="Color wheels" text={now.none} />;
  const { clip } = now;
  const wheels = clip.wheels ?? NO_WHEELS;
  const mode = wheels.log ? 'log' : 'normal';
  type Part = (typeof PARTS)[number][0];
  const set = (part: Part, patch: Partial<Wheel>) => ed.edit({ wheels: { ...wheels, [part]: { ...(wheels[part] ?? NO_WHEEL), ...patch } } }, `wheel-${part}`);
  const reset = (part: Part) => ed.edit({ ...noAuto(clip, `wheels.${part}`), wheels: { ...wheels, [part]: NO_WHEEL } });
  const setMode = (m: 'normal' | 'log'): void => { const { log: _, ...rest } = wheels; ed.edit({ wheels: (m === 'log' ? { ...rest, log: true } : rest) as Wheels }); };
  return (
    <div className="screen">
      <header className="screen__head">
        <h2 title={clip.name}>{clip.name}</h2>
        <span title="Normal: the parts reach far into each other. Log: each wheel changes only its own range."><Segmented label="Wheels" options={['normal', 'log'] as const} value={mode} onChange={setMode} render={(m) => (m === 'log' ? 'Log' : 'Normal')} /></span>
        <Button icon="copy" title="Give all videos and pictures these colors" onClick={() => ed.color.useOnAll(clip)}>Use on all</Button>
        <button type="button" className="link" onClick={() => ed.edit({ ...noAuto(clip, 'wheels'), wheels: undefined })}>Reset</button>
      </header>
      <div className="wheels">
        {PARTS.map(([part, name]) => <WheelDisc key={part} name={name} value={wheels[part] ?? NO_WHEEL} keyed={keyedOf(ed, clip, `wheels.${part}`)} onChange={(patch) => set(part, patch)} onReset={() => reset(part)} />)}
      </div>
    </div>
  );
}

function WheelDisc({ name, value, keyed, onChange, onReset }: { name: string; value: Wheel; keyed: Keyed; onChange(patch: Partial<Wheel>): void; onReset(): void }) {
  const disc = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: Wheel } | null>(null);
  const put = (x: number, y: number) => {
    const far = Math.max(1, Math.hypot(x, y));
    onChange({ x: Math.round((x / far) * 1000) / 1000, y: Math.round((y / far) * 1000) / 1000 });
  };
  const [r, g, b] = wheelColor(value).map((v) => Math.round(128 + v * 127));
  const changed = value.x || value.y || value.light || keyed.state !== 'none';
  const percent = Math.round(value.light * 100);
  return (
    <div className="wheel" role="group" aria-label={name}>
      <div className="wheel__head">
        <b>{name}</b>
        <KeyButton label={`the ${name.toLowerCase()} wheel`} keyed={keyed} />
        {changed ? <IconButton icon="undo" label={`Reset ${name}`} size={11} onClick={onReset} /> : null}
      </div>
      <div className="wheel__room">
        <div ref={disc} className="wheel__disc" tabIndex={0} role="application" aria-label={`Color of the ${name.toLowerCase()}, arrow keys move it`} title="Drag to add a color, double-click for none"
          onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, from: value }; }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            // Slower than the pointer, because small steps matter here.
            const half = disc.current!.offsetWidth / 2 / 0.7;
            put(d.from.x + (e.clientX - d.x) / half, d.from.y + (e.clientY - d.y) / half);
          }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          onDoubleClick={() => onChange({ x: 0, y: 0 })}
          onKeyDown={(e) => {
            const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
            if (!by) return;
            e.preventDefault();
            e.stopPropagation(); // else the playhead moves
            put(value.x + by[0] * 0.02, value.y + by[1] * 0.02);
          }}>
          <span className="wheel__dot" style={{ left: `${50 + value.x * 46}%`, top: `${50 + value.y * 46}%`, ['--dot' as string]: `rgb(${r}, ${g}, ${b})` }} />
        </div>
      </div>
      <label className="wheel__light">Light
        <Range label={`Light of the ${name.toLowerCase()}`} min={-100} value={percent} onChange={(v) => onChange({ light: v / 100 })} onReset={() => onChange({ light: 0 })} />
        <output>{percent}</output>
      </label>
    </div>
  );
}

/* ---------- Curves ---------- */

const CURVE_NAME: Record<CurveKey, string> = { all: 'All', red: 'Red', green: 'Green', blue: 'Blue', hueHue: 'Hue', hueSat: 'Saturation', hueLight: 'Light' };
const CURVE_HINT: Partial<Record<CurveKey, string>> = {
  hueHue: 'Each point turns one color into another.', hueSat: 'Up makes this color stronger, down paler.', hueLight: 'Up makes this color lighter, down darker.',
};
let lastCurve: CurveKey = 'all';

export function CurvesPanel({ ed }: { ed: Editor }) {
  const [key, setKeyState] = useState<CurveKey>(lastCurve);
  const setKey = (k: CurveKey) => { lastCurve = k; setKeyState(k); };
  const now = useGradedClip(ed);
  if ('none' in now) return <Nothing title="Curves" text={now.none} />;
  const { clip } = now;
  const { grade } = clip;
  const points = grade?.curves?.[key] ?? startCurve(key);
  const pathOf = (k: CurveKey) => `grade.curves.${k}`;
  // A curve without a bend is not kept. When it has keyframes, the one at the playhead gets the straight line.
  const put = (next: Point[], group?: string) => ed.edit({ grade: withCurve(grade, key, next) }, group);
  const hue = isHueCurve(key);
  const used = (k: CurveKey) => { const own = grade?.curves?.[k]; return !!clip.auto?.[pathOf(k)] || (!!own && !isIdle(k, own)); };
  const names = { render: (k: CurveKey) => CURVE_NAME[k], used };
  const title = `${CURVE_NAME[key]} curve`;
  return (
    <div className="screen">
      <header className="screen__head">
        <h2>Curves</h2>
        <Keyable label={title} keyed={keyedOf(ed, clip, pathOf(key))}><span className="hint">{title}</span></Keyable>
        {used(key) && <button type="button" className="link" onClick={() => ed.edit({ ...noAuto(clip, pathOf(key)), grade: withCurve(grade, key, undefined) })}>Reset this curve</button>}
        <button type="button" className="link" disabled={![...VALUE_CURVES, ...HUE_CURVES].some(used)} onClick={() => ed.edit({ ...noAuto(clip, 'grade.curves'), grade: cleanGrade({ ...grade, curves: undefined }) })}>Reset all</button>
      </header>
      <div className="curves">
        <div className="curves__side">
          <h3 className="caption">Light</h3>
          <Segmented label="Curve" options={VALUE_CURVES} value={key as 'all'} onChange={setKey} {...names} />
          <h3 className="caption">By color</h3>
          <Segmented label="Curve by color" options={HUE_CURVES} value={key as 'hueHue'} onChange={setKey} {...names} />
          <p className="hint">{CURVE_HINT[key] ?? 'Left are the dark parts, right the light ones. Up makes them lighter.'} Double-click adds a point or takes it away.</p>
        </div>
        <PointCurve label={title} points={points} read={hue ? hueReader(points) : curveReader(points)} tone={hue ? 'hue' : (key as 'all')}
          onMove={(i, x, y) => put(movePoint(points, i, x, y), `curve-${key}`)}
          onAdd={(x, y) => { const next = addPoint(points, x, y); if (next) put(next); }}
          onRemove={(i) => { const next = removePoint(key, points, i); if (next !== points) put(next); }} />
      </div>
    </div>
  );
}

/* ---------- Ways to look at the picture ---------- */

/** The buttons under the preview of the Color screen. */
export function LookTools({ ed }: { ed: Editor }) {
  const { engine, color } = ed;
  const clip = ed.item && takesGrade(ed.item) ? ed.item.id : null;
  const real = () => engine.setBare(null);
  useEffect(() => () => engine.setBare(null), [engine, clip]);
  return (
    <span className="looktools" role="group" aria-label="Look at the colors">
      {/* A pointer that only moves over it changes nothing: a color may be picked in the picture just now. */}
      <span onPointerDown={() => engine.setBare(clip)} onPointerUp={real} onPointerCancel={real} onPointerLeave={(e) => { if (e.buttons) real(); }}><IconButton icon="eye" size={15} label="Before: hold to see the clip without color changes" disabled={!clip} /></span>
      <IconButton icon="compare" size={15} label="Split view: before and after" active={color.split} disabled={!ed.total} onClick={() => color.setSplit(!color.split)} />
      <IconButton icon="falseColors" size={15} label="False colors: shows how bright each part is" active={color.falseColors} disabled={!ed.total} onClick={() => color.setFalseColors(!color.falseColors)} />
      <IconButton icon="still" size={15} label="Save still" disabled={!ed.total} onClick={() => void color.saveStill()} />
      <Pop label="Stills" className="ibtn" keepOpen arrow={false} button={<Icon name="stills" size={15} />}>
        <span className="pop__title">Stills</span>
        {color.stills.length ? (
          <div className="stills">
            {color.stills.map((s) => (
              <figure key={s.id} className="media__item">
                <button type="button" className={`thumb ${color.split && color.still === s.id ? 'is-active' : ''}`} style={{ backgroundImage: `url(${s.picture})` }} aria-label={`Compare with ${s.name}`} title="Compare with the preview" onClick={() => color.compare(s.id)} />
                <figcaption>{s.name}</figcaption>
                <span className="stills__tools">
                  <IconButton icon="pasteGrade" size={13} label={`Use the colors of ${s.name}`} onClick={() => color.applyGrade(s)} />
                  <IconButton icon="trash" size={13} label={`Delete ${s.name}`} onClick={() => void color.removeSaved(s.id)} />
                </span>
              </figure>
            ))}
          </div>
        ) : <p className="hint stills__none">A still keeps this picture with its colors. Save one to compare other clips with it.</p>}
      </Pop>
    </span>
  );
}

/** Lies over the preview: the line between before and after, and what the false colors mean. */
export function LookOver({ ed }: { ed: Editor }) {
  const { color } = ed;
  const line = useRef<HTMLDivElement>(null);
  if (ed.view !== 'color') return null;
  const to = (e: React.PointerEvent) => {
    const r = line.current!.parentElement!.getBoundingClientRect();
    color.setAt(Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width)));
  };
  const still = color.stills.find((s) => s.id === color.still);
  return (
    <>
      {color.falseColors && <div className="scene__legend" aria-hidden>{FALSE_COLORS.filter((f) => f.name).map((f) => <span key={f.name}><i style={{ background: `rgb(${f.color.join()})` }} />{f.name}</span>)}</div>}
      {color.split && (
        <div ref={line} className="splitline" role="slider" tabIndex={0} aria-label="Line between before and after" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(color.at * 100)} style={{ left: `${color.at * 100}%` }}
          onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { e.stopPropagation(); to(e); } }}
          onDoubleClick={(e) => { e.stopPropagation(); color.setAt(0.5); }}
          onKeyDown={(e) => {
            const by = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key];
            if (!by) return;
            e.preventDefault();
            e.stopPropagation();
            color.setAt(Math.max(0.02, Math.min(0.98, color.at + by)));
          }}>
          <span>{still?.name ?? 'Before'}</span><span>{still ? 'Now' : 'After'}</span>
        </div>
      )}
    </>
  );
}
