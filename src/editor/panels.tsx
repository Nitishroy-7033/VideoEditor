// Inspector panels for the selected clip. The same ones show in the desktop right panel and the phone's bottom sheet.
import { Icon } from '../components/Icon';
import { BLENDS, EFFECTS, EQ_PRESETS, FILTERS, FONTS, lookCss, LOOPS, MASKS, MOVES, NEW_COLORS, RAMPS, TEXT, TRANSITIONS } from '../data/catalog';
import { captionsOf, styleCaptions } from '../model/captions';
import {
  clamp, endOf, isVisual, KEY_NEAR, keyAt, lengthOf, NO_ADJUST, noAuto, placeItem, posed, RATIOS, SHORTEST, trimItem,
  type Adjust, type Ease, type Eq, type Item, type Mask, type Project, type TextStyle,
} from '../model/project';
import { Button, ColorField, IconButton, MenuItem, NumField, Pop, Row, Section, Segmented, Select, SliderRow, SwitchRow } from './ui';
import { CHROMA, keyedOf, tc, useTimeIf, type Editor, type Tab, type View } from './useEditor';

/** What each screen is for. Its panel shows only these tabs. A clip that has none of them shows all of its own. */
const TABS_OF: Record<View, readonly Tab[]> = {
  edit: ['text', 'effect', 'clip', 'move', 'audio'], audio: ['audio'], color: ['adjust'], effects: ['effect', 'cutout', 'move'], export: ['text', 'effect', 'clip', 'move', 'audio'],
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
  const sound = ['volume', 'audio', 'Sound'] as const;
  const move = ['key', 'move', 'Animate'] as const;
  const cutout = ['mask', 'cutout', 'Cutout'] as const;
  switch (item?.type) {
    case 'video': return [clip, move, cutout, adjust, sound];
    case 'image': return [clip, move, cutout, adjust];
    case 'text': return [['text', 'text', 'Typography'], clip, move, adjust];
    case 'audio': return [sound];
    case 'effect': return [['sparkles', 'effect', 'Effect']];
    default: return [];
  }
}

export function Inspector({ ed, tab }: { ed: Editor; tab: Tab }) {
  const { item: plain } = ed;
  // With keyframes the numbers change while the video plays.
  const time = useTimeIf(ed.engine, !!plain?.keys?.length || !!plain?.auto);
  if (!plain) return <ScenePanel ed={ed} />;
  if (ed.selection.length > 1) return <ManyPanel ed={ed} />;
  const item = posed(plain, time);
  const tabs = tabsFor(item);
  const own = tabs.some(([, id]) => id === tab) ? tab : tabs[0][1];
  const locked = ed.project.tracks.find((t) => t.id === item.track)?.locked;
  return (
    <fieldset className="panel-lock" disabled={locked} key={item.id}>
      {locked && <p className="note">This layer is locked. Unlock it on the timeline to change this clip.</p>}
      {own === 'clip' && <ClipPanel ed={ed} item={item} />}
      {own === 'move' && <AnimatePanel ed={ed} item={item} />}
      {own === 'cutout' && <CutoutPanel ed={ed} item={item} />}
      {own === 'adjust' && <AdjustPanel ed={ed} item={item} />}
      {own === 'text' && item.text && <TypographyPanel ed={ed} item={item} text={item.text} />}
      {own === 'audio' && <SoundPanel ed={ed} item={item} />}
      {own === 'effect' && item.effect && <EffectPanel ed={ed} item={item} effect={item.effect} />}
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
    </div>
  );
}

export function ScenePanel({ ed }: { ed: Editor }) {
  const { background } = ed.project;
  const set = (patch: Partial<Project['background']>, group?: string) => ed.change((p) => ({ ...p, background: { ...p.background, ...patch } }), group);
  const fitAll = (fit: Item['fit']) => ed.change((p) => ({ ...p, items: p.items.map((i) => (i.type === 'video' || i.type === 'image' ? { ...i, fit, x: 0.5, y: 0.5, scale: 1, keys: undefined } : i)) }));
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
        <Segmented label="Background" options={['color', 'blur'] as const} value={background.kind} onChange={(kind) => set({ kind })}
          render={(k) => (k === 'color' ? 'Color' : 'Blurred clip')} />
        {background.kind === 'color' && <ColorField label="Background color" value={background.color} onChange={(color) => set({ color }, 'background')} />}
      </Section>
      <p className="hint">Select a clip on the timeline or in the picture to change it.</p>
    </div>
  );
}

