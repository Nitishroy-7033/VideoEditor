// Inspector panels for the selected clip. The same ones show in the desktop right panel and the phone's bottom sheet.
import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { BLENDS, EFFECTS, FONTS, LOOPS, MASKS, MOVES, NEW_COLORS, RAMPS, TEXT } from '../data/catalog';
import { allMoves } from '../model/effects';
import { captionsOf, styleCaptions } from '../model/captions';
import { PLAIN_SHAPE } from '../model/arrange';
import { startGradient } from '../model/gradient';
import { SHAPE_KINDS, type Shape, type ShapeKind } from '../model/shapes';
import {
  clamp, endOf, isPosed, isVisual, CURVE, KEY_NEAR, keyTimes, lengthOf, noAuto, placeItem, POSE, posed, rampPointAt, RATIOS, setEase, SHORTEST, speedAt, stopsAt, trimItem, updateItem,
  type Ease, type Item, type Mask, type Project, type Stop, type TextStyle,
} from '../model/project';
import { ManySound, MoveBy, SoundPanel, WholeSoundPanel } from './audioPanels';
import { AdjustPanel } from './colorPanels';
import { AnchorSection, CornerRow, LayoutSection, MergeSection, OwnRatio, PlaceRow, resetPlace, ScenesSection, SteadySection } from './editPanels';
import { BorderSection, CropSection, LooksSection, PerspectiveSection, ShadowSection, ShapeSection } from './framePanels';
import { CutoutPanel, EffectsPanel, FollowSection } from './effectPanels';
import { usePlugins } from './usePlugins';
import { Note, Button, ColorField, CurveBox, GradientField, IconButton, Keyable, MenuItem, NumField, PairRow, PinGroup, Pop, Row, Section, Segmented, Select, SliderRow, SwitchRow, type Keyed } from './ui';
import { between, keyedOf, tc, useTimeIf, type Editor, type Tab, type View } from './useEditor';

/** What each screen is for. Its panel shows only these tabs. A clip that has none of them shows all of its own. */
const TABS_OF: Record<View, readonly Tab[]> = {
  edit: ['shape', 'text', 'clip', 'move', 'audio', 'file'], audio: ['audio'], color: ['adjust'], effects: ['effect', 'cutout', 'move'], subtitles: ['text', 'move'], export: ['text', 'clip', 'move', 'audio', 'file'],
};
export function tabsFor(item: Item | undefined, view?: View): (readonly [string, Tab, string])[] {
  const all = allTabs(item);
  const own = view && all.filter(([, tab]) => TABS_OF[view].includes(tab));
  return own?.length ? own : all;
}

/** The tabs that make sense for a clip. The first one opens by itself. */
function allTabs(item: Item | undefined): (readonly [string, Tab, string])[] {
  const clip = ['panel', 'clip', 'Clip'] as const;
  const adjust = ['adjust', 'adjust', 'Adjust'] as const;
  const sound = ['volume', 'audio', 'Audio'] as const;
  const move = ['key', 'move', 'Animate'] as const;
  const cutout = ['mask', 'cutout', 'Cutout'] as const;
  const file = ['folder', 'file', 'File'] as const;
  const effects = ['sparkles', 'effect', 'Effects'] as const;
  switch (item?.type) {
    case 'video': return [['film', 'clip', 'Video'], sound, effects, move, cutout, adjust, file];
    case 'image': return item.shape ? [['shapes', 'shape', 'Shape'], clip, effects, move, cutout, adjust] : [['image', 'clip', 'Image'], effects, move, cutout, adjust, file];
    case 'text': return [['text', 'text', 'Typography'], clip, effects, move, adjust];
    case 'audio': return [sound];
    case 'effect': return [effects, adjust];
    default: return [];
  }
}

export function Inspector({ ed, tab }: { ed: Editor; tab: Tab }) {
  const { item: plain } = ed;
  // With keyframes the numbers change while the video plays.
  const time = useTimeIf(ed.engine, !!plain?.auto || !!plain?.ramp);
  if (!plain) return ed.view === 'audio' ? <WholeSoundPanel ed={ed} /> : <ScenePanel ed={ed} />;
  if (ed.selection.length > 1) return <ManyPanel ed={ed} />;
  const item = posed(plain, time);
  const tabs = tabsFor(item);
  const own = tabs.some(([, id]) => id === tab) ? tab : tabs[0][1];
  const locked = ed.project.tracks.find((t) => t.id === item.track)?.locked;
  return (
    <fieldset className="panel-lock" disabled={locked} key={item.id}>
      {locked && <Note>This layer is locked. Unlock it on the timeline to change this clip.</Note>}
      {own === 'clip' && <ClipPanel ed={ed} item={item} />}
      {own === 'file' && (
        <div className="panel-body">
          <header className="panel-head"><h2 className="ellipsis" title={item.name}>{item.name}</h2></header>
          <TimeSection ed={ed} item={item} />
          <FileSection ed={ed} item={item} />
        </div>
      )}
      {own === 'shape' && item.shape && <ShapeForm ed={ed} item={item} shape={item.shape} />}
      {own === 'move' && <AnimatePanel ed={ed} item={item} />}
      {own === 'cutout' && <CutoutPanel ed={ed} item={item} />}
      {own === 'adjust' && <AdjustPanel ed={ed} item={item} />}
      {own === 'text' && item.text && <TypographyPanel ed={ed} item={item} text={item.text} />}
      {own === 'audio' && (
        <SoundPanel ed={ed} item={item}>
          {item.type === 'audio' && <><TimeSection ed={ed} item={item}><MoveBy ed={ed} item={item} /></TimeSection><FileSection ed={ed} item={item} /></>}
        </SoundPanel>
      )}
      {own === 'effect' && <EffectsPanel ed={ed} item={item} />}
    </fieldset>
  );
}

