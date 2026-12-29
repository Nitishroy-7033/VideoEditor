// The crop and the edge of a picture: kept shape, shape of the clip, round corners, soft edge, border, shadow and ready looks.
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { CROP_RATIOS, FRAME_LOOKS, MASKS } from '../data/catalog';
import { cropShape, fitRatio, NO_CROP, setSide, type Crop, type Side } from '../model/crop';
import { PLAIN_SHAPE } from '../model/arrange';
import { FLAT, isFace } from '../model/corners';
import { changeMask, dropMask, newMask } from '../model/masks';
import { NO_FRAME, noAuto, type Frame, type Item, type Mask } from '../model/project';
import { Button, ColorField, IconButton, NumField, PairRow, Section, Segmented, Select, SliderRow, SwitchRow } from './ui';
import { keyedOf, type Editor } from './useEditor';

/** Width / height of the file of a clip. */
export const pictureOf = (ed: Editor, item: Item) => {
  if (item.shape) return item.shape.w / item.shape.h;
  const media = ed.media.find((m) => m.id === item.media);
  return media?.width && media.height ? media.width / media.height : 16 / 9;
};

/** A mask over the whole picture. Round shapes are really round, not as wide as the picture. */
function wholeMask(shape: string, crop: Crop, picture: number): Partial<Mask> {
  const r = cropShape(crop, picture);
  const size = shape === 'rect' || shape === 'round' ? { w: 1, h: 1 } : r > 1 ? { w: 1 / r, h: 1 } : { w: 1, h: r };
  return { shape, x: 0.5, y: 0.5, turn: 0, feather: 0, invert: false, ...size, ...(shape === 'polygon' ? { sides: 6 } : {}) };
}

const SIDE_NAMES: [Side, string][] = [['l', 'Left'], ['r', 'Right'], ['t', 'Top'], ['b', 'Bottom']];

export function CropSection({ ed, item }: { ed: Editor; item: Item }) {
  const [link, setLink] = useState(false);
  const [unit, setUnit] = useState<'%' | 'px'>('%');
  const media = ed.media.find((m) => m.id === item.media);
  const picture = pictureOf(ed, item);
  const rule = { ratio: item.cropRatio, picture, link };
  const cropping = ed.drawing?.kind === 'crop';
  const ratio = (v: string) => {
    const r = Number(v);
    ed.edit({ cropRatio: r || undefined, crop: r ? fitRatio(item.crop, r, picture) : item.crop });
  };
  return (
    <Section title="Crop" onReset={() => ed.edit({ ...noAuto(item, 'crop'), crop: NO_CROP, cropRatio: undefined })}>
      <div className="optional">
        <Select label="Shape of the crop" value={String(item.cropRatio ?? 0)} options={CROP_RATIOS} onChange={ratio} />
        <IconButton icon="crop" label="Crop in the picture" size={15} active={cropping} onClick={() => ed.setDrawing(cropping ? null : { kind: 'crop' })} />
      </div>
      {cropping && <p className="hint">Drag the edges and corners in the picture. Double-click or press Esc to finish.</p>}
      <SwitchRow label="Same on both sides" on={link} onChange={setLink} />
      {!!media?.width && <Segmented label="Unit of the crop" options={['%', 'px'] as const} value={unit} onChange={setUnit} />}
      {SIDE_NAMES.map(([side, name]) => {
        const whole = unit === 'px' && media ? (side === 'l' || side === 'r' ? media.width : media.height) : 100;
        return (
          <SliderRow key={side} label={name} min={0} max={Math.round(whole * 0.9)} value={Math.round(item.crop[side] * whole)}
            onChange={(v) => ed.edit({ crop: setSide(item.crop, side, v / whole, rule) }, `crop-${side}`)} keyed={keyedOf(ed, item, `crop.${side}`)} />
        );
      })}
      {unit === 'px' && media && <p className="hint">{`${Math.round((1 - item.crop.l - item.crop.r) * media.width)} × ${Math.round((1 - item.crop.t - item.crop.b) * media.height)} of ${media.width} × ${media.height} pixels are left.`}</p>}
      <Button icon="expand" title="Makes the cropped picture cover the scene again" onClick={() => ed.edit({ fit: 'fill', scale: 1, ...PLAIN_SHAPE, x: 0.5, y: 0.5, ax: undefined, ay: undefined })}>Fill the scene</Button>
    </Section>
  );
}

const SHAPES = MASKS.filter(([id]) => id !== 'half' && id !== 'linear' && id !== 'radial');
const CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

