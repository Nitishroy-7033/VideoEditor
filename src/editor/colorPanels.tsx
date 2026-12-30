// Everything of the Color screen: the adjust panel, the wheels, the curves, and the ways to look at the picture.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { FILTERS } from '../data/catalog';
import { hasLut, recolor, wheelColor, wheelNumbers, wheelOf, type Extra } from '../engine/chroma';
import {
  addPoint, ALL_CURVES, cleanGrade, curveReader, curveShapes, FALSE_COLORS, gradeChange, HUE_CURVES, hueReader, isHueCurve, isIdle, isLevelCurve, LEVEL_CURVES, movePoint, NO_GRADE, removePoint, SKIN, startCurve, takesAllColors, takesGrade, toHsl, ungraded, VALUE_CURVES, withCurve,
  type CurveKey, type Grade, type Only, type Point,
} from '../model/grade';
import { LUT_GROUPS, plugLooks, READY_LOOKS, type LutKind } from '../model/lut';
import { hasColors, noAuto, NO_WHEEL, NO_WHEELS, posed, type Adjust, type Item, type Wheel, type Wheels } from '../model/project';
import { Note, PinGroup, Button, IconButton, Keyable, KeyButton, MenuItem, NumField, PointCurve, Pop, Range, Section, Segmented, SliderRow, SpanRow, SwitchRow, type Keyed, type Scale } from './ui';
import { kelvinOf, pivotOf, STOPS, temperatureOf } from '../model/light';
import { CameraSection, FilmSections, KneeRow, PartNote, PartsTool, ToningSections } from './gradePanels';
import { token } from './look';
import { usePlugins } from './usePlugins';
import { keyedOf, tc, useTimeIf, type Editor } from './useEditor';

/* ---------- The tools ---------- */

/** The tools of the Color screen, in the order of the work. On the desktop each one is a panel with this id, on the phone a sheet. */
export const COLOR_TOOLS = [['adjust', 'basic', 'Basic'], ['wheels', 'wheels', 'Wheels'], ['curve', 'curves', 'Curves'], ['dropper', 'hsl', 'HSL'], ['fade', 'toning', 'Toning'], ['image', 'luts', 'LUTs'], ['film', 'film', 'Film'], ['mask', 'parts', 'Masks'], ['sound', 'scopes', 'Scopes']] as const;
export type AdjustTool = 'basic' | 'hsl' | 'toning' | 'luts' | 'film' | 'parts';
/** These are made for pictures, so a text cannot have them. */
const ONLY_PICTURES: readonly AdjustTool[] = ['hsl', 'toning', 'film', 'parts'];

/** One tool that works on the selected clip. The wheels and the curves have their own. */
export function ColorTool({ ed, tool }: { ed: Editor; tool: AdjustTool }) {
  const { item } = ed;
  const time = useTimeIf(ed.engine, !!item?.auto);
  const title = COLOR_TOOLS.find(([, id]) => id === tool)![2];
  const wrong = !item || !hasColors(item) || (ONLY_PICTURES.includes(tool) && !takesAllColors(item));
  if (wrong) return <Nothing title={title} text={ONLY_PICTURES.includes(tool) ? 'Select a video or picture on the timeline to change its colors.' : 'Select a video, picture or text on the timeline to change its colors.'} />;
  const locked = ed.project.tracks.find((t) => t.id === item.track)?.locked;
  return (
    <fieldset className="panel-lock" disabled={locked} key={item.id}>
      {locked && <Note>This layer is locked. Unlock it on the timeline to change this clip.</Note>}
      {!locked && <ColorsOff ed={ed} item={item} />}
      {tool !== 'parts' && <PartNote ed={ed} />}
      <AdjustPanel ed={ed} item={posed(item, time)} tool={tool} />
    </fieldset>
  );
}

const switchColors = (ed: Editor, item: Item) => ed.edit({ gradeOff: item.gradeOff ? undefined : true });

/** Says why a change cannot be seen. */
function ColorsOff({ ed, item }: { ed: Editor; item: Item }) {
  if (!item.gradeOff) return null;
  return <Note className="colorsoff">The colors of this clip are off. <button type="button" className="link" onClick={() => switchColors(ed, item)}>Switch on</button></Note>;
}

const resetColors = (ed: Editor, item: Item) => ed.edit({ ...gradeChange(item, NO_GRADE), ...noAuto(ungraded(item), 'opacity'), opacity: 1 });

/** The bar over the preview of the Color screen: compare, and what is for all colors of the clip. */
export function ColorBar({ ed }: { ed: Editor }) {
  const { item } = ed;
  const clip = item && hasColors(item) && !ed.project.tracks.find((t) => t.id === item.track)?.locked ? item : undefined;
  return (
    <header className="colorbar">
      <h2 className="ellipsis" title={item?.name}>{item?.name ?? 'Color'}</h2>
      <LookTools ed={ed} />
      <span className="colorbar__tools" role="group" aria-label="All colors of the clip">
        <Button icon={clip?.gradeOff ? 'eyeOff' : 'eye'} className={clip?.gradeOff ? 'is-on' : ''} disabled={!clip} title="Switches all colors of this clip off, also in an export. The values stay" onClick={() => switchColors(ed, clip!)}>{clip?.gradeOff ? 'Colors are off' : 'Bypass'}</Button>
        <Button icon="wand" disabled={!ed.total} title="A layer over the whole project. Its colors change everything below it" onClick={ed.gradeAll}>Whole project</Button>
        <Button icon="reset" disabled={!clip} title="Takes all color changes of this clip away" onClick={() => resetColors(ed, clip!)}>Reset colors</Button>
        <SavePreset ed={ed} />
      </span>
    </header>
  );
}