/* ---------- Scene: nothing selected ---------- */

export function RatioPicker({ ed }: { ed: Editor }) {
  return (
    <div className="ratios" role="radiogroup" aria-label="Ratio">
      {RATIOS.map((r) => {
        const [w, h] = r.split(':').map(Number);
        const s = 22 / Math.max(w, h);
        return (
          <button key={r} type="button" role="radio" aria-checked={r === ed.project.ratio} className={`ratio ${r === ed.project.ratio ? 'is-active' : ''}`}
            onClick={() => ed.change((p) => ({ ...p, ratio: r }))}>
            <i style={{ width: w * s, height: h * s }} />{r}
          </button>
        );
      })}
      <OwnRatio ed={ed} key={ed.project.ratio} />
    </div>
  );
}

export function ScenePanel({ ed }: { ed: Editor }) {
  const { background } = ed.project;
  const set = (patch: Partial<Project['background']>, group?: string) => ed.change((p) => ({ ...p, background: { ...p.background, ...patch } }), group);
  const fitAll = (fit: Item['fit']) => ed.change((p) => ({ ...p, items: p.items.map((i) => (i.type === 'video' || i.type === 'image' ? { ...i, fit, x: 0.5, y: 0.5, ax: undefined, ay: undefined, scale: 1, ...PLAIN_SHAPE, ...noAuto(i, 'x', 'y', 'scale', 'scaleX', 'scaleY', 'skewX', 'skewY', 'fit') } : i)) }));
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Scene</h2></header>
      <Section title="Ratio"><RatioPicker ed={ed} /></Section>
      <Section title="All clips">
        <div className="grid2">
          <Button icon="ratio" onClick={() => fitAll('fit')}>Fit</Button>
          <Button icon="expand" onClick={() => fitAll('fill')}>Fill</Button>
        </div>
        <p className="hint">Fit shows the whole picture. Fill covers the scene and cuts off the sides.</p>
      </Section>
      <Section title="Background">
        <Segmented label="Background" options={['color', 'gradient', 'blur'] as const} value={background.kind}
          onChange={(kind) => set({ kind, ...(kind === 'gradient' && !background.gradient && { gradient: startGradient(background.color, NEW_COLORS.shape) }) })}
          render={(k) => ({ color: 'Color', gradient: 'Gradient', blur: 'Blurred clip' })[k]} />
        {background.kind === 'gradient' && background.gradient && <GradientField label="Background gradient" value={background.gradient} onChange={(gradient) => set({ gradient }, 'background')} />}
        {background.kind === 'color' && <ColorField label="Background color" value={background.color} onChange={(color) => set({ color }, 'background')} />}
      </Section>
      <p className="hint">Select a clip on the timeline or in the picture to change it.</p>
    </div>
  );
}

/* ---------- Clip ---------- */

/** One diamond for two values, as X and Y: it sets or takes away the keyframe of both. */
export const both = (a: Keyed, b: Keyed): Keyed => ({ state: a.state === 'here' || b.state === 'here' ? 'here' : a.state === 'other' || b.state === 'other' ? 'other' : 'none', toggle() { a.toggle(); if (a.state === b.state) b.toggle(); } });

/** The size: one number, or width and height on their own. */
function SizeRows({ ed, item }: { ed: Editor; item: Item }) {
  const { scale, scaleX, scaleY } = item;
  const own = scaleX !== undefined || scaleY !== undefined || !!item.auto?.scaleX || !!item.auto?.scaleY;
  const wide = (key: 'scaleX' | 'scaleY', label: string) => (
    <SliderRow label={label} min={5} max={400} value={Math.round(scale * (item[key] ?? 1) * 100)} onChange={(v) => ed.edit({ [key]: v / 100 / (scale || 1) }, key)} keyed={keyedOf(ed, item, key)} normal={Math.round(scale * 100)} />
  );
  return (
    <>
      {own ? <>{wide('scaleX', 'Width')}{wide('scaleY', 'Height')}</>
        : <SliderRow label="Zoom" min={5} max={400} value={Math.round(scale * 100)} onChange={(v) => ed.edit({ scale: v / 100 }, 'scale')} keyed={keyedOf(ed, item, 'scale')} normal={100} />}
      <SwitchRow label="Keep the shape" on={!own} onChange={(on) => ed.edit(on ? { ...noAuto(ed.item!, 'scaleX', 'scaleY'), scaleX: undefined, scaleY: undefined } : { scaleX: 1, scaleY: 1 })} />
    </>
  );
}

