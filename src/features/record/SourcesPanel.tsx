// What is recorded: one row for each source, and below the settings of the one that is chosen.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Level } from '../../editor/LiveStudio';
import { SOURCE_ICON, type Source, type SourceKind } from '../../editor/sources';
import { Button, Menu, ColorField, IconButton, MenuItem, Pop, Row, Search, Segmented, Select, SliderRow, Switch, SwitchRow, Note, Section } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { usePlugins } from '../../editor/usePlugins';
import { offered, plugged } from '../../model/plugins';
import { ratioValue, updateTrack, type Track } from '../../model/project';
import { FilterSettings } from '../filters';
import { canShowPages, PAGE } from '../live';
import { isProgram } from './capture';
import { FileSettings, LookSettings, TextLookSettings } from './LookSettings';
import { keptLook, placeOf, placeReset, shapeOf, WHOLE } from './places';
import { LAYOUTS, layoutOf, type LayoutKind } from './layouts';
import { LONGEST_SCENE } from './scenes';
import { labelOf, SLIDE, type Extra, type ExtraKind } from './extras';
import { PhoneChoices, PhoneConnect, usePhoneSource } from './PhoneSource';
import type { Record_ } from './useRecord';

const HEIGHTS = [['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']] as const;
const EXTRA_ICON: Record<ExtraKind, string> = { image: 'image', slides: 'stills', media: 'film', text: 'text', web: 'web' };
type FileKind = Exclude<ExtraKind, 'text' | 'web'>;
const STATE: Record<Source['state'], string> = { off: 'Not open', opening: 'Connecting', on: '', failed: 'Cannot be used' };

