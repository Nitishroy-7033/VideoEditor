// The size, place, turn, mirror, see-through and crop of one source, as in the Transform of streaming programs.
import { FONTS, TEXT, TEXT_BOX, TEXT_OUTLINE } from '../../data/catalog';
import { Button, ColorField, IconButton, NumField, PairRow, Row, Section, Segmented, Select, SliderRow, SwitchRow } from '../../editor/ui';
import { clamp, hasFrame, NO_FRAME, type Frame } from '../../model/project';
import type { TextLook } from './extras';
import { brandOf, keepBrand } from './layouts';
import { LEAST_SCALE, WHOLE, type Place } from './places';

type Crop = { l: number; t: number; r: number; b: number };
const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 };
/** Space between a box and the edge, when it is put in a corner. */
const EDGE = 0.02;
const CORNERS = [['', 'Put it…'], ['middle', 'In the middle'], ['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']] as const;

const FRAME_CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

/** The crop that leaves a square in the middle of what is seen now, for a round picture. */
export function squareCrop(c: Crop, shape: number): Crop {
  const [w, h] = [1 - c.l - c.r, 1 - c.t - c.b];
  const [x, y] = [(w * (1 - Math.min(1, 1 / shape))) / 2, (h * (1 - Math.min(1, shape))) / 2];
  return { l: c.l + x, t: c.t + y, r: c.r + x, b: c.b + y };
}

/** Width and height of a box, as parts of the picture. `shape`: width by height of what is seen, `r`: of the picture. */
const sizeIn = (scale: number, shape: number, r: number): [number, number] => [Math.min(1, shape / r) * scale, Math.min(1, r / shape) * scale];

/** A scale that covers the whole picture, with no bars, for this shape. */
export const fillScale = (shape: number, r: number) => Math.max(shape / r, r / shape);

