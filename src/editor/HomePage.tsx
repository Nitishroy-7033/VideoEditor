// The home page: the last project large, the ways to start beside it, and every other project as a tile.
import { useRef, useState } from 'react';
import { AppLogo, Icon } from '../components/Icon';
import type { Saved } from '../model/db';
import { totalLength } from '../model/project';
import { QuickBusy, RecentExports, ShortTile, StorageLine, useQuickStart } from '../features/quickstart';
import { recordProject } from '../features/record';
import { AiToolRow } from '../features/aitools';
import { useShorts } from '../features/shorts';
import { WindowButtons } from './DesktopEditor';
import { PhoneButton } from './PhoneDialog';
import { SettingsPage } from './SettingsPage';
import { Button, IconButton, MenuItem, Pop, Search, Select } from './ui';
import { tc, type Editor } from './useEditor';
import { VersionsDialog } from './VersionsDialog';

/** The shapes a new project can start with. The plain "New project" action uses the ratio of the settings. */
const SHAPES = [
  ['16:9', 'Landscape', 'YouTube and screens'],
  ['9:16', 'Vertical', 'Reels, Shorts, TikTok'],
  ['1:1', 'Square', 'Feed posts'],
  ['4:5', 'Portrait', 'Instagram posts'],
] as const;
const SORTS = [['changed', 'Last changed'], ['made', 'Newest first'], ['name', 'Name']] as const;
type Sort = (typeof SORTS)[number][0];
const SHOWN = [['', 'All shapes'], ...SHAPES.map(([ratio, name]) => [ratio, name] as const)] as const;
const SORT = 'video-editor:home-sort';
const readSort = (): Sort => SORTS.find(([id]) => id === localStorage.getItem(SORT))?.[0] ?? 'changed';

/** Width and height of a shape inside a box: as large as it fits. */
function fit(ratio: string, box = 16 / 9) {
  const [w, h] = ratio.split(':').map(Number);
  const r = w && h ? w / h : 16 / 9;
  return { aspectRatio: `${r}`, ...(r >= box ? { width: '100%' } : { height: '100%' }) };
}

/** The first picture of the timeline, else of any file of the project. */
function pictureOf(p: Saved) {
  const visual = p.project.items.filter((i) => i.media && (i.type === 'video' || i.type === 'image')).sort((a, b) => a.at - b.at);
  for (const i of visual) {
    const frame = p.media.find((m) => m.id === i.media)?.frames[0];
    if (frame) return frame;
  }
  return p.media.find((m) => m.frames[0])?.frames[0];
}

