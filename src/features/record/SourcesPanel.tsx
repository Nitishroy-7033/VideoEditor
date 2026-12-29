// What is recorded: one row for each source, and below the settings of the one that is chosen.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Level } from '../../editor/LiveStudio';
import { SOURCE_ICON, type Source, type SourceKind } from '../../editor/sources';
import { Button, ColorField, IconButton, MenuItem, Pop, Row, Search, Segmented, Select, SliderRow, Switch, SwitchRow } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import type { Track } from '../../model/project';
import { isProgram } from './capture';
import { LEAST_SCALE, placeOf, WHOLE } from './places';
import { SLIDE, type Extra, type ExtraKind } from './extras';
import type { Record_ } from './useRecord';

const HEIGHTS = [['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']] as const;
const EXTRA_ICON: Record<ExtraKind, string> = { image: 'image', slides: 'stills', media: 'film', text: 'text' };
const STATE: Record<Source['state'], string> = { off: 'Not open', opening: 'Connecting', on: '', failed: 'Cannot be used' };

export function SourcesPanel({ ed, rec, live }: { ed: Editor; rec: Record_; live?: boolean }) {
  const verb = live ? 'Show' : 'Record';
  const { tracks, extras, chosen, setChosen, busy } = rec;
  const find = (t: Track) => ed.studio.sources.find((s) => s.id === t.source!.device);
  const track = chosen && 'track' in chosen ? tracks.find((t) => t.id === chosen.track) : undefined;
  const extra = chosen && 'extra' in chosen ? extras.find((x) => x.id === chosen.extra) : undefined;
  const seen = tracks.filter((t) => t.source!.picture);
  const heard = tracks.filter((t) => !t.source!.picture);
  const free = ed.studio.sources.filter((s) => (s.kind === 'mic' || (s.kind === 'sound' && !isProgram(s.id))) && !tracks.some((t) => t.source!.device === s.id));
  const on = heard.filter((t) => !t.source!.off).map((t) => t.source!.device);
  const twice = on.includes('sound:computer') && on.some(isProgram);
  const row = (t: Track) => {
    const s = find(t);
    const state = t.source!.off ? 'Off' : s ? STATE[s.state] : 'Not connected';
    return (
      <SourceRow key={t.id} verb={verb} icon={SOURCE_ICON[s?.kind ?? (t.source!.picture ? 'camera' : 'mic')]} name={t.source!.name} active={track === t} off={!!t.source!.off} disabled={busy}
        onChoose={() => setChosen(track === t ? null : { track: t.id })} onOff={(on) => rec.editSource(t.id, { off: on ? undefined : true })}>
        {state ? <span className="caption">{state}</span> : s?.stream && t.source!.sound ? <Level stream={s.stream} /> : null}
        {s?.state === 'failed' && <IconButton icon="rotate" label={`Try ${s.name} again`} size={13} onClick={() => ed.studio.tryAgain(s.id)} />}
      </SourceRow>
    );
  };
  return (
    <section className="recview__side" aria-label="Sources">
      <header className="screen__head"><h2>Sources</h2><span className="grow" /><Setups rec={rec} /><AddSource ed={ed} rec={rec} /></header>
      <div className="recview__list">
        <span className="caption recview__group">Picture</span>
        {!seen.length && !extras.length && <p className="hint recview__none">Nothing yet. Add your screen or a camera.</p>}
        {seen.map(row)}
        {extras.map((x) => (
          <SourceRow key={x.id} verb={verb} icon={EXTRA_ICON[x.kind]} name={x.kind === 'text' ? x.text || 'Text' : x.name} active={extra === x} off={!!x.off} disabled={busy}
            onChoose={() => setChosen(extra === x ? null : { extra: x.id })} onOff={(on) => rec.editExtra(x.id, { off: !on })} />
        ))}
        {/* Every sound source is always here, also before it is used, so nobody has to look for it. */}
        <span className="caption recview__group">Sound</span>
        {heard.map(row)}
        {free.map((s) => <SourceRow key={s.id} verb={verb} icon={SOURCE_ICON[s.kind]} name={s.name} active={false} off disabled={busy} onChoose={() => { if (!busy) rec.add(s); }} onOff={() => rec.add(s)} />)}
        {twice && <p className="note">The sound of the computer has the programs in it too. Switch one of them off, else you hear it twice.</p>}
        {!ed.studio.sources.some((x) => x.kind === 'mic') && <p className="hint recview__none">{ed.studio.looked ? 'No microphone found. Connect one and it appears here.' : 'Looking for microphones…'}</p>}
      </div>
      {track && <TrackSettings key={track.id} ed={ed} rec={rec} track={track} source={find(track)} />}
      {extra && <ExtraSettings key={extra.id} rec={rec} extra={extra} live={live} />}
    </section>
  );
}