export function PerspectiveSection({ ed, item }: { ed: Editor; item: Item }) {
  const corners = item.corners ?? FLAT;
  const pulling = ed.drawing?.kind === 'corners';
  const set = (at: number, v: number) => { const next = corners.map((c, i) => (i === at ? v / 100 : c)); if (isFace(next)) ed.edit({ corners: next }, `corners-${at}`); };
  return (
    <Section title="Perspective" closed onReset={() => ed.edit({ corners: undefined, ...noAuto(ed.item!, 'corners') })}>
      <Button icon="expand" className={pulling ? 'is-on' : ''} onClick={() => ed.setDrawing(pulling ? null : { kind: 'corners' })}>Pull the corners in the picture</Button>
      {pulling && <p className="hint">Drag a corner onto the wall, screen or table. Double-click or press Esc to finish.</p>}
      {CORNERS.map((name, i) => (
        <PairRow key={name} label={name} keyed={keyedOf(ed, item, 'corners')} onReset={() => { const next = corners.map((c, j) => (j >> 1 === i ? 0 : c)); if (isFace(next)) ed.edit({ corners: next }); }}>
          <NumField label={`${name} X`} unit="%" value={Math.round(corners[i * 2] * 100)} onChange={(v) => set(i * 2, v)} min={-300} max={300} />
          <NumField label={`${name} Y`} unit="%" value={Math.round(corners[i * 2 + 1] * 100)} onChange={(v) => set(i * 2 + 1, v)} min={-300} max={300} />
        </PairRow>
      ))}
    </Section>
  );
}

export function ShapeSection({ ed, item }: { ed: Editor; item: Item }) {
  const f = item.frame ?? NO_FRAME;
  const setFrame = (patch: Partial<Frame>, group?: string) => ed.edit({ frame: { ...f, ...patch } }, group);
  const mask = item.masks?.[0]; // the shape is the first mask. The others are on the Effects screen
  const setMask = (patch: Partial<Mask>, group?: string) => ed.edit(changeMask(item, mask!.id, patch), group);
  const shape = !mask ? 'rect' : SHAPES.some(([id]) => id === mask.shape) ? mask.shape : '';
  const choose = (next: string) => {
    if (next === 'rect') return mask && ed.edit(dropMask(item, mask.id));
    if (mask && mask.shape !== 'half') return setMask({ shape: next, points: undefined, sides: next === 'polygon' ? mask.sides ?? 6 : mask.sides });
    const whole = wholeMask(next, item.crop, pictureOf(ed, item));
    if (mask) setMask(whole); else ed.edit({ masks: [newMask([], whole)] });
  };
  const options = shape ? SHAPES : [['', mask?.shape === 'path' ? 'Own shape' : 'Mask'] as const, ...SHAPES];
  const corners = f.corners;
  return (
    <Section title="Shape and corners" onReset={() => ed.edit({
      ...(mask && dropMask(item, mask.id)), ...noAuto(item, ...(mask ? [`masks.${mask.id}`] : []), 'frame.round', 'frame.corners', 'frame.soft'), frame: { ...f, round: 0, corners: undefined, soft: 0 },
    })}>
      <Select label="Shape" value={shape} options={options} onChange={choose} keyed={undefined} />
      {mask?.shape === 'polygon' && (
        <SliderRow label="Corners" min={3} max={12} value={Math.round(mask.sides ?? 6)} onChange={(sides) => setMask({ sides }, 'mask-sides')} keyed={keyedOf(ed, item, `masks.${mask.id}.sides`)} />
      )}
      {mask && <SwitchRow label="Show the outside" on={mask.invert} onChange={(invert) => setMask({ invert })} keyed={keyedOf(ed, item, `masks.${mask.id}.invert`)} />}
      <SliderRow label="Roundness" min={0} max={100} value={Math.round(f.round)} onChange={(round) => setFrame({ round, corners: corners && corners.map(() => round) as Frame['corners'] }, 'frame-round')} keyed={keyedOf(ed, item, 'frame.round')} />
      <SwitchRow label="Each corner on its own" on={!!corners} onChange={(own) => setFrame({ corners: own ? [f.round, f.round, f.round, f.round] : undefined })} />
      {corners && CORNERS.map((name, i) => (
        <SliderRow key={name} label={name} min={0} max={100} value={Math.round(corners[i])}
          onChange={(v) => setFrame({ corners: corners.map((c, j) => (j === i ? v : c)) as Frame['corners'] }, `frame-corner-${i}`)} keyed={keyedOf(ed, item, 'frame.corners')} />
      ))}
      <SliderRow label="Soft edge" min={0} max={100} value={Math.round(f.soft)} onChange={(soft) => setFrame({ soft }, 'frame-soft')} keyed={keyedOf(ed, item, 'frame.soft')} />
      {mask && <p className="hint">Place, size and turn of the shape are on the Effects screen, under Masks.</p>}
    </Section>
  );
}

