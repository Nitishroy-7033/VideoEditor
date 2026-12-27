// Panels of the Effects screen: cutting things out, masks, following, and effect layers.
import { useState } from 'react';
import { EFFECTS, MASKS } from '../data/catalog';
import { loadPeople } from '../engine/vision';
import { endOf, keysMoved, noAuto, placeItem, ratioValue, valuesOf, type Item, type Mask } from '../model/project';
import { TimeSection } from './panels';
import { Button, ColorField, IconButton, Section, Segmented, Select, SliderRow, SwitchRow } from './ui';
import { CHROMA, keyedOf, type Editor } from './useEditor';

const FULL_MASK: Mask = { shape: 'circle', x: 0.5, y: 0.5, w: 0.7, h: 0.7, turn: 0, feather: 0, invert: false };

/** The two ways to follow. Without a mark it looks for a face. */
function FollowButtons({ ed, what, grow }: { ed: Editor; what: 'clip' | 'mask'; grow: boolean }) {
  const { drawing } = ed;
  const marking = drawing?.kind === 'follow' && drawing.what === what;
  return (
    <>
      <div className="grid2">
        <Button icon="target" className={marking ? 'is-on' : ''} onClick={() => ed.setDrawing(marking ? null : { kind: 'follow', what, grow })}>A thing</Button>
        <Button icon="face" onClick={() => void ed.follow(what, grow)}>A face</Button>
      </div>
      {marking && <p className="hint">Drag a box around it in the picture.</p>}
    </>
  );
}

/** For a clip that lies over a video. */
export function FollowSection({ ed, item }: { ed: Editor; item: Item }) {
  const [grow, setGrow] = useState(false);
  const under = ed.project.items.some((i) => i.type === 'video' && i.id !== item.id && i.at < endOf(item) && endOf(i) > item.at);
  if (!under) return null;
  return (
    <Section title="Follow" closed>
      <FollowButtons ed={ed} what="clip" grow={grow} />
      <SwitchRow label="Change the size too" on={grow} onChange={setGrow} />
      <p className="hint">This clip moves with something in the video below. It replaces the keyframes.</p>
    </Section>
  );
}

/** Green screen, people and a shape. */
export function CutoutPanel({ ed, item }: { ed: Editor; item: Item }) {
  const { chroma } = item;
  const picking = ed.picking === 'chroma';
  const turn = (on: boolean) => { ed.setPicking(false); ed.edit({ ...noAuto(item, 'chroma'), chroma: on ? CHROMA : undefined }); };
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Cutout</h2></header>
      <PersonSection ed={ed} item={item} />
      <Section title="Green screen" onReset={chroma && (() => turn(false))}>
        <SwitchRow label="Remove one color" on={!!chroma} onChange={turn} />
        {chroma && (
          <>
            <div className="optional">
              <ColorField label="Color to remove" value={chroma.color} onChange={(color) => ed.edit({ chroma: { ...chroma, color } }, 'chroma-color')} keyed={keyedOf(ed, item, 'chroma.color')} />
              <IconButton icon="dropper" label="Pick the color in the picture" size={15} active={picking} onClick={() => ed.setPicking(picking ? false : 'chroma')} />
            </div>
            {picking && <p className="hint">Click the background in the picture.</p>}
            <SliderRow label="Strength" min={0} max={100} value={Math.round(chroma.amount)} onChange={(amount) => ed.edit({ chroma: { ...chroma, amount } }, 'chroma-amount')} keyed={keyedOf(ed, item, 'chroma.amount')} />
            <SliderRow label="Soft edge" min={0} max={100} value={Math.round(chroma.soft)} onChange={(soft) => ed.edit({ chroma: { ...chroma, soft } }, 'chroma-soft')} keyed={keyedOf(ed, item, 'chroma.soft')} />
            <SliderRow label="Cut the edge" min={0} max={100} value={Math.round(chroma.trim ?? 0)} onChange={(trim) => ed.edit({ chroma: { ...chroma, trim: trim || undefined } }, 'chroma-trim')} keyed={keyedOf(ed, item, 'chroma.trim')} />
            <SliderRow label="Edge color" min={0} max={100} value={Math.round(chroma.spill)} onChange={(spill) => ed.edit({ chroma: { ...chroma, spill } }, 'chroma-spill')} keyed={keyedOf(ed, item, 'chroma.spill')} />
            <SliderRow label="Keep shadows" min={0} max={100} value={Math.round(chroma.shadow ?? 0)} onChange={(shadow) => ed.edit({ chroma: { ...chroma, shadow: shadow || undefined } }, 'chroma-shadow')} keyed={keyedOf(ed, item, 'chroma.shadow')} />
          </>
        )}
      </Section>
      <MaskSection ed={ed} item={item} title="Mask" />
    </div>
  );
}

