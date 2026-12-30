// What can be put into a project: files, texts, effects, transitions, projects, templates, brand, shapes and sounds.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { BACKGROUNDS, CAPTION_LOOKS, EMOJI, FONTS, LANGUAGES, NEW_COLORS, SHAPES, STICKERS, TEXTS, TEMPLATES } from '../data/catalog';
import { allEffects, allMoves, effectGroups } from '../model/effects';
import { captionsOf } from '../model/captions';
import { endOf, type Item, MAX_STILL, newItem, noAuto, SHORTEST, updateItem, type TextStyle, posed } from '../model/project';
import { ACTIONS, keyOf } from '../model/settings';
import { Note, Button, ColorField, IconButton, MenuItem, Pop, Row, Search, Section, Segmented, Select, SliderRow } from './ui';
import { carried, type Carry } from './Timeline';
import { SourcePanel } from './SourcePanel';
import { usePlugins } from './usePlugins';
import { tc, type Editor } from './useEditor';

export const has = (name: string, find: string) => name.toLowerCase().includes(find.trim().toLowerCase());

type Kind = 'all' | 'video' | 'image' | 'audio';
type Sort = 'added' | 'name' | 'length';

/** Lets a card be dragged to the timeline. A click still adds it at the playhead. */
export function carry(make: () => Carry) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => { carried.carry = make(); e.dataTransfer.setData('text/x-carry', '1'); e.dataTransfer.effectAllowed = 'copy'; },
    onDragEnd: () => { carried.carry = null; },
  };
}
/** A ready clip that goes exactly where it is dropped. */
const carryItem = (ed: Editor, make: () => Item) => carry(() => {
  const item = make();
  return { item, drop: (at, track) => ed.dropItem({ ...item, at, track: track ?? '' }) };
});
/** A clip that shows how long it will be, and is made only when it is dropped. */
export const stand = (type: 'image' | 'audio', name: string, seconds: number) => newItem({ type, name, end: seconds, source: type === 'image' ? MAX_STILL : seconds });