/* ---------- Clip ---------- */

function ClipPanel({ ed, item }: { ed: Editor; item: Item }) {
  const crop = (side: keyof Item['crop'], other: keyof Item['crop']) => (v: number) =>
    ed.edit({ crop: { ...item.crop, [side]: clamp(v / 100, 0, 0.95 - item.crop[other]) } }, `crop-${side}`);
  const picture = item.type !== 'text';
  return (
    <div className="panel-body">
      <header className="panel-head"><h2 className="ellipsis" title={item.name}>{item.name}</h2></header>
      <TimeSection ed={ed} item={item} />
      {picture && <FileSection ed={ed} item={item} />}
      <Section title="Place" onReset={() => ed.edit({ x: 0.5, y: 0.5, scale: 1, turn: 0, flipX: false, flipY: false, fit: 'fit' })}>
        <div className="grid2">
          <NumField label="Position X" unit="x %" value={item.x * 100} onChange={(v) => ed.edit({ x: v / 100 }, 'x')} min={-50} max={150} />
          <NumField label="Position Y" unit="y %" value={item.y * 100} onChange={(v) => ed.edit({ y: v / 100 }, 'y')} min={-50} max={150} />
        </div>
        <SliderRow label="Size" min={5} max={400} value={Math.round(item.scale * 100)} onChange={(v) => ed.edit({ scale: v / 100 }, 'scale')} />
        <SliderRow label="Turn" min={-180} max={180} value={item.turn} onChange={(turn) => ed.edit({ turn }, 'turn')} />
        {picture && (
          <Segmented label="Fit" options={['fit', 'fill'] as const} value={item.fit} onChange={(fit) => ed.edit({ fit })}
            render={(f) => (f === 'fit' ? 'Fit in scene' : 'Fill scene')} />
        )}
        <div className="grid2">
          <Button icon="flipX" className={item.flipX ? 'is-on' : ''} onClick={() => ed.edit({ flipX: !item.flipX })}>Flip</Button>
          <Button icon="flipY" className={item.flipY ? 'is-on' : ''} onClick={() => ed.edit({ flipY: !item.flipY })}>Upside down</Button>
        </div>
      </Section>
      {picture && (
        <Section title="Crop" onReset={() => ed.edit({ crop: { l: 0, t: 0, r: 0, b: 0 } })}>
          <SliderRow label="Left" min={0} max={90} value={Math.round(item.crop.l * 100)} onChange={crop('l', 'r')} />
          <SliderRow label="Right" min={0} max={90} value={Math.round(item.crop.r * 100)} onChange={crop('r', 'l')} />
          <SliderRow label="Top" min={0} max={90} value={Math.round(item.crop.t * 100)} onChange={crop('t', 'b')} />
          <SliderRow label="Bottom" min={0} max={90} value={Math.round(item.crop.b * 100)} onChange={crop('b', 't')} />
        </Section>
      )}
      <Section title="Blend">
        <Select label="Blend" value={item.blend} options={BLENDS} onChange={(blend) => ed.edit({ blend })} />
        <SliderRow label="Opacity" min={0} max={100} value={Math.round(item.opacity * 100)} onChange={(v) => ed.edit({ opacity: v / 100 }, 'opacity')} />
      </Section>
      <Section title="Transitions">
        <TransitionRow ed={ed} item={item} side="tIn" label="Start" />
        <TransitionRow ed={ed} item={item} side="tOut" label="End" />
      </Section>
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
      {first && (
        <Section title="Picture">
          <SliderRow label="Opacity" min={0} max={100} value={Math.round(first.opacity * 100)} onChange={(v) => ed.editAll({ opacity: v / 100 }, isVisual, 'opacity')} />
          <Row label="Start">
            <Select label="Transition at the start of all" value={first.tIn?.kind ?? ''} options={TRANSITION_OPTIONS}
              onChange={(kind) => ed.editAll({ tIn: kind ? { kind, seconds: 0.6 } : null }, isVisual)} />
          </Row>
          <Row label="End">
            <Select label="Transition at the end of all" value={first.tOut?.kind ?? ''} options={TRANSITION_OPTIONS}
              onChange={(kind) => ed.editAll({ tOut: kind ? { kind, seconds: 0.6 } : null }, isVisual)} />
          </Row>
          <Button onClick={() => { ed.editAll({ adjust: first.adjust, wheels: first.wheels, filter: first.filter, filterAmount: first.filterAmount }, isVisual); ed.say('Colors copied to all selected clips', true); }}>Use the colors of the first clip</Button>
        </Section>
      )}
      {heard[0] && (
        <Section title="Sound">
          <SliderRow label="Volume %" min={0} max={200} value={Math.round(heard[0].volume * 100)} onChange={(v) => ed.editAll({ volume: v / 100 }, (i) => heard.some((h) => h.id === i.id), 'volume')} />
        </Section>
      )}
      <p className="hint">Drag one of them on the timeline to move all. Hold Ctrl and click to add or remove a clip.</p>
    </div>
  );
}

