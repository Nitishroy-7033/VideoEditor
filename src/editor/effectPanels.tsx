// Panels of the Effects screen: cutting things out, masks, following, and effect layers.
import { Fragment, useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { BLENDS } from '../data/catalog';
import { loadBestPeople, loadPeople } from '../engine/vision';
import { allEffects, changeEffect, changeKind, dropEffect, effectGroups, effectName, effectOf, infoOf, moveEffect, newEffect, noEffects, numberOf, resetEffect, twinEffect, withEffect } from '../model/effects';
import { LookTools } from './colorPanels';
import { troubleOf } from '../model/plugins';
import { trailOf, weakParts } from '../model/trails';
import { endOf, intoAt, keysMoved, lengthOf, sourceAt, noAuto, placeItem, valuesOf, type Effect, type Item } from '../model/project';
import { MasksSection } from './maskPanels';
import { both, TimeSection } from './panels';
import { Note, Button, ColorField, IconButton, MenuItem, PickRow, Pop, Row, Section, Segmented, Select, SliderRow, SortList, SpanRow, SwitchRow } from './ui';
import { usePlugins } from './usePlugins';
import { CHROMA, keyedOf, tc, type Editor, type FollowWhat } from './useEditor';

/** The two ways to follow. Without a mark it looks for a face. */
export function FollowButtons({ ed, what, grow }: { ed: Editor; what: FollowWhat; grow: boolean }) {
  const { drawing, item } = ed;
  const [pick, setPick] = useState('');
  // The ways that were kept on this video, or on those below it.
  const kept = what === 'trail' || !item ? [] : ed.project.items.filter((i) => i.trails && i.at < endOf(item) && endOf(i) > item.at && (i.id === item.id ? what !== 'clip' : item.type !== 'video' || what === 'clip'))
    .flatMap((i) => i.trails!.map((t) => ({ id: `${i.id} ${t.id}`, name: t.name })));
  const chosen = kept.find((t) => t.id === pick) ?? kept.at(-1);
  const marking = drawing?.kind === 'follow' && drawing.what === what;
  return (
    <>
      <div className="grid2">
        <Button icon="target" className={marking ? 'is-on' : ''} onClick={() => ed.setDrawing(marking ? null : { kind: 'follow', what, grow })}>A thing</Button>
        <Button icon="face" disabled={!!ed.working} onClick={() => void ed.follow(what, grow)}>A face</Button>
      </div>
      {marking && <p className="hint">Drag a box around it in the picture.</p>}
      {chosen && (
        <PickRow label="Kept track">
          <Select label="Kept track" value={chosen.id} options={kept.map((t) => [t.id, t.name] as const)} onChange={setPick} />
          <Button onClick={() => { const [video, id] = chosen.id.split(' '); ed.applyTrail(video, id, what, grow); }}>Use</Button>
        </PickRow>
      )}
    </>
  );
}

/** Everything that was followed in this video: where it got lost, and what helps. */
function TracksSection({ ed, item }: { ed: Editor; item: Item }) {
  const { trails = [] } = item;
  const { trailId, setTrailId } = ed;
  const trail = trailOf(item, trailId);
  useEffect(() => () => setTrailId(null), [setTrailId]);
  const weak = trail ? weakParts(trail, sourceAt(item, 0), sourceAt(item, lengthOf(item))) : [];
  const again = ed.drawing?.kind === 'follow' && !!ed.drawing.trail;
  return (
    <Section title="Tracks" closed={!trails.length}>
      <FollowButtons ed={ed} what="trail" grow={false} />
      <p className="hint">Follows something and keeps its way. A mask, an effect, a text or a picture can use it.</p>
      {!!trails.length && <Row label="Show"><Select label="Track" value={trail?.id ?? ''} options={[['', 'None'], ...trails.map((t) => [t.id, t.name] as const)]} onChange={(id) => setTrailId(id || null)} /></Row>}
      {trail && (
        <>
          {weak.length ? (
            <Note>
              {weak.slice(0, 5).map((w) => <span key={w.from}><button type="button" className="link" onClick={() => { ed.engine.pause(); ed.engine.seek(item.at + intoAt(item, w.from)); }}>{tc(item.at + intoAt(item, w.from))}</button> {w.lost ? 'Not found' : 'Not sure'}<br /></span>)}
              {weak.length > 5 && `And ${weak.length - 5} more`}
            </Note>
          ) : <p className="hint">Found in every picture of this clip.</p>}
          <Button icon="target" className={again ? 'is-on' : ''} disabled={!!ed.working} onClick={() => (trail.face ? void ed.follow('trail', false, undefined, trail.id) : ed.setDrawing(again ? null : { kind: 'follow', what: 'trail', grow: false, trail: trail.id }))}>Follow again from here</Button>
          <Button icon="trash" onClick={() => ed.dropTrail(item.id, trail.id)}>Delete this track</Button>
          <p className="hint">Drag the dot in the picture to put it right by hand. Then use the track again.</p>
        </>
      )}
    </Section>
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
  const [showing, setShowing] = useState(false);
  const { engine } = ed;
  const shown = showing && chroma ? item.id : null;
  useEffect(() => { engine.showKey(shown); return () => engine.showKey(null); }, [engine, shown]);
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
            <span className="caption">Clean the result</span>
            <SwitchRow label="Show what is left, white on black" on={showing} onChange={setShowing} />
            <SpanRow label="Black and white point" min={0} max={100} value={[Math.round(chroma.low ?? 0), Math.round(chroma.high ?? 100)]}
              onChange={([low, high]) => ed.edit({ chroma: { ...chroma, low: low || undefined, high: high === 100 ? undefined : high } }, 'chroma-levels')} keyed={both(keyedOf(ed, item, 'chroma.low'), keyedOf(ed, item, 'chroma.high'))} />
            <SliderRow label="Softer edge" min={0} max={100} value={Math.round(chroma.blur ?? 0)} onChange={(blur) => ed.edit({ chroma: { ...chroma, blur: blur || undefined } }, 'chroma-blur')} keyed={keyedOf(ed, item, 'chroma.blur')} normal={0} />
            <SliderRow label="Close holes" min={0} max={100} value={Math.round(chroma.fill ?? 0)} onChange={(fill) => ed.edit({ chroma: { ...chroma, fill: fill || undefined } }, 'chroma-fill')} keyed={keyedOf(ed, item, 'chroma.fill')} normal={0} />
            <SliderRow label="Shadows" min={0} max={100} value={Math.round(chroma.shadow ?? 0)} onChange={(shadow) => ed.edit({ chroma: { ...chroma, shadow: shadow || undefined } }, 'chroma-shadow')} keyed={keyedOf(ed, item, 'chroma.shadow')} />
          </>
        )}
      </Section>
      <MasksSection ed={ed} item={item} title="Masks" />
      <MatteSection ed={ed} item={item} />
      {item.type === 'video' && <TracksSection ed={ed} item={item} />}
    </div>
  );
}