function SavePreset({ ed }: { ed: Editor }) {
  return (
    <Pop label="Save preset" className="btn btn--soft" keepOpen button={<><Icon name="bookmark" size={16} /> Save preset</>}>
      <span className="pop__title">Save all colors of the clip</span>
      <PresetForm ed={ed} />
    </Pop>
  );
}

/** What the phone has in its row of tools, because there is no room for the bar. */
export const colorActions = (ed: Editor, item: Item) => ({ off: () => switchColors(ed, item), reset: () => resetColors(ed, item) });

/* ---------- Adjust ---------- */

/** Temperature as the light of the scene: 3200 is a lamp, 6500 is day and changes nothing. */
const KELVIN: Scale = { read: (t) => Math.round(kelvinOf(t) / 10) * 10, write: temperatureOf, min: 2500, max: 16900, step: 50, unit: 'kelvin' };
/** Exposure as on a camera: one more is twice the light. */
const STOP: Scale = { read: (v) => Math.round(v * STOPS) / 100, write: (s) => (s / STOPS) * 100, min: -STOPS, max: STOPS, step: 0.01, unit: 'stops' };
const LIFTS = [['low', 'Lift'], ['mid', 'Gamma'], ['high', 'Gain']] as const;
type LiftPart = (typeof LIFTS)[number][0];
const LESS_USED = ['brightness', 'whites', 'blacks', 'vibrance', 'hue'] as const;
/** Something in "Advanced" is changed, so it must not be hidden. */
const isAdvanced = (item: Item) => LESS_USED.some((k) => item.adjust[k] || item.auto?.[`adjust.${k}`]) || LIFTS.some(([part]) => item.wheels?.[part].light || item.auto?.[`wheels.${part}`]);
/** The colors of the wheels stay, also those of their keyframes. */
function noAdvanced(item: Item): Partial<Item> {
  const { auto } = noAuto(item, ...LESS_USED.map((k) => `adjust.${k}`));
  const { wheels } = item;
  const dark = <T extends { light: number }>(w: T): T => ({ ...w, light: 0 });
  return {
    adjust: { ...item.adjust, ...Object.fromEntries(LESS_USED.map((k) => [k, 0])) },
    wheels: wheels && { ...wheels, low: dark(wheels.low), mid: dark(wheels.mid), high: dark(wheels.high) },
    auto: auto && Object.fromEntries(Object.entries(auto).map(([path, stops]) => [path, LIFTS.some(([part]) => path === `wheels.${part}`) ? stops.map((s) => ({ ...s, value: dark(s.value as Wheel) })) : stops])),
  };
}

/** The place that contrast turns around, as brightness. */
const TURN: Scale = { read: (v) => Math.round(pivotOf(v) * 100), write: (p) => (p / 100 - pivotOf(0)) * 250, min: Math.round(pivotOf(-100) * 100), max: Math.round(pivotOf(100) * 100), step: 1, unit: 'percent bright' };

interface Rest { min?: number; max?: number; step?: number; tone?: 'temp' | 'tint' | 'hue'; scale?: Scale }
/** One value of `adjust`. The same slider can be in more than one tool. */
const adjustSlider = (ed: Editor, item: Item) => (key: keyof Adjust, label: string, rest: Rest = {}) => (
  <SliderRow label={label} value={rest.scale ? item.adjust[key] ?? 0 : Math.round(item.adjust[key] ?? 0)} onChange={(v) => ed.edit({ adjust: { ...item.adjust, [key]: v } }, `adjust-${key}`)} keyed={keyedOf(ed, item, `adjust.${key}`)} normal={0} {...rest} />
);