/* ---------- Animate ---------- */

const EASES = [['smooth', 'Smooth'], ['linear', 'Even'], ['in', 'Slow start'], ['out', 'Slow end'], ['hold', 'Jump']] as const satisfies readonly (readonly [Ease, string])[];
const REVEALS = [['', 'All at once'], ['letters', 'Letter by letter'], ['words', 'Word by word'], ['lines', 'Line by line']] as const;

function AnimatePanel({ ed, item }: { ed: Editor; item: Item }) {
  const length = lengthOf(item);
  const { text, loop } = item;
  /** From its own place without keyframes, so a second click does not add to the first. */
  const slow = (m: (typeof MOVES)[number]) => {
    const own = ed.item!;
    const base = { x: own.x, y: own.y, scale: own.scale, turn: own.turn, opacity: own.opacity };
    const key = (at: number, d: typeof m.from) => ({ ...base, at, x: base.x + d.x, y: base.y + d.y, scale: base.scale * d.scale, ease: 'linear' as const });
    ed.edit({ keys: [key(0, m.from), key(length, m.to)] });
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
        <p className="hint">Moves over the whole clip. It replaces the keyframes.</p>
      </Section>
      <Section title="Repeat" onReset={loop && (() => ed.edit({ loop: undefined }))}>
        <Select label="Repeating movement" value={loop?.kind ?? ''} options={[['', 'None'], ...LOOPS.map((l) => [l.id, l.name] as const)]}
          onChange={(kind) => ed.edit({ loop: kind ? { kind, amount: loop?.amount ?? 50, seconds: LOOPS.find((l) => l.id === kind)!.seconds } : undefined })} />
        {loop && (
          <>
            {loop.kind !== 'spin' && <SliderRow label="Strength" min={5} max={100} value={loop.amount} onChange={(amount) => ed.edit({ loop: { ...loop, amount } }, 'loop-amount')} />}
            <SliderRow label="One round s" min={0.2} max={10} step={0.1} value={loop.seconds} onChange={(seconds) => ed.edit({ loop: { ...loop, seconds } }, 'loop-seconds')} />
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
  const keys = (item.keys ?? []).filter((k) => k.at > -KEY_NEAR && k.at < lengthOf(item) + KEY_NEAR);
  const now = keyAt(item, time);
  const into = time - item.at;
  const go = (k?: { at: number }) => { if (k) { ed.engine.pause(); ed.engine.seek(item.at + clamp(k.at, 0, lengthOf(item) - 1e-3)); } };
  return (
    <Section title="Keyframes" onReset={item.keys?.length ? () => ed.edit({ keys: undefined, x: item.x, y: item.y, scale: item.scale, turn: item.turn, opacity: item.opacity }) : undefined}>
      <div className="keybar">
        <IconButton icon="skipBack" label="Keyframe before" size={14} disabled={!keys.some((k) => k.at < into - KEY_NEAR)} onClick={() => go(keys.filter((k) => k.at < into - KEY_NEAR).at(-1))} />
        <Button icon="key" className={now ? 'is-on' : ''} onClick={ed.toggleKey}>{now ? 'Remove keyframe' : 'Add keyframe'}</Button>
        <IconButton icon="skipFwd" label="Next keyframe" size={14} disabled={!keys.some((k) => k.at > into + KEY_NEAR)} onClick={() => go(keys.find((k) => k.at > into + KEY_NEAR))} />
      </div>
      {now && (
        <Row label="To the next">
          <Select label="Speed to the next keyframe" options={EASES} value={now.ease}
            onChange={(ease) => ed.edit({ keys: item.keys!.map((k) => (k === now ? { ...k, ease: ease as Ease } : k)) })} />
        </Row>
      )}
      <p className="hint">{keys.length ? 'Move the playhead, then change place, size, turn or opacity. The clip moves from one keyframe to the next.' : 'Add a keyframe, move the playhead, then move or resize the clip in the picture.'}</p>
    </Section>
  );
}

/* ---------- Cutout ---------- */

const FULL_MASK: Mask = { shape: 'circle', x: 0.5, y: 0.5, w: 0.7, h: 0.7, turn: 0, feather: 0, invert: false };

function CutoutPanel({ ed, item }: { ed: Editor; item: Item }) {
  const { chroma, mask } = item;
  const picking = ed.picking === 'chroma';
  const setMask = (patch: Partial<Mask>, group?: string) => ed.edit({ mask: { ...(mask ?? FULL_MASK), ...patch } }, group);
  const media = ed.media.find((m) => m.id === item.media);
  const choose = (shape: string) => {
    if (mask) return setMask({ shape });
    // Round shapes start really round, not as wide as the picture.
    const r = media && media.height ? (media.width * (1 - item.crop.l - item.crop.r)) / (media.height * (1 - item.crop.t - item.crop.b)) : 1;
    const size = shape === 'rect' || shape === 'round' || shape === 'half' ? { w: 0.8, h: 0.8 } : r > 1 ? { w: 0.8 / r, h: 0.8 } : { w: 0.8, h: 0.8 * r };
    setMask({ shape, ...size });
  };
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Cutout</h2></header>
      <Section title="Green screen" onReset={chroma && (() => { ed.setPicking(false); ed.edit({ chroma: undefined }); })}>
        <SwitchRow label="Remove one color" on={!!chroma} onChange={(on) => { ed.setPicking(false); ed.edit({ chroma: on ? CHROMA : undefined }); }} />
        {chroma && (
          <>
            <div className="optional">
              <ColorField label="Color to remove" value={chroma.color} onChange={(color) => ed.edit({ chroma: { ...chroma, color } }, 'chroma-color')} />
              <IconButton icon="dropper" label="Pick the color in the picture" size={15} active={picking} onClick={() => ed.setPicking(picking ? false : 'chroma')} />
            </div>
            {picking && <p className="hint">Click the background in the picture.</p>}
            <SliderRow label="Strength" min={0} max={100} value={chroma.amount} onChange={(amount) => ed.edit({ chroma: { ...chroma, amount } }, 'chroma-amount')} />
            <SliderRow label="Soft edge" min={0} max={100} value={chroma.soft} onChange={(soft) => ed.edit({ chroma: { ...chroma, soft } }, 'chroma-soft')} />
            <SliderRow label="Color on edges" min={0} max={100} value={chroma.spill} onChange={(spill) => ed.edit({ chroma: { ...chroma, spill } }, 'chroma-spill')} />
          </>
        )}
      </Section>
      <Section title="Mask" onReset={mask && (() => ed.edit({ ...noAuto(item, 'mask'), mask: undefined }))}>
        <Select label="Mask shape" value={mask?.shape ?? ''} options={[['', 'None'], ...MASKS]} onChange={(shape) => (shape ? choose(shape) : ed.edit({ mask: undefined }))} />
        {mask && (
          <>
            <SliderRow label="Left / right" min={0} max={100} value={Math.round(mask.x * 100)} onChange={(v) => setMask({ x: v / 100 }, 'mask-x')} keyed={keyedOf(ed, item, 'mask.x')} />
            <SliderRow label="Up / down" min={0} max={100} value={Math.round(mask.y * 100)} onChange={(v) => setMask({ y: v / 100 }, 'mask-y')} keyed={keyedOf(ed, item, 'mask.y')} />
            {mask.shape !== 'half' && (
              <>
                <SliderRow label="Width" min={5} max={200} value={Math.round(mask.w * 100)} onChange={(v) => setMask({ w: v / 100 }, 'mask-w')} keyed={keyedOf(ed, item, 'mask.w')} />
                <SliderRow label="Height" min={5} max={200} value={Math.round(mask.h * 100)} onChange={(v) => setMask({ h: v / 100 }, 'mask-h')} keyed={keyedOf(ed, item, 'mask.h')} />
              </>
            )}
            <SliderRow label="Turn" min={-180} max={180} value={mask.turn} onChange={(turn) => setMask({ turn }, 'mask-turn')} keyed={keyedOf(ed, item, 'mask.turn')} />
            <SliderRow label="Soft edge" min={0} max={100} value={mask.feather} onChange={(feather) => setMask({ feather }, 'mask-feather')} keyed={keyedOf(ed, item, 'mask.feather')} />
            <SwitchRow label="Show the outside" on={mask.invert} onChange={(invert) => setMask({ invert })} />
          </>
        )}
      </Section>
    </div>
  );
}

const TRANSITION_OPTIONS = [['', 'None'] as const, ...TRANSITIONS.map((t) => [t.id, t.name] as const)];
function TransitionRow({ ed, item, side, label }: { ed: Editor; item: Item; side: 'tIn' | 'tOut'; label: string }) {
  const now = item[side];
  const most = Math.max(SHORTEST, Math.min(5, Math.round(lengthOf(item) * 10) / 10));
  return (
    <Row label={label}>
      <Select label={`Transition at the ${label.toLowerCase()}`} value={now?.kind ?? ''} options={TRANSITION_OPTIONS}
        onChange={(kind) => (kind ? ed.addTransition(kind, side) : ed.edit({ [side]: null }))} />
      {now && <SliderRow label="Seconds" min={0.1} max={most} step={0.1} value={Math.min(most, now.seconds)} onChange={(seconds) => ed.edit({ [side]: { ...now, seconds } }, side)} />}
    </Row>
  );
}

function TimeSection({ ed, item }: { ed: Editor; item: Item }) {
  const hasSpeed = item.type === 'video' || item.type === 'audio';
  return (
    <Section title="Time" onReset={hasSpeed ? () => { ed.setRamp(null); ed.setSpeed(1); } : undefined}>
      <div className="grid2">
        <NumField label="Start time" caption="Starts at" unit="s" step={0.1} min={0} value={item.at}
          onChange={(at) => ed.change((p) => placeItem(p, { ...item, at }), `${item.id}:at`)} />
        <NumField label="Length" caption="Length" unit="s" step={0.1} min={SHORTEST} value={lengthOf(item)}
          onChange={(v) => ed.change((p) => trimItem(p, item.id, 'r', item.at + v), `${item.id}:length`)} />
      </div>
      {hasSpeed && <SliderRow label="Speed ×" min={0.25} max={4} step={0.05} value={item.speed} onChange={ed.setSpeed} />}
      {hasSpeed && <RampRow ed={ed} item={item} />}
    </Section>
  );
}

const RAMP_OPTIONS = [['', 'Even'], ...RAMPS.map((r) => [r.id, r.name] as const)] as const;
/** A speed that changes inside the clip. The names of the points tell where they are. */
function RampRow({ ed, item }: { ed: Editor; item: Item }) {
  const long = item.end - item.start;
  const points = item.ramp?.map((r) => ({ at: (r.at - item.start) / long, speed: r.speed })) ?? [];
  const kind = points.length ? RAMPS.find((r) => r.points.length === points.length && r.points.every((q, i) => Math.abs(q.at - points[i].at) < 0.01))?.id ?? 'own' : '';
  return (
    <>
      <Row label="Speed curve">
        <Select label="Speed curve" value={kind} options={kind === 'own' ? [...RAMP_OPTIONS, ['own', 'From before the cut']] : RAMP_OPTIONS}
          onChange={(id) => ed.setRamp(RAMPS.find((r) => r.id === id)?.points ?? null)} />
      </Row>
      {points.map((r, i) => (
        <SliderRow key={i} label={`At ${Math.round(clamp(r.at, 0, 1) * 100)}% ×`} min={0.1} max={8} step={0.1} value={r.speed}
          onChange={(speed) => ed.setRamp(points.map((q, k) => (k === i ? { ...q, speed } : q)))} />
      ))}
    </>
  );
}

/* ---------- Adjust ---------- */

function AdjustPanel({ ed, item }: { ed: Editor; item: Item }) {
  const a = item.adjust;
  const slider = (key: keyof Adjust, label: string, rest: { min?: number; max?: number; tone?: 'temp' | 'tint' | 'hue' } = {}) => (
    <SliderRow label={label} value={a[key]} onChange={(v) => ed.edit({ adjust: { ...a, [key]: v } }, `adjust-${key}`)} keyed={keyedOf(ed, item, `adjust.${key}`)} {...rest} />
  );
  const reset = (...keys: (keyof Adjust)[]) => () => ed.edit({ ...noAuto(item, ...keys.map((k) => `adjust.${k}`)), adjust: { ...a, ...Object.fromEntries(keys.map((k) => [k, NO_ADJUST[k]])) } });
  const thumb = ed.media.find((m) => m.id === item.media)?.frames[0];
  const text = item.type === 'text';
  return (
    <div className="panel-body">
      <header className="panel-head">
        <h2>Adjust Colors</h2>
        <button type="button" className="link" onClick={() => ed.edit({ ...noAuto(item, 'adjust', 'wheels'), adjust: NO_ADJUST, wheels: undefined, filter: 'none', filterAmount: 1, opacity: 1 })}>Reset all</button>
      </header>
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
      <Section title="Tone" onReset={reset('brightness', 'contrast', 'saturation', 'exposure')}>
        {slider('brightness', 'Brightness')}
        {slider('contrast', 'Contrast')}
        {slider('saturation', 'Saturation')}
        {slider('exposure', 'Exposure')}
      </Section>
      <Section title="Creative" onReset={() => ed.edit({ ...noAuto(item, 'adjust.hue', 'adjust.sharpness', 'adjust.blur'), opacity: 1, adjust: { ...a, hue: 0, sharpness: 0, blur: 0 } })}>
        {slider('hue', 'Hue', { min: 0, max: 360, tone: 'hue' })}
        {slider('sharpness', 'Sharpness', { min: 0 })}
        {slider('blur', 'Blur', { min: 0 })}
        <SliderRow label="Opacity" min={0} max={100} value={Math.round(item.opacity * 100)} onChange={(v) => ed.edit({ opacity: v / 100 }, 'opacity')} />
      </Section>
      <Section title="Filters" onReset={() => ed.edit({ filter: 'none', filterAmount: 1 })}>
        {item.filter !== 'none' && (
          <SliderRow label="Strength" min={0} max={100} value={Math.round(item.filterAmount * 100)} onChange={(v) => ed.edit({ filterAmount: v / 100 }, 'filterAmount')} />
        )}
        <div className="filters">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={item.filter === f.id} className={`filter ${item.filter === f.id ? 'is-active' : ''}`} onClick={() => ed.edit({ filter: f.id })}>
              <span className="filter__img" style={{ filter: lookCss(f.id) || undefined, backgroundImage: thumb ? `url(${thumb})` : undefined }} />
              <span>{f.name}</span>
            </button>
          ))}
        </div>
        {!text && item.filter !== 'none' && (
          <Button onClick={() => { ed.change((p) => ({ ...p, items: p.items.map((i) => (i.type === 'video' || i.type === 'image' ? { ...i, filter: item.filter, filterAmount: item.filterAmount } : i)) })); ed.say('Filter used on all clips', true); }}>
            Use on all clips
          </Button>
        )}
      </Section>
    </div>
  );
}