function PersonSection({ ed, item }: { ed: Editor; item: Item }) {
  const { person } = item;
  const set = (patch: Partial<NonNullable<Item['person']>>, group?: string) => ed.edit({ person: { ...person!, ...patch } }, group);
  const turn = (on: boolean) => {
    ed.edit({ ...noAuto(item, 'person'), person: on ? { mode: 'remove', amount: 50, soft: 30 } : undefined });
    if (on) loadPeople().catch(() => ed.say('People cannot be found on this device'));
  };
  return (
    <Section title="Person">
      <SwitchRow label="Find the person" on={!!person} onChange={turn} />
      {person && (
        <>
          <Segmented label="Background" options={['remove', 'blur'] as const} value={person.mode} render={(m) => (m === 'remove' ? 'Remove' : 'Blur')} onChange={(mode) => set({ mode })} keyed={keyedOf(ed, item, 'person.mode')} />
          {/* Also while it is removed at the playhead, when another keyframe blurs. */}
          {(person.mode === 'blur' || valuesOf<string>(item, 'person.mode').includes('blur')) && <SliderRow label="Blur" min={5} max={100} value={Math.round(person.amount)} onChange={(amount) => set({ amount }, 'person-amount')} keyed={keyedOf(ed, item, 'person.amount')} />}
          <SliderRow label="Soft edge" min={0} max={100} value={Math.round(person.soft)} onChange={(soft) => set({ soft }, 'person-soft')} keyed={keyedOf(ed, item, 'person.soft')} />
        </>
      )}
      <p className="hint">Keeps the people and changes what is behind them. No green screen is needed.</p>
    </Section>
  );
}