/** The form and the colors of a shape. */
function ShapeForm({ ed, item, shape: s }: { ed: Editor; item: Item; shape: Shape }) {
  const set = (patch: Partial<Shape>, group?: string) => ed.edit({ shape: { ...s, ...patch } }, group && `shape-${group}`);
  const key = (name: keyof Shape) => keyedOf(ed, item, `shape.${name}`);
  return (
    <div className="panel-body">
      <header className="panel-head"><h2 className="ellipsis" title={item.name}>{item.name}</h2></header>
      <Section title="Form">
        <Row label="Shape"><Select label="Shape" value={s.kind} options={Object.entries(SHAPE_KINDS)} onChange={(kind) => set({ kind: kind as ShapeKind })} /></Row>
        <PairRow label="Size" keyed={both(key('w'), key('h'))}>
          <NumField label="Shape width" unit="px" value={Math.round(s.w)} min={1} max={4000} onChange={(w) => set({ w }, 'w')} />
          <NumField label="Shape height" unit="px" value={Math.round(s.h)} min={1} max={4000} onChange={(h) => set({ h }, 'h')} />
        </PairRow>
        {(s.kind === 'rect' || s.kind === 'bubble') && <SliderRow label="Round corners" min={0} max={100} value={Math.round(s.round)} onChange={(round) => set({ round }, 'round')} keyed={key('round')} normal={0} />}
        {(s.kind === 'polygon' || s.kind === 'star') && <SliderRow label={s.kind === 'star' ? 'Points' : 'Sides'} min={3} max={24} value={Math.round(s.sides)} onChange={(sides) => set({ sides }, 'sides')} keyed={key('sides')} />}
        {s.kind === 'star' && <SliderRow label="Inner corners" min={5} max={95} value={Math.round(s.inner)} onChange={(inner) => set({ inner }, 'inner')} keyed={key('inner')} normal={42} />}
      </Section>
      <Section title="Fill" on={s.fill} onToggle={(fill) => set({ fill })}>
        <Segmented label="Fill of the shape" options={['color', 'gradient'] as const} value={s.gradient ? 'gradient' : 'color'} render={(o) => (o === 'color' ? 'Color' : 'Gradient')}
          onChange={(kind) => (kind === 'color' ? ed.edit({ ...noAuto(item, 'shape.gradient'), shape: { ...s, gradient: undefined } }) : !s.gradient && set({ gradient: startGradient(s.color, NEW_COLORS.shape) }))} />
        {s.gradient ? <GradientField label="Shape gradient" value={s.gradient} onChange={(gradient) => set({ gradient }, 'gradient')} keyed={key('gradient')} />
          : <ColorField label="Shape color" value={s.color} onChange={(color) => set({ color }, 'color')} keyed={key('color')} />}
      </Section>
      <Section title="Line" on={s.line > 0} onToggle={(on) => ed.edit({ ...noAuto(item, 'shape.line'), shape: { ...s, line: on ? 12 : 0 } })}>
        <SliderRow label="Line width" min={1} max={200} value={Math.round(s.line)} onChange={(line) => set({ line }, 'line')} keyed={key('line')} />
        <ColorField label="Line color" value={s.lineColor} onChange={(lineColor) => set({ lineColor }, 'lineColor')} keyed={key('lineColor')} />
      </Section>
    </div>
  );
}