function SourceRow({ icon, name, active, off, disabled, verb, onChoose, onOff, children }: { verb: string; icon: string; name: string; active: boolean; off: boolean; disabled: boolean; onChoose(): void; onOff(on: boolean): void; children?: React.ReactNode }) {
  return (
    <div className={`srcrow ${active ? 'is-active' : ''} ${off ? 'is-off' : ''}`}>
      <button type="button" className="srcrow__name" aria-pressed={active} title={name} onClick={onChoose}><Icon name={icon} size={14} /><span>{name}</span></button>
      {children}
      {!disabled && <Switch label={`${verb} ${name}`} on={!off} onChange={onOff} />}
    </div>
  );
}

function TrackSettings({ ed, rec, track, source }: { ed: Editor; rec: Record_; track: Track; source?: Source }) {
  const s = track.source!;
  const place = placeOf(ed.project, track);
  const real = source?.stream?.getVideoTracks()[0]?.getSettings();
  const camera = source?.kind === 'camera';
  const height = s.want?.height ?? rec.settings.camera;
  const fps = s.want?.fps ?? 30;
  return (
    <div className="recview__set" role="group" aria-label={`Settings of ${s.name}`}>
      <span className="caption">{s.name}</span>
      {camera && (
        <>
          <Row label="Size"><Select label="Size of the picture" value={String(height)} options={HEIGHTS} onChange={(v) => rec.editSource(track.id, { want: { height: Number(v), fps } })} /></Row>
          <Row label="Frames"><Segmented label="Frames a second" options={['30', '60']} value={String(fps)} onChange={(v) => rec.editSource(track.id, { want: { height, fps: Number(v) } })} /></Row>
        </>
      )}
      {s.picture && real?.width && <p className="hint">Comes in as {real.width} × {real.height}{camera && real.frameRate ? `, ${Math.round(real.frameRate)} frames` : ''}.</p>}
      {s.picture && <SliderRow label="Size" min={LEAST_SCALE * 100} max={200} value={Math.round(place.scale * 100)} onChange={(v) => rec.editSource(track.id, { place: { ...place, scale: v / 100 } })} />}
      {source?.sound && s.picture && <SwitchRow label="With its sound" on={s.sound} onChange={(sound) => rec.editSource(track.id, { sound })} />}
      <div className="recview__acts">
        {source?.kind === 'screen' && <Button icon="crop" disabled={rec.busy} onClick={() => (rec.cutting ? rec.setCutting(null) : (rec.setPlaying(false), rec.setCutting(track.id)))}>{rec.cutting ? 'Done' : 'Only a part'}</Button>}
        {s.crop && <Button disabled={rec.busy} onClick={() => rec.editSource(track.id, { crop: undefined })}>Whole screen</Button>}
        {s.picture && s.place && <Button onClick={() => rec.editSource(track.id, { place: undefined })}>Reset place</Button>}
        {source?.phone && <Button icon="flipX" onClick={() => ed.live.turnLive(source.phone!)}>Other camera</Button>}
        <Button variant="danger" icon="trash" disabled={rec.busy} onClick={() => rec.remove({ track: track.id })}>Remove</Button>
      </div>
    </div>
  );
}

function ExtraSettings({ rec, extra, live }: { rec: Record_; extra: Extra; live?: boolean }) {
  return (
    <div className="recview__set" role="group" aria-label={`Settings of ${extra.name}`}>
      <span className="caption">{extra.kind === 'text' ? 'Text' : extra.name}</span>
      {extra.kind === 'text' && <textarea className="textarea" aria-label="Text" rows={2} value={extra.text} onChange={(e) => rec.editExtra(extra.id, { text: e.target.value })} />}
      {extra.kind === 'slides' && <SliderRow label="Seconds for each" min={1} max={60} value={extra.seconds ?? SLIDE} onChange={(seconds) => rec.editExtra(extra.id, { seconds })} />}
      <SliderRow label="Size" min={LEAST_SCALE * 100} max={200} value={Math.round(extra.place.scale * 100)} onChange={(v) => rec.editExtra(extra.id, { place: { ...extra.place, scale: v / 100 } })} />
      <p className="hint">{live ? (extra.kind === 'media' ? 'It plays once you are live, with its sound. You do not hear it here.' : 'You can change it while you are live.') : extra.kind === 'media' ? 'It starts with the recording, and gets a layer of its own with its sound. You do not hear it here.' : 'It becomes a clip of its own, so it can be changed after the recording.'}</p>
      <div className="recview__acts"><Button onClick={() => rec.editExtra(extra.id, { place: { ...extra.place, x: WHOLE.x, y: WHOLE.y } })}>To the middle</Button><Button variant="danger" icon="trash" disabled={rec.busy} onClick={() => rec.remove({ extra: extra.id })}>Remove</Button></div>
    </div>
  );
}

