// More tools of the Color screen. Each one is a group of sections for the panel that is made in colorPanels.tsx.
import { Icon } from '../components/Icon';
import { cleanGrade, FILM_LOOKS, NO_FILM, NO_TONING, TONING_LOOKS, TONING_PARTS, type Film, type Toning } from '../model/grade';
import { changePart, dropPart, newPart, PART_KINDS, placePart, twinPart, withPart, type PartKind } from '../model/parts';
import { noAuto, ratioValue, type Item } from '../model/project';
import { LOG_KNEE, spaceOf, SPACES } from '../model/spaces';
import { MasksSection, START_BRUSH } from './maskPanels';
import { Note, Button, MenuItem, Pop, Row, Section, Select, SliderRow, SortList } from './ui';
import { keyedOf, type Editor } from './useEditor';

/* ---------- Split toning ---------- */

/** A tint for each part of the brightness. The wheels move the light too, this only adds color. */
export function ToningSections({ ed, item }: { ed: Editor; item: Item }) {
  const { grade } = item;
  const now = { ...NO_TONING, ...grade?.toning };
  const set = (patch: Partial<Toning>, group?: string) => ed.edit({ grade: { ...grade, toning: { ...now, ...patch } } }, group && `toning-${group}`);
  const reset = (...keys: (keyof Toning)[]) => () => {
    const next = { ...now, ...Object.fromEntries(keys.map((k) => [k, NO_TONING[k]])) };
    const empty = (Object.keys(next) as (keyof Toning)[]).every((k) => next[k] === NO_TONING[k]);
    ed.edit({ ...noAuto(item, ...keys.map((k) => `grade.toning.${k}`)), grade: cleanGrade({ ...grade, toning: empty ? undefined : next }) });
  };
  const slide = (key: keyof Toning, label: string, more: { min?: number; max?: number; tone?: 'hue' } = {}) => (
    <SliderRow label={label} min={0} max={100} value={Math.round(now[key])} normal={NO_TONING[key]} onChange={(v) => set({ [key]: v }, key)} keyed={keyedOf(ed, item, `grade.toning.${key}`)} {...more} />
  );
  // A list, so each group can be pinned.
  return [
    <Section key="looks" title="Ready tints">
      <div className="grid2">
        {TONING_LOOKS.map(([name, look]) => <Button key={name} onClick={() => ed.edit({ ...noAuto(item, 'grade.toning'), grade: { ...grade, toning: { ...NO_TONING, ...look } } })}>{name}</Button>)}
      </div>
    </Section>,
    ...TONING_PARTS.map(([part, name]) => (
      <Section key={part} title={name} onReset={reset(`${part}Hue`, part)}>
        {slide(`${part}Hue`, 'Color', { max: 360, tone: 'hue' })}
        {slide(part, 'Amount')}
      </Section>
    )),
    <Section key="together" title="Together" onReset={reset('balance', 'blend', 'strength')}>
      {slide('balance', 'Balance', { min: -100 })}
      {slide('blend', 'Softness')}
      {slide('strength', 'Strength')}
      <p className="hint">Balance moves the border between dark and light. Softness is how gently one tint goes over into the next.</p>
    </Section>,
  ];
}

/* ---------- The camera: color space and highlights ---------- */

/** Which colors the file has. A log file looks grey until this is right. */
export function CameraSection({ ed, item }: { ed: Editor; item: Item }) {
  const { grade } = item;
  const now = spaceOf(grade?.input);
  const choose = (id: string) => {
    const next = spaceOf(id);
    // These hold more light than a screen shows, so the brightest parts come down softly.
    const wide = next?.group === 'Log' || next?.group === 'HDR';
    const { knee, ...rest } = grade ?? {};
    ed.edit({ grade: cleanGrade({ ...rest, input: next?.id, knee: wide ? knee ?? LOG_KNEE : now ? undefined : knee }) });
  };
  return (
    <Section title="Camera color" closed={!now} onReset={now && (() => choose(''))}>
      <Row label="Color space" tools><Select label="Color space of the file" value={now?.id ?? ''} options={[['', 'Normal (Rec.709, sRGB)'], ...SPACES.map((s) => [s.id, `${s.group}: ${s.name}`] as const)]} onChange={choose} /></Row>
      <p className="hint">{now?.group === 'HDR' ? 'Only for files that do not say themselves that they are HDR. The others are converted already.' : 'Choose what the camera recorded. Clips of different cameras then fit together, and no LUT is needed.'}</p>
    </Section>
  );
}