export function BorderSection({ ed, item }: { ed: Editor; item: Item }) {
  const f = item.frame ?? NO_FRAME;
  const setFrame = (patch: Partial<Frame>, group?: string) => ed.edit({ frame: { ...f, ...patch } }, group);
  return (
    <Section title="Border" on={f.border > 0} onToggle={(on) => setFrame({ border: on ? 10 : 0 })} onReset={() => ed.edit({ ...noAuto(item, 'frame.border', 'frame.borderColor'), frame: { ...f, border: 0, borderColor: NO_FRAME.borderColor, outside: undefined } })}>
      <SliderRow label="Width" min={0} max={100} value={Math.round(f.border)} onChange={(border) => setFrame({ border }, 'frame-border')} keyed={keyedOf(ed, item, 'frame.border')} />
      <ColorField label="Border color" value={f.borderColor} onChange={(borderColor) => setFrame({ borderColor }, 'frame-border-color')} keyed={keyedOf(ed, item, 'frame.borderColor')} />
      <Segmented label="Place of the border" options={['inside', 'outside'] as const} value={f.outside ? 'outside' : 'inside'}
        onChange={(v) => setFrame({ outside: v === 'outside' || undefined })} render={(v) => (v === 'inside' ? 'On the edge' : 'Around it')} />
    </Section>
  );
}

export function ShadowSection({ ed, item }: { ed: Editor; item: Item }) {
  const f = item.frame ?? NO_FRAME;
  const setFrame = (patch: Partial<Frame>, group?: string) => ed.edit({ frame: { ...f, ...patch } }, group);
  const { shadow, shadowColor, shadowBlur, shadowX, shadowY } = NO_FRAME;
  return (
    <Section title="Shadow" on={f.shadow > 0} onToggle={(on) => setFrame({ shadow: on ? 50 : 0 })} onReset={() => ed.edit({ ...noAuto(item, 'frame.shadow', 'frame.shadowColor', 'frame.shadowBlur', 'frame.shadowX', 'frame.shadowY'), frame: { ...f, shadow, shadowColor, shadowBlur, shadowX, shadowY } })}>
      <SliderRow label="Strength" min={0} max={100} value={Math.round(f.shadow)} onChange={(v) => setFrame({ shadow: v }, 'frame-shadow')} keyed={keyedOf(ed, item, 'frame.shadow')} />
      <ColorField label="Shadow color" value={f.shadowColor} onChange={(v) => setFrame({ shadowColor: v }, 'frame-shadow-color')} keyed={keyedOf(ed, item, 'frame.shadowColor')} />
      <SliderRow label="Blur" min={0} max={100} value={Math.round(f.shadowBlur)} onChange={(v) => setFrame({ shadowBlur: v }, 'frame-shadow-blur')} keyed={keyedOf(ed, item, 'frame.shadowBlur')} />
      <SliderRow label="Left / right" value={Math.round(f.shadowX)} onChange={(v) => setFrame({ shadowX: v }, 'frame-shadow-x')} keyed={keyedOf(ed, item, 'frame.shadowX')} />
      <SliderRow label="Up / down" value={Math.round(f.shadowY)} onChange={(v) => setFrame({ shadowY: v }, 'frame-shadow-y')} keyed={keyedOf(ed, item, 'frame.shadowY')} />
    </Section>
  );
}

/** Ready looks: one click sets crop, shape, corners, border and shadow together. */
export function LooksSection({ ed, item }: { ed: Editor; item: Item }) {
  const use = (look: (typeof FRAME_LOOKS)[number]) => {
    const picture = pictureOf(ed, item);
    const ratio = 'ratio' in look ? look.ratio : undefined;
    const crop = ratio ? fitRatio(NO_CROP, ratio, picture) : item.crop;
    ed.edit({
      ...('place' in look ? look.place : {}),
      frame: { ...NO_FRAME, ...look.frame },
      masks: 'circle' in look ? [newMask([], wholeMask('circle', crop, picture))] : undefined,
      ...(ratio ? { crop, cropRatio: ratio } : {}),
    });
  };
  return (
    <Section title="Looks">
      <div className="cards cards--3">
        {FRAME_LOOKS.map((look) => (
          <button key={look.name} type="button" className="card-btn" onClick={() => use(look)}>
            <Icon name={look.icon} size={18} />
            {look.name}
          </button>
        ))}
      </div>
    </Section>
  );
}