export function MediaPanel({ ed, onOpen, only }: { ed: Editor; onOpen(): void; only?: 'audio' }) {
  const [find, setFind] = useState('');
  const [kind, setKind] = useState<Kind>(only ?? 'all');
  const [sort, setSort] = useState<Sort>('added');
  const finding = useRef('');
  const file = useRef<HTMLInputElement>(null);
  const pickAgain = (id: string) => { finding.current = id; file.current?.click(); };
  const list = useMemo(() => {
    const found = ed.library.filter((m) => (kind === 'all' || m.kind === kind) && has(m.name, find));
    if (sort === 'name') found.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'length') found.sort((a, b) => b.duration - a.duration);
    return found;
  }, [ed.library, find, kind, sort]);
  return (
    <>
      <div className="media__tools">
        <Search value={find} onChange={setFind} />
        <Pop label="Filter and sort" button={<Icon name="filter" size={14} />}>
          {!only && ([['all', 'All files'], ['video', 'Videos'], ['image', 'Pictures'], ['audio', 'Sounds']] as const).map(([id, name]) => (
            <MenuItem key={id} active={kind === id} onClick={() => setKind(id)}>{name}</MenuItem>
          ))}
          <span className="pop__title">Sort</span>
          {([['added', 'Order added'], ['name', 'Name'], ['length', 'Longest first']] as const).map(([id, name]) => (
            <MenuItem key={id} active={sort === id} onClick={() => setSort(id)}>{name}</MenuItem>
          ))}
        </Pop>
      </div>
      <SourcePanel ed={ed} />
      {ed.proxying && <p className="hint media__missing" role="status">Making a proxy for "{ed.proxying.name}": {Math.round(ed.proxying.done * 100)}%</p>}
      {ed.missing.length > 0 && (
        <Note bad className="media__missing">{ed.missing.length} file{ed.missing.length > 1 ? 's' : ''} of this project could not be found. Press "Find file" on {ed.missing.length > 1 ? 'each' : 'it'} to pick it again.</Note>
      )}
      <input ref={file} type="file" aria-label="File to find again" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void ed.relink(finding.current, f); e.target.value = ''; }} />
      <div className="media__grid">
        <button type="button" className="media__import" onClick={onOpen}><Icon name="image" size={18} /> {ed.busy ? 'Reading…' : 'Import'}</button>
        {list.map((m) => (
          <figure key={m.id} className="media__item" draggable
            onDragStart={(e) => { e.dataTransfer.setData('text/x-media', m.id); e.dataTransfer.effectAllowed = 'copy'; carried.media = m.id; }} onDragEnd={() => { carried.media = ''; }}>
            {/* Over it the mouse skims the file in the preview. A click plays it there, a double click or + adds it to the timeline. */}
            <button type="button" className={`thumb ${ed.peek?.id === m.id && ed.peek.play ? 'is-active' : ''}`} title={`${m.name}: click to play it in the preview, double-click to add it`}
              aria-label={`Play ${m.name} in the preview`} onClick={() => ed.setPeek({ id: m.id, at: 0, play: true })} onDoubleClick={() => { ed.setPeek(null); ed.addMedia(m.id); }}
              onPointerMove={(e) => {
                if (e.pointerType !== 'mouse' || !m.url || (ed.peek?.play && ed.peek.id === m.id)) return;
                const r = e.currentTarget.getBoundingClientRect();
                ed.setPeek({ id: m.id, at: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * m.duration, play: false });
              }}
              onPointerLeave={() => { if (ed.peek && !ed.peek.play) ed.setPeek(null); }}
              style={m.frames[0] ? { backgroundImage: `url(${m.frames[0]})` } : undefined}>
              {m.kind === 'audio' && <Icon name="music" size={22} />}
              {ed.peek?.id === m.id && !ed.peek.play && m.duration > 0 && <span className="thumb__skim" style={{ left: `${(ed.peek.at / m.duration) * 100}%` }} />}
              <em>{m.kind === 'image' ? 'Picture' : tc(m.duration, false)}</em>
            </button>
            <button type="button" className="media__add" aria-label={`Add ${m.name} to the timeline`} title="Add to the timeline at the playhead" onClick={() => ed.addMedia(m.id)}><Icon name="plus" size={12} /></button>
            {!m.url && <Button icon="search" className="media__find" title={`Pick ${m.name} again`} onClick={() => pickAgain(m.id)}>Find file</Button>}
            {m.kind !== 'image' && m.url && <button type="button" className={`media__src ${ed.source?.id === m.id ? 'is-active' : ''}`} aria-label={`Use ${m.name} as source`} title="Use as source: mark a part and insert it at the playhead" onClick={() => ed.setSource(m.id)}><Icon name="source" size={12} /></button>}
            {m.proxyUrl && <span className="media__proxy" title="Plays from a small copy. The export uses the real file.">Proxy</span>}
            <button type="button" className="media__del" aria-label={`Remove ${m.name}`} title="Remove from this project" onClick={() => ed.removeMedia(m.id)}><Icon name="x" size={12} /></button>
            <figcaption title={m.name}>{m.name}</figcaption>
          </figure>
        ))}
      </div>
      {!list.length && !!ed.library.length && <p className="hint pad">Nothing found.</p>}
    </>
  );
}

const EMOJI_MORE: Partial<Item> = { name: 'Emoji', loop: { kind: 'float', amount: 40, seconds: 3 } };
const SPEAKER: Partial<Item> = { x: 0.24, tIn: { kind: 'wipe', seconds: 0.5 }, tOut: { kind: 'fade', seconds: 0.4 } };

export function TextLibrary({ ed }: { ed: Editor }) {
  return (
    <>
      <div className="cards">
        {TEXTS.filter((t) => !t.low).map((t) => <button key={t.name} type="button" className="card-btn textcard" {...carryItem(ed, () => ed.textItem(t.style, t.y))} onClick={() => ed.addText(t.style, t.y)}><Sample name={t.name} style={t.style} /></button>)}
      </div>
      <div className="pad"><span className="caption">Who is speaking</span></div>
      <div className="cards">
        {TEXTS.filter((t) => t.low).map((t) => (
          <button key={t.name} type="button" className="card-btn textcard" {...carryItem(ed, () => ed.textItem(t.style, t.y, SPEAKER))} onClick={() => ed.addText(t.style, t.y, SPEAKER)}><Sample name={t.name} style={t.style} /></button>
        ))}
      </div>
    </>
  );
}