function ClipPanel({ ed, item }: { ed: Editor; item: Item }) {
  const picture = item.type !== 'text' && !item.shape; // what a file has, but no text and no shape
  return (
    <div className="panel-body">
      <header className="panel-head"><h2 className="ellipsis" title={item.name}>{item.name}</h2></header>
      {!picture && <TimeSection ed={ed} item={item} />}
      {/* The groups used most come first. Each one can be pinned to the top. */}
      <PinGroup name="clip">
      <Section key="transform" title="Transform" onReset={() => resetPlace(ed, ed.item!)}>
        <SizeRows ed={ed} item={item} />
        <PlaceRow ed={ed} item={item} />
        <PairRow label="Position" keyed={both(keyedOf(ed, item, 'x'), keyedOf(ed, item, 'y'))} onReset={() => ed.edit({ x: 0.5, y: 0.5 })}>
          <NumField label="Position X" unit="%" value={between(ed, item, 'x', item.x * 100, 1)} onChange={(v) => ed.edit({ x: v / 100 }, 'x')} min={-50} max={150} />
          <NumField label="Position Y" unit="%" value={between(ed, item, 'y', item.y * 100, 1)} onChange={(v) => ed.edit({ y: v / 100 }, 'y')} min={-50} max={150} />
        </PairRow>
        <SliderRow label="Rotation angle" min={-180} max={180} value={between(ed, item, 'turn', item.turn)} onChange={(turn) => ed.edit({ turn }, 'turn')} keyed={keyedOf(ed, item, 'turn')} normal={0} />
        <SliderRow label="Slant sideways" min={-60} max={60} value={between(ed, item, 'skewX', item.skewX ?? 0)} onChange={(v) => ed.edit({ skewX: v || undefined }, 'skewX')} keyed={keyedOf(ed, item, 'skewX')} normal={0} />
        <SliderRow label="Slant up" min={-60} max={60} value={between(ed, item, 'skewY', item.skewY ?? 0)} onChange={(v) => ed.edit({ skewY: v || undefined }, 'skewY')} keyed={keyedOf(ed, item, 'skewY')} normal={0} />
        {picture && (
          <Row label="Fit" keyed={keyedOf(ed, item, 'fit')}>
            <Segmented label="Fit" options={['fit', 'fill', 'stretch'] as const} value={item.fit} onChange={(fit) => ed.edit({ fit })} render={(f) => ({ fit: 'Fit', fill: 'Fill', stretch: 'Stretch' })[f]} />
          </Row>
        )}
        <Row label="Flip" tools onReset={item.flipX || item.flipY ? () => ed.edit({ flipX: false, flipY: false }) : undefined}>
          <span className="fliprow">
            <Keyable label="Flip" keyed={keyedOf(ed, item, 'flipX')}><IconButton icon="flipX" label="Flip" variant="soft" active={item.flipX} onClick={() => ed.edit({ flipX: !item.flipX })} /></Keyable>
            <Keyable label="Upside down" keyed={keyedOf(ed, item, 'flipY')}><IconButton icon="flipY" label="Upside down" variant="soft" active={item.flipY} onClick={() => ed.edit({ flipY: !item.flipY })} /></Keyable>
          </span>
        </Row>
        {picture && <CornerRow ed={ed} item={item} />}
        <AnchorSection ed={ed} item={ed.item!} />
      </Section>
      {picture && <CropSection key="crop" ed={ed} item={item} />}
      <Section key="composite" title="Composite" onReset={item.blend !== 'source-over' || item.opacity !== 1 ? () => ed.edit({ blend: 'source-over', opacity: 1 }) : undefined}>
        <Row label="Mode" keyed={keyedOf(ed, item, 'blend')} onReset={item.blend !== 'source-over' ? () => ed.edit({ blend: 'source-over' }) : undefined}>
          <Select label="Blend" value={item.blend} options={BLENDS} onChange={(blend) => ed.edit({ blend })} />
        </Row>
        <SliderRow label="Opacity" min={0} max={100} value={Math.round(item.opacity * 100)} onChange={(v) => ed.edit({ opacity: v / 100 }, 'opacity')} keyed={keyedOf(ed, item, 'opacity')} normal={100} />
      </Section>
      <Section key="transitions" title="Transitions">
        <TransitionRow ed={ed} item={item} side="tIn" label="Start" />
        <TransitionRow ed={ed} item={item} side="tOut" label="End" />
      </Section>
      {picture && <LooksSection key="looks" ed={ed} item={item} />}
      {(item.type === 'video' || item.type === 'image') && <PerspectiveSection key="perspective" ed={ed} item={item} />}
      {picture && <ShapeSection key="shape" ed={ed} item={item} />}
      {picture && <BorderSection key="border" ed={ed} item={item} />}
      {(picture || item.shape) && <ShadowSection key="shadow" ed={ed} item={item} />}
      {item.type === 'video' && <SteadySection key={`steady ${!!item.steady}`} ed={ed} item={item} />}
      {item.type === 'video' && <ScenesSection key="scenes" ed={ed} />}
      </PinGroup>
    </div>
  );
}

/** Tools that work on the file of the clip. */
function FileSection({ ed, item }: { ed: Editor; item: Item }) {
  const sound = item.type === 'audio';
  const others = ed.library.filter((m) => m.id !== item.media && m.url && (m.kind === 'audio') === sound);
  return (
    <Section title="File">
      <div className="grid2">
        {item.merged && <Button icon="unmerge" title="Brings back the single clips. Changes made to the merged clip are lost" onClick={ed.takeApart}>Take apart</Button>}
        {item.type === 'video' && <Button icon="freeze" title="Puts a still picture at the playhead" onClick={() => void ed.freeze()}>Freeze</Button>}
        {item.type !== 'image' && <Button icon="reverse" className={item.forward ? 'is-on' : ''} disabled={!!ed.working} onClick={() => void ed.reverse()}>{item.forward ? 'Play forward' : 'Reverse'}</Button>}
        <Pop label="Replace the file" className="btn btn--soft" button={<><Icon name="replace" size={16} /> Replace</>}>
          {others.length ? others.map((m) => <MenuItem key={m.id} icon={m.kind === 'audio' ? 'music' : m.kind === 'image' ? 'image' : 'film'} onClick={() => ed.replace(m.id)}>{m.name}</MenuItem>)
            : <span className="pop__title">Import another file first</span>}
        </Pop>
      </div>
    </Section>
  );
}

/* ---------- Several clips ---------- */

function ManyPanel({ ed }: { ed: Editor }) {
  const items = ed.project.items.filter((i) => ed.selection.includes(i.id));
  const seen = items.filter(isVisual);
  const heard = items.filter((i) => i.type === 'video' || i.type === 'audio');
  const first = seen[0];
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>{items.length} clips selected</h2></header>
      <div className="grid2">
        <Button icon="copy" onClick={ed.duplicate}>Duplicate</Button>
        <Button icon="trash" variant="danger" onClick={() => ed.remove()}>Delete</Button>
      </div>
      {ed.view !== 'audio' && <LayoutSection ed={ed} items={items} />}
      {ed.view !== 'audio' && <MergeSection ed={ed} />}
      {first && ed.view !== 'audio' && (
        <Section title="Picture">
          <SliderRow label="Opacity" min={0} max={100} value={Math.round(first.opacity * 100)} onChange={(v) => ed.editAll({ opacity: v / 100 }, isVisual, 'opacity')} />
          <Row label="Start">
            <Select label="Transition at the start of all" value={first.tIn?.kind ?? ''} options={transitionOptions(first.tIn?.kind)}
              onChange={(kind) => ed.editAll({ tIn: kind ? { kind, seconds: 0.6 } : null }, isVisual)} />
          </Row>
          <Row label="End">
            <Select label="Transition at the end of all" value={first.tOut?.kind ?? ''} options={transitionOptions(first.tOut?.kind)}
              onChange={(kind) => ed.editAll({ tOut: kind ? { kind, seconds: 0.6 } : null }, isVisual)} />
          </Row>
          <Button onClick={() => ed.color.useOnSelected(first)}>Use the colors of the first clip</Button>
        </Section>
      )}
      {heard[0] && <ManySound ed={ed} items={heard} />}
      <p className="hint">Drag one of them on the timeline to move all. Hold Ctrl and click to add or remove a clip.</p>
    </div>
  );
}

