// The Presets page of the library: LUTs, saved colors, clip looks, text styles, effects and whole clips, all to use again.
import { useEffect, useMemo, useRef, useState } from 'react';
import { SAMPLE_PICTURE } from '../data/catalog';
import { hasLut } from '../engine/chroma';
import { cleanGrade, takesAllColors } from '../model/grade';
import { LUT_GROUPS, LUT_KINDS, plugLooks, READY_LOOKS } from '../model/lut';
import { KIND_NAMES, type Preset, type PresetKind } from '../model/presets';
import { isLocked, itemById } from '../model/project';
import { Icon } from '../components/Icon';
import { LutCard, useLutPictures } from './colorPanels';
import { Note, Button, IconButton, MenuItem, Pop, Search, Section, Tabs } from './ui';
import { usePlugins } from './usePlugins';
import type { Editor } from './useEditor';

type Page = 'luts' | 'colors' | PresetKind;
const PAGES = [['filter', 'luts', 'LUTs'], ['wheels', 'colors', 'Colors'], ['film', 'look', 'Looks'], ['text', 'text', 'Text'], ['sparkles', 'effects', 'Effects'], ['copy', 'clip', 'Clips']] as const;
const HINTS: Record<PresetKind, string> = {
  look: 'Colors, effects, crop, shape, place and sound of a clip. Not its file or length.',
  text: 'Font, size, colors, outline, shadow and how the words appear. Not the words.',
  effects: 'Filter, effect, movement, smear and transitions of a clip.',
  clip: 'A clip with its file and all its settings, to add again in any project.',
};
const has = (name: string, find: string) => name.toLowerCase().includes(find.trim().toLowerCase());