export function SourcesPanel({ ed, rec, live }: { ed: Editor; rec: Record_; live?: boolean }) {
  const verb = live ? 'Show' : 'Record';
  const { tracks, extras, chosen, setChosen, busy } = rec;
  const find = (t: Track) => ed.studio.sources.find((s) => s.id === t.source!.device);
  const track = chosen && 'track' in chosen ? tracks.find((t) => t.id === chosen.track) : undefined;
  const extra = chosen && 'extra' in chosen ? extras.find((x) => x.id === chosen.extra) : undefined;
  const seen = tracks.filter((t) => t.source!.picture);
  const heard = tracks.filter((t) => !t.source!.picture);
  const on = heard.filter((t) => !t.source!.off).map((t) => t.source!.device);
  const twice = on.includes('sound:computer') && on.some(isProgram);
  const [menu, setMenu] = useState<{ x: number; y: number; page: Document; what: { track: string } | { extra: string } } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  /** Moves a layer next to another of its kind: pictures among pictures, what lies over them among those. */
  const moveTo = (id: string, to: string) => {
    if (id === to) return;
    if (extras.some((x) => x.id === id)) {
      if (!extras.some((x) => x.id === to)) return;
      const list = extras.filter((x) => x.id !== id);
      list.splice(list.findIndex((x) => x.id === to) + (extras.findIndex((x) => x.id === id) > extras.findIndex((x) => x.id === to) ? 1 : 0), 0, extras.find((x) => x.id === id)!);
      return rec.setExtras(list);
    }
    const group = seen.some((t) => t.id === id) ? seen : heard;
    if (!group.some((t) => t.id === to)) return;
    ed.change((p) => {
      const tracks = p.tracks.filter((t) => t.id !== id);
      const moving = p.tracks.find((t) => t.id === id)!;
      const at = tracks.findIndex((t) => t.id === to);
      tracks.splice(at + (p.tracks.findIndex((t) => t.id === id) < p.tracks.findIndex((t) => t.id === to) ? 1 : 0), 0, moving);
      return { ...p, tracks };
    }, 'layers');
  };
  /** One step up or down in the list, which is one layer up or down. */
  const step = (id: string, by: -1 | 1) => {
    const shown = [...[...extras].reverse().map((x) => x.id), ...seen.map((t) => t.id), ...heard.map((t) => t.id)];
    const other = shown[shown.indexOf(id) + by];
    if (other) moveTo(id, other);
  };
  const drag = (id: string) => ({
    draggable: !busy,
    onDragStart: (e: React.DragEvent) => { setDragging(id); e.dataTransfer.effectAllowed = 'move'; },
    onDragEnd: () => setDragging(null),
    onDragOver: (e: React.DragEvent) => { if (dragging && dragging !== id) e.preventDefault(); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); if (dragging) moveTo(dragging, id); setDragging(null); },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, page: e.currentTarget.ownerDocument, what: extras.some((x) => x.id === id) ? { extra: id } : { track: id } }); },
  });
  const row = (t: Track) => {
    const s = find(t);
    const state = t.source!.off ? 'Off' : s ? STATE[s.state] : 'Not connected';
    return (
      <SourceRow key={t.id} rowProps={drag(t.id)} dragged={dragging === t.id} verb={verb} icon={SOURCE_ICON[s?.kind ?? (t.source!.picture ? 'camera' : 'mic')]} name={t.source!.name} active={track === t} off={!!t.source!.off} disabled={busy}
        onChoose={() => setChosen(track === t ? null : { track: t.id })} onOff={(on) => rec.editSource(t.id, { off: on ? undefined : true })}>
        {twice && (t.source!.device === 'sound:computer' || isProgram(t.source!.device)) && !t.source!.off && <span className="srcrow__warn" title="The sound of the computer has the programs in it too. Switch one of them off, else you hear it twice."><Icon name="warn" size={13} /></span>}
        {state ? <span className="caption">{state}</span> : s?.stream && t.source!.sound ? <Level stream={s.stream} /> : null}
        {s?.state === 'failed' && <IconButton icon="rotate" label={`Try ${s.name} again`} size={13} onClick={() => ed.studio.tryAgain(s.id)} />}
      </SourceRow>
    );
  };
  return (
    <section className="recview__side" aria-label="Sources">
      <header className="screen__head"><h2>Sources</h2><span className="grow" /><AddSource ed={ed} rec={rec} /></header>
      <div className="recview__list">
        {/* One list of layers: the top row is the top layer. Sound has no place in the picture, so it is last. */}
        {!tracks.length && !extras.length && <p className="hint recview__none">Nothing yet. Add a screen, a camera, a phone, a microphone, text or a picture.</p>}
        {[...extras].reverse().map((x) => (
          <SourceRow key={x.id} rowProps={drag(x.id)} dragged={dragging === x.id} verb={verb} icon={EXTRA_ICON[x.kind]} name={labelOf(x)} active={extra === x} off={!!x.off} disabled={busy}
            onChoose={() => setChosen(extra === x ? null : { extra: x.id })} onOff={(on) => rec.editExtra(x.id, { off: !on })} />
        ))}
        {seen.map(row)}
        {heard.map(row)}
      </div>
      {menu && (() => {
        const id = 'track' in menu.what ? menu.what.track : menu.what.extra;
        return (
          <Menu label="Source" at={{ left: menu.x, top: menu.y, bottom: menu.y }} page={menu.page} onClose={() => setMenu(null)}>
            <MenuItem icon="settings" onClick={() => setChosen(menu.what)}>Settings</MenuItem>
            <hr />
            <MenuItem icon="up" onClick={() => step(id, -1)}>One layer up</MenuItem>
            <MenuItem icon="down" onClick={() => step(id, 1)}>One layer down</MenuItem>
            <hr />
            <MenuItem icon="trash" disabled={busy} onClick={() => rec.remove(menu.what)}>Remove</MenuItem>
          </Menu>
        );
      })()}
    </section>
  );
}

/** The settings of the chosen source, in a panel of their own beside the picture. */
export function SourceSettings({ ed, rec, live }: { ed: Editor; rec: Record_; live?: boolean }) {
  const { tracks, extras, chosen } = rec;
  const track = chosen && 'track' in chosen ? tracks.find((t) => t.id === chosen.track) : undefined;
  const extra = chosen && 'extra' in chosen ? extras.find((x) => x.id === chosen.extra) : undefined;
  return (
    <section className="recview__side" aria-label="Properties">
      <header className="screen__head"><h2>Properties</h2></header>
      <div className="recview__props">
        {track && <TrackSettings key={track.id} ed={ed} rec={rec} track={track} source={ed.studio.sources.find((s) => s.id === track.source!.device)} live={live} />}
        {extra && <ExtraSettings key={extra.id} rec={rec} extra={extra} live={live} r={ratioValue(ed.project.ratio)} shape={extra.kind === 'web' ? PAGE.shape : (() => { const m = ed.library.find((f) => f.id === extra.media?.[0]); return m?.width ? m.width / m.height : undefined; })()} />}
        {!track && !extra && <p className="hint recview__nochoice">No source chosen. Click one in Sources or in the picture.</p>}
        <SceneSettings ed={ed} rec={rec} />
      </div>
    </section>
  );
}