/* ---------- Animate ---------- */

export const EASES = [['smooth', 'Smooth'], ['linear', 'Even'], ['in', 'Slow start'], ['out', 'Slow end'], ['hold', 'Jump'], ['curve', 'Own curve']] as const satisfies readonly (readonly [Ease, string])[];
const REVEALS = [['', 'All at once'], ['letters', 'Letter by letter'], ['words', 'Word by word'], ['lines', 'Line by line']] as const;

function AnimatePanel({ ed, item }: { ed: Editor; item: Item }) {
  const length = lengthOf(item);
  const { text, loop } = item;
  /** From its own place without keyframes, so a second click does not add to the first. */
  const slow = (m: (typeof MOVES)[number]) => {
    const own = ed.item!;
    const stops = (value: (d: typeof m.from) => number): Stop[] => [{ at: 0, value: value(m.from), ease: 'linear' }, { at: length, value: value(m.to), ease: 'linear' }];
    ed.edit({ auto: { ...noAuto(own, ...POSE).auto, x: stops((d) => own.x + d.x), y: stops((d) => own.y + d.y), scale: stops((d) => own.scale * d.scale) } });
    ed.engine.pause();
    ed.engine.seek(own.at);
    ed.engine.play();
  };
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Animate</h2></header>
      <KeySection ed={ed} item={item} />
      <Section title="Slow moves">
        <div className="grid2">{MOVES.map((m) => <Button key={m.name} onClick={() => slow(m)}>{m.name}</Button>)}</div>
        <Button icon="pen" className={ed.drawing?.kind === 'path' ? 'is-on' : ''} onClick={() => ed.setDrawing(ed.drawing ? null : { kind: 'path' })}>Draw the way in the picture</Button>
        <p className="hint">Moves over the whole clip. It replaces the keyframes of its place.</p>
      </Section>
      <FollowSection ed={ed} item={item} />
      <Section title="Motion blur" onReset={item.smear || item.auto?.smear ? () => ed.edit({ ...noAuto(item, 'smear'), smear: undefined }) : undefined}>
        <SliderRow label="Strength" min={0} max={100} value={between(ed, item, 'smear', item.smear ?? 0)} onChange={(v) => ed.edit({ smear: v || undefined }, 'smear')} keyed={keyedOf(ed, item, 'smear')} />
        <p className="hint">Smears the clip while it moves, like a camera does.</p>
      </Section>
      <Section title="Repeat" on={!!loop} onToggle={(on) => ed.edit(on ? { loop: { kind: LOOPS[0].id, amount: 50, seconds: LOOPS[0].seconds } } : { ...noAuto(item, 'loop'), loop: undefined })}
        onReset={loop && (() => ed.edit({ ...noAuto(item, 'loop'), loop: undefined }))}>
        <Select label="Repeating movement" value={loop?.kind ?? ''} options={[['', 'None'], ...LOOPS.map((l) => [l.id, l.name] as const)]}
          onChange={(kind) => ed.edit({ ...noAuto(item, kind ? 'loop.seconds' : 'loop'), loop: kind ? { kind, amount: loop?.amount ?? 50, seconds: LOOPS.find((l) => l.id === kind)!.seconds } : undefined })} />
        {loop && (
          <>
            {loop.kind !== 'spin' && <SliderRow label="Strength" min={5} max={100} value={between(ed, item, 'loop.amount', loop.amount)} onChange={(amount) => ed.edit({ loop: { ...loop, amount } }, 'loop-amount')} keyed={keyedOf(ed, item, 'loop.amount')} />}
            <SliderRow label="Round s" min={0.2} max={10} step={0.1} value={between(ed, item, 'loop.seconds', loop.seconds, 1)} onChange={(seconds) => ed.edit({ loop: { ...loop, seconds } }, 'loop-seconds')} keyed={keyedOf(ed, item, 'loop.seconds')} />
          </>
        )}
      </Section>
      {text && (
        <Section title="Letters">
          <Select label="How the text appears" value={text.reveal?.kind ?? ''} options={REVEALS}
            onChange={(kind) => ed.edit({ text: { ...text, reveal: kind ? { kind: kind as 'letters', seconds: text.reveal?.seconds ?? Math.min(1.5, length) } : undefined } })} />
          {text.reveal && <SliderRow label="Seconds" min={0.1} max={Math.max(0.2, Math.min(10, Math.round(length * 10) / 10))} step={0.1} value={text.reveal.seconds} onChange={(seconds) => ed.edit({ text: { ...text, reveal: { ...text.reveal!, seconds } } }, 'reveal')} />}
        </Section>
      )}
    </div>
  );
}