/** The place for a corner, so the box keeps its size and stays inside. */
export function cornerPlace(place: Place, corner: string, shape: number, r: number): Place {
  if (corner === 'middle') return { ...place, x: 0.5, y: 0.5 };
  const [w, h] = sizeIn(place.scale, shape, r);
  const x = corner.endsWith('l') ? w / 2 + EDGE : 1 - w / 2 - EDGE;
  const y = corner.startsWith('t') ? h / 2 + EDGE : 1 - h / 2 - EDGE;
  return { ...place, x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
}

export function LookSettings({ place, shape, r, onPlace, crop, onCrop, cropping, onCropping, busy }: {
  place: Place;
  /** Width by height of what is seen. Without it (text): no fill and no corners. */
  shape?: number;
  r: number;
  onPlace(p: Place | undefined): void;
  /** Without `onCrop`: it cannot be cropped. */
  crop?: Crop; onCrop?(c: Crop | undefined): void;
  cropping?: boolean; onCropping?(): void; busy?: boolean;
}) {
  const set = (next: Partial<Place>) => onPlace({ ...place, ...next });
  const f = place.frame ?? NO_FRAME;
  /** An edge that changes nothing is not kept. */
  const kept = (next: Frame) => (next.corners || hasFrame(next) ? next : undefined);
  const setFrame = (next: Partial<Frame>) => set({ frame: kept({ ...f, ...next }) });
  const c = crop ?? NO_CROP;
  const cropTo = (sides: Partial<Crop>) => {
    const next = { ...c, ...sides };
    onCrop!(Object.values(next).every((x) => !x) ? undefined : next);
  };
  const cut = (side: keyof Crop, percent: number) => {
    const other = { l: 'r', r: 'l', t: 'b', b: 't' }[side] as keyof Crop;
    const v = clamp(percent / 100, 0, 0.9 - c[other]);
    cropTo({ [side]: v });
  };
  return (
    <>
      <Section title="Size and place" onReset={() => onPlace(undefined)}>
        <div className="recview__acts">
          <Button icon="shrink" onClick={() => set({ x: 0.5, y: 0.5, scale: 1 })}>Fit</Button>
          {shape && <Button icon="expand" onClick={() => set({ x: 0.5, y: 0.5, scale: fillScale(shape, r) })}>Fill</Button>}
        </div>
        {shape && <Row label="Move"><Select label="Put it in a corner or the middle" value="" options={CORNERS} onChange={(v) => v && onPlace(cornerPlace(place, v, shape, r))} /></Row>}
        <SliderRow label="Size" min={LEAST_SCALE * 100} max={200} value={Math.round(place.scale * 100)} normal={100} onChange={(v) => set({ scale: v / 100 })} />
        <PairRow label="Place %" onReset={() => set({ x: WHOLE.x, y: WHOLE.y })}>
          <NumField label="Left to right" min={0} max={100} value={Math.round(place.x * 100)} onChange={(v) => set({ x: clamp(v / 100, 0, 1) })} />
          <NumField label="Top to bottom" min={0} max={100} value={Math.round(place.y * 100)} onChange={(v) => set({ y: clamp(v / 100, 0, 1) })} />
        </PairRow>
        <SliderRow label="Turn" min={-180} max={180} value={place.turn ?? 0} normal={0} onChange={(turn) => set({ turn: turn || undefined })} />
        <Row label="Mirror" onReset={place.flipX || place.flipY ? () => set({ flipX: undefined, flipY: undefined }) : undefined}>
          <div className="recview__mirror">
            <IconButton icon="flipX" label="Mirror left and right" active={!!place.flipX} onClick={() => set({ flipX: !place.flipX || undefined })} />
            <IconButton icon="flipY" label="Mirror up and down" active={!!place.flipY} onClick={() => set({ flipY: !place.flipY || undefined })} />
          </div>
        </Row>
      </Section>
      <Section title={shape ? 'Opacity and corners' : 'Opacity'} onReset={place.opacity === undefined && !f.round && !f.corners && !f.soft ? undefined : () => set({ opacity: undefined, frame: kept({ ...f, round: 0, corners: undefined, soft: 0 }) })}>
        <SliderRow label="Opacity" min={0} max={100} value={Math.round((place.opacity ?? 1) * 100)} normal={100} onChange={(v) => set({ opacity: v >= 100 ? undefined : v / 100 })} />
        {shape && (
          <>
            <SliderRow label="Roundness" min={0} max={100} value={Math.round(f.round)} normal={0} onChange={(round) => setFrame({ round, corners: f.corners && [round, round, round, round] })} />
            <SwitchRow label="Each corner on its own" on={!!f.corners} onChange={(own) => setFrame({ corners: own ? [f.round, f.round, f.round, f.round] : undefined })} />
            {f.corners?.map((v, i) => <SliderRow key={FRAME_CORNERS[i]} label={FRAME_CORNERS[i]} min={0} max={100} value={Math.round(v)} normal={0} onChange={(to) => setFrame({ corners: f.corners!.map((c, j) => (j === i ? to : c)) as Frame['corners'] })} />)}
            <SliderRow label="Soft edge" min={0} max={100} value={Math.round(f.soft)} normal={0} onChange={(soft) => setFrame({ soft })} />
            {onCrop && <Button onClick={() => { onCrop(squareCrop(c, shape)); setFrame({ round: 100, corners: undefined }); }}>Make it a circle</Button>}
          </>
        )}
      </Section>
      {shape && (
        <Section title="Border" on={f.border > 0} onToggle={(on) => setFrame({ border: on ? 20 : 0 })} onReset={() => setFrame({ border: 0, borderColor: NO_FRAME.borderColor })}>
          <SliderRow label="Width" min={1} max={100} value={Math.round(f.border)} normal={20} onChange={(border) => setFrame({ border })} />
          <Row label="Color"><ColorField label="Color of the border" value={f.borderColor} onChange={(borderColor) => setFrame({ borderColor })} /></Row>
        </Section>
      )}
      {shape && (
        <Section title="Shadow" on={f.shadow > 0} onToggle={(on) => setFrame({ shadow: on ? 50 : 0 })} onReset={() => setFrame({ shadow: 0, shadowColor: NO_FRAME.shadowColor, shadowBlur: NO_FRAME.shadowBlur, shadowX: NO_FRAME.shadowX, shadowY: NO_FRAME.shadowY })}>
          <SliderRow label="Strength" min={1} max={100} value={Math.round(f.shadow)} normal={50} onChange={(shadow) => setFrame({ shadow })} />
          <SliderRow label="Blur" min={0} max={100} value={Math.round(f.shadowBlur)} normal={NO_FRAME.shadowBlur} onChange={(shadowBlur) => setFrame({ shadowBlur })} />
          <SliderRow label="Left / right" value={Math.round(f.shadowX)} normal={NO_FRAME.shadowX} onChange={(shadowX) => setFrame({ shadowX })} />
          <SliderRow label="Up / down" value={Math.round(f.shadowY)} normal={NO_FRAME.shadowY} onChange={(shadowY) => setFrame({ shadowY })} />
          <Row label="Color"><ColorField label="Color of the shadow" value={f.shadowColor} onChange={(shadowColor) => setFrame({ shadowColor })} /></Row>
        </Section>
      )}
      {onCrop && (
        <Section title="Crop" onReset={crop && (() => onCrop(undefined))}>
          <PairRow label="Sides %" names={['Left', 'Right']} onReset={c.l || c.r ? () => cropTo({ l: 0, r: 0 }) : undefined}>
            <NumField label="Crop on the left" min={0} max={90} value={Math.round(c.l * 100)} onChange={(v) => cut('l', v)} />
            <NumField label="Crop on the right" min={0} max={90} value={Math.round(c.r * 100)} onChange={(v) => cut('r', v)} />
          </PairRow>
          <PairRow label="Ends %" names={['Top', 'Bottom']} onReset={c.t || c.b ? () => cropTo({ t: 0, b: 0 }) : undefined}>
            <NumField label="Crop at the top" min={0} max={90} value={Math.round(c.t * 100)} onChange={(v) => cut('t', v)} />
            <NumField label="Crop at the bottom" min={0} max={90} value={Math.round(c.b * 100)} onChange={(v) => cut('b', v)} />
          </PairRow>
          {onCropping && <Button icon="crop" disabled={busy} onClick={onCropping}>{cropping ? 'Done' : 'Crop in the picture'}</Button>}
        </Section>
      )}
    </>
  );
}

/** How a text looks: font, weight, color, a box behind it, an outline and where its lines start. */
export function TextLookSettings({ look, onLook }: { look: TextLook; onLook(l: TextLook | undefined): void }) {
  const st = { ...TEXT, ...look };
  const set = (next: TextLook) => onLook({ ...look, ...next });
  return (
    <Section title="Text" onReset={() => onLook(undefined)}>
      <Row label="Font"><Select label="Font" fonts value={st.font} options={FONTS.map((f) => [f, f] as const)} onChange={(font) => set({ font })} /></Row>
      <Row label="Weight"><Segmented label="Weight of the letters" options={WEIGHTS} value={st.weight >= 700 ? 'Bold' : 'Normal'} onChange={(v) => set({ weight: v === 'Bold' ? 700 : 400 })} /></Row>
      <Row label="Align"><Segmented label="Where the lines start" options={ALIGNS} value={st.align} render={(v) => ALIGN_NAME[v]} onChange={(align) => set({ align })} /></Row>
      <Row label="Color"><ColorField label="Color of the text" value={st.color} onChange={(color) => set({ color })} /></Row>
      <SwitchRow label="Box behind it" on={!!st.back} onChange={(on) => set({ back: on ? TEXT_BOX : null })} />
      {st.back && <Row label="Box color"><ColorField label="Color of the box" value={st.back} onChange={(back) => set({ back })} /></Row>}
      <SwitchRow label="Outline" on={!!st.border} onChange={(on) => set({ border: on ? TEXT_OUTLINE : null })} />
      {st.border && (
        <>
          <Row label="Outline color"><ColorField label="Color of the outline" value={st.border} onChange={(border) => set({ border })} /></Row>
          <SliderRow label="Outline width" min={1} max={16} value={st.borderWidth} normal={TEXT.borderWidth} onChange={(borderWidth) => set({ borderWidth })} />
        </>
      )}
      <div className="recview__acts">
        <Button onClick={() => keepBrand(look)}>Save as brand</Button>
        <Button onClick={() => onLook({ ...look, ...brandOf() })}>Use brand</Button>
      </div>
    </Section>
  );
}
const WEIGHTS = ['Normal', 'Bold'] as const;
const ALIGNS = ['left', 'center', 'right'] as const;
const ALIGN_NAME = { left: 'Left', center: 'Middle', right: 'Right' };

/** A video or a sound file: begins again, and how loud it is in the stream and the recording. */
export function FileSettings({ loop, volume, sound, onChange }: { loop?: boolean; volume?: number; sound: boolean; onChange(next: { loop?: boolean; volume?: number }): void }) {
  return (
    <Section title={sound ? 'Sound file' : 'Video file'}>
      <SwitchRow label="Loop" on={!!loop} onChange={(on) => onChange({ loop: on || undefined })} />
      <SliderRow label="Volume" min={0} max={200} value={Math.round((volume ?? 1) * 100)} normal={100} onChange={(v) => onChange({ volume: v === 100 ? undefined : v / 100 })} />
    </Section>
  );
}