/** A shape that cuts a clip, or the place where an effect works. */
function MaskSection({ ed, item, title }: { ed: Editor; item: Item; title: string }) {
  const { mask } = item;
  const [grow, setGrow] = useState(true);
  const setMask = (patch: Partial<Mask>, group?: string) => ed.edit({ mask: { ...(mask ?? FULL_MASK), ...patch } }, group);
  const media = ed.media.find((m) => m.id === item.media);
  const drawing = ed.drawing?.kind === 'mask';
  const choose = (shape: string) => {
    if (mask) return setMask({ shape, points: undefined });
    // Round shapes start really round, not as wide as the picture.
    const r = media && media.height ? (media.width * (1 - item.crop.l - item.crop.r)) / (media.height * (1 - item.crop.t - item.crop.b)) : item.effect ? ratioValue(ed.project.ratio) : 1;
    const long = item.effect ? 0.5 : 0.8;
    const size = shape === 'rect' || shape === 'round' || shape === 'half' ? { w: long, h: long } : r > 1 ? { w: long / r, h: long } : { w: long, h: long * r };
    setMask({ shape, ...size });
  };
  const options = [['', item.effect ? 'Everywhere' : 'None'], ...MASKS, ...(mask?.shape === 'path' ? [['path', 'Own shape'] as const] : [])] as const;
  return (
    <Section title={title} onReset={mask && (() => ed.edit({ ...noAuto(item, 'mask'), mask: undefined }))}>
      <div className="optional">
        <Select label={item.effect ? 'Place of the effect' : 'Mask shape'} value={mask?.shape ?? ''} options={options} onChange={(shape) => (shape ? choose(shape) : ed.edit({ ...noAuto(item, 'mask'), mask: undefined }))} />
        <IconButton icon="pen" label="Draw a shape in the picture" size={15} active={drawing} onClick={() => ed.setDrawing(drawing ? null : { kind: 'mask' })} />
      </div>
      {drawing && <p className="hint">Draw around it with one line, or click corner by corner.</p>}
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
          <SliderRow label="Turn" min={-180} max={180} value={Math.round(mask.turn)} onChange={(turn) => setMask({ turn }, 'mask-turn')} keyed={keyedOf(ed, item, 'mask.turn')} />
          <SliderRow label="Edge in / out" value={Math.round(mask.grow ?? 0)} onChange={(v) => setMask({ grow: v || undefined }, 'mask-grow')} keyed={keyedOf(ed, item, 'mask.grow')} />
          <SliderRow label="Soft edge" min={0} max={100} value={Math.round(mask.feather)} onChange={(feather) => setMask({ feather }, 'mask-feather')} keyed={keyedOf(ed, item, 'mask.feather')} />
          <SwitchRow label={item.effect ? 'Only outside' : 'Show the outside'} on={mask.invert} onChange={(invert) => setMask({ invert })} keyed={keyedOf(ed, item, 'mask.invert')} />
          {(item.type === 'video' || item.effect) && mask.shape !== 'half' && (
            <>
              <span className="caption">Follow in the video</span>
              <FollowButtons ed={ed} what="mask" grow={grow} />
              <SwitchRow label="Change the size too" on={grow} onChange={setGrow} />
            </>
          )}
        </>
      )}
    </Section>
  );
}

export function EffectPanel({ ed, item, effect }: { ed: Editor; item: Item; effect: NonNullable<Item['effect']> }) {
  /** The keyframes stay at the same place of the video. */
  const useForAll = () => ed.change((p) => {
    const end = Math.max(...p.items.filter((i) => i.type !== 'effect').map(endOf), 1);
    return placeItem(p, { ...item, ...keysMoved(item, (at) => at + item.at), at: 0, start: 0, end });
  });
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Effect</h2></header>
      <Select label="Effect" value={effect.kind} options={EFFECTS.map((e) => [e.id, e.name] as const)}
        onChange={(kind) => ed.edit({ name: EFFECTS.find((e) => e.id === kind)!.name, effect: { ...effect, kind } })} />
      <SliderRow label="Strength" min={0} max={100} value={Math.round(effect.amount)} onChange={(amount) => ed.edit({ effect: { ...effect, amount } }, 'amount')} keyed={keyedOf(ed, item, 'effect.amount')} />
      {effect.kind === 'flare' && (
        <>
          <SliderRow label="Left / right" min={0} max={100} value={Math.round((effect.x ?? 0.3) * 100)} onChange={(v) => ed.edit({ effect: { ...effect, x: v / 100 } }, 'effect-x')} keyed={keyedOf(ed, item, 'effect.x')} />
          <SliderRow label="Up / down" min={0} max={100} value={Math.round((effect.y ?? 0.25) * 100)} onChange={(v) => ed.edit({ effect: { ...effect, y: v / 100 } }, 'effect-y')} keyed={keyedOf(ed, item, 'effect.y')} />
        </>
      )}
      <MaskSection ed={ed} item={item} title="Where" />
      <TimeSection ed={ed} item={item} />
      <Button onClick={useForAll}>
        Use for the whole video
      </Button>
      <p className="hint">An effect changes all layers below it.</p>
    </div>
  );
}