export function KneeRow({ ed, item }: { ed: Editor; item: Item }) {
  const normal = spaceOf(item.grade?.input)?.group === 'Screen' || !item.grade?.input ? 0 : LOG_KNEE;
  return (
    <div title="How gently the brightest parts end. It brings back light that the exposure or a log file has above white">
      <SliderRow label="Soft highlights" min={0} max={100} value={Math.round(item.grade?.knee ?? 0)} normal={normal} onChange={(v) => ed.edit({ grade: cleanGrade({ ...item.grade, knee: v || undefined }) }, 'knee')} keyed={keyedOf(ed, item, 'grade.knee')} />
    </div>
  );
}

/* ---------- Film ---------- */

const FILM_GROUPS: readonly (readonly [title: string, rows: readonly (readonly [key: keyof Film, name: string, title: string])[]])[] = [
  ['Light', [['halation', 'Halation', 'A red edge around bright things, as on film'], ['bloom', 'Bloom', 'Bright light spreads far in the lens'], ['mist', 'Soft lens', 'As with a soft filter before the lens. Edges stay']]],
  ['Film', [['contrast', 'Film contrast', 'Darker darks and softer lights'], ['bleach', 'Bleach bypass', 'More contrast and less color, as when silver stays in the film'], ['fade', 'Fade', 'Black becomes grey, as in an old print'], ['vignette', 'Dark corners', 'The corners get darker']]],
  ['Grain', [['grain', 'Grain', 'How strong it is. It is another one in every picture'], ['grainSize', 'Grain size', 'Small as on large film, or coarse']]],
];
/** The finish. It is apart from the corrections, and comes after them. */
export function FilmSections({ ed, item }: { ed: Editor; item: Item }) {
  const { grade } = item;
  const now = { ...NO_FILM, ...grade?.film };
  const clean = (next: Film) => cleanGrade({ ...grade, film: (Object.keys(NO_FILM) as (keyof Film)[]).every((k) => next[k] === NO_FILM[k]) ? undefined : next });
  const reset = (...keys: (keyof Film)[]) => () => ed.edit({ ...noAuto(item, ...keys.map((k) => `grade.film.${k}`)), grade: clean({ ...now, ...Object.fromEntries(keys.map((k) => [k, NO_FILM[k]])) }) });
  return [
    <Section key="looks" title="Ready looks" onReset={grade?.film && reset(...(Object.keys(NO_FILM) as (keyof Film)[]))}>
      <div className="grid2">
        {FILM_LOOKS.map(([name, look]) => <Button key={name} onClick={() => ed.edit({ ...noAuto(item, 'grade.film'), grade: { ...grade, film: { ...NO_FILM, ...look } } })}>{name}</Button>)}
      </div>
    </Section>,
    ...FILM_GROUPS.map(([title, rows]) => (
      <Section key={title} title={title} onReset={reset(...rows.map(([k]) => k))}>
        {rows.map(([key, name, about]) => (
          <div key={key} title={about}>
            <SliderRow label={name} min={0} max={100} value={Math.round(now[key])} normal={NO_FILM[key]} onChange={(v) => ed.edit({ grade: { ...grade, film: { ...now, [key]: v } } }, `film-${key}`)} keyed={keyedOf(ed, item, `grade.film.${key}`)} />
          </div>
        ))}
      </Section>
    )),
  ];
}