const SEEN = [['both', 'Both'], ['stream', 'Stream'], ['record', 'Recording']] as const;
/** Whether viewers see it, the recording keeps it, or both: a chat box only for viewers, a note only for you. */
function SeenIn({ only, onChange }: { only?: 'stream' | 'record'; onChange(only: 'stream' | 'record' | undefined): void }) {
  return <Row label="Seen in"><Segmented label="Seen in" options={SEEN.map(([k]) => k)} render={(k) => SEEN.find((x) => x[0] === k)![1]} value={only ?? 'both'} onChange={(k) => onChange(k === 'both' ? undefined : k)} /></Row>;
}

/** The scene itself: its name, and one click for where its cameras and screens go. */
function SceneSettings({ ed, rec }: { ed: Editor; rec: Record_ }) {
  const pictures = rec.tracks.filter((t) => t.source?.picture);
  const { now, rename } = rec.scenes;
  const chosen = rec.chosen && 'track' in rec.chosen ? rec.chosen.track : undefined;
  // The chosen one comes first: it is the large one.
  const order = [...pictures].sort((a, b) => Number(b.id === chosen) - Number(a.id === chosen));
  const use = (kind: LayoutKind) => layoutOf(kind, order.length).forEach((place, i) => {
    const t = order[i];
    if (!place) return rec.editSource(t.id, { off: true });
    // It moves, but keeps its corners, border, shadow and opacity.
    const look = keptLook(placeOf(ed.project, t));
    const whole = place.scale === 1 && place.x === 0.5 && place.y === 0.5;
    rec.editSource(t.id, { off: false, place: whole && !look ? undefined : { ...place, ...look } });
  });
  return (
    <div className="recview__layout">
      <Section title="Scene">
        <NameRow key={now.id} of="scene" longest={LONGEST_SCENE} name={now.name} normal={now.name} onName={(name) => rename(now.id, name)} />
        {pictures.length > 0 && (
          <>
            <div className="recview__acts recview__acts--even">{LAYOUTS.map(([k, name]) => <Button key={k} onClick={() => use(k)}>{name}</Button>)}</div>
            <p className="hint">The chosen source is the large one.</p>
          </>
        )}
      </Section>
    </div>
  );
}
function SourceRow({ rowProps, dragged, icon, name, active, off, disabled, verb, onChoose, onOff, children }: { rowProps?: React.HTMLAttributes<HTMLDivElement> & { draggable?: boolean }; dragged?: boolean; verb: string; icon: string; name: string; active: boolean; off: boolean; disabled: boolean; onChoose(): void; onOff(on: boolean): void; children?: React.ReactNode }) {
  return (
    <div {...rowProps} className={`srcrow ${active ? 'is-active' : ''} ${off ? 'is-off' : ''} ${dragged ? 'is-dragged' : ''}`} title={`${name}. Drag to change the layer, right-click for more`}>
      <button type="button" className="srcrow__name" aria-pressed={active} title={name} onClick={onChoose}><Icon name={icon} size={14} /><span>{name}</span></button>
      {children}
      {!disabled && <Switch label={`${verb} ${name}`} on={!off} onChange={onOff} />}
    </div>
  );
}

const LONGEST_NAME = 60;
/** The name of a source or a scene. It is kept with Enter or a click elsewhere, and Esc puts the old one back. `normal`: the name for an empty field. */
function NameRow({ of = 'source', longest = LONGEST_NAME, name, normal, onName }: { of?: 'source' | 'scene'; longest?: number; name: string; normal: string; onName(name: string): void }) {
  const keep = (field: HTMLInputElement) => {
    const next = field.value.trim() || normal;
    field.value = next;
    if (next !== name) onName(next);
  };
  return (
    <Row label="Name">
      <input key={name} className="textline" aria-label={`Name of the ${of}`} defaultValue={name} maxLength={longest} spellCheck={false}
        onBlur={(e) => keep(e.currentTarget)}
        onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.value = name; if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); } }} />
    </Row>
  );
}

function SetHead({ name, onClose }: { name: string; onClose(): void }) {
  return <div className="recview__sethead"><span className="caption">{name}</span><IconButton icon="x" label="Close the settings" size={14} onClick={onClose} /></div>;
}