export function AdjustPanel({ ed, item, tool = 'basic' }: { ed: Editor; item: Item; tool?: AdjustTool }) {
  const a = item.adjust;
  const slider = adjustSlider(ed, item);
  // The same value as the light under the wheel, so both always show the same.
  const { wheels } = item;
  const lightOf = (part: LiftPart, label: string) => (
    <SliderRow key={part} label={label} value={Math.round((wheels?.[part].light ?? 0) * 100)} normal={0} keyed={keyedOf(ed, item, `wheels.${part}`)}
      onChange={(v) => ed.edit({ wheels: { ...(wheels ?? NO_WHEELS), [part]: { ...(wheels?.[part] ?? NO_WHEEL), light: v / 100 } } }, `wheel-${part}`)} />
  );
  const pick = (what: 'neutral' | 'white') => ed.setPicking(ed.picking === what ? false : what);
  const reset = (...keys: (keyof Adjust)[]) => () => ed.edit({ ...noAuto(item, ...keys.map((k) => `adjust.${k}`)), adjust: { ...a, ...Object.fromEntries(keys.map((k) => [k, 0])) } });
  const thumb = ed.media.find((m) => m.id === item.media)?.frames[0];
  const text = item.type === 'text';
  const [basic, luts] = [tool === 'basic', tool === 'luts'];
  const filtered = usePictures(thumb ?? sample(), FILTERS, FILTER);
  return (
    <div className="panel-body panel-body--flow">
      <PinGroup name={tool === 'basic' ? 'adjust' : tool} key={tool}>
      {basic && !text && (
        <div className="grid2">
          <Button icon="wand" title="Sets exposure and the highlights wheel for the whole clip, so that grey is grey in the picture at the playhead" disabled={ed.color.busy} onClick={() => void ed.color.auto()}>Auto color</Button>
          <MatchMenu ed={ed} item={item} />
        </div>
      )}
      {basic && !text && (
        <Section key="balance" title="White Balance" onReset={reset('temperature', 'tint')}>
          <div className="grid3">
            <Button icon="wand" disabled={ed.color.busy} title="Finds the parts that should be grey by itself, and changes only temperature and tint" onClick={() => void ed.color.autoBalance()}>Auto</Button>
            <Button icon="dropper" className={ed.picking === 'neutral' ? 'is-on' : ''} title="Click something grey in the picture: its color cast goes away" onClick={() => pick('neutral')}>Grey</Button>
            <Button icon="dropper" className={ed.picking === 'white' ? 'is-on' : ''} title="Click something white in the picture: its color cast goes away, and the exposure makes it white" onClick={() => pick('white')}>White</Button>
          </div>
          {(ed.picking === 'neutral' || ed.picking === 'white') && <p className="hint">Click something {ed.picking === 'white' ? 'white' : 'grey'} in the picture. Until then the clip is shown without its colors.</p>}
          {slider('temperature', 'Temperature', { tone: 'temp', step: 0.5, scale: KELVIN })}
          {slider('tint', 'Tint', { tone: 'tint' })}
        </Section>
      )}
      {basic && !text && item.type !== 'effect' && !item.lens && <CameraSection key="camera" ed={ed} item={item} />}
      {basic && <Section key="light" title="Light" onReset={() => { const { knee: _, ...left } = item.grade ?? {}; ed.edit({ ...noAuto(item, 'grade.knee', ...['exposure', 'contrast', 'highlights', 'shadows'].map((k) => `adjust.${k}`)), adjust: { ...a, exposure: 0, contrast: 0, highlights: 0, shadows: 0 }, grade: cleanGrade(left) }); }}>
        {slider('exposure', 'Exposure', { step: 1 / STOPS, scale: STOP })}
        {slider('contrast', 'Contrast')}
        {!text && slider('highlights', 'Highlights')}
        {!text && slider('shadows', 'Shadows')}
        {!text && <KneeRow ed={ed} item={item} />}
      </Section>}
      {basic && <Section key="color" title="Color" onReset={reset('saturation')}>{slider('saturation', 'Saturation')}</Section>}
      {basic && <Section key={`advanced ${item.id}`} title="Advanced" closed={!isAdvanced(item)} onReset={() => ed.edit(noAdvanced(item))}>
        {slider('brightness', 'Brightness')}
        {!text && (
          <>
            {slider('whites', 'Whites')}
            {slider('blacks', 'Blacks')}
            {LIFTS.map(([part, name]) => lightOf(part, name))}
            {slider('vibrance', 'Vibrance')}
          </>
        )}
        {slider('hue', 'Hue', { min: 0, max: 360, tone: 'hue' })}
      </Section>}
      {tool === 'toning' && ToningSections({ ed, item })}
      {tool === 'film' && FilmSections({ ed, item })}
      {tool === 'parts' && <PartsTool ed={ed} item={item} />}
      {tool === 'hsl' && <OnlySection key="only" ed={ed} item={item} />}
      {basic && <Section key="detail" title="Detail" closed onReset={() => ed.edit({ ...noAuto(item, 'adjust.sharpness', 'adjust.blur', 'opacity'), opacity: 1, adjust: { ...a, sharpness: 0, blur: 0 } })}>
        {slider('sharpness', 'Sharpness', { min: 0 })}
        {slider('blur', 'Blur', { min: 0 })}
        <SliderRow label="Opacity" min={0} max={100} value={Math.round(item.opacity * 100)} onChange={(v) => ed.edit({ opacity: v / 100 }, 'opacity')} keyed={keyedOf(ed, item, 'opacity')} />
      </Section>}
      {luts && !text && <LutSection key="luts" ed={ed} item={item} thumb={thumb} />}
      {luts && <Section key="filters" title="Filters" onReset={() => ed.edit({ ...noAuto(item, 'filterAmount'), filter: 'none', filterAmount: 1 })}>
        {item.filter !== 'none' && (
          <SliderRow label="Strength" min={0} max={100} value={Math.round(item.filterAmount * 100)} onChange={(v) => ed.edit({ filterAmount: v / 100 }, 'filterAmount')} keyed={keyedOf(ed, item, 'filterAmount')} />
        )}
        <div className="filters">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={item.filter === f.id} className={`filter ${item.filter === f.id ? 'is-active' : ''}`} onClick={() => ed.edit(f.id === 'none' ? { ...noAuto(item, 'filterAmount'), filter: 'none', filterAmount: item.filterAmount } : { filter: f.id })}>
              <span className="filter__img" style={{ backgroundImage: filtered[f.id] ? `url(${filtered[f.id]})` : undefined }} />
              <span>{f.name}</span>
            </button>
          ))}
        </div>
        {!text && item.filter !== 'none' && (
          <Button onClick={() => { ed.change((p) => ({ ...p, items: p.items.map((i) => (takesGrade(i) && i.id !== item.id ? { ...i, ...noAuto(i, 'filterAmount'), filter: item.filter, filterAmount: item.filterAmount } : i)) })); ed.say('Filter used on all clips', true); }}>
            Use on all clips
          </Button>
        )}
      </Section>}
      {luts && !text && <PresetSection key="presets" ed={ed} />}
      </PinGroup>
    </div>
  );
}