/** A name in its own look. The first word shows the color of the word that is said. */
export function Sample({ name, style: s }: { name: string; style: Partial<TextStyle> }) {
  const [first, ...rest] = name.split(' ');
  const said = s.spoken && (s.spoken.kind === 'box' ? { background: s.spoken.color } : { color: s.spoken.color });
  return (
    <span style={{ fontFamily: s.font, fontWeight: s.weight, color: s.color, background: s.back ?? undefined, WebkitTextStroke: s.border && !s.spoken ? `1px ${s.border}` : undefined, borderLeft: s.bar ? `3px solid ${s.bar}` : undefined }}>
      <span style={said}>{first}</span>{rest.length > 0 && ` ${rest.join(' ')}`}
    </span>
  );
}

export function EffectLibrary({ ed }: { ed: Editor }) {
  const [find, setFind] = useState('');
  const clip = ed.item && ed.item.type !== 'audio' ? ed.item : undefined;
  const toClip = !!clip && ed.effectTo === 'clip';
  const used = new Set(toClip ? clip.effects?.map((e) => e.kind) : []);
  usePlugins();
  const found = allEffects().filter((e) => `${e.name} ${e.group}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <div className="pad stack">
        <Search value={find} label="Search effects" onChange={setFind} />
        <Segmented label="Use on" options={['clip', 'layer'] as const} value={ed.effectTo} onChange={ed.setEffectTo} render={(v) => (v === 'clip' ? 'Selected clip' : 'New layer')} />
        <Button icon="adjust" onClick={() => ed.addEffect()}>Adjustment layer</Button>
        <p className="hint">{toClip ? (clip.type === 'effect' ? 'Adds the effect to the selected effect layer.' : 'Adds the effect to the selected clip. Or drag it onto a clip.') : 'Makes a new layer at the playhead. It changes all layers below it.'}</p>
      </div>
      {effectGroups().filter((g) => found.some((e) => e.group === g)).map((g) => (
        <Fragment key={g}>
          <div className="pad"><span className="caption">{g}</span></div>
          <div className="cards">
            {found.filter((e) => e.group === g).map((e) => <button key={e.id} type="button" className={`card-btn ${used.has(e.id) ? 'is-active' : ''}`} {...carry(() => { const item = ed.effectItem(e.id); return { item, effect: e.id, drop: (at, track) => ed.dropItem({ ...item, at, track: track ?? '' }) }; })} onClick={() => ed.addEffect(e.id)}><Icon name="sparkles" size={16} />{e.name}</button>)}
          </div>
        </Fragment>
      ))}
      {!found.length && <p className="hint pad">No effect has this name.</p>}
    </>
  );
}

export function TransitionLibrary({ ed }: { ed: Editor }) {
  const [side, setSide] = useState<'tIn' | 'tOut'>('tIn');
  const { item } = ed;
  const now = item?.[side];
  usePlugins();
  const ok = !!item && item.type !== 'audio' && item.type !== 'effect';
  return (
    <>
      <div className="pad stack">
        <Segmented label="Side" options={['tIn', 'tOut'] as const} value={side} onChange={setSide} render={(s) => (s === 'tIn' ? 'Start of clip' : 'End of clip')} />
        <p className="hint">{ok ? 'At the start, a clip blends with the one it touches on the same layer.' : 'Select a video, picture or text clip first, or drag a transition onto one end of a clip.'}</p>
        {now && item && <SliderRow label="Seconds" min={0.1} max={Math.max(SHORTEST, Math.min(5, item.end - item.start))} step={0.1} value={now.seconds} onChange={(seconds) => ed.edit({ [side]: { ...now, seconds } }, side)} />}
      </div>
      <div className="cards">
        <button type="button" className={`card-btn ${ok && !now ? 'is-active' : ''}`} disabled={!ok} onClick={() => ed.edit({ [side]: null })}><Icon name="x" size={16} />None</button>
        {allMoves().map((t) => <button key={t.id} type="button" className={`card-btn ${now?.kind === t.id ? 'is-active' : ''}`} {...carry(() => ({ transition: t.id }))} onClick={() => ed.addTransition(t.id, side)}><Icon name="transitions" size={16} />{t.name}</button>)}
      </div>
    </>
  );
}

const EXAMPLE = 'Write or paste what is said.\nEvery sentence becomes a caption.';
export function CaptionPanel({ ed, onOpen }: { ed: Editor; onOpen(): void }) {
  const [text, setText] = useState('');
  const [most, setMost] = useState(36);
  const [language, setLanguage] = useState('');
  const [model, setModel] = useState<'fast' | 'good'>('good');
  const list = captionsOf(ed.project);
  return (
    <div className="panel-body">
      <Section title="From the sound">
        <Row label="Language"><Select label="Language" value={language} options={LANGUAGES} onChange={setLanguage} /></Row>
        <Row label="Quality"><Segmented label="Quality" options={['fast', 'good'] as const} value={model} onChange={setModel} render={(m) => (m === 'fast' ? 'Fast' : 'Better')} /></Row>
        <Button icon="mic" variant="primary" disabled={!ed.total || !!ed.working} onClick={() => void ed.hearCaptions(model, language, most)}>Write what is said</Button>
        <p className="hint">Works on this device. The first time it loads {model === 'fast' ? 40 : 80} MB from the internet.</p>
      </Section>
      <Section title="Rough cut from a script" closed={!ed.project.script}>
        <textarea className="textarea" rows={5} aria-label="Script" placeholder="Write or paste the script that is spoken in the videos." value={ed.project.script ?? ''}
          onChange={(e) => ed.change((p) => ({ ...p, script: e.target.value }), 'script')} />
        <Button icon="scissors" disabled={!ed.project.script?.trim() || !ed.total || !!ed.working} onClick={() => void ed.cutToScript(ed.project.script!, model, language, most)}>Make rough cut</Button>
        <p className="hint">Listens to the videos and makes a new project: the last good take of each line, in the order of the script, with captions. This project stays as it is. It uses the language and quality from above.</p>
      </Section>
      <Section title="From a text or file" closed>
        <textarea className="textarea" rows={4} aria-label="Text for captions" placeholder={EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="grid2">
          <Button icon="captions" disabled={!text.trim()} onClick={() => { ed.captionText(text, most); setText(''); }}>Make captions</Button>
          <Button icon="folder" title="Opens an SRT or VTT file" onClick={onOpen}>Open SRT</Button>
        </div>
        <p className="hint">A text is spread from the playhead to the end of the project.</p>
      </Section>
      <Section title="Look">
        <div className="looks">
          {CAPTION_LOOKS.map((l) => (
            <button key={l.name} type="button" aria-pressed={ed.captionLook === l.name} className={`card-btn textcard ${ed.captionLook === l.name ? 'is-active' : ''}`} onClick={() => ed.lookCaptions(l.name)}><Sample name={l.name} style={{ ...l.style, font: undefined }} /></button>
          ))}
        </div>
        <SliderRow label="Most letters" min={10} max={80} value={most} onChange={setMost} />
      </Section>
      {list.length > 0 && (
        <Section title={`${list.length} caption${list.length > 1 ? 's' : ''}`}>
          {list.map((c) => (
            <div key={c.id} className={`caprow ${ed.selected === c.id ? 'is-active' : ''}`}>
              <button type="button" className="link" title="Go to this caption" onClick={() => { ed.setSelected(c.id); ed.engine.seek(c.at); }}>{tc(c.at, false)}</button>
              <textarea rows={Math.min(3, c.text!.content.split('\n').length)} aria-label={`Caption at ${tc(c.at, false)}`} value={c.text!.content}
                onFocus={() => { ed.setSelected(c.id); if (ed.engine.time < c.at || ed.engine.time >= endOf(c)) ed.engine.seek(c.at); }}
                onChange={(e) => ed.change((p) => updateItem(p, c.id, { text: { ...c.text!, content: e.target.value } }), `${c.id}:content`)} />
            </div>
          ))}
          <div className="grid2">
            <Button icon="export" onClick={ed.saveCaptions}>Save SRT</Button>
            <Button icon="trash" onClick={() => ed.change((p) => ({ ...p, items: p.items.filter((i) => !i.caption) }))}>Delete all</Button>
          </div>
          <p className="hint">For your own look, select one caption, style it, then press "Use this look for all captions".</p>
        </Section>
      )}
    </div>
  );
}

const when = (t: number) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function ProjectsPanel({ ed }: { ed: Editor }) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <div className="pad stack">
      <Button icon="plus" variant="primary" onClick={() => void ed.newProject()}>New project</Button>
      {ed.projects.map((p) => (
        <div key={p.id} className={`prow ${p.id === ed.project.id ? 'is-active' : ''}`}>
          <button type="button" className="prow__open" onClick={() => void ed.openProject(p.id)}>
            <span className="prow__img" style={{ backgroundImage: p.media.find((m) => m.frames[0]) ? `url(${p.media.find((m) => m.frames[0])!.frames[0]})` : undefined }} />
            <span className="prow__text"><b>{p.name}</b><small>{p.id === ed.project.id ? 'Open now' : when(p.changed)}</small></span>
          </button>
          {asking === p.id ? (
            <Button variant="danger" onClick={() => { setAsking(null); void ed.deleteProject(p.id); }}>Delete</Button>
          ) : (
            <>
              <IconButton icon="copy" label={`Duplicate ${p.name}`} size={14} onClick={() => void ed.duplicateProject(p.id)} />
              <IconButton icon="trash" label={`Delete ${p.name}`} size={14} onClick={() => setAsking(p.id)} />
            </>
          )}
        </div>
      ))}
      <p className="hint">Projects are saved on this device by themselves.</p>
    </div>
  );
}

export function TemplatePanel({ ed }: { ed: Editor }) {
  return (
    <div className="pad stack">
      <p className="hint">Sets the ratio and adds texts and effects. Your clips stay.</p>
      {TEMPLATES.map((t) => (
        <button key={t.name} type="button" className="tpl" {...carry(() => ({ drop: (at) => ed.applyTemplate(t, at) }))} onClick={() => ed.applyTemplate(t)}>
          <span className="tpl__shape"><i style={{ aspectRatio: t.ratio.replace(':', '/') }} /></span>
          <span className="prow__text"><b>{t.name}</b><small>{t.note}</small></span>
        </button>
      ))}
    </div>
  );
}

interface Brand { colors: string[]; font: string }
const BRAND = 'video-editor:brand';
export const readBrand = (): Brand => {
  try { return { colors: NEW_COLORS.brand, font: FONTS[0], ...JSON.parse(localStorage.getItem(BRAND) ?? '{}') }; } catch { return { colors: [], font: FONTS[0] }; }
};

export function BrandPanel({ ed }: { ed: Editor }) {
  const [brand, setBrand] = useState(readBrand);
  const save = (next: Brand) => { setBrand(next); localStorage.setItem(BRAND, JSON.stringify(next)); };
  const text = ed.item?.text;
  // From the text as it is at the playhead. Else its other values with keyframes would change too.
  const use = (patch: Partial<TextStyle>) => ed.edit({ text: { ...posed(ed.item!, ed.engine.time).text!, ...patch } });
  return (
    <div className="pad stack">
      <span className="caption">Colors</span>
      {brand.colors.map((c, i) => (
        <div key={i} className="optional">
          <ColorField label={`Brand color ${i + 1}`} value={c} onChange={(v) => save({ ...brand, colors: brand.colors.map((x, k) => (k === i ? v : x)) })} />
          <IconButton icon="text" label="Use on the selected text" size={14} disabled={!text} onClick={() => use({ color: c })} />
          <IconButton icon="ratio" label="Use as background" size={14} onClick={() => ed.change((p) => ({ ...p, background: { kind: 'color', color: c } }))} />
          <IconButton icon="x" label="Remove color" size={14} onClick={() => save({ ...brand, colors: brand.colors.filter((_, k) => k !== i) })} />
        </div>
      ))}
      <Button icon="plus" onClick={() => save({ ...brand, colors: [...brand.colors, NEW_COLORS.brandMore] })}>Add color</Button>
      <span className="caption">Font</span>
      <Select label="Brand font" value={brand.font} fonts options={FONTS.map((f) => [f, f] as const)} onChange={(font) => save({ ...brand, font })} />
      <Button disabled={!text} onClick={() => use({ font: brand.font })}>Use on the selected text</Button>
      <Button onClick={() => ed.change((p) => ({ ...p, items: p.items.map((i) => (i.text ? { ...i, ...noAuto(i, 'text.font'), text: { ...i.text, font: brand.font } } : i)) }))}>Use on all texts</Button>
      <p className="hint">Kept on this device, for all projects.</p>
    </div>
  );
}

export function ShapePanel({ ed }: { ed: Editor }) {
  const [color, setColor] = useState(NEW_COLORS.shape);
  const [page, setPage] = useState<'stickers' | 'shapes' | 'colors'>('stickers');
  const [back, setBack] = useState(BACKGROUNDS[0].color);
  const pages = <div className="pad stack"><Segmented label="Kind" options={['stickers', 'shapes', 'colors'] as const} value={page} onChange={setPage} render={(o) => ({ stickers: 'Stickers', shapes: 'Shapes', colors: 'Colors' })[o]} /></div>;
  const backCard = (name: string, c: string) => (
    <button key={name} type="button" className="card-btn shape" title={`Add a ${name.toLowerCase()} background`} onClick={() => void ed.addBackground(c)}
      {...carry(() => ({ item: stand('image', `${name} background`, ed.settings.stillLength), drop: (at, track) => void ed.addBackground(c, { at, track }) }))}>
      <img src={`data:image/svg+xml,${encodeURIComponent(SHAPES[0].draw(c))}`} alt="" draggable={false} />{name}
    </button>
  );
  if (page === 'colors') return (
    <>
      {pages}
      <div className="cards cards--3">{BACKGROUNDS.map((b) => backCard(b.name, b.color))}</div>
      <div className="pad stack">
        <span className="caption">Your color</span>
        <ColorField label="Background color" value={back} onChange={setBack} />
      </div>
      <div className="cards cards--3">{backCard('Custom', back)}</div>
    </>
  );
  if (page === 'stickers') return (
    <>
      {pages}
      <div className="cards cards--3">
        {STICKERS.map((s, i) => (
          <button key={s.name} type="button" className="card-btn shape" onClick={() => void ed.addSticker(i)}
            {...carry(() => ({ item: stand('image', s.name, ed.settings.stillLength), drop: (at, track) => void ed.addSticker(i, { at, track }) }))}>
            <img src={`data:image/svg+xml,${encodeURIComponent(s.file)}`} alt="" draggable={false} />{s.name}
          </button>
        ))}
      </div>
      <div className="emojis">
        {EMOJI.map((e) => {
          const look = { content: e, size: 220, weight: 400, shadowAlpha: 0 };
          return (
            <button key={e} type="button" title={`Add ${e}`} aria-label={`Add ${e}`}
              {...carryItem(ed, () => ed.textItem(look, 0.35, EMOJI_MORE))} onClick={() => ed.addText(look, 0.35, EMOJI_MORE)}>{e}</button>
          );
        })}
      </div>
    </>
  );
  return (
    <>
      {pages}
      <div className="pad stack"><ColorField label="Shape color" value={color} onChange={setColor} /></div>
      <div className="cards cards--3">
        {backCard('Background', color)}
        {SHAPES.slice(1).map((s) => (
          <button key={s.name} type="button" className="card-btn shape" {...carryItem(ed, () => ed.shapeItem(s.name, color)!)} onClick={() => ed.addShape(s.name, color)}>
            <img src={`data:image/svg+xml,${encodeURIComponent(s.draw(color))}`} alt="" draggable={false} />{s.name}
          </button>
        ))}
      </div>
    </>
  );
}

const MOUSE = [
  ['Esc', 'Select nothing'], ['Right-click', 'Menu of a clip or a layer'], ['Ctrl + click', 'Select more clips'],
  ['Drag on an empty place', 'Select all clips in the box'], ['Ctrl + wheel', 'Zoom the timeline'],
];
export function HelpPanel({ ed }: { ed: Editor }) {
  const keys = [...ACTIONS.map((a) => [keyOf(ed.settings.keys, a.id), a.name]).filter(([k]) => k), ...MOUSE];
  return (
    <div className="pad stack">
      <div className="ownlayout"><span className="caption grow">Keys</span><Button icon="keyboard" onClick={() => ed.setAdjusting(true)}>Change</Button></div>
      <dl className="keys">{keys.map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}</dl>
      <span className="caption">Good to know</span>
      <p className="hint">Drag a clip by its middle to move it, by its ends to trim it. In the picture, drag to move, use the corners for size and the dot above to turn.</p>
      <p className="hint">A higher layer is in front. Two clips never overlap on one layer: the moved one goes to a free layer.</p>
    </div>
  );
}
