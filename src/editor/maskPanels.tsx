// The masks of a clip, or the places where an effect works: the list, and the values of the chosen one.
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { MASKS } from '../data/catalog';
import { changeMask, dropMask, isFade, maskOf, moveMask, newMask, noMasks, placeMask, pointsOf, shapeLine, twinMask, withMask } from '../model/masks';
import { noAuto, ratioValue, type Item, type Mask } from '../model/project';
import { FollowButtons } from './effectPanels';
import { both } from './panels';
import { Button, MenuItem, NumField, PairRow, Pop, Row, Section, Segmented, Select, SliderRow, SortList, SwitchRow } from './ui';
import { between, keyedOf, type Editor } from './useEditor';

const HOW: Record<Mask['how'], string> = { add: 'Add', sub: 'Take away', both: 'Only both' };

export const START_BRUSH = { wide: 12, soft: 25 };
/** Here a mask is a place where something works, not what is cut out. */
const isPlace = (item: Item) => item.type === 'effect' || !!item.lens;

/** `item` as it is at the playhead. */
export function MasksSection({ ed, item, title }: { ed: Editor; item: Item; title: string }) {
  const masks = item.masks ?? [];
  const mask = maskOf(item, ed.maskId);
  const brush = ed.drawing?.kind === 'mask' ? ed.drawing.brush : undefined;
  const drawing = ed.drawing?.kind === 'mask' && !brush;
  const place = isPlace(item);
  // While this is open the picture has the handles of the masks, not those of the clip.
  const { setMasking } = ed;
  useEffect(() => { setMasking(true); return () => setMasking(false); }, [setMasking]);

  const add = (shape: string) => {
    const media = ed.media.find((m) => m.id === item.media);
    // Round shapes start really round, not as wide as the picture.
    const r = media?.height ? (media.width * (1 - item.crop.l - item.crop.r)) / (media.height * (1 - item.crop.t - item.crop.b)) : item.type === 'effect' ? ratioValue(ed.project.ratio) : 1;
    const long = item.type === 'effect' ? 0.5 : 0.8;
    const size = shape === 'rect' || shape === 'round' || shape === 'half' ? { w: long, h: long } : r > 1 ? { w: long / r, h: long } : { w: long, h: long * r };
    const next = newMask(masks, { shape, ...size });
    ed.edit(withMask(item, next));
    ed.setMaskId(next.id);
  };
  const twin = (id: string) => { const made = twinMask(ed.item!, id); if (made) { ed.edit(made.change); ed.setMaskId(made.id); } };
  return (
    <>
      <Section title={title} onReset={masks.length ? () => ed.edit(noMasks(ed.item!)) : undefined}>
        {!masks.length && <p className="hint">{place ? 'It works everywhere. A mask gives it a place.' : 'No mask. The whole picture shows.'}</p>}
        {!!masks.length && (
          <SortList label={title} chosen={ed.maskId} onChoose={ed.setMaskId} onOff={(id, off) => ed.edit(changeMask(item, id, { off: off || undefined }))} onMove={(id, to) => ed.edit(placeMask(item, id, to))}
            rows={masks.map((m, i) => ({
              id: m.id, name: m.name, off: m.off, note: i || m.how === 'sub' ? HOW[m.how] : 'First',
              icon: <svg className="maskpic" viewBox="-1.2 -1.2 2.4 2.4" aria-hidden><path d={shapeLine(m)} /></svg>,
              menu: (
                <>
                  <MenuItem icon="up" disabled={!i} onClick={() => ed.edit(moveMask(item, m.id, -1))}>Move up</MenuItem>
                  <MenuItem icon="down" disabled={i === masks.length - 1} onClick={() => ed.edit(moveMask(item, m.id, 1))}>Move down</MenuItem>
                  <MenuItem icon="copy" onClick={() => twin(m.id)}>Duplicate</MenuItem>
                  <hr />
                  <MenuItem icon="trash" onClick={() => ed.edit(dropMask(ed.item!, m.id))}>Delete</MenuItem>
                </>
              ),
            }))} />
        )}
        <div className="grid2">
          <Pop label="Add a mask" className="btn btn--soft" button={<><Icon name="plus" size={16} /> Add a mask</>}>
            {MASKS.map(([id, name]) => <MenuItem key={id} onClick={() => add(id)}>{name}</MenuItem>)}
          </Pop>
          <Button icon="pen" className={drawing ? 'is-on' : ''} onClick={() => ed.setDrawing(drawing ? null : { kind: 'mask' })}>Draw a mask</Button>
          <Button icon="copyGrade" className={brush ? 'is-on' : ''} title="Paint the mask in the picture" onClick={() => ed.setDrawing(brush ? null : { kind: 'mask', brush: START_BRUSH })}>Paint a mask</Button>
          <Button icon="copy" disabled={!masks.length} onClick={ed.copyMasks}>Copy masks</Button>
          <Button icon="paste" disabled={!ed.hasMasks} onClick={ed.pasteMasks}>Paste masks</Button>
        </div>
        {brush && (
          <>
            <SliderRow label="Brush size" min={1} max={50} value={brush.wide} normal={START_BRUSH.wide} onChange={(wide) => ed.setDrawing({ kind: 'mask', brush: { ...brush, wide } })} />
            <SwitchRow label="Take away" on={!!brush.erase} onChange={(erase) => ed.setDrawing({ kind: 'mask', brush: { ...brush, erase } })} />
            <p className="hint">Paint in the picture. Another size starts with the next mask.</p>
          </>
        )}
        {masks.length > 1 && <SwitchRow label="Show the other outlines" on={ed.outlines} onChange={ed.setOutlines} />}
      </Section>
      {mask && <MaskValues key={mask.id} ed={ed} item={item} mask={mask} first={masks[0].id === mask.id} />}
    </>
  );
}