/** With several clips selected, all of them become like the chosen one. */
export function MatchMenu({ ed, item }: { ed: Editor; item?: Item }) {
  const others = ed.project.items.filter((i) => takesGrade(i) && i.id !== item?.id).sort((a, b) => a.at - b.at);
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
  return <Section title="One color only" onReset={only && clear}><OnlyBody ed={ed} item={item} /></Section>;
}

function OnlyBody({ ed, item }: { ed: Editor; item: Item }) {
  const { only, ...others } = item.grade ?? {};
  const { chosen, setChosen } = ed.color;
  const picking = ed.picking === 'only' || ed.picking === 'onlyMore' || ed.picking === 'onlyLess';
  const set = (patch: Partial<Only>, group: string) => ed.edit({ grade: { ...others, only: { ...only!, ...patch } } }, `only-${group}`);
  // It is only meant for a short look, so it ends when the group is closed.
  useEffect(() => () => setChosen(false), [item.id]);
  const pick = (how: 'only' | 'onlyMore' | 'onlyLess') => () => { setChosen(false); ed.setPicking(ed.picking === how ? false : how); };
  const look = (how: 'color' | 'matte') => () => setChosen(chosen === how ? false : how);
  const slide = (key: 'soft' | 'clean' | 'blur' | 'toSat' | 'toLight', label: string, title: string | undefined, min: number, normal: number) => (
    <div title={title}><SliderRow label={label} min={min} max={100} value={Math.round(only![key] ?? 0)} normal={normal} onChange={(v) => set({ [key]: v }, key)} keyed={keyedOf(ed, item, `grade.only.${key}`)} /></div>
  );
  return (
    <>
      <div className="thirds">
        <Button icon="dropper" className={ed.picking === 'only' ? 'is-on' : ''} title="Click a color in the picture" onClick={pick('only')}>Pick</Button>
        <Button title="Chooses the colors of skin" onClick={() => { ed.setPicking(false); ed.edit({ ...noAuto(item, ...['hue', 'width', 'sat', 'light', 'soft'].map((k) => `grade.only.${k}`)), grade: { ...others, only: { ...SKIN, toHue: only?.toHue ?? 0, toSat: only?.toSat ?? 0, toLight: only?.toLight ?? 0 } } }); }}>Skin</Button>
        <Button icon="eye" disabled={!only} className={chosen === 'color' ? 'is-on' : ''} title="Show the selection: everything else is grey" onClick={look('color')}>Show</Button>
        <Button icon="plus" disabled={!only} className={ed.picking === 'onlyMore' ? 'is-on' : ''} title="Click a color in the picture: it is chosen too" onClick={pick('onlyMore')}>Add</Button>
        <Button icon="minus" disabled={!only} className={ed.picking === 'onlyLess' ? 'is-on' : ''} title="Click a color in the picture: it is not chosen any more" onClick={pick('onlyLess')}>Remove</Button>
        <Button icon="mask" disabled={!only} className={chosen === 'matte' ? 'is-on' : ''} title="Show the selection as white on black" onClick={look('matte')}>Matte</Button>
      </div>
      {picking && <p className="hint">{ed.picking === 'only' ? 'Click a color in the picture.' : ed.picking === 'onlyMore' ? 'Click a color that should be chosen too.' : 'Click a color that should not be chosen.'}</p>}
      {!only && !picking && <p className="hint">Changes only one color, for example the sky or the skin.</p>}
      {only && (
        <>
          <SliderRow label="Color" tone="hue" min={0} max={360} value={Math.round(only.hue)} onChange={(hue) => set({ hue }, 'hue')} keyed={keyedOf(ed, item, 'grade.only.hue')} />
          <SliderRow label="Width" min={1} max={180} value={Math.round(only.width)} onChange={(width) => set({ width }, 'width')} keyed={keyedOf(ed, item, 'grade.only.width')} />
          <SpanRow label="Saturated" value={only.sat} onChange={(sat) => set({ sat }, 'sat')} keyed={keyedOf(ed, item, 'grade.only.sat')} />
          <SpanRow label="Bright" value={only.light} onChange={(light) => set({ light }, 'light')} keyed={keyedOf(ed, item, 'grade.only.light')} />
          {slide('soft', 'Soft edge', 'How gently a color near the border still counts', 0, SKIN.soft)}
          {slide('clean', 'Clean', 'Takes single dots away and closes small holes, as from noise', 0, 0)}
          {slide('blur', 'Blur the area', 'The border of the chosen area gets soft in the picture', 0, 0)}
          <SwitchRow label="Turn around: all but this color" on={!!only.invert} onChange={(on) => set({ invert: on || undefined }, 'invert')} keyed={keyedOf(ed, item, 'grade.only.invert')} />
          <h4 className="caption">Change it</h4>
          <SliderRow label="Shift hue" min={-180} max={180} value={Math.round(only.toHue)} normal={0} onChange={(toHue) => set({ toHue }, 'toHue')} keyed={keyedOf(ed, item, 'grade.only.toHue')} />
          {slide('toSat', 'Strength', undefined, -100, 0)}
          {slide('toLight', 'Lightness', undefined, -100, 0)}
        </>
      )}
    </>
  );
}

