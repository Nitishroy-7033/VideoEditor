// Parts of the panels for the structure of a video: own ratio, anchor point, corners, layouts, one clip of many, scenes, steady picture.
import { useState } from 'react';
import { boxOf } from '../engine/draw';
import { cellsOf, layoutItems, layoutsFor, PLAIN_SHAPE, placed, setAnchor, toCorner, type Layout } from '../model/arrange';
import { endOf, isLocked, noAuto, posed, RATIOS, ratioValue, sceneSize, type Item } from '../model/project';
import { Button, IconButton, IconRow, NumField, Row, Section, SliderRow, SwitchRow } from './ui';
import { between, keyedOf, type Editor } from './useEditor';

/* ---------- Ratio with own numbers ---------- */

const WIDEST = 4; // times as wide as high, or as high as wide

/** The last card of the ratios. It opens two numbers. */
export function OwnRatio({ ed }: { ed: Editor }) {
  const { ratio } = ed.project;
  const own = !RATIOS.includes(ratio);
  const [open, setOpen] = useState(own);
  const [draft, setDraft] = useState<[number, number]>(() => (own ? (ratio.split(':').map(Number) as [number, number]) : [1000, 1500]));
  const [w, h] = draft;
  const good = w / h <= WIDEST && h / w <= WIDEST;
  const s = 22 / Math.max(ratioValue(ratio), 1);
  return (
    <>
      <button type="button" role="radio" aria-checked={own} aria-expanded={open} aria-label="Own ratio" className={`ratio ${own ? 'is-active' : ''}`} onClick={() => setOpen(!open)}>
        {own && <i style={{ width: ratioValue(ratio) * s, height: s }} />}Own
      </button>
      {open && (
        <div className="ratios__own">
          <NumField label="Own width" unit="wide" min={1} max={10000} value={w} onChange={(v) => setDraft([v, h])} />
          <NumField label="Own height" unit="high" min={1} max={10000} value={h} onChange={(v) => setDraft([w, v])} />
          <Button disabled={!good || ratio === `${w}:${h}`} onClick={() => ed.change((p) => ({ ...p, ratio: `${w}:${h}` }))}>Use</Button>
          {!good && <p className="hint">One side can be at most {WIDEST} times as long as the other.</p>}
        </div>
      )}
    </>
  );
}

/* ---------- One clip: corner and anchor point ---------- */

const CORNERS = [['cornerTL', 'Top left', -1, -1], ['cornerTR', 'Top right', 1, -1], ['cornerBL', 'Bottom left', -1, 1], ['cornerBR', 'Bottom right', 1, 1]] as const;

const shapeOf = (ed: Editor, item: Item) => { const m = ed.media.find((x) => x.id === item.media); return m?.height ? m.width / m.height : 1; };

/** Picture in picture: small in a corner. */
export function CornerRow({ ed, item }: { ed: Editor; item: Item }) {
  return (
    <Row label="To a corner">
      <div className="keybar">
        {CORNERS.map(([icon, name, side, up]) => (
          <IconButton key={icon} icon={icon} label={`Small, ${name.toLowerCase()}`} variant="soft" size={15}
            onClick={() => ed.edit(toCorner(item, side, up, shapeOf(ed, item), ratioValue(ed.project.ratio)))} />
        ))}
      </div>
    </Row>
  );
}

const PLACES = [['placeLeft', 'left', 'To the left edge'], ['placeCenter', 'center', 'To the middle, sideways'], ['placeRight', 'right', 'To the right edge'],
  ['placeTop', 'top', 'To the top edge'], ['placeMiddle', 'middle', 'To the middle, up and down'], ['placeBottom', 'bottom', 'To the bottom edge']] as const;

/** Puts the clip or text at an edge or in the middle of the picture. `item` as it is at the playhead. */
export function PlaceRow({ ed, item }: { ed: Editor; item: Item }) {
  const [W, H] = sceneSize(ed.project.ratio);
  const box = boxOf(item, ed.media.find((m) => m.id === item.media), W, H);
  return (
    <IconRow label="Place in the picture">
      {PLACES.map(([icon, side, name]) => <IconButton key={side} icon={icon} label={name} variant="soft" size={16} disabled={!box} onClick={() => box && ed.edit(placed(item, box, W, H, side))} />)}
    </IconRow>
  );
}

/** What changes in a clip when its anchor point moves. `item` as it is stored, because every keyframe moves with the point. Its crop, fit and text are taken as they are now. */
function anchored(ed: Editor, item: Item, x: number, y: number): Partial<Item> {
  const [W, H] = sceneSize(ed.project.ratio);
  const box = boxOf({ ...posed(item, ed.engine.time), scale: 1, scaleX: undefined, scaleY: undefined }, ed.media.find((m) => m.id === item.media), W, H);
  return box ? setAnchor(item, x, y, [box.w, box.h, W, H]) : {};
}

