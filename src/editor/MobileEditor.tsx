// Phone layout: scene, play controls, timeline, and one bar of tools. A tool opens a sheet over the timeline,
// so the picture stays visible while something is changed.
import { useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { PlayButton, ProjectName, toggleFullscreen, useSubject, WindowButtons } from './DesktopEditor';
import {
  BrandPanel, CaptionPanel, EffectLibrary, MediaPanel, ProjectsPanel, ShapePanel, SoundLibrary, TemplatePanel, TextLibrary, TransitionLibrary,
} from './library';
import { ExportChip, ExportPanel, QueuePanel } from './exportPanels';
import { Inspector, RatioPicker, ScenePanel, tabsFor } from './panels';
import { Preview } from './Preview';
import { WholeSoundPanel } from './audioPanels';
import { Meters } from './meters';
import { ColorWheels, CurvesPanel, LookTools } from './colorPanels';
import { Mixer, Scopes } from './screens';
import { SettingsPage } from './SettingsPage';
import { Timeline } from './Timeline';
import { IconButton, Pop, ScrubTime } from './ui';
import { tc, useTime, VIEWS, type Editor, type Tab, type View } from './useEditor';

type Entry = readonly [icon: string, name: string];
/** What each screen offers while no clip is selected. */
const TOOLS: Record<View, readonly Entry[]> = {
  edit: [['film', 'Media'], ['text', 'Text'], ['captions', 'Captions'], ['shapes', 'Shapes'], ['templates', 'Templates'], ['ratio', 'Scene'], ['brand', 'Brand'], ['folder', 'Projects'], ['settings', 'Settings']],
  audio: [['music', 'Sounds'], ['sliders', 'Mixer'], ['sound', 'Meters'], ['volume', 'Loudness']],
  color: [['wheels', 'Wheels'], ['curve', 'Curves'], ['sound', 'Scopes']],
  effects: [['sparkles', 'Effects'], ['film', 'Media'], ['shapes', 'Shapes']],
  export: [['export', 'Export'], ['log', 'Queue']],
};
/** These stay useful with a selected clip, so they follow its own tools. */
const ALSO: Partial<Record<View, readonly Entry[]>> = { audio: [['sliders', 'Mixer'], ['sound', 'Meters']], color: TOOLS.color, effects: [['sparkles', 'Effects']] };
const WIDE = ['Mixer', 'Meters', 'Wheels', 'Curves', 'Scopes', 'Export', 'Queue'];

export function MobileEditor({ ed, onOpen }: { ed: Editor; onOpen(): void }) {
  const [sheet, setSheet] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const { view, item } = ed;
  useSubject(ed);
  // Another screen has other tools. The export screen is only its form, so that opens at once.
  const go = (next: View) => { ed.setView(next); setSheet(next === 'export' ? 'Export' : null); };
  const tabs = tabsFor(item, view);
  const tab = tabs.find(([, id]) => id === sheet)?.[1];
  const known = tab || sheet === 'Transition' || Object.values(TOOLS).flat().some(([, n]) => n === sheet);

  return (
    <div className="mb">
      <header className="mb__top">
        <IconButton icon="back" label="Home: all projects" variant="round" size={16} onClick={() => void ed.goHome()} />
        <ProjectName ed={ed} />
        <span className="grow" />
        <ExportChip onOpen={() => setSheet('Queue')} />
        <WindowButtons />
      </header>

      <div className="mb__stage" ref={stage}>
        <Preview ed={ed} onOpen={onOpen} onEditText={() => setSheet('text')} />
      </div>

      <div className="mb__controls">
        <Pop label="Ratio" className="pill" keepOpen button={ed.project.ratio}><RatioPicker ed={ed} /></Pop>
        <span className="grow" />
        <PlayButton ed={ed} variant="round" size={22} className="mb__play" />
        <Clock ed={ed} />
        <span className="grow" />
        <span className="pillgroup">
          <IconButton icon="undo" label="Undo" size={16} disabled={!ed.canUndo} onClick={ed.undo} />
          <IconButton icon="redo" label="Redo" size={16} disabled={!ed.canRedo} onClick={ed.redo} />
          <IconButton icon="expand" label="Full screen" size={16} onClick={() => toggleFullscreen(stage.current)} />
        </span>
      </div>

      <Timeline ed={ed} variant="mobile" />

      <nav key={view} className="mb__tools" aria-label="Tools">
        {item && view !== 'export' ? (
          <>
            <Tool icon="down" name="Done" onClick={() => { ed.setSelected(null); setSheet(null); }} />
            {tabs.map(([icon, id, name]) => <Tool key={id} icon={icon} name={name} onClick={() => setSheet(id)} />)}
            {ALSO[view]?.map(([icon, name]) => <Tool key={name} icon={icon} name={name} onClick={() => setSheet(name)} />)}
            <Tool icon="split" name="Split" onClick={ed.split} />
            {view === 'edit' && item.type !== 'audio' && item.type !== 'effect' && <Tool icon="transitions" name="Transition" onClick={() => setSheet('Transition')} />}
            {view === 'color' && <Tool icon="copyGrade" name="Copy colors" onClick={ed.color.copyGrade} />}
            {view === 'color' && ed.color.hasCopy && <Tool icon="pasteGrade" name="Paste colors" onClick={ed.color.pasteGrade} />}
            {view !== 'color' && <Tool icon="copy" name="Duplicate" onClick={ed.duplicate} />}
            {(view === 'edit' || view === 'audio') && item.type === 'video' && <Tool icon="detach" name="Take sound" onClick={ed.detach} />}
            <Tool icon="trash" name="Delete" onClick={() => { ed.remove(); setSheet(null); }} />
          </>
        ) : (
          TOOLS[view].map(([icon, name]) => <Tool key={name} icon={icon} name={name} onClick={() => (name === 'Settings' ? ed.setAdjusting(true) : setSheet(name))} />)
        )}
      </nav>
      <div className="mb__views" role="radiogroup" aria-label="Screen">
        {VIEWS.map(([id, name, icon]) => (
          <button key={id} type="button" role="radio" aria-checked={view === id} aria-label={name} onClick={() => go(id)}><Icon name={icon} size={18} /><span>{name}</span></button>
        ))}
      </div>

      {ed.adjusting && <SettingsPage ed={ed} />}
      {known && (
        <div className="sheet" role="dialog" aria-label={sheet!}>
          <div className="sheet__head">
            <b>{tabs.find(([, id]) => id === sheet)?.[2] ?? sheet}</b>
            <span className="grow" />
            <IconButton icon="x" label="Close" size={16} onClick={() => setSheet(null)} />
          </div>
          <div className={`sheet__body ${WIDE.includes(sheet!) ? 'sheet__body--panel' : ''}`}>
            {sheet === 'Mixer' && <Mixer ed={ed} />}
            {sheet === 'Meters' && <Meters ed={ed} />}
            {sheet === 'Loudness' && <WholeSoundPanel ed={ed} />}
            {sheet === 'Wheels' && <ColorWheels ed={ed} />}
            {sheet === 'Curves' && <CurvesPanel ed={ed} />}
            {sheet === 'Scopes' && <><LookTools ed={ed} /><Scopes ed={ed} /></>}
            {sheet === 'Export' && <ExportPanel ed={ed} onNow={() => setSheet('Queue')} />}
            {sheet === 'Queue' && <QueuePanel />}
            {tab && <Inspector ed={ed} tab={tab as Tab} />}
            {sheet === 'Transition' && <TransitionLibrary ed={ed} />}
            {sheet === 'Media' && <MediaPanel ed={ed} onOpen={onOpen} />}
            {sheet === 'Text' && <TextLibrary ed={ed} />}
            {sheet === 'Sounds' && <SoundLibrary ed={ed} onOpen={onOpen} />}
            {sheet === 'Captions' && <CaptionPanel ed={ed} onOpen={onOpen} />}
            {sheet === 'Effects' && <EffectLibrary ed={ed} />}
            {sheet === 'Shapes' && <ShapePanel ed={ed} />}
            {sheet === 'Templates' && <TemplatePanel ed={ed} />}
            {sheet === 'Scene' && <ScenePanel ed={ed} />}
            {sheet === 'Brand' && <BrandPanel ed={ed} />}
            {sheet === 'Projects' && <ProjectsPanel ed={ed} />}
          </div>
        </div>
      )}
    </div>
  );
}

function Tool({ icon, name, onClick }: { icon: string; name: string; onClick(): void }) {
  return <button type="button" className="mb__tool" onClick={onClick}><Icon name={icon} size={20} /><span>{name}</span></button>;
}

function Clock({ ed }: { ed: Editor }) {
  const time = useTime(ed.engine);
  return <span className="mb__time"><ScrubTime time={time} total={ed.total} onSeek={(s) => ed.engine.seek(s)} onStart={() => ed.engine.pause()}>{tc(time, false)}</ScrubTime> / {tc(ed.total, false)}</span>;
}