/** Cut out by the clip on the next layer. */
function MatteSection({ ed, item }: { ed: Editor; item: Item }) {
  const { matte } = item;
  const set = (patch: Partial<NonNullable<Item['matte']>>) => ed.edit({ matte: { from: 'above', by: 'alpha', ...matte, ...patch } });
  return (
    <Section title="Layer matte" onReset={matte && (() => ed.edit({ matte: undefined }))}>
      <Segmented label="Cut out by" options={['off', 'above', 'below'] as const} value={matte?.from ?? 'off'} render={(v) => (v === 'off' ? 'Off' : v === 'above' ? 'Layer above' : 'Layer below')}
        onChange={(from) => (from === 'off' ? ed.edit({ matte: undefined }) : set({ from }))} />
      {matte && (
        <>
          <Segmented label="What counts" options={['alpha', 'light'] as const} value={matte.by} render={(v) => (v === 'alpha' ? 'Its shape' : 'Its brightness')} onChange={(by) => set({ by })} />
          <SwitchRow label="The other way around" on={!!matte.invert} onChange={(invert) => set({ invert: invert || undefined })} />
        </>
      )}
      <p className="hint">This clip shows only inside the clip on the next layer, as in a text filled with a video. That clip is not seen itself.</p>
    </Section>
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
          <Row label="Way"><Segmented label="Way" options={['fast', 'best'] as const} value={person.by ?? 'fast'} render={(w) => (w === 'fast' ? 'Fast' : 'Best')} onChange={(w) => {
            if (w === 'fast') return set({ by: undefined });
            loadBestPeople().then(() => set({ by: 'best' }), (e: Error) => { if (e.message !== 'Not downloaded') ed.say(`The model cannot be used: ${e.message}`); });
          }} /></Row>
          <SliderRow label="Soft edge" min={0} max={100} value={Math.round(person.soft)} onChange={(soft) => set({ soft }, 'person-soft')} keyed={keyedOf(ed, item, 'person.soft')} />
        </>
      )}
      <p className="hint">Keeps the people and changes what is behind them. No green screen is needed. Best has finer edges, as hair, and is downloaded once (7 MB).</p>
    </Section>
  );
}