/* ---------- Typography ---------- */

const CASES = ['none', 'uppercase', 'lowercase', 'capitalize'] as const;
const CASE_LABEL = { none: '-', uppercase: 'AG', lowercase: 'ag', capitalize: 'Ag' };
const ALIGN_ICON = { left: 'alignLeft', center: 'alignCenter', right: 'alignRight' };
const WEIGHTS = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold']] as const;

const SPOKEN = [['', 'Like the others'], ['color', 'Own color'], ['box', 'Colored box'], ['grow', 'Bigger'], ['one', 'Only this word']] as const;

function TypographyPanel({ ed, item, text: t }: { ed: Editor; item: Item; text: TextStyle }) {
  const set = (patch: Partial<TextStyle>, group?: string) => ed.edit({ text: { ...t, ...patch } }, group);
  return (
    <div className="panel-body">
      <header className="panel-head">
        <h2>Typography</h2>
        <button type="button" className="link" onClick={() => ed.edit({ text: { ...TEXT, content: t.content } })}>Reset</button>
      </header>
      <textarea className="textarea" rows={3} aria-label="Text" value={t.content} onChange={(e) => set({ content: e.target.value }, 'content')} />
      {item.caption && captionsOf(ed.project).length > 1 && (
        <Button icon="captions" onClick={() => { ed.change((p) => styleCaptions(p, item)); ed.say('All captions look like this one now', true); }}>Use this look for all captions</Button>
      )}
      <div className="form">
        <Row label="Text">
          <Select label="Font" value={t.font} options={FONTS.map((f) => [f, f] as const)} onChange={(font) => set({ font })} />
          <div className="grid3">
            <NumField label="Size" caption="Size" unit="px" min={8} max={600} value={t.size} onChange={(size) => set({ size }, 'size')} />
            <NumField label="Spacing" caption="Spacing" min={-20} max={100} value={t.spacing} onChange={(spacing) => set({ spacing }, 'spacing')} />
            <NumField label="Line height" caption="Height" min={0.5} max={4} step={0.1} value={t.height} onChange={(height) => set({ height }, 'height')} />
          </div>
        </Row>
        <Row label="Weight"><Select label="Weight" value={String(t.weight)} options={WEIGHTS} onChange={(v) => set({ weight: Number(v) })} /></Row>
        <Row label="Align">
          <Segmented label="Align" options={['left', 'center', 'right'] as const} value={t.align} onChange={(align) => set({ align })} render={(o) => <Icon name={ALIGN_ICON[o]} size={15} />} />
        </Row>
        <Row label="Case"><Segmented label="Case" options={CASES} value={t.textCase} onChange={(textCase) => set({ textCase })} render={(o) => CASE_LABEL[o]} /></Row>
        <Row label="Position">
          <div className="grid3">
            <NumField label="Position X" unit="x" value={item.x * 100} min={-50} max={150} onChange={(v) => ed.edit({ x: v / 100 }, 'x')} />
            <NumField label="Position Y" unit="y" value={item.y * 100} min={-50} max={150} onChange={(v) => ed.edit({ y: v / 100 }, 'y')} />
            <NumField label="Turn" unit="°" value={item.turn} min={-180} max={180} onChange={(turn) => ed.edit({ turn }, 'turn')} />
          </div>
        </Row>
        <Row label="Color">
          <div className="colorline">
            <ColorField label="Text color" value={t.color} onChange={(color) => set({ color }, 'color')} />
            <NumField label="Text opacity" unit="%" min={0} max={100} value={t.colorAlpha} onChange={(colorAlpha) => set({ colorAlpha }, 'colorAlpha')} />
          </div>
        </Row>
        <Row label="Box"><Optional ed={ed} value={t.back} label="Box color" start={NEW_COLORS.edge} onChange={(back, group) => set({ back }, group)} /></Row>
        <Row label="Border">
          <Optional ed={ed} value={t.border} label="Border color" start={NEW_COLORS.edge} onChange={(border, group) => set({ border }, group)} />
          {t.border && <NumField label="Border width" unit="px" min={0} max={60} value={t.borderWidth} onChange={(borderWidth) => set({ borderWidth }, 'borderWidth')} />}
        </Row>
        <Row label="Shadow">
          <div className="colorline">
            <ColorField label="Shadow color" value={t.shadow} onChange={(shadow) => set({ shadow }, 'shadow')} />
            <NumField label="Shadow strength" unit="%" min={0} max={100} value={t.shadowAlpha} onChange={(shadowAlpha) => set({ shadowAlpha }, 'shadowAlpha')} />
          </div>
        </Row>
      </div>
      <Section title="Lines and words" closed onReset={t.bar || t.rest || t.spoken ? () => set({ bar: undefined, rest: undefined, spoken: undefined }) : undefined}>
        <Row label="Side line"><Optional ed={ed} value={t.bar ?? null} label="Side line" start={NEW_COLORS.shape} onChange={(bar, group) => set({ bar }, group)} /></Row>
        <Row label="Next lines">
          <Optional ed={ed} value={t.rest?.color ?? null} label="Color of the next lines" start={t.color} onChange={(color, group) => set({ rest: color ? { size: t.rest?.size ?? 60, color } : undefined }, group)} />
          {t.rest && <NumField label="Size of the next lines" unit="%" min={20} max={200} value={t.rest.size} onChange={(size) => set({ rest: { ...t.rest!, size } }, 'rest-size')} />}
        </Row>
        <Row label="Said word">
          <Select label="Said word" value={t.spoken?.kind ?? ''} options={SPOKEN} onChange={(kind) => set({ spoken: kind ? { kind: kind as NonNullable<TextStyle['spoken']>['kind'], color: t.spoken?.color ?? NEW_COLORS.shape } : undefined })} />
          {t.spoken && t.spoken.kind !== 'one' && <ColorField label="Color of the said word" value={t.spoken.color} onChange={(color) => set({ spoken: { ...t.spoken!, color } }, 'spoken')} />}
        </Row>
      </Section>
    </div>
  );
}