const DAY = 24 * 3600 * 1000;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function changedText(t: number) {
  const d = new Date(t);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((dayOf(now) - dayOf(d)) / DAY);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export function HomePage({ ed, phone }: { ed: Editor; phone?: boolean }) {
  const [find, setFind] = useState('');
  const [sort, setSortState] = useState(readSort);
  const [shape, setShape] = useState<string>('');
  const quick = useQuickStart(ed);
  const shorts = useShorts(ed);
  const setSort = (v: string) => { localStorage.setItem(SORT, v); setSortState(v as Sort); };
  const start = async (ratio?: string) => { await ed.newProject(ratio); ed.setHome(false); };
  const startRecording = async () => { await ed.openNew(recordProject()); ed.setRecordView(true); ed.setHome(false); };
  const canLive = !!window.desktop?.liveStart;
  const file = useRef<HTMLInputElement>(null);
  const openBackup = async (f?: File) => { if (f && (await ed.openBackup(f))) ed.setHome(false); };

  const words = find.trim().toLowerCase();
  const shown = ed.projects
    .filter((p) => (!words || p.name.toLowerCase().includes(words)) && (!shape || p.project.ratio === shape))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : sort === 'made' ? b.project.created - a.project.created : b.changed - a.changed));
  const count = ed.projects.length;
  // While searching, every match is in the grid, so the last project is found like the others.
  const last = words || shape ? undefined : ed.projects.find((p) => p.id === ed.project.id);
  const others = last ? shown.filter((p) => p.id !== last.id) : shown;

  return (
    <div className={`home ${phone ? 'home--phone' : ''}`}>
      <header className="topbar home__bar">
        <span className="topbar__logo"><AppLogo size={22} /></span>
        <h1 className="home__brand">OneClick</h1>
        <span className="grow" />
        <PhoneButton ed={ed} />
        <IconButton icon="settings" label="Settings" size={15} onClick={() => ed.setAdjusting(true)} />
        <WindowButtons />
      </header>

      <main className="home__body" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) void quick.start(e.dataTransfer.files); }}>
        <div className="home__inner">
          <div className="home__hello">
            <h2 className="home__title">{count ? 'Welcome back' : 'Make your first video'}</h2>
            <p className="hint">Projects are saved on this device by themselves. Drop a video anywhere on this page to start with it.</p>
          </div>

          <div className={`home__top ${last ? '' : 'home__top--alone'}`}>
            {last && <ProjectTile key={last.id} ed={ed} p={last} hero />}
            <div className="home__actions">
              {!phone && (
                <button type="button" className="newtile" aria-label={canLive ? 'Record or go live' : 'New recording'} title={`Screen, cameras and microphones together. ${canLive ? 'Edit it afterwards, or stream it to YouTube, Instagram and others' : 'Then straight into the editor'}`} onClick={() => void startRecording()}>
                  <span className="newtile__plus newtile__plus--rec"><Icon name="live" size={22} /></span>
                  <span className="newtile__text"><b>{canLive ? 'Record or go live' : 'New recording'}</b><small>Screen, cameras and microphones</small></span>
                </button>
              )}
              <button type="button" className="newtile" aria-label="New project" title={`New project in ${ed.settings.ratio}`} onClick={() => void start()}>
                <span className="newtile__plus"><Icon name="plus" size={22} /></span>
                <span className="newtile__text"><b>New project</b><small>{ed.settings.ratio}, as in the settings</small></span>
              </button>
              <ShortTile quick={quick} onLong={shorts.open} />
            </div>
          </div>

          <AiToolRow ed={ed} />

          <section className="home__section" aria-labelledby="home-new">
            <h3 id="home-new" className="caption">New in a shape</h3>
            <div className="home__shapes">
              {SHAPES.map(([ratio, name, note]) => (
                <button key={ratio} type="button" className="newtile newtile--shape" aria-label={`New ${name.toLowerCase()} project, ${ratio}`} title={note} onClick={() => void start(ratio)}>
                  <span className="newtile__shape"><i style={fit(ratio, 1)} /></span>
                  <span className="newtile__text"><b>{name} <span className="newtile__ratio">{ratio}</span></b></span>
                </button>
              ))}
            </div>
          </section>

          <section className="home__section" aria-labelledby="home-all">
            <div className="home__head">
              <h3 id="home-all" className="caption">{last ? 'Other projects' : 'Your projects'} <span className="home__count">{last ? count - 1 : count}</span></h3>
              <span className="grow" />
              {count > 0 && (
                <div className="home__tools">
                  <Button icon="openFile" title="Opens a .vproj file from Save backup, or from CreatorCam" onClick={() => file.current?.click()}>Open backup</Button>
                  <Search value={find} label="Search projects" onChange={setFind} />
                  <Select label="Shape of the projects" value={shape} options={SHOWN} onChange={setShape} />
                  <Select label="Sort projects" value={sort} options={SORTS} onChange={setSort} />
                </div>
              )}
            </div>
            {others.length ? (
              <div className="home__grid">
                {others.map((p) => <ProjectTile key={p.id} ed={ed} p={p} />)}
              </div>
            ) : last ? null : (
              <div className="home__empty">
                <Icon name={count ? 'search' : 'film'} size={28} />
                {count ? (
                  <>
                    <b>{words ? `No project matches "${find.trim()}"` : 'No project has this shape'}</b>
                    <Button onClick={() => { setFind(''); setShape(''); }}>Show all projects</Button>
                  </>
                ) : (
                  <>
                    <b>No projects yet</b>
                    <p className="hint">Pick a shape above to start your first video.</p>
                    <Button icon="openFile" onClick={() => file.current?.click()}>Open backup</Button>
                  </>
                )}
              </div>
            )}
          </section>

          {!phone && <RecentExports />}
          <StorageLine again={count} onManage={() => ed.setAdjusting(true)} />
        </div>
      </main>
      <input ref={file} type="file" accept=".vproj" aria-label="Backup file" hidden onChange={(e) => { void openBackup(e.target.files?.[0]); e.target.value = ''; }} />
      <QuickBusy quick={quick} />
      {shorts.dialog}
      {ed.adjusting && <SettingsPage ed={ed} />}
    </div>
  );
}