/** One kept thing: picture, name, and tools to rename and delete it. */
function PresetRow({ picture, name, sub, active, fresh, onUse, onRename, onDelete, more }: {
  picture?: string; name: string; sub?: string; active?: boolean; fresh?: boolean; onUse(): void; onRename(name: string): void; onDelete(): void; more?: React.ReactNode;
}) {
  const [naming, setNaming] = useState(!!fresh);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (naming) field.current?.select(); }, [naming]);
  const done = (v: string) => { setNaming(false); if (v.trim() && v.trim() !== name) onRename(v); };
  return (
    <div className={`prow presetrow ${active ? 'is-active' : ''}`}>
      {naming ? (
        <input ref={field} className="textline" aria-label="Name" defaultValue={name} autoFocus
          onBlur={(e) => done(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') done(e.currentTarget.value); if (e.key === 'Escape') setNaming(false); }} />
      ) : (
        <button type="button" className="prow__open" title="Use it" onClick={onUse} onDoubleClick={() => setNaming(true)}>
          <span className="prow__img" style={{ backgroundImage: picture ? `url(${picture})` : undefined }} />
          <span className="prow__text"><b>{name}</b>{sub && <small>{sub}</small>}</span>
        </button>
      )}
      <span className="presetrow__tools">
        {more}
        <IconButton icon="pencil" label={`Rename ${name}`} size={13} onClick={() => setNaming(true)} />
        <IconButton icon="trash" label={`Delete ${name}`} size={13} onClick={onDelete} />
      </span>
    </div>
  );
}

export function PresetLibrary({ ed }: { ed: Editor }) {
  const [page, setPage] = useState<Page>('luts');
  const [find, setFind] = useState('');
  const { fresh, setFresh } = ed.presets;
  // A preset that was just kept shows its page.
  useEffect(() => {
    const made = ed.presets.list.find((p) => p.id === fresh);
    if (made) setPage(made.kind);
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="presets__tabs">
        <Tabs tabs={PAGES} value={page} onChange={(v) => { setPage(v as Page); setFresh(null); }} />
      </div>
      <div className="pad stack">
        <Search label="Find a preset" value={find} onChange={setFind} />
      </div>
      {page === 'luts' && <LutPage ed={ed} find={find} />}
      {page === 'colors' && <ColorPage ed={ed} find={find} />}
      {page !== 'luts' && page !== 'colors' && <KindPage ed={ed} kind={page} find={find} />}
    </>
  );
}

/* ---------- LUTs ---------- */

function LutPage({ ed, find }: { ed: Editor; find: string }) {
  const { luts, importLut, removeLut, renameLut, changeLut, lutFile, saveAsLut } = ed.color;
  const [name, setName] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const item = ed.item && takesAllColors(ed.item) ? ed.item : undefined;
  const thumb = (item && ed.media.find((m) => m.id === item.media)?.frames[0]) || SAMPLE_PICTURE;
  const version = usePlugins();
  const looks = useMemo(() => [...plugLooks(), ...READY_LOOKS], [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useMemo(() => [...looks, ...luts].map((l) => l.id), [looks, luts]);
  const pictures = useLutPictures(thumb, all);
  const now = item?.grade?.lut?.id;

  /** The LUT on every selected video and picture. The same one again takes it off. */
  const choose = (id: string) => {
    const p = ed.project;
    const ids = ed.selection.filter((s) => { const i = itemById(p, s); return i && takesAllColors(i) && !isLocked(p, i); });
    if (!ids.length) return ed.say('Select a video or picture first');
    const off = now === id;
    ed.change((q) => ({
      ...q, items: q.items.map((i) => {
        if (!ids.includes(i.id)) return i;
        const { lut, ...others } = i.grade ?? {};
        return { ...i, grade: off ? cleanGrade(others) : { ...others, lut: { id, amount: lut?.amount ?? 1 } } };
      }),
    }));
    ed.say(off ? 'LUT taken off' : `LUT used${ids.length > 1 ? ` on ${ids.length} clips` : ''}`, true);
  };
  const exportLut = (id: string) => { const f = lutFile(id); if (f) void ed.saveAs(f.name, new Blob([f.text], { type: 'text/plain' })); };
  const save = async () => { if (!name.trim()) return; if (await saveAsLut(name.trim())) setName(''); };
  const card = (id: string, label: string) => (
    <LutCard key={id} ed={ed} id={id} name={label} picture={pictures[id]} active={now === id} onChoose={() => choose(id)} />
  );
  const mine = luts.filter((l) => has(l.name, find));

  return (
    <>
      <div className="pad stack">
        <span className="caption">Make your own LUT</span>
        <input className="textline" aria-label="Name of the new LUT" placeholder="Name, like Blue night" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} />
        <Button variant="primary" icon="plus" disabled={!name.trim() || !item} title="Change the colors of a clip with wheels, curves and light first" onClick={() => void save()}>Save colors as LUT</Button>
        <p className="hint">{item ? 'Keeps all colors of the selected clip as one LUT: wheels, curves, light, tint, filter and its LUT.' : 'Select a video or picture whose colors you changed.'}</p>
        {now && !hasLut(now) && <Note bad>The LUT of this clip is not on this device. Import it again.</Note>}
      </div>
      <div className="panel-body">
      <Section title={`Your LUTs${luts.length ? ` (${luts.length})` : ''}`}>
        {mine.length ? (
          <div className="stack">
            {mine.map((l) => (
              <PresetRow key={l.id} picture={pictures[l.id]} name={l.name} sub={`${LUT_KINDS.find(([k]) => k === (l.kind ?? 'creative'))![1]}, ${l.cube ? `${l.size} × ${l.size} × ${l.size}` : 'curves'}`} active={now === l.id}
                onUse={() => choose(l.id)} onRename={(v) => renameLut(l.id, v)} onDelete={() => removeLut(l.id)}
                more={<>
                  <Pop label={`Group of ${l.name}`} className="ibtn" arrow={false} button={<Icon name="folder" size={13} />}>
                    {LUT_KINDS.map(([kind, title]) => <MenuItem key={kind} active={(l.kind ?? 'creative') === kind} onClick={() => changeLut(l.id, { kind })}>{title}</MenuItem>)}
                  </Pop>
                  <IconButton icon="export" label={`Export ${l.name} as a .cube file`} size={13} onClick={() => exportLut(l.id)} />
                </>} />
            ))}
          </div>
        ) : <p className="hint">{luts.length ? 'None has this name.' : 'Saved and imported LUTs are kept here, for every project.'}</p>}
        <Button icon="plus" title="Files with .cube at the end" onClick={() => file.current?.click()}>Import .cube file</Button>
        <input ref={file} type="file" accept=".cube" hidden aria-label="LUT file" onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (picked) await importLut(picked);
        }} />
      </Section>
      {[...new Set<string>([...LUT_GROUPS, ...looks.map((l) => l.group)])].map((g, n) => {
        const list = looks.filter((l) => l.group === g && (has(l.name, find) || has(g, find)));
        if (!list.length) return null;
        return (
          <Section key={g} title={`${g} (${list.length})`} closed={!find && n > 1}>
            <div className="filters">{list.map((l) => card(l.id, l.name))}</div>
            {now && list.some((l) => l.id === now) && <Button icon="export" onClick={() => exportLut(now)}>Export this LUT as .cube</Button>}
          </Section>
        );
      })}
      </div>
    </>
  );
}

/* ---------- Saved colors ---------- */

function ColorPage({ ed, find }: { ed: Editor; find: string }) {
  const { presets, savePreset, applyGrade, removeSaved, renameSaved } = ed.color;
  const [name, setName] = useState('');
  const save = () => { if (name.trim()) { void savePreset(name.trim()); setName(''); } };
  const list = presets.filter((p) => has(p.name, find));
  return (
    <div className="pad stack">
      <input className="textline" aria-label="Name for these colors" placeholder="Name, like Warm skin" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
      <Button variant="primary" icon="plus" disabled={!name.trim()} onClick={save}>Save colors</Button>
      <p className="hint">Keeps the wheels, curves, light, filter and LUT of the selected clip. Click one to use it on the selected clips.</p>
      {list.map((s) => (
        <PresetRow key={s.id} picture={s.picture} name={s.name} sub={new Date(s.made).toLocaleDateString()} onUse={() => applyGrade(s)} onRename={(v) => renameSaved(s.id, v)} onDelete={() => void removeSaved(s.id)} />
      ))}
      {!list.length && <p className="hint">{presets.length ? 'None has this name.' : 'No colors saved yet.'}</p>}
    </div>
  );
}

/* ---------- Looks, text styles, effects, clips ---------- */

function KindPage({ ed, kind, find }: { ed: Editor; kind: PresetKind; find: string }) {
  const { list: all, keep, apply, rename, remove, fresh, setFresh } = ed.presets;
  const list = all.filter((p: Preset) => p.kind === kind && has(p.name, find));
  const item = ed.item;
  const can = !!item && (kind !== 'text' || item.type === 'text');
  return (
    <div className="pad stack">
      <Button variant="primary" icon="plus" disabled={!can} onClick={() => void keep(kind)}>
        {item ? `Save "${item.name}" as ${KIND_NAMES[kind].toLowerCase()}` : `Save ${KIND_NAMES[kind].toLowerCase()}`}
      </Button>
      <p className="hint">{can ? HINTS[kind] : kind === 'text' ? 'Select a text clip to keep its style.' : 'Select a clip on the timeline to keep it.'}</p>
      {list.map((p) => (
        <PresetRow key={p.id} picture={p.picture} name={p.name} fresh={p.id === fresh} sub={kind === 'clip' ? 'Click to add at the playhead' : 'Click to use on the selected clips'}
          onUse={() => void apply(p)} onRename={(v) => { rename(p.id, v); setFresh(null); }} onDelete={() => remove(p.id)} />
      ))}
      {!list.length && <p className="hint">{all.some((p) => p.kind === kind) ? 'None has this name.' : 'Nothing saved yet. You can also right-click a clip and choose Save as preset.'}</p>}
    </div>
  );
}
