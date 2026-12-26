// Phone layout: scene, play controls, timeline, and one bar of tools. A tool opens a sheet over the timeline,
// so the picture stays visible while something is changed.
import { useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { PlayButton, ProjectName, toggleFullscreen, WindowButtons } from './DesktopEditor';
import {
  BrandPanel, CaptionPanel, EffectLibrary, MediaPanel, ProjectsPanel, ShapePanel, SoundLibrary, TemplatePanel, TextLibrary, TransitionLibrary,
} from './library';
import { ExportChip } from './exportPanels';
import { Inspector, RatioPicker, ScenePanel, tabsFor } from './panels';
import { Preview } from './Preview';
import { SettingsPage } from './SettingsPage';
import { Timeline } from './Timeline';
import { IconButton, Pop } from './ui';
import { tc, useTime, type Editor, type Tab } from './useEditor';

const TOOLS = [
  ['film', 'Media'], ['text', 'Text'], ['music', 'Audio'], ['captions', 'Captions'], ['sparkles', 'Effects'], ['shapes', 'Shapes'],
  ['templates', 'Templates'], ['ratio', 'Scene'], ['brand', 'Brand'], ['folder', 'Projects'], ['settings', 'Settings'],
] as const;

export function MobileEditor({ ed, onOpen }: { ed: Editor; onOpen(): void }) {
  const [sheet, setSheet] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const tabs = tabsFor(ed.item);
  const tab = tabs.find(([, id]) => id === sheet)?.[1];
  const known = tab || sheet === 'Transition' || TOOLS.some(([, n]) => n === sheet);

  return (
    <div className="mb">
      <header className="mb__top">
        <IconButton icon="back" label="All projects" variant="round" size={16} onClick={() => setSheet('Projects')} />
        <ProjectName ed={ed} />
        <span className="grow" />
        <ExportChip onOpen={() => ed.setExporting(true)} />
        <button type="button" className="mb__export" disabled={!ed.total} title="Export" onClick={() => ed.setExporting(true)}>Export <Icon name="export" size={14} /></button>
        <WindowButtons />
      </header>

      <div className="mb__stage" ref={stage}>
        <Preview ed={ed} onOpen={onOpen} onEditText={() => setSheet('text')} />
      </div>

      <div className="mb__controls">
        <Pop label="Ratio" className="pill" keepOpen button={<>{ed.project.ratio} <Icon name="up" size={14} /></>}><RatioPicker ed={ed} /></Pop>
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

      <nav className="mb__tools" aria-label="Tools">
        {ed.item ? (
          <>
            <Tool icon="down" name="Done" onClick={() => { ed.setSelected(null); setSheet(null); }} />
            {tabs.map(([icon, id, name]) => <Tool key={id} icon={icon} name={name} onClick={() => setSheet(id)} />)}
            <Tool icon="split" name="Split" onClick={ed.split} />
            {ed.item.type !== 'audio' && ed.item.type !== 'effect' && <Tool icon="transitions" name="Transition" onClick={() => setSheet('Transition')} />}
            <Tool icon="copy" name="Duplicate" onClick={ed.duplicate} />
            {ed.item.type === 'video' && <Tool icon="detach" name="Take sound" onClick={ed.detach} />}
            <Tool icon="trash" name="Delete" onClick={() => { ed.remove(); setSheet(null); }} />
          </>
        ) : (
          TOOLS.map(([icon, name]) => <Tool key={name} icon={icon} name={name} onClick={() => (name === 'Settings' ? ed.setAdjusting(true) : setSheet(name))} />)
        )}
      </nav>

      {ed.adjusting && <SettingsPage ed={ed} />}
      {known && (
        <div className="sheet" role="dialog" aria-label={sheet!}>
          <div className="sheet__head">
            <b>{tabs.find(([, id]) => id === sheet)?.[2] ?? sheet}</b>
            <span className="grow" />
            <IconButton icon="x" label="Close" size={16} onClick={() => setSheet(null)} />
          </div>
          <div className="sheet__body">
            {tab && <Inspector ed={ed} tab={tab as Tab} />}
            {sheet === 'Transition' && <TransitionLibrary ed={ed} />}
            {sheet === 'Media' && <MediaPanel ed={ed} onOpen={onOpen} />}
            {sheet === 'Text' && <TextLibrary ed={ed} />}
            {sheet === 'Audio' && <SoundLibrary ed={ed} onOpen={onOpen} />}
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
  return <span className="mb__time">{tc(time, false)} / {tc(ed.total, false)}</span>;
}