/** Changes between sets of sources, as scenes do in other programs. */
function Setups({ rec }: { rec: Record_ }) {
  const [name, setName] = useState('');
  const save = () => { if (!name.trim()) return; rec.saveSetup(name.trim()); setName(''); };
  return (
    <Pop label="Setups: sets of sources to change between" className="ibtn" arrow={false} button={<Icon name="layout" size={15} />} keepOpen>
      <span className="pop__title">Setups</span>
      {!rec.setups.length && <p className="hint pop__none">Keep these sources and their places under a name, like Tutorial or Podcast.</p>}
      {rec.setups.map((s) => (
        <div key={s.id} className="ownlayout">
          <button type="button" role="menuitem" disabled={rec.busy} onClick={() => rec.useSetup(s)}><Icon name="layout" size={15} /> {s.name}</button>
          <IconButton icon="trash" label={`Delete the setup ${s.name}`} size={13} onClick={() => rec.dropSetup(s.id)} />
        </div>
      ))}
      <hr />
      <input className="pop__name" aria-label="Name of the setup" placeholder="Name for what is here now" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') save(); }} />
      <Button icon="plus" disabled={!name.trim() || !rec.tracks.length} onClick={save}>Save setup</Button>
    </Pop>
  );
}

const PAGES = ['screen', 'camera', 'sound', 'more'] as const;
const PAGE_NAME = { screen: 'Screen', camera: 'Camera', sound: 'Sound', more: 'Media' };
const ACCEPT: Record<Exclude<ExtraKind, 'text'>, string> = { image: 'image/*', slides: 'image/*', media: 'video/*,audio/*' };

/** Everything that can be recorded or laid over, in four short lists. It stays open, so several can be added at once. */
function AddSource({ ed, rec }: { ed: Editor; rec: Record_ }) {
  const file = useRef<HTMLInputElement>(null);
  const kind = useRef<Exclude<ExtraKind, 'text'>>('image');
  const pick = (what: Exclude<ExtraKind, 'text'>) => { kind.current = what; file.current!.accept = ACCEPT[what]; file.current!.multiple = what !== 'image'; file.current!.click(); };
  return (
    <>
      <Pop label="Add a source" className="chipbtn" button={<><Icon name="plus" size={14} />Add</>} keepOpen><SourceChoices ed={ed} rec={rec} onFiles={pick} /></Pop>
      <input ref={file} type="file" hidden aria-label="File over the recording" onChange={(e) => { const all = [...(e.target.files ?? [])]; e.target.value = ''; if (all.length) void rec.addFiles(kind.current, all); }} />
    </>
  );
}

const MANY = 8; // from here on windows can be searched
function SourceChoices({ ed, rec, onFiles }: { ed: Editor; rec: Record_; onFiles(kind: Exclude<ExtraKind, 'text'>): void }) {
  const { sources, looked, lookAgain } = ed.studio;
  const [page, setPage] = useState<(typeof PAGES)[number]>('screen');
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const [find, setFind] = useState('');
  const [address, setAddress] = useState('');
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
  const rows = (title: string, kind: SourceKind, none: string, programs = false) => {
    const all = sources.filter((s) => s.kind === kind && isProgram(s.id) === programs);
    return (
      <>
        <span className="pop__title">{title}</span>
        {all.map((s) => { const used = !free.includes(s); return <MenuItem key={s.id} icon={used ? 'check' : SOURCE_ICON[kind]} disabled={rec.busy || used} onClick={() => rec.add(s)}><span className="studio__pick" title={s.name}>{s.name}</span></MenuItem>; })}
        {!all.length && <p className="hint pop__none">{kind === 'phone' || looked ? none : 'Looking…'}</p>}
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
          {cards('Programs and games', windows.filter((s) => s.name.toLowerCase().includes(find.trim().toLowerCase())))}
          {window.desktop?.recordWeb && (
            <>
              <span className="pop__title">Page of the web</span>
              <input className="pop__name" aria-label="Address of the page" placeholder="example.com, then Enter" value={address} disabled={rec.busy} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') openWeb(); }} />
            </>
          )}
        </>
      )}
      {page === 'camera' && <>{rows('Cameras and capture cards', 'camera', 'No camera found. Connect one and it appears here.')}{rows('Phones', 'phone', 'No phone is connected. Connect one with the phone button on the home page.')}</>}
      {page === 'sound' && <>{rows('Microphones and inputs', 'mic', 'No microphone found. Connect one and it appears here.')}{rows('Everything you hear', 'sound', 'Only in the desktop app')}{rows('One program', 'sound', 'No program has sound now. Play something in it, then open this list again.', true)}</>}
      {page === 'more' && (
        <>
          <span className="pop__title">Over the picture</span>
          <MenuItem icon="image" onClick={() => onFiles('image')}>Picture or logo</MenuItem>
          <MenuItem icon="stills" onClick={() => onFiles('slides')}>Slides from several pictures</MenuItem>
          <MenuItem icon="film" onClick={() => onFiles('media')}>Video or music from a file</MenuItem>
          <MenuItem icon="text" onClick={rec.addText}>Text</MenuItem>
          <span className="pop__title">Behind everything</span>
          <ColorField label="Background color" value={background.color} onChange={(color) => ed.change((p) => ({ ...p, background: { ...p.background, kind: 'color', color } }), 'background')} />
        </>
      )}
    </div>
  );
}