function KeySection({ ed, item }: { ed: Editor; item: Item }) {
  const time = useTimeIf(ed.engine, true);
  const keys = keyTimes(item).filter((at) => at > -KEY_NEAR && at < lengthOf(item) + KEY_NEAR);
  const now = stopsAt(item, time)[0];
  const whole = isPosed(item, time);
  const into = time - item.at;
  const go = (at?: number) => { if (at !== undefined) { ed.engine.pause(); ed.engine.seek(item.at + clamp(at, 0, lengthOf(item) - 1e-3)); } };
  return (
    <Section title="Keyframes" onReset={item.auto ? () => ed.change((p) => updateItem(p, item.id, { ...item, auto: undefined })) : undefined}>
      <div className="keybar">
        <IconButton icon="skipBack" label="Keyframe before" size={14} disabled={!keys.some((at) => at < into - KEY_NEAR)} onClick={() => go(keys.filter((at) => at < into - KEY_NEAR).at(-1))} />
        <Button icon="key" className={whole ? 'is-on' : ''} onClick={ed.toggleKey}>{whole ? 'Remove keyframe' : 'Add keyframe'}</Button>
        <IconButton icon="skipFwd" label="Next keyframe" size={14} disabled={!keys.some((at) => at > into + KEY_NEAR)} onClick={() => go(keys.find((at) => at > into + KEY_NEAR))} />
      </div>
      {now && (
        <Row label="To the next">
          <Select label="Speed to the next keyframe" options={EASES} value={now.ease}
            onChange={(ease) => ed.edit(setEase(item, time, { ease: ease as Ease }))} />
        </Row>
      )}
      {now?.ease === 'curve' && <CurveBox label="Speed curve to the next keyframe" value={now.curve ?? CURVE} onChange={(curve) => ed.edit(setEase(item, time, { curve }), 'ease-curve')} />}
      <p className="hint">{keys.length ? 'Move the playhead, then change a value that has keyframes. It goes from one keyframe to the next.' : 'Add a keyframe, move the playhead, then move or resize the clip in the picture. The diamond next to a value sets one for that value only.'}</p>
    </Section>
  );
}

const transitionOptions = (now?: string) => [['', 'None'] as const, ...allMoves(now).map((t) => [t.id, t.name] as const)];
function TransitionRow({ ed, item, side, label }: { ed: Editor; item: Item; side: 'tIn' | 'tOut'; label: string }) {
  usePlugins();
  const now = item[side];
  const most = Math.max(SHORTEST, Math.min(5, Math.round(lengthOf(item) * 10) / 10));
  return (
    <Row label={label}>
      <Select label={`Transition at the ${label.toLowerCase()}`} value={now?.kind ?? ''} options={transitionOptions(now?.kind)}
        onChange={(kind) => (kind ? ed.addTransition(kind, side) : ed.edit({ [side]: null }))} />
      {now && <SliderRow label="Seconds" min={0.1} max={most} step={0.1} value={Math.min(most, now.seconds)} onChange={(seconds) => ed.edit({ [side]: { ...now, seconds } }, side)} />}
    </Row>
  );
}

export function TimeSection({ ed, item, children }: { ed: Editor; item: Item; children?: ReactNode }) {
  const hasSpeed = item.type === 'video' || item.type === 'audio';
  const speed: Keyed = { state: rampPointAt(item, ed.engine.time) ? 'here' : item.ramp ? 'other' : 'none', toggle: ed.toggleRamp };
  return (
    <Section title="Time" onReset={hasSpeed ? () => { ed.setRamp(null); ed.setSpeed(1); } : undefined}>
      <div className="grid2">
        <NumField label="Start time" caption="Starts at" unit="s" step={0.1} min={0} value={item.at}
          onChange={(at) => ed.change((p) => placeItem(p, { ...item, at }), `${item.id}:at`)} />
        <NumField label="Length" caption="Length" unit="s" step={0.1} min={SHORTEST} value={lengthOf(item)}
          onChange={(v) => ed.change((p) => trimItem(p, item.id, 'r', item.at + v), `${item.id}:length`)} />
      </div>
      {children}
      {hasSpeed && <SliderRow label="Speed ×" min={0.25} max={4} step={0.05} value={Math.round((item.ramp ? speedAt(item, clamp(ed.engine.time - item.at, 0, lengthOf(item))) : item.speed) * 100) / 100} onChange={ed.changeSpeed} keyed={speed} />}
      {hasSpeed && <RampRow ed={ed} item={item} />}
    </Section>
  );
}