/* ---------- LUTs and presets ---------- */

const LUT = (id: string): Extra => ({ grade: { lut: { id, amount: 1 } } });
const FILTER = (filter: string): Extra => ({ filter });
let drawnSample = '';
/** Texts have no picture, so their filters are shown on some colors. */
function sample(): string {
  if (drawnSample) return drawnSample;
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.canvas.width = ctx.canvas.height = 64;
  (['--text', '--text-2', '--clip-audio', '--accent'] as const).forEach((name, i) => { ctx.fillStyle = token(name); ctx.fillRect(0, i * 16, 64, 16); });
  return (drawnSample = ctx.canvas.toDataURL());
}
export const useLutPictures = (thumb: string | undefined, ids: string[]) => usePictures(thumb, ids.map((id) => ({ id })), LUT);

/** The picture of the clip with each look, small. `how` has to be the same function every time. */
function usePictures(thumb: string | undefined, looks: { id: string }[], how: (id: string) => Extra) {
  const [made, setMade] = useState<Record<string, string>>({});
  const list = looks.map((l) => l.id).join();
  useEffect(() => {
    if (!thumb) return setMade({});
    let gone = false;
    const img = new Image();
    img.src = thumb;
    img.decode().then(() => {
      if (gone) return;
      setMade(Object.fromEntries(list.split(',').map((id) => [id, recolor(img, img.naturalWidth, img.naturalHeight, undefined, undefined, how(id))?.toDataURL() ?? thumb])));
    }, () => {});
    return () => { gone = true; };
  }, [thumb, list, how]);
  return made;
}

function LutSection(props: { ed: Editor; item: Item; thumb?: string }) {
  const { ed, item } = props;
  const { lut: _, ...others } = item.grade ?? {};
  return (
    <Section title="LUTs" onReset={item.grade?.lut && (() => ed.edit({ ...noAuto(item, 'grade.lut'), grade: cleanGrade(others) }))}>
      <LutList {...props} others={others} />
    </Section>
  );
}

/** One LUT to choose, with a star to find it again. */
export function LutCard({ ed, id, name, picture, active, onChoose }: { ed: Editor; id: string; name: string; picture?: string; active: boolean; onChoose(): void }) {
  const { favorites, toggleFavorite } = ed.color;
  const liked = favorites.includes(id);
  return (
    <div className="lutcard">
      <button type="button" aria-pressed={active} title={active ? `${name}: click to take it off` : name} className={`filter ${active ? 'is-active' : ''}`} onClick={onChoose}>
        <span className="filter__img" style={{ backgroundImage: picture ? `url(${picture})` : undefined }} />
        <span className="ellipsis">{name}</span>
      </button>
      <IconButton icon="star" className={`lutcard__star ${liked ? 'is-liked' : ''}`} size={13} active={liked} label={liked ? `Take ${name} out of the favorites` : `${name} to the favorites`} onClick={() => toggleFavorite(id)} />
    </div>
  );
}

const SHOWN = { all: 'All', liked: 'Favorites', creative: 'Creative', technical: 'Technical' } as const;
type Shown = keyof typeof SHOWN;
let lastShown: Shown = 'all';