/** "Reset" of the place: its keyframes and the anchor point go too. */
export const resetPlace = (ed: Editor, item: Item) => ed.edit({
  ...noAuto(item, 'x', 'y', 'scale', 'scaleX', 'scaleY', 'turn', 'skewX', 'skewY', 'flipX', 'flipY', 'fit'), ...PLAIN_SHAPE, x: 0.5, y: 0.5, scale: 1, turn: 0, flipX: false, flipY: false, fit: 'fit', ax: undefined, ay: undefined,
});

export function AnchorSection({ ed, item }: { ed: Editor; item: Item }) {
  const { ax = 0.5, ay = 0.5 } = item;
  const set = (x: number, y: number, group?: string) => ed.edit(anchored(ed, item, x, y), group);
  return (
    <Section title="Anchor point" closed onReset={() => set(0.5, 0.5)}>
      <SliderRow label="Left / right" min={0} max={100} value={Math.round(ax * 100)} onChange={(v) => set(v / 100, ay, 'anchor')} />
      <SliderRow label="Up / down" min={0} max={100} value={Math.round(ay * 100)} onChange={(v) => set(ax, v / 100, 'anchor')} />
      <p className="hint">The clip is turned and sized around this point.</p>
    </Section>
  );
}

/* ---------- Several clips ---------- */

const LAYOUT_NAME: Record<Layout, string> = { beside: 'Side by side', above: 'Stacked', grid: 'Grid', corner: 'In a corner' };

export function LayoutSection({ ed, items }: { ed: Editor; items: Item[] }) {
  const pictures = items.filter((i) => i.type === 'video' || i.type === 'image');
  const layouts = layoutsFor(pictures.length);
  if (!layouts.length) return null;
  const ratio = ratioValue(ed.project.ratio);
  const s = 34 / Math.max(ratio, 1 / ratio, 1.3);
  const use = (layout: Layout) => {
    if (pictures.some((i) => isLocked(ed.project, i))) return ed.say('One of these clips is on a locked layer');
    const next = layoutItems(ed.project, pictures.map((i) => i.id), layout, (i) => shapeOf(ed, i));
    ed.change(() => next);
    // Goes to a moment with all of them, when the playhead is somewhere else.
    const shown = next.items.filter((i) => pictures.some((o) => o.id === i.id));
    const from = Math.max(...shown.map((i) => i.at));
    if (ed.engine.time < from || ed.engine.time >= Math.min(...shown.map(endOf))) ed.engine.seek(from);
  };
  return (
    <Section title="Show together">
      <div className="layouts">
        {layouts.map((layout) => (
          <button key={layout} type="button" className="card-btn" onClick={() => use(layout)}>
            <span className="layouts__scene" style={{ width: ratio * s, height: s }}>
              {cellsOf(layout, pictures.length, ratio).map((c, i) => <i key={i} style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }} />)}
            </span>
            {LAYOUT_NAME[layout]}
          </button>
        ))}
      </div>
      <p className="hint">Clips that follow each other are put on top of each other first, so all start at the same time.</p>
    </Section>
  );
}

export function MergeSection({ ed }: { ed: Editor }) {
  return (
    <Section title="One clip">
      <Button icon="merge" disabled={!!ed.working} onClick={() => void ed.merge()}>Merge into one clip</Button>
      <p className="hint">Then you can move, cut and change them like a single video, also together with other clips. "Take apart" brings them back.</p>
    </Section>
  );
}

/* ---------- Tools that look at the file ---------- */

export function ScenesSection({ ed }: { ed: Editor }) {
  const [sense, setSense] = useState(50);
  return (
    <Section title="Find scenes" closed>
      <SliderRow label="Sensitivity" min={0} max={100} value={sense} onChange={setSense} />
      <Button icon="split" disabled={!!ed.working} onClick={() => void ed.cutScenes(sense)}>Cut at scene changes</Button>
      <p className="hint">Cuts the clip where the picture suddenly becomes another one.</p>
    </Section>
  );
}

export function SteadySection({ ed, item }: { ed: Editor; item: Item }) {
  const { steady } = item;
  // The clip was made longer than the part that was looked at.
  const longer = steady && (item.start < steady.from - 0.1 || item.end > steady.to + 0.1);
  return (
    <Section title="Steady picture" on={!!steady && !steady.off}
      onToggle={(on) => (steady ? ed.edit({ steady: { ...steady, off: on ? undefined : true } }) : ed.working ? ed.say('Wait until the other clip is ready') : void ed.makeSteady())}>
      {steady && !steady.off && <SliderRow label="Strength" min={0} max={100} value={between(ed, item, 'steady.strength', steady.strength)} onChange={(strength) => ed.edit({ steady: { ...steady, strength } }, 'steady')} keyed={keyedOf(ed, item, 'steady.strength')} />}
      {longer && !steady.off && <Button icon="replace" disabled={!!ed.working} onClick={() => void ed.makeSteady()}>Look at the new part too</Button>}
      <p className="hint">{steady ? 'The picture is a little larger, so its moving edges are not seen.' : 'Looks at the whole clip first. This takes a moment.'}</p>
    </Section>
  );
}