const RAMP_OPTIONS = [['', 'Even'], ...RAMPS.map((r) => [r.id, r.name] as const)] as const;
/** A speed that changes inside the clip. The diamond of the speed sets a point. The names of the points tell where they are. */
function RampRow({ ed, item }: { ed: Editor; item: Item }) {
  const long = item.end - item.start;
  const points = item.ramp?.map((r) => ({ at: (r.at - item.start) / long, speed: r.speed })) ?? [];
  // One of the ready-made curves: the same places, and faster and slower at the same ones.
  const turns = (list: readonly { speed: number }[], i: number) => (i ? Math.sign(list[i].speed - list[i - 1].speed) : 0);
  const kind = points.length ? RAMPS.find((r) => r.points.length === points.length && r.points.every((q, i) => Math.abs(q.at - points[i].at) < 0.01 && turns(r.points, i) === turns(points, i)))?.id ?? 'own' : '';
  return (
    <>
      <Row label="Speed curve">
        <Select label="Speed curve" value={kind} options={kind === 'own' ? [...RAMP_OPTIONS, ['own', 'Own points']] : RAMP_OPTIONS}
          onChange={(id) => { if (id !== 'own') ed.setRamp(RAMPS.find((r) => r.id === id)?.points ?? null); }} />
      </Row>
      {points.map((r, i) => (
        <SliderRow key={i} label={`At ${Math.round(r.at * 1000) / 10}% ×`} min={0.1} max={8} step={0.1} value={r.speed}
          onChange={(speed) => ed.setRamp(points.map((q, k) => (k === i ? { ...q, speed } : q)))} />
      ))}
      {kind === 'own' && <p className="hint">Each row is a point of the clip: 0% is its start, 100% its end. "Speed ×" changes the speed at the playhead, and its diamond takes that point away.{points.some((r) => r.at < -1e-3 || r.at > 1.001) && ' Points below 0% or above 100% lie in a part that is cut off.'}</p>}
    </>
  );
}

/* ---------- Typography ---------- */

const CASES = ['none', 'uppercase', 'lowercase', 'capitalize'] as const;
const CASE_LABEL = { none: '-', uppercase: 'AG', lowercase: 'ag', capitalize: 'Ag' };
const ALIGN_ICON = { left: 'alignLeft', center: 'alignCenter', right: 'alignRight' };
const WEIGHTS = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold']] as const;

const SPOKEN = [['', 'Like the others'], ['color', 'Own color'], ['karaoke', 'Karaoke: fills up'], ['box', 'Colored box'], ['grow', 'Bigger'], ['one', 'Only this word'], ['show', 'Comes when it is said'], ['phrase', 'Its whole phrase'], ['keys', 'Only the keywords']] as const;