function LutList({ ed, item, thumb, others }: { ed: Editor; item: Item; thumb?: string; others: Grade }) {
  const { luts, importLut, removeLut, favorites, colorsAsFile } = ed.color;
  const lut = item.grade?.lut;
  const file = useRef<HTMLInputElement>(null);
  const [shown, setShownNow] = useState(lastShown);
  const setShown = (s: Shown) => { lastShown = s; setShownNow(s); };
  usePlugins();
  const plugs = plugLooks();
  const all = [...READY_LOOKS, ...plugs, ...luts];
  const pictures = useLutPictures(thumb, all.map((l) => l.id));
  const own = luts.find((l) => l.id === lut?.id);
  const choose = (id: string) => ed.edit(id === lut?.id
    ? { ...noAuto(item, 'grade.lut'), grade: cleanGrade(others) }
    : { grade: { ...others, lut: { id, amount: lut?.amount ?? 1 } } });
  const fits = (l: { id: string; kind?: LutKind }) => (shown === 'all' ? true : shown === 'liked' ? favorites.includes(l.id) : (l.kind ?? 'creative') === 'creative' === (shown === 'creative'));
  const groups = [['Your LUTs', luts] as const, ...[...new Set(plugs.map((l) => l.group))].map((g) => [g, plugs.filter((l) => l.group === g)] as const), ...LUT_GROUPS.map((g) => [g, READY_LOOKS.filter((l) => l.group === g)] as const)]
    .map(([name, list]) => [name, (list as readonly { id: string; name: string; kind?: LutKind }[]).filter(fits)] as const).filter(([, list]) => list.length);
  const save = () => { const f = colorsAsFile(item.name.replace(/\.[^.]+$/, '')); if (f) void ed.saveAs(f.name, new Blob([f.text], { type: 'text/plain' })); };
  return (
    <>
      {lut && !hasLut(lut.id) && <Note bad>The LUT of this clip is not on this device. Import it again and choose it.</Note>}
      {lut && (
        <>
          <SwitchRow label={all.find((l) => l.id === lut.id)?.name ?? 'LUT'} on={!lut.off} onChange={(on) => ed.edit({ grade: { ...others, lut: { ...lut, off: on ? undefined : true } } })} keyed={keyedOf(ed, item, 'grade.lut.off')} />
          <SliderRow label="Amount" min={0} max={100} value={Math.round(lut.amount * 100)} normal={100} onChange={(v) => ed.edit({ grade: { ...others, lut: { ...lut, amount: v / 100 } } }, 'lut-amount')} keyed={keyedOf(ed, item, 'grade.lut.amount')} />
        </>
      )}
      <Segmented label="LUTs that are shown" options={['all', 'liked', 'creative', 'technical'] as const} value={shown} onChange={setShown} render={(v) => SHOWN[v]} />
      {!groups.length && <p className="hint">The star on a LUT puts it here.</p>}
      {groups.map(([group, list]) => (
        <div key={group} className="stack">
          <span className="caption">{group}</span>
          <div className="filters">
            {list.map((l) => <LutCard key={l.id} ed={ed} id={l.id} name={l.name} picture={pictures[l.id]} active={lut?.id === l.id} onChoose={() => choose(l.id)} />)}
          </div>
        </div>
      ))}
      <div className="grid2">
        <Button icon="plus" title="Files with .cube at the end" onClick={() => file.current?.click()}>Import LUT</Button>
        <Button icon="export" title="All colors of this clip as one .cube file, for other programs. Without masks, softness and film" onClick={save}>Export colors</Button>
        {own && <Button icon="trash" title="Clips that use it keep it" onClick={() => removeLut(own.id)}>Remove</Button>}
      </div>
      <input ref={file} type="file" accept=".cube" hidden aria-label="LUT file" onChange={async (e) => {
        const [picked] = e.target.files ?? [];
        e.target.value = '';
        const made = picked && await importLut(picked);
        if (made) ed.edit({ grade: { ...others, lut: { id: made.id, amount: lut?.amount ?? 1 } } });
      }} />
    </>
  );
}

function PresetForm({ ed }: { ed: Editor }) {
  const [name, setName] = useState('');
  const save = () => { if (name.trim()) { void ed.color.savePreset(name.trim()); setName(''); } };
  return (
    <form className="ownlayout" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <input className="textline" aria-label="Preset name" placeholder="Name for these colors" value={name} onChange={(e) => setName(e.target.value)} />
      <Button disabled={!name.trim()} onClick={save}>Save</Button>
    </form>
  );
}