function MaskValues({ ed, item, mask, first }: { ed: Editor; item: Item; mask: Mask; first: boolean }) {
  const [grow, setGrow] = useState(true);
  const path = (key: string) => `masks.${mask.id}.${key}`;
  const set = (patch: Partial<Mask>, group?: string) => ed.edit(changeMask(item, mask.id, patch), group && `mask-${group}`);
  const keyed = (key: string) => keyedOf(ed, item, path(key));
  const part = (key: 'x' | 'y' | 'w' | 'h') => between(ed, item, path(key), Math.round(mask[key] * 100));
  const choose = (shape: string) => {
    if (shape === mask.shape) return;
    if (shape !== 'path') return set({ shape, points: undefined });
    const points = pointsOf(mask);
    if (points) set({ shape, points });
  };
  const found = mask.shape === 'person';
  const options = [...MASKS, ...(mask.lines ? [['brush', 'Painted'] as const] : []), ...(pointsOf(mask) ? [['path', 'Own shape'] as const] : [])];
  return (
    <Section title={mask.name} onReset={() => ed.edit({ ...changeMask(item, mask.id, { turn: 0, feather: 0, grow: undefined, opacity: undefined, invert: false }), ...noAuto(ed.item!, ...['turn', 'feather', 'grow', 'opacity', 'invert'].map(path)) })}>
      <Row label="Shape" tools><Select label="Mask shape" value={mask.shape} options={options} onChange={choose} /></Row>
      <Segmented label="With the masks above" options={first ? ['add', 'sub'] as const : ['add', 'sub', 'both'] as const} value={first && mask.how === 'both' ? 'add' : mask.how} render={(h) => HOW[h]} onChange={(how) => set({ how })} />
      {!found && <><PairRow label="Position" keyed={both(keyed('x'), keyed('y'))} onReset={() => set({ x: 0.5, y: 0.5 })}>
        <NumField label="Mask position X" unit="%" value={part('x')} onChange={(v) => set({ x: v / 100 }, 'x')} min={-100} max={200} />
        <NumField label="Mask position Y" unit="%" value={part('y')} onChange={(v) => set({ y: v / 100 }, 'y')} min={-100} max={200} />
      </PairRow>
      {mask.shape !== 'half' && (
        <PairRow label="Size" names={['W', 'H']} keyed={both(keyed('w'), keyed('h'))}>
          <NumField label="Mask width" unit="%" value={part('w')} onChange={(v) => set({ w: v / 100 }, 'w')} min={1} max={400} />
          <NumField label="Mask height" unit="%" value={part('h')} onChange={(v) => set({ h: v / 100 }, 'h')} min={1} max={400} />
        </PairRow>
      )}
      <SliderRow label="Turn" min={-180} max={180} value={Math.round(mask.turn)} onChange={(turn) => set({ turn }, 'turn')} keyed={keyed('turn')} normal={0} /></>}
      {mask.shape === 'brush' && <SliderRow label="Line width" min={1} max={100} value={Math.round(mask.wide ?? 10)} onChange={(wide) => set({ wide }, 'wide')} keyed={keyed('wide')} normal={START_BRUSH.wide} />}
      {mask.shape === 'path' && <><Row label="Points" keyed={keyed('points')}>{null}</Row><p className="hint">With keyframes the points move too: go to another time and drag them in the picture.</p></>}
      {mask.shape === 'polygon' && <SliderRow label="Corners" min={3} max={12} value={Math.round(mask.sides ?? 6)} onChange={(sides) => set({ sides }, 'sides')} keyed={keyed('sides')} normal={6} />}
      <SliderRow label="Soft edge" min={0} max={100} value={Math.round(mask.feather)} onChange={(feather) => set({ feather }, 'feather')} keyed={keyed('feather')} normal={0} />
      {!found && !isFade(mask) && <SliderRow label="Edge in / out" value={Math.round(mask.grow ?? 0)} onChange={(v) => set({ grow: v || undefined }, 'grow')} keyed={keyed('grow')} normal={0} />}
      {found && <p className="hint">People are found in every picture. The first time takes a moment.</p>}
      <SliderRow label="Opacity" min={0} max={100} value={Math.round(mask.opacity ?? 100)} onChange={(v) => set({ opacity: v === 100 ? undefined : v }, 'opacity')} keyed={keyed('opacity')} normal={100} />
      <SwitchRow label={isPlace(item) ? 'Only outside' : 'Show the outside'} on={mask.invert} onChange={(invert) => set({ invert })} keyed={keyed('invert')} />
      {(item.type === 'video' || item.type === 'effect') && mask.shape !== 'half' && !found && (
        <>
          <span className="caption">Follow in the video</span>
          <FollowButtons ed={ed} what="mask" grow={grow} />
          <SwitchRow label="Change the size too" on={grow} onChange={setGrow} />
        </>
      )}
    </Section>
  );
}