/** `hero`: the large card of the last project, to go on with it. */
function ProjectTile({ ed, p, hero }: { ed: Editor; p: Saved; hero?: boolean }) {
  const [renaming, setRenaming] = useState(false);
  const [asking, setAsking] = useState(false);
  const [versions, setVersions] = useState(false);
  const last = p.id === ed.project.id;
  // The last project is already loaded behind the home page.
  const open = async () => { if (last || (await ed.openProject(p.id))) ed.setHome(false); };
  const length = totalLength(p.project);
  const clips = p.project.items.length;
  const picture = pictureOf(p);

  return (
    <article className={`ptile ${last ? 'is-last' : ''} ${hero ? 'ptile--hero' : ''}`} aria-label={p.name}>
      <button type="button" className="ptile__open" aria-label={`Open ${p.name}`} onClick={() => void open()}>
        <span className="ptile__frame" style={{ ...fit(p.project.ratio), backgroundImage: picture ? `url(${picture})` : undefined }}>
          {!picture && <Icon name="film" size={22} />}
        </span>
        <span className="ptile__tag">{p.project.ratio}</span>
        {last && !hero && <span className="ptile__tag ptile__tag--last">Last open</span>}
        {length > 0 && <span className="ptile__length">{tc(length, false)}</span>}
      </button>
      <div className="ptile__foot">
        {hero && <span className="caption ptile__go">Continue editing</span>}
        {renaming ? (
          <NameField name={p.name} onDone={(name) => { setRenaming(false); if (name !== p.name) void ed.renameProject(p.id, name); }} />
        ) : (
          <b className="ptile__name" title={`${p.name} (double-click to rename)`} onDoubleClick={() => setRenaming(true)}>{p.name}</b>
        )}
        <small className="ptile__meta">{clips} clip{clips === 1 ? '' : 's'} · {changedText(p.changed)}</small>
        {hero && <Button variant="primary" icon="play" onClick={() => void open()}>Open project</Button>}
        <Pop label={`More for ${p.name}`} className="ibtn ptile__more" arrow={false} button={<Icon name="more" size={16} />}>
          <MenuItem icon="play" onClick={() => void open()}>Open</MenuItem>
          <MenuItem icon="pencil" onClick={() => setRenaming(true)}>Rename</MenuItem>
          <MenuItem icon="copy" onClick={() => void ed.duplicateProject(p.id)}>Duplicate</MenuItem>
          <hr />
          <MenuItem icon="backup" onClick={() => void ed.saveBackup(p.id)}>Save backup</MenuItem>
          <MenuItem icon="history" onClick={() => setVersions(true)}>Older versions</MenuItem>
          <hr />
          <MenuItem icon="trash" onClick={() => setAsking(true)}>Delete</MenuItem>
        </Pop>
      </div>
      {versions && <VersionsDialog ed={ed} id={p.id} name={p.name} onClose={() => setVersions(false)} />}
      {asking && (
        <div className="ptile__ask" role="alertdialog" aria-label={`Delete ${p.name}?`}>
          <b>Delete "{p.name}"?</b>
          <p className="hint">This cannot be undone. Files that no other project uses go too.</p>
          <div className="ptile__askbtns">
            <Button onClick={() => setAsking(false)}>Keep</Button>
            <Button variant="danger" icon="trash" onClick={() => { setAsking(false); void ed.deleteProject(p.id); }}>Delete</Button>
          </div>
        </div>
      )}
    </article>
  );
}

/** Enter or leaving the field keeps the name, Esc keeps the old one. */
function NameField({ name, onDone }: { name: string; onDone(name: string): void }) {
  const [draft, setDraft] = useState(name);
  const ended = useRef(false); // Esc ends it, and the field may still get its blur after that
  const done = (keep: boolean) => {
    if (ended.current) return;
    ended.current = true;
    onDone(keep && draft.trim() ? draft.trim() : name);
  };
  return (
    <input
      className="pname__input ptile__input" aria-label="Project name" value={draft} autoFocus maxLength={80}
      onFocus={(e) => e.currentTarget.select()} onChange={(e) => setDraft(e.target.value)} onBlur={() => done(true)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.preventDefault(); done(false); } }}
    />
  );
}