function TrackSettings({ ed, rec, track, source, live }: { ed: Editor; rec: Record_; track: Track; source?: Source; live?: boolean }) {
  const s = track.source!;
  const place = placeOf(ed.project, track);
  const real = source?.stream?.getVideoTracks()[0]?.getSettings();
  const camera = source?.kind === 'camera';
  const height = s.want?.height ?? rec.settings.camera;
  const fps = s.want?.fps ?? 30;
  return (
    <div className="recview__set" role="group" aria-label={`Settings of ${s.name}`}>
      <SetHead name={s.name} onClose={() => rec.setChosen(null)} />
      <NameRow name={s.name} normal={source?.name ?? s.name} onName={(name) => { rec.editSource(track.id, { name }); rec.scenes.renameSource(s.device, name); }} />
      {camera && (
        <>
          <Row label="Size"><Select label="Size of the picture" value={String(height)} options={HEIGHTS} onChange={(v) => rec.editSource(track.id, { want: { height: Number(v), fps } })} /></Row>
          <Row label="Frames"><Segmented label="Frames a second" options={['30', '60']} value={String(fps)} onChange={(v) => rec.editSource(track.id, { want: { height, fps: Number(v) } })} /></Row>
        </>
      )}
      {s.picture && real?.width && <p className="hint">Comes in as {real.width} × {real.height}{camera && real.frameRate ? `, ${Math.round(real.frameRate)} frames` : ''}.</p>}
      {live && <SeenIn only={s.only} onChange={(only) => rec.editSource(track.id, { only })} />}
      {source?.sound && s.picture && <SwitchRow label="With its sound" on={s.sound} onChange={(sound) => rec.editSource(track.id, { sound })} />}
      {s.sound && <SwitchRow label="Hear it here" on={rec.heard.includes(s.device)} onChange={(on) => rec.setHeard(on ? [...rec.heard, s.device] : rec.heard.filter((d) => d !== s.device))} />}
      {s.sound && <SliderRow label="Volume" min={0} max={200} value={Math.round((track.volume ?? 1) * 100)} normal={100} onChange={(v) => ed.change((p) => updateTrack(p, track.id, { volume: v === 100 ? undefined : v / 100 }), `${track.id}:volume`)} />}
      {s.picture && (
        <LookSettings place={place} r={ratioValue(ed.project.ratio)} shape={real?.width ? shapeOf(s, real.width, real.height!)[0] / shapeOf(s, real.width, real.height!)[1] : undefined}
          onPlace={(p) => rec.editSource(track.id, { place: p ?? placeReset(ed.project, track) })} crop={s.crop} onCrop={(crop) => rec.editSource(track.id, { crop })}
          cropping={rec.cutting === track.id} busy={rec.busy} onCropping={() => (rec.cutting ? rec.setCutting(null) : (rec.setPlaying(false), rec.setCutting(track.id)))} />
      )}
      <FilterSettings picture={s.picture} sound={s.sound} filters={s.filters} onChange={(filters) => rec.editSource(track.id, { filters })} />
      <div className="recview__foot">
        <p className="hint">For this scene only. {live ? 'Viewers and the recording get the same.' : 'The recording gets it, and you can change it later in the editor.'}</p>
        {source?.phone && s.picture && <Button icon="flipX" onClick={() => ed.live.turnLive(source.phone!)}>Other camera</Button>}
        <Button icon="trash" disabled={rec.busy} onClick={() => rec.remove({ track: track.id })}>Remove</Button>
      </div>
    </div>
  );
}