function PresetSection({ ed }: { ed: Editor }) {
  const { presets, applyGrade, removeSaved } = ed.color;
  return (
    <Section title="Presets">
      <PresetForm ed={ed} />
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
  if (!item || !takesAllColors(item)) return { none: 'Select a video or picture on the timeline to change its colors.' };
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
  const slider = adjustSlider(ed, clip);
  return (
    <div className="screen screen--long">
      <header className="screen__head">
        <h2 title={clip.name}>{clip.name}</h2>
        <span title="Normal: the parts reach far into each other. Log: each wheel changes only its own range."><Segmented label="Wheels" options={['normal', 'log'] as const} value={mode} onChange={setMode} render={(m) => (m === 'log' ? 'Log' : 'Normal')} /></span>
        <Button icon="copy" title="Give all videos and pictures these colors" onClick={() => ed.color.useOnAll(clip)}>Use on all</Button>
        <button type="button" className="link" onClick={() => ed.edit({ ...noAuto(clip, 'wheels'), wheels: undefined })}>Reset</button>
      </header>
      <ColorsOff ed={ed} item={clip} />
      <PartNote ed={ed} />
      <div className="wheels">
        {PARTS.map(([part, name]) => <WheelDisc key={part} name={name} value={wheels[part] ?? NO_WHEEL} keyed={keyedOf(ed, clip, `wheels.${part}`)} onChange={(patch) => set(part, patch)} onReset={() => reset(part)}
          numbers={wheelNumbers(wheels[part] ?? NO_WHEEL, part, wheels.log)} onNumbers={(n) => set(part, wheelOf(n, part, wheels.log))} />)}
      </div>
      <div className="wheels__more">
        {slider('contrast', 'Contrast')}
        {slider('pivot', 'Pivot', { step: 2.5, scale: TURN })}
        {slider('temperature', 'Temperature', { tone: 'temp', step: 0.5, scale: KELVIN })}
        {slider('tint', 'Tint', { tone: 'tint' })}
        {slider('saturation', 'Saturation')}
      </div>
    </div>
  );
}

const CHANNELS = [['R', 'Red'], ['G', 'Green'], ['B', 'Blue']] as const;
/** `numbers`: what the wheel does to red, green and blue. Each can be typed, and the dot and the light follow. */
function WheelDisc({ name, value, keyed, onChange, onReset, numbers, onNumbers }: { name: string; value: Wheel; keyed: Keyed; onChange(patch: Partial<Wheel>): void; onReset(): void; numbers: number[]; onNumbers(n: number[]): void }) {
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
      <div className="wheel__rgb">
        {CHANNELS.map(([unit, channel], i) => <NumField key={unit} label={`${channel} of the ${name.toLowerCase()}`} unit={unit} min={-200} max={200} step={0.5} value={numbers[i]} onChange={(v) => onNumbers(numbers.map((n, k) => (k === i ? v : n)))} />)}
      </div>
    </div>
  );
}

/* ---------- Curves ---------- */

const CURVE_NAME: Record<CurveKey, string> = { all: 'All', red: 'Red', green: 'Green', blue: 'Blue', hueHue: 'Hue', hueSat: 'Saturation', hueLight: 'Light', lumSat: 'Brightness', satSat: 'Strength', lumHue: 'Hue' };
const CURVE_HINT: Partial<Record<CurveKey, string>> = {
  hueHue: 'Each point turns one color into another.', hueSat: 'Up makes this color stronger, down paler.', hueLight: 'Up makes this color lighter, down darker.',
  lumSat: 'Left are the dark parts. Up makes the colors there stronger, down paler.', satSat: 'Left are the pale colors, right the strong ones. Up makes them stronger.', lumHue: 'Left are the dark parts. Up or down turns the colors there into others.',
};
/** Under the curve, so nobody has to guess what left and right are. */
const CURVE_ENDS = (key: CurveKey) => (isHueCurve(key) ? undefined : key === 'satSat' ? ['pale', 'strong'] : ['dark', 'light']);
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
  const [hue, level] = [isHueCurve(key), isLevelCurve(key)];
  const shapes = curveShapes(key);
  const used = (k: CurveKey) => { const own = grade?.curves?.[k]; return !!clip.auto?.[pathOf(k)] || (!!own && !isIdle(k, own)); };
  const names = { render: (k: CurveKey) => CURVE_NAME[k], used };
  const title = `${CURVE_NAME[key]} curve`;
  return (
    <div className="screen">
      <header className="screen__head">
        <h2>Curves</h2>
        <Keyable label={title} keyed={keyedOf(ed, clip, pathOf(key))}><span className="hint">{title}</span></Keyable>
        {used(key) && <button type="button" className="link" onClick={() => ed.edit({ ...noAuto(clip, pathOf(key)), grade: withCurve(grade, key, undefined) })}>Reset this curve</button>}
        <button type="button" className="link" disabled={!ALL_CURVES.some(used)} onClick={() => ed.edit({ ...noAuto(clip, 'grade.curves'), grade: cleanGrade({ ...grade, curves: undefined }) })}>Reset all</button>
      </header>
      <ColorsOff ed={ed} item={clip} />
      <PartNote ed={ed} />
      <div className="curves">
        <div className="curves__side">
          <h3 className="caption">Light</h3>
          <Segmented label="Curve" options={VALUE_CURVES} value={key as 'all'} onChange={setKey} {...names} />
          <h3 className="caption">By color</h3>
          <Segmented label="Curve by color" options={HUE_CURVES} value={key as 'hueHue'} onChange={setKey} {...names} />
          <h3 className="caption">By brightness and strength</h3>
          <Segmented label="Curve by brightness" options={LEVEL_CURVES} value={key as 'lumSat'} onChange={setKey} {...names} />
          {shapes.length > 0 && (
            <Pop label="Ready shapes" className="btn btn--soft" button={<><Icon name="curve" size={16} /> Ready shapes</>}>
              {shapes.map(([name, shape]) => <MenuItem key={name} onClick={() => put(shape)}>{name}</MenuItem>)}
            </Pop>
          )}
          <p className="hint">{CURVE_HINT[key] ?? 'Left are the dark parts, right the light ones. Up makes them lighter.'} Double-click adds a point or takes it away.</p>
        </div>
        <PointCurve label={title} points={points} read={hue ? hueReader(points) : curveReader(points)} tone={hue ? 'hue' : level ? 'level' : (key as 'all')} scale={CURVE_ENDS(key)} behind={<HowOften ed={ed} curve={key} />}
          onMove={(i, x, y) => put(movePoint(points, i, x, y), `curve-${key}`)}
          onAdd={(x, y) => { const next = addPoint(points, x, y); if (next) put(next); }}
          onRemove={(i) => { const next = removePoint(key, points, i); if (next !== points) put(next); }} />
      </div>
    </div>
  );
}