/* ---------- Colors only in a part of the picture ---------- */

/** Says that the tools work on a part now, so nobody changes it by mistake. */
export function PartNote({ ed }: { ed: Editor }) {
  const lens = ed.item?.lens;
  if (!lens) return null;
  return <Note className="colorsoff">These colors are only for "{lens.parts.find((p) => p.id === lens.id)?.name}". <button type="button" className="link" onClick={() => ed.openPart(null)}>Back to the whole picture</button></Note>;
}

/** The list of the parts, and the masks of the open one. The other color tools work on the open part. */
export function PartsTool({ ed, item }: { ed: Editor; item: Item }) {
  const parts = item.lens?.parts ?? item.parts ?? [];
  const open = item.lens?.id ?? null;
  const add = (kind: PartKind) => {
    const media = ed.media.find((m) => m.id === item.media);
    const shape = media?.height ? (media.width * (1 - item.crop.l - item.crop.r)) / (media.height * (1 - item.crop.t - item.crop.b)) : ratioValue(ed.project.ratio);
    const part = newPart({ ...item, parts }, kind, shape);
    ed.editClip((i) => withPart(i, part));
    ed.openPart(part.id, kind === 'brush' ? { kind: 'mask', brush: START_BRUSH } : null);
  };
  const move = (id: string, by: number) => ed.editClip((i) => placePart(i, id, parts.findIndex((p) => p.id === id) + by));
  return (
    <>
      <Section title="Parts of the picture">
        <Button icon="image" className={open ? '' : 'is-on'} aria-pressed={!open} onClick={() => ed.openPart(null)}>Whole picture</Button>
        {!!parts.length && (
          <SortList label="Parts of the picture" chosen={open} onChoose={(id) => ed.openPart(id === open ? null : id)} onOff={(id, off) => ed.editClip((i) => changePart(i, id, { off: off || undefined }))} onMove={(id, to) => ed.editClip((i) => placePart(i, id, to))}
            rows={parts.map((p, i) => ({
              id: p.id, name: p.name, off: p.off, note: p.masks?.length ? '' : 'Everywhere', icon: <Icon name="mask" size={14} />,
              menu: (
                <>
                  <MenuItem icon="up" disabled={!i} onClick={() => move(p.id, -1)}>Move up</MenuItem>
                  <MenuItem icon="down" disabled={i === parts.length - 1} onClick={() => move(p.id, 1)}>Move down</MenuItem>
                  <MenuItem icon="copy" onClick={() => { let made: string | null = null; ed.editClip((own) => { const twin = twinPart(own, p.id); made = twin?.id ?? null; return twin?.change ?? {}; }); ed.openPart(made); }}>Duplicate</MenuItem>
                  <hr />
                  <MenuItem icon="trash" onClick={() => ed.editClip((own) => dropPart(own, p.id))}>Delete</MenuItem>
                </>
              ),
            }))} />
        )}
        <Pop label="Add a part" className="btn btn--soft" button={<><Icon name="plus" size={16} /> Add a part</>}>
          {PART_KINDS.map(([kind, name, icon]) => <MenuItem key={kind} icon={icon} onClick={() => add(kind)}>{name}</MenuItem>)}
        </Pop>
        <p className="hint">{open ? 'Basic, Wheels, Curves, HSL and the other tools now change only this part.' : parts.length ? 'Choose a part to change its colors.' : 'A part has its own colors, only inside its mask. For example a face that gets brighter.'}</p>
        {open && <SliderRow label="Strength" min={0} max={100} value={Math.round(item.opacity * 100)} normal={100} onChange={(v) => ed.edit({ opacity: v / 100 }, 'opacity')} keyed={keyedOf(ed, item, 'opacity')} />}
      </Section>
      {open && <MasksSection ed={ed} item={item} title="Where it works" />}
    </>
  );
}