/** A color that can be missing: "Add" puts it there, the cross takes it away. */
function Optional({ value, label, start, onChange }: { ed: Editor; value: string | null; label: string; start: string; onChange(v: string | null, group?: string): void }) {
  if (!value) return <button type="button" className="addline" aria-label={`Add ${label.toLowerCase()}`} onClick={() => onChange(start)}>Add <Icon name="plus" size={14} /></button>;
  return (
    <div className="optional">
      <ColorField label={label} value={value} onChange={(v) => onChange(v, label)} />
      <IconButton icon="x" label={`Remove ${label.toLowerCase()}`} size={14} onClick={() => onChange(null)} />
    </div>
  );
}

/* ---------- Sound and effect ---------- */

function SoundPanel({ ed, item }: { ed: Editor; item: Item }) {
  const most = Math.max(0.1, Math.min(10, Math.round(lengthOf(item) * 10) / 10));
  const eq: Eq = item.eq ?? { low: 0, mid: 0, high: 0 };
  return (
    <div className="panel-body">
      <header className="panel-head"><h2 className="ellipsis" title={item.name}>{item.type === 'audio' ? item.name : 'Sound'}</h2></header>
      <Section title="Volume" onReset={() => ed.edit({ ...noAuto(item, 'volume'), volume: 1, fadeIn: 0, fadeOut: 0 })}>
        <SliderRow label="Volume %" min={0} max={200} value={Math.round(item.volume * 100)} onChange={(v) => ed.edit({ volume: v / 100 }, 'volume')} keyed={keyedOf(ed, item, 'volume')} />
        <SliderRow label="Fade in s" min={0} max={most} step={0.1} value={Math.min(most, item.fadeIn)} onChange={(fadeIn) => ed.edit({ fadeIn }, 'fadeIn')} />
        <SliderRow label="Fade out s" min={0} max={most} step={0.1} value={Math.min(most, item.fadeOut)} onChange={(fadeOut) => ed.edit({ fadeOut }, 'fadeOut')} />
        <Button icon={item.volume ? 'mute' : 'volume'} onClick={() => ed.edit({ ...noAuto(item, 'volume'), volume: item.volume ? 0 : 1 })}>{item.volume ? 'Mute clip' : 'Unmute clip'}</Button>
      </Section>
      <Section title="Clean and lower" onReset={() => ed.edit({ denoise: undefined, duck: undefined })}>
        <SliderRow label="Remove noise" min={0} max={100} value={item.denoise ?? 0} onChange={(v) => ed.edit({ denoise: v || undefined }, 'denoise')} />
        <SliderRow label="Lower for voice" min={0} max={100} value={item.duck ?? 0} onChange={(v) => ed.edit({ duck: v || undefined }, 'duck')} />
        <p className="hint">"Lower for voice" is for music: it gets quieter while another clip can be heard.</p>
      </Section>
      <Section title="Equalizer" onReset={() => ed.edit({ eq: undefined })}>
        {([['low', 'Bass'], ['mid', 'Middle'], ['high', 'Treble']] as const).map(([key, name]) => (
          <SliderRow key={key} label={name} min={-12} max={12} value={eq[key]} onChange={(v) => ed.edit({ eq: { ...eq, [key]: v } }, `eq-${key}`)} />
        ))}
        <div className="grid2">{EQ_PRESETS.map((e) => <Button key={e.name} onClick={() => ed.edit({ eq: e.eq })}>{e.name}</Button>)}</div>
      </Section>
      {item.type === 'audio' && <><TimeSection ed={ed} item={item} /><FileSection ed={ed} item={item} /></>}
      {item.type === 'video' && (
        <Section title="Layer">
          <Button icon="music" onClick={ed.detach}>Put sound on its own layer</Button>
        </Section>
      )}
    </div>
  );
}

function EffectPanel({ ed, item, effect }: { ed: Editor; item: Item; effect: { kind: string; amount: number } }) {
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Effect</h2></header>
      <Select label="Effect" value={effect.kind} options={EFFECTS.map((e) => [e.id, e.name] as const)}
        onChange={(kind) => ed.edit({ name: EFFECTS.find((e) => e.id === kind)!.name, effect: { ...effect, kind } })} />
      <SliderRow label="Strength" min={0} max={100} value={effect.amount} onChange={(amount) => ed.edit({ effect: { ...effect, amount } }, 'amount')} keyed={keyedOf(ed, item, 'effect.amount')} />
      <TimeSection ed={ed} item={item} />
      <Button onClick={() => ed.change((p) => { const end = Math.max(...p.items.filter((i) => i.type !== 'effect').map(endOf), 1); return placeItem(p, { ...item, at: 0, start: 0, end }); })}>
        Use for the whole video
      </Button>
      <p className="hint">An effect changes all layers below it.</p>
    </div>
  );
}