/** Every effect by its group, for a menu. */
function EffectMenu({ onPick }: { onPick(kind: string): void }) {
  usePlugins();
  return effectGroups().map((group) => (
    <Fragment key={group}>
      <span className="pop__title">{group}</span>
      {allEffects().filter((e) => e.group === group).map((e) => <MenuItem key={e.id} onClick={() => onPick(e.id)}>{e.name}</MenuItem>)}
    </Fragment>
  ));
}

/** The effects of a clip, or of an effect layer with its place, its strength and how it blends. `item` as it is at the playhead. */
export function EffectsPanel({ ed, item }: { ed: Editor; item: Item }) {
  const effects = item.effects ?? [];
  const chosen = effectOf(item, ed.effectId) ?? effects[0];
  const layer = item.type === 'effect';
  const add = (kind: string) => { const next = newEffect(kind); ed.edit(withEffect(ed.item!, next)); ed.setEffectId(next.id); };
  const twin = (id: string) => { const made = twinEffect(ed.item!, id); if (made) { ed.edit(made.change); ed.setEffectId(made.id); } };
  /** The keyframes stay at the same place of the video. */
  const useForAll = () => ed.change((p) => {
    const own = ed.item!;
    const end = Math.max(...p.items.filter((i) => i.type !== 'effect').map(endOf), 1);
    return placeItem(p, { ...own, ...keysMoved(own, (at) => at + own.at), at: 0, start: 0, end });
  });
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Effects</h2>{ed.view === 'effects' && <LookTools ed={ed} effects />}</header>
      <Section title={layer ? 'On everything below' : 'On this clip'} onReset={effects.length ? () => ed.edit(noEffects(ed.item!)) : undefined}>
        {!effects.length && <p className="hint">{layer ? 'No effect yet. Colors in the tab Adjust change everything below this layer.' : 'No effect yet. Add one here, or drag one from the library onto the clip.'}</p>}
        {!!effects.length && (
          <SortList label="Effects" chosen={chosen?.id ?? null} onChoose={ed.setEffectId} onOff={(id, off) => ed.edit(changeEffect(item, id, { off: off || undefined }))} onMove={(id, to) => ed.edit(moveEffect(item, id, to))}
            rows={effects.map((e, i) => ({
              id: e.id, name: effectName(e.kind), off: e.off || item.effectsOff, note: `${Math.round(e.amount)}%`,
              menu: (
                <>
                  <MenuItem icon="up" disabled={!i} onClick={() => ed.edit(moveEffect(item, e.id, i - 1))}>Move up</MenuItem>
                  <MenuItem icon="down" disabled={i === effects.length - 1} onClick={() => ed.edit(moveEffect(item, e.id, i + 1))}>Move down</MenuItem>
                  <MenuItem icon="copy" onClick={() => twin(e.id)}>Duplicate</MenuItem>
                  <hr />
                  <MenuItem icon="trash" onClick={() => ed.edit(dropEffect(ed.item!, e.id))}>Delete</MenuItem>
                </>
              ),
            }))} />
        )}
        {item.effectsOff && <Note>All effects of this clip are off. <button type="button" className="link" onClick={ed.switchEffects}>Switch on</button></Note>}
        <Pop label="Add an effect" className="btn btn--soft" button={<><Icon name="plus" size={16} /> Add an effect</>}><EffectMenu onPick={add} /></Pop>
        <div className="grid2">
          <Button icon="copy" disabled={!effects.length} onClick={ed.copyEffects}>Copy effects</Button>
          <Button icon="paste" disabled={!ed.hasEffects} onClick={ed.pasteEffects}>Paste effects</Button>
        </div>
      </Section>
      {chosen && <EffectValues key={chosen.id} ed={ed} item={item} effect={chosen} />}
      {layer && (
        <>
          <Section title="Layer" onReset={() => ed.edit({ opacity: 1, blend: 'source-over', ...noAuto(ed.item!, 'opacity', 'blend') })}>
            <SliderRow label="Opacity" min={0} max={100} value={Math.round(item.opacity * 100)} onChange={(v) => ed.edit({ opacity: v / 100 }, 'opacity')} keyed={keyedOf(ed, item, 'opacity')} normal={100} />
            <Row label="Blend mode" tools><Select label="Blend mode" value={item.blend} options={BLENDS} onChange={(blend) => ed.edit({ blend })} /></Row>
          </Section>
          <MasksSection ed={ed} item={item} title="Where" />
          <TimeSection ed={ed} item={item} />
          <Button onClick={useForAll}>Use for the whole video</Button>
          <p className="hint">This layer changes all layers below it.</p>
        </>
      )}
    </div>
  );
}