function ExtraSettings({ rec, extra, live, r, shape }: { rec: Record_; extra: Extra; live?: boolean; r: number; shape?: number }) {
  usePlugins();
  const ofPlugin = !!extra.url?.startsWith('plugin:');
  return (
    <div className="recview__set" role="group" aria-label={`Settings of ${extra.name}`}>
      <SetHead name={extra.name} onClose={() => rec.setChosen(null)} />
      <NameRow name={extra.name} normal={extra.name} onName={(name) => rec.editExtra(extra.id, { name })} />
      {extra.kind === 'text' && <textarea className="textarea" aria-label="Text" rows={2} value={extra.text} onChange={(e) => rec.editExtra(extra.id, { text: e.target.value })} />}
      {extra.kind === 'web' && !ofPlugin && <p className="hint recview__url" title={extra.url}>{extra.url}</p>}
      {ofPlugin && ![...plugged.sources.values()].some((x) => x.url === extra.url) && <Note>Plugin missing: {extra.name}. It is kept in the scene, but nothing is shown.</Note>}
      {extra.kind === 'slides' && <SliderRow label="Seconds for each" min={1} max={60} value={extra.seconds ?? SLIDE} onChange={(seconds) => rec.editExtra(extra.id, { seconds })} />}
      {live && <SeenIn only={extra.only} onChange={(only) => rec.editExtra(extra.id, { only })} />}
      {extra.kind === 'text' && <TextLookSettings look={extra.style ?? {}} onLook={(style) => rec.editExtra(extra.id, { style })} />}
      {extra.kind === 'media' && <FileSettings loop={extra.loop} volume={extra.volume} sound={!shape} onChange={(next) => rec.editExtra(extra.id, next)} />}
      <LookSettings place={extra.place} r={r} shape={shape} onPlace={(p) => rec.editExtra(extra.id, { place: p ?? { ...WHOLE, scale: extra.kind === 'text' ? 1 : extra.place.scale, ...keptLook(extra.place) } })} />
      <div className="recview__foot">
        <p className="hint">{extra.kind === 'web' ? 'Seen in the stream with a clear background, not in recordings. Its sound comes in with Everything you hear.' : live ? (extra.kind === 'media' ? 'It plays once you are live, with its sound. You do not hear it here.' : 'You can change it while you are live.') : extra.kind === 'media' ? 'It starts with the recording, and gets a layer of its own with its sound. You do not hear it here.' : 'It becomes a clip of its own, so it can be changed after the recording.'}</p>
        <Button icon="trash" disabled={rec.busy} onClick={() => rec.remove({ extra: extra.id })}>Remove</Button>
      </div>
    </div>
  );
}

const PAGES = ['screen', 'camera', 'phone', 'sound', 'more'] as const;
const PAGE_NAME = { screen: 'Screen', camera: 'Camera', phone: 'Phone', sound: 'Sound', more: 'Media' };
const ACCEPT: Record<FileKind, string> = { image: 'image/*', slides: 'image/*', media: 'video/*,audio/*' };

/** Everything that can be recorded or laid over, in five short lists. It stays open, so several can be added at once. */
function AddSource({ ed, rec }: { ed: Editor; rec: Record_ }) {
  const file = useRef<HTMLInputElement>(null);
  const kind = useRef<FileKind>('image');
  // Here and not in the menu, because the menu can be closed before the phone is live.
  const phone = usePhoneSource(ed, rec);
  const pick = (what: FileKind) => { kind.current = what; file.current!.accept = ACCEPT[what]; file.current!.multiple = what !== 'image'; file.current!.click(); };
  return (
    <>
      <Pop label="Add a source" className="chipbtn" button={<><Icon name="plus" size={14} />Add</>} keepOpen>{(close) => <SourceChoices ed={ed} rec={rec} phone={phone} onFiles={pick} onClose={close} />}</Pop>
      <PhoneConnect ed={ed} phone={phone} />
      <input ref={file} type="file" hidden aria-label="File over the recording" onChange={(e) => { const all = [...(e.target.files ?? [])]; e.target.value = ''; if (all.length) void rec.addFiles(kind.current, all); }} />
    </>
  );
}