function TypographyPanel({ ed, item, text: t }: { ed: Editor; item: Item; text: TextStyle }) {
  const set = (patch: Partial<TextStyle>, group?: string) => ed.edit({ text: { ...t, ...patch } }, group);
  return (
    <div className="panel-body">
      <header className="panel-head">
        <h2>Typography</h2>
        <button type="button" className="link" onClick={() => ed.edit({ ...noAuto(item, 'text'), text: { ...TEXT, content: t.content } })}>Reset</button>
      </header>
      <textarea className="textarea" rows={3} aria-label="Text" value={t.content} onChange={(e) => set({ content: e.target.value }, 'content')} />
      {item.caption && captionsOf(ed.project).length > 1 && (
        <Button icon="captions" onClick={() => { ed.change((p) => styleCaptions(p, item)); ed.say('All captions look like this one now', true); }}>Use this look for all captions</Button>
      )}
      <div className="form">
        <Row label="Text">
          <Select label="Font" value={t.font} fonts options={FONTS.map((f) => [f, f] as const)} onChange={(font) => set({ font })} keyed={keyedOf(ed, item, 'text.font')} />
          <div className="grid3">
            <NumField label="Size" caption="Size" min={8} max={600} value={between(ed, item, 'text.size', t.size)} onChange={(size) => set({ size }, 'size')} keyed={keyedOf(ed, item, 'text.size')} />
            <NumField label="Spacing" caption="Spacing" min={-20} max={100} value={between(ed, item, 'text.spacing', t.spacing, 1)} onChange={(spacing) => set({ spacing }, 'spacing')} keyed={keyedOf(ed, item, 'text.spacing')} />
            <NumField label="Line height" caption="Height" min={0.5} max={4} step={0.1} value={between(ed, item, 'text.height', t.height, 1)} onChange={(height) => set({ height }, 'height')} keyed={keyedOf(ed, item, 'text.height')} />
          </div>
        </Row>
        <Row label="Weight"><Select label="Weight" value={String(clamp(Math.round(t.weight / 100), 3, 8) * 100)} options={WEIGHTS} onChange={(v) => set({ weight: Number(v) })} keyed={keyedOf(ed, item, 'text.weight')} /></Row>
        <Row label="Align">
          <Segmented label="Align" options={['left', 'center', 'right'] as const} value={t.align} onChange={(align) => set({ align })} render={(o) => <Icon name={ALIGN_ICON[o]} size={15} />} keyed={keyedOf(ed, item, 'text.align')} />
        </Row>
        <Row label="Case"><Segmented label="Case" options={CASES} value={t.textCase} onChange={(textCase) => set({ textCase })} render={(o) => CASE_LABEL[o]} keyed={keyedOf(ed, item, 'text.textCase')} /></Row>
        <Row label="Position">
          <PlaceRow ed={ed} item={item} />
          <div className="grid3">
            <NumField label="Position X" unit="x" value={Math.round(item.x * 1000) / 10} min={-50} max={150} onChange={(v) => ed.edit({ x: v / 100 }, 'x')} keyed={keyedOf(ed, item, 'x')} />
            <NumField label="Position Y" unit="y" value={Math.round(item.y * 1000) / 10} min={-50} max={150} onChange={(v) => ed.edit({ y: v / 100 }, 'y')} keyed={keyedOf(ed, item, 'y')} />
            <NumField label="Turn" unit="°" value={between(ed, item, 'turn', item.turn)} min={-180} max={180} onChange={(turn) => ed.edit({ turn }, 'turn')} keyed={keyedOf(ed, item, 'turn')} />
          </div>
        </Row>
        <Row label="Fill">
          <Segmented label="Fill of the text" options={['color', 'gradient'] as const} value={t.gradient ? 'gradient' : 'color'} render={(o) => (o === 'color' ? 'Color' : 'Gradient')}
            onChange={(kind) => (kind === 'color' ? ed.edit({ ...noAuto(item, 'text.gradient'), text: { ...t, gradient: undefined } }) : !t.gradient && set({ gradient: startGradient(t.color, NEW_COLORS.shape) }))} />
          {t.gradient && <GradientField label="Text gradient" value={t.gradient} onChange={(gradient) => set({ gradient }, 'gradient')} keyed={keyedOf(ed, item, 'text.gradient')} />}
        </Row>
        <Row label={t.gradient ? 'Opacity' : 'Color'}>
          <div className="colorline">
            {!t.gradient && <ColorField label="Text color" value={t.color} onChange={(color) => set({ color }, 'color')} keyed={keyedOf(ed, item, 'text.color')} />}
            <NumField label="Text opacity" unit="%" min={0} max={100} value={between(ed, item, 'text.colorAlpha', t.colorAlpha)} onChange={(colorAlpha) => set({ colorAlpha }, 'colorAlpha')} keyed={keyedOf(ed, item, 'text.colorAlpha')} />
          </div>
        </Row>
        <Row label="Box"><Optional value={t.back} label="Box color" start={NEW_COLORS.edge} onChange={(back, group) => set({ back }, group)} keyed={keyedOf(ed, item, 'text.back')} /></Row>
        <Row label="Border">
          <Optional value={t.border} label="Border color" start={NEW_COLORS.edge} onChange={(border, group) => set({ border }, group)} keyed={keyedOf(ed, item, 'text.border')} />
          {t.border && <NumField label="Border width" unit="px" min={0} max={60} value={between(ed, item, 'text.borderWidth', t.borderWidth, 1)} onChange={(borderWidth) => set({ borderWidth }, 'borderWidth')} keyed={keyedOf(ed, item, 'text.borderWidth')} />}
        </Row>
        <Row label="Shadow">
          <div className="colorline">
            <ColorField label="Shadow color" value={t.shadow} onChange={(shadow) => set({ shadow }, 'shadow')} keyed={keyedOf(ed, item, 'text.shadow')} />
            <NumField label="Shadow strength" unit="%" min={0} max={100} value={between(ed, item, 'text.shadowAlpha', t.shadowAlpha)} onChange={(shadowAlpha) => set({ shadowAlpha }, 'shadowAlpha')} keyed={keyedOf(ed, item, 'text.shadowAlpha')} />
          </div>
        </Row>
      </div>
      <Section title="Lines and words" closed onReset={t.bar || t.rest || t.spoken || item.auto?.['text.bar'] ? () => ed.edit({ ...noAuto(item, 'text.bar', 'text.rest', 'text.spoken'), text: { ...t, bar: undefined, rest: undefined, spoken: undefined } }) : undefined}>
        <Row label="Side line"><Optional value={t.bar ?? null} label="Side line" start={NEW_COLORS.shape} onChange={(bar, group) => set({ bar }, group)} keyed={keyedOf(ed, item, 'text.bar')} /></Row>
        <Row label="Next lines">
          <Optional value={t.rest?.color ?? null} label="Color of the next lines" start={t.color} onChange={(color, group) => set({ rest: color ? { size: t.rest?.size ?? 60, color } : undefined }, group)} keyed={t.rest && keyedOf(ed, item, 'text.rest.color')} />
          {t.rest && <NumField label="Size of the next lines" unit="%" min={20} max={200} value={between(ed, item, 'text.rest.size', t.rest.size)} onChange={(size) => set({ rest: { ...t.rest!, size } }, 'rest-size')} keyed={keyedOf(ed, item, 'text.rest.size')} />}
        </Row>
        <Row label="Said word">
          <Select label="Said word" value={t.spoken?.kind ?? ''} options={SPOKEN} onChange={(kind) => set({ spoken: kind ? { kind: kind as NonNullable<TextStyle['spoken']>['kind'], color: t.spoken?.color ?? NEW_COLORS.shape } : undefined })} />
          {t.spoken && t.spoken.kind !== 'one' && <ColorField label="Color of the said word" value={t.spoken.color} onChange={(color) => set({ spoken: { ...t.spoken!, color } }, 'spoken')} keyed={keyedOf(ed, item, 'text.spoken.color')} />}
        </Row>
      </Section>
    </div>
  );
}

/** A color that can be missing: "Add" puts it there, the cross takes it away. Between two keyframes with a color it blends, from and to a missing one it jumps. */
function Optional({ value, label, start, onChange, keyed }: { value: string | null; label: string; start: string; onChange(v: string | null, group?: string): void; keyed?: Keyed }) {
  if (!value) return <Keyable label={label} keyed={keyed}><button type="button" className="addline" aria-label={`Add ${label.toLowerCase()}`} onClick={() => onChange(start)}>Add <Icon name="plus" size={14} /></button></Keyable>;
  return (
    <div className="optional">
      <ColorField label={label} value={value} onChange={(v) => onChange(v, label)} keyed={keyed} />
      <IconButton icon="x" label={`Remove ${label.toLowerCase()}`} size={14} onClick={() => onChange(null)} />
    </div>
  );
}