function EffectValues({ ed, item, effect }: { ed: Editor; item: Item; effect: Effect }) {
  usePlugins();
  const info = infoOf(effect.kind);
  const path = (key: string) => `effects.${effect.id}.${key}`;
  const set = (key: string, value: number) => ed.edit(changeEffect(item, effect.id, { [key]: value }), `effect-${key}`);
  return (
    <Section title={effectName(effect.kind)} onReset={() => ed.edit(resetEffect(ed.item!, effect.id))}>
      <Row label="Kind" tools><Select label="Effect" value={effect.kind} options={[...(allEffects().some((e) => e.id === effect.kind) ? [] : [[effect.kind, effectName(effect.kind)] as const]), ...allEffects().map((e) => [e.id, e.name] as const)]} onChange={(kind) => ed.edit(changeKind(ed.item!, effect.id, kind))} /></Row>
      <SliderRow label="Strength" min={info?.both ? -100 : 0} max={100} value={Math.round(effect.amount)} onChange={(v) => set('amount', v)} keyed={keyedOf(ed, item, path('amount'))} normal={info?.amount ?? 60} />
      {info?.values?.map((v) => {
        const times = v.part ? 100 : 1;
        return (
          <SliderRow key={v.key} label={v.label} min={v.min} max={v.max} value={Math.round(numberOf(effect, v) * times)} onChange={(n) => set(v.key, n / times)}
            keyed={keyedOf(ed, item, path(v.key))} normal={Math.round(v.normal * times)} />
        );
      })}
      {!info && <Note>{effectName(effect.kind)}. The settings are kept, and the clip is shown without this effect.</Note>}
      {troubleOf(effect.kind) && <Note bad>This effect of a plugin has a mistake and is not shown. {troubleOf(effect.kind)}</Note>}
      {info?.values?.some((v) => v.key === 'x') && (item.type === 'video' || item.type === 'effect') && (
        <>
          <span className="caption">Follow in the video</span>
          <FollowButtons ed={ed} what="effect" grow={false} />
        </>
      )}
    </Section>
  );
}