/** Behind a curve: how often each brightness, or each color, is in the picture that is shown now. */
function HowOften({ ed: { engine }, curve }: { ed: Editor; curve: CurveKey }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const { width: W, height: H } = ctx.canvas;
    let seen = -1;
    const look = () => {
      if (engine.drawn === seen) return;
      const data = engine.sample(192, 108);
      if (!data) return;
      seen = engine.drawn;
      const rows = curve === 'all' ? [0, 1, 2] : [curve === 'red' ? 0 : curve === 'green' ? 1 : curve === 'blue' ? 2 : 3];
      const count = rows.map(() => new Float32Array(W));
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        rows.forEach((row, n) => {
          if (row < 3) { count[n][Math.round((data[i + row] / 255) * (W - 1))]++; return; }
          if (curve === 'lumSat' || curve === 'lumHue') { count[n][Math.round(((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * (W - 1))]++; return; }
          const [h, s] = toHsl(r, g, b);
          if (curve === 'satSat') count[n][Math.round((s / 100) * (W - 1))]++; else count[n][Math.round((h / 360) * (W - 1))] += s / 100; // grey has no hue
        });
      }
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      count.forEach((own, n) => {
        const soft = own.map((v, x) => (own[x - 2] ?? 0) + (own[x - 1] ?? 0) * 2 + v * 3 + (own[x + 1] ?? 0) * 2 + (own[x + 2] ?? 0));
        const most = Math.max(1, [...soft].sort((a, b) => b - a)[4]); // one flat color would press everything else down
        ctx.fillStyle = token(rows[n] === 3 ? '--tint-3' : (['--channel-red', '--channel-green', '--channel-blue'] as const)[rows[n]]);
        soft.forEach((v, x) => { const y = Math.min(1, v / most) * H * 0.95; ctx.fillRect(x, H - y, 1, y); });
      });
    };
    look();
    const timer = setInterval(look, 150);
    return () => clearInterval(timer);
  }, [engine, curve]);
  return <canvas ref={canvas} width={192} height={100} />;
}

/* ---------- Ways to look at the picture ---------- */

/** The ways to compare and to measure. They never change the clip. */
export function LookTools({ ed, effects = false }: { ed: Editor; /** Before and after of the effects. The tools for colors are not there. */ effects?: boolean }) {
  const { engine, color } = ed;
  const clip = ed.item && (effects ? ed.item.effects?.length : takesGrade(ed.item)) ? ed.item.id : null;
  const real = () => engine.setBare(null);
  useEffect(() => () => engine.setBare(null), [engine, clip]);
  return (
    <span className="looktools" role="group" aria-label={effects ? 'Look at the effects' : 'Look at the colors'}>
      {/* A pointer that only moves over it changes nothing: a color may be picked in the picture just now. */}
      <span onPointerDown={() => engine.setBare(clip, false, effects)} onPointerUp={real} onPointerCancel={real} onPointerLeave={(e) => { if (e.buttons) real(); }}><IconButton icon="eye" size={15} label={`Before: hold to see the clip without ${effects ? 'effects' : 'color changes'}`} disabled={!clip} /></span>
      <IconButton icon="compare" size={15} label="Split view: before and after" active={color.split && !color.beside} disabled={!ed.total} onClick={() => { color.setBeside(false); color.setSplit(!color.split || color.beside); }} />
      <IconButton icon="beside" size={15} label="Side by side: before and after, both whole" active={color.split && color.beside} disabled={!ed.total} onClick={() => { color.setBeside(true); color.setSplit(!color.split || !color.beside); }} />
      {!effects && <>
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
      </>}
    </span>
  );
}

/** Lies over the preview: the line between before and after, and what the false colors mean. */
export function LookOver({ ed }: { ed: Editor }) {
  const { color } = ed;
  const line = useRef<HTMLDivElement>(null);
  if (ed.view !== 'color' && ed.view !== 'effects') return null;
  const to = (e: React.PointerEvent) => {
    const r = line.current!.parentElement!.getBoundingClientRect();
    color.setAt(Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width)));
  };
  const still = ed.view === 'color' ? color.stills.find((s) => s.id === color.still) : undefined;
  return (
    <>
      {color.falseColors && ed.view === 'color' && <div className="scene__legend" aria-hidden>{FALSE_COLORS.filter((f) => f.name).map((f) => <span key={f.name}><i style={{ background: `rgb(${f.color.join()})` }} />{f.name}</span>)}</div>}
      {color.split && color.beside && <div className="besides" aria-hidden><span>{still?.name ?? 'Before'}</span><span>{still ? 'Now' : 'After'}</span></div>}
      {color.split && !color.beside && (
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