const MANY = 8; // from here on windows can be searched
function SourceChoices({ ed, rec, phone, onFiles, onClose }: { ed: Editor; rec: Record_; phone: ReturnType<typeof usePhoneSource>; onFiles(kind: FileKind): void; onClose(): void }) {
  const { sources, looked, lookAgain } = ed.studio;
  usePlugins();
  const [page, setPage] = useState<(typeof PAGES)[number]>('screen');
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const [find, setFind] = useState('');
  const [address, setAddress] = useState('');
  const [overlay, setOverlay] = useState('');
  const { background } = ed.project;
  useEffect(() => {
    let gone = false;
    void lookAgain();
    void window.desktop?.screenPictures?.().then((all) => { if (!gone) setPictures(Object.fromEntries(all.map((x) => [`screen:${x.id}`, x.picture]))); }, () => {});
    return () => { gone = true; };
  }, [lookAgain]);
  const free = sources.filter((s) => !rec.tracks.some((t) => t.source!.device === s.id));
  const screens = free.filter((s) => s.kind === 'screen');
  const isWhole = (s: Source) => s.id.startsWith('screen:screen:');
  const windows = screens.filter((s) => !isWhole(s));
  const openWeb = () => { if (address.trim()) { void rec.addWeb(address.trim()); setAddress(''); } };
  const cards = (title: string, list: Source[]) => !!list.length && (
    <>
      <span className="pop__title">{title}</span>
      <div className="cards cards--2 recview__screens">
        {list.map((s) => (
          <button key={s.id} type="button" role="menuitem" className="card-btn" title={s.name} disabled={rec.busy} onClick={() => rec.add(s)}>
            {pictures[s.id] ? <img src={pictures[s.id]} alt="" /> : <Icon name="screen" size={20} />}
            <small>{s.name}</small>
          </button>
        ))}
      </div>
    </>
  );
  /** Windows as short rows with a small picture: many fit, and the names can be read. */
  const lines = (title: string, list: Source[]) => !!list.length && (
    <>
      <span className="pop__title">{title}</span>
      {list.map((s) => (
        <button key={s.id} type="button" role="menuitem" className="recview__win" title={s.name} disabled={rec.busy} onClick={() => rec.add(s)}>
          {pictures[s.id] ? <img src={pictures[s.id]} alt="" /> : <span className="recview__thumb"><Icon name="screen" size={14} /></span>}
          <span>{s.name}</span>
        </button>
      ))}
    </>
  );
  const rows = (title: string, kind: SourceKind, none: string, programs = false) => {
    const all = sources.filter((s) => s.kind === kind && isProgram(s.id) === programs);
    return (
      <>
        <span className="pop__title">{title}</span>
        {all.map((s) => { const used = !free.includes(s); return <MenuItem key={s.id} icon={used ? 'check' : SOURCE_ICON[kind]} disabled={rec.busy || used} onClick={() => rec.add(s)}><span className="studio__pick" title={s.name}>{s.name}</span></MenuItem>; })}
        {!all.length && <p className="hint pop__none">{looked ? none : 'Looking…'}</p>}
      </>
    );
  };
  return (
    <div className="recview__add">
      <Segmented label="Kind of source" options={PAGES} value={page} render={(v) => PAGE_NAME[v]} onChange={setPage} />
      {page === 'screen' && (
        <>
          {cards('Whole screens', screens.filter(isWhole))}
          {windows.length > MANY && <Search value={find} label="Find a window" onChange={setFind} />}
          {lines('Programs and games', windows.filter((s) => s.name.toLowerCase().includes(find.trim().toLowerCase())))}
          {window.desktop?.recordWeb && (
            <>
              <span className="pop__title">Page of the web</span>
              <input className="pop__name" aria-label="Address of the page" placeholder="example.com, then Enter" value={address} disabled={rec.busy} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') openWeb(); }} />
            </>
          )}
        </>
      )}
      {page === 'camera' && rows('Cameras and capture cards', 'camera', 'No camera found. Connect one and it appears here.')}
      {page === 'phone' && <PhoneChoices phone={phone} busy={rec.busy} onClose={onClose} />}
      {page === 'sound' && <>{rows('Microphones and inputs', 'mic', 'No microphone found. Connect one and it appears here.')}{rows('Everything you hear', 'sound', 'Only in the desktop app')}{rows('One program', 'sound', 'No program has sound now. Play something in it, then open this list again.', true)}</>}
      {page === 'more' && (
        <>
          <span className="pop__title">Over the picture</span>
          <MenuItem icon="image" onClick={() => onFiles('image')}>Picture or logo</MenuItem>
          <MenuItem icon="stills" onClick={() => onFiles('slides')}>Slides from several pictures</MenuItem>
          <MenuItem icon="film" onClick={() => onFiles('media')}>Video or music from a file</MenuItem>
          <MenuItem icon="text" onClick={rec.addText}>Text</MenuItem>
          <MenuItem icon="text" onClick={rec.addLowerThird}>Lower third</MenuItem>
          {canShowPages() && (
            <>
              <span className="pop__title">Page of the web with a clear background</span>
              <input className="pop__name" aria-label="Address of the page over the picture" placeholder="Alerts or a goal, then Enter" value={overlay} disabled={rec.busy}
                onChange={(e) => setOverlay(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter' && overlay.trim()) { rec.addPage(overlay); setOverlay(''); } }} />
              <p className="hint pop__none">For alerts, goals and chat boxes from StreamElements or Streamlabs. Only in the stream.</p>
            </>
          )}
          {canShowPages() && !!offered('sources').length && (
            <>
              <span className="pop__title">From plugins</span>
              {offered('sources').map((x) => <MenuItem key={x.id} icon="plugin" onClick={() => rec.addPlugged(x)}>{x.name}</MenuItem>)}
            </>
          )}
          <span className="pop__title">Behind everything</span>
          <ColorField label="Background color" value={background.color} onChange={(color) => ed.change((p) => ({ ...p, background: { ...p.background, kind: 'color', color } }), 'background')} />
        </>
      )}
    </div>
  );
}
