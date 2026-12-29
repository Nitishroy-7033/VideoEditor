// Phone and tablet layout: scene, play controls, timeline with a row of tools, and the screens at the bottom.
// A tool opens a sheet over the timeline, so the picture, the play controls and the screens stay in reach.
import { useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../components/Icon';
import { PlayButton, ProjectName, toggleFullscreen, useSubject, WindowButtons } from './DesktopEditor';
import {
  BrandPanel, CaptionPanel, EffectLibrary, MediaPanel, ProjectsPanel, ShapePanel, TemplatePanel, TextLibrary, TransitionLibrary,
} from './library';
import { SoundLibrary } from './soundLibrary';
import { PresetLibrary } from './presetPanels';
import { ExportChip, ExportPanel, QueuePanel } from './exportPanels';
import { Inspector, RatioPicker, ScenePanel, tabsFor } from './panels';
import { Preview, QualityMenu } from './Preview';
import { WholeSoundPanel } from './audioPanels';
import { KeysPanel } from './keysPanel';
import { Meters } from './meters';
import { StepsPanel } from './stepsPanel';
import { COLOR_TOOLS, colorActions, ColorTool, ColorWheels, CurvesPanel, LookTools } from './colorPanels';
import { Scopes } from './scopes';
import { Mixer } from './screens';
import { SettingsPage } from './SettingsPage';
import { Timeline } from './Timeline';
import { Button, IconButton, Pop, ScrubTime } from './ui';
import { ratioValue } from '../model/project';
import { PAGES as SUBTITLE_PAGES, SubtitlePage } from './subtitlePanels';
import { TranscriptPanel } from './transcript';
import { tc, useTime, VIEWS, type Editor, type Tab, type View } from './useEditor';

type Entry = readonly [icon: string, name: string];
/** What each screen offers while no clip is selected. */
const TOOLS: Record<View, readonly Entry[]> = {
  edit: [['film', 'Media'], ['text', 'Text'], ['captions', 'Captions'], ['shapes', 'Shapes'], ['templates', 'Templates'], ['bookmark', 'Presets'], ['ratio', 'Scene'], ['brand', 'Brand'], ['folder', 'Projects'], ['history', 'History'], ['search', 'Find'], ['settings', 'Settings']],
  audio: [['music', 'Sounds'], ['sliders', 'Mixer'], ['sound', 'Meters'], ['volume', 'Loudness']],
  color: [...COLOR_TOOLS.map(([icon, , name]) => [icon, name] as const), ['bookmark', 'Presets']],
  effects: [['sparkles', 'Effects'], ['bookmark', 'Presets'], ['film', 'Media'], ['shapes', 'Shapes']],
  subtitles: [['captions', 'Transcript'], ...SUBTITLE_PAGES.map(([icon, , name]) => [icon, name] as const)],
  export: [['export', 'Export'], ['log', 'Queue']],
};
/** These stay useful with a selected clip, so they follow its own tools. */
const ALSO: Partial<Record<View, readonly Entry[]>> = { audio: [['sliders', 'Mixer'], ['sound', 'Meters']], color: TOOLS.color, effects: [['plus', 'Add effect']], subtitles: TOOLS.subtitles };
const WIDE = ['Transcript', 'Mixer', 'Meters', 'Wheels', 'Curves', 'Scopes', 'Export', 'Queue', 'Keyframes', 'History'];

export function MobileEditor({ ed, onOpen }: { ed: Editor; onOpen(): void }) {
  const [sheet, setSheetState] = useState<string | null>(null);
  // A tall sheet hides the picture, for long forms. It ends with its sheet.
  const [tall, setTall] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const { view, item } = ed;
  useSubject(ed);
  const setSheet = (next: string | null) => { setSheetState(next); if (!next) setTall(false); };
  // Another screen has other tools. The export screen is only its form, so that opens at once.
  const go = (next: View) => { ed.setView(next); setSheet(next === 'export' ? 'Export' : null); };
  const tabs = view === 'color' || view === 'subtitles' ? [] : tabsFor(item, view); // there the tools are the same for every clip
  const tab = tabs.find(([, id]) => id === sheet)?.[1];
  const known = tab || sheet === 'Transition' || (sheet === 'Keyframes' && !!item) || [...Object.values(TOOLS), ...Object.values(ALSO)].flat().some(([, n]) => n === sheet);
  const open = known && sheet;
  const subtitlePage = SUBTITLE_PAGES.find(([, , name]) => name === sheet)?.[1];
  // The scene is as high as its picture, so a wide video leaves more room for the timeline.
  const shape = { '--shape': ratioValue(ed.project.ratio) } as CSSProperties;

  return (
    <div className={`mb ${open && tall ? 'mb--tall' : ''}`} style={shape}>
      <header className="mb__top">
        <IconButton icon="back" label="Home: all projects" variant="round" size={16} onClick={() => void ed.goHome()} />
        <ProjectName ed={ed} />
        <span className="grow" />
        <ExportChip onOpen={() => setSheet('Queue')} />
        <IconButton icon="undo" label="Undo" size={18} disabled={!ed.canUndo} onClick={ed.undo} />
        <IconButton icon="redo" label="Redo" size={18} disabled={!ed.canRedo} onClick={ed.redo} />
        {view !== 'export' && <Button variant="primary" icon="export" className="mb__export" onClick={() => go('export')}>Export</Button>}
        <WindowButtons />
      </header>

      <div className="mb__stage" ref={stage}>
        <Preview ed={ed} onOpen={onOpen} onEditText={() => setSheet('text')} phone />
      </div>

      <div className="mb__controls">
        <Clock ed={ed} />
        <PlayButton ed={ed} variant="round" size={22} className="mb__play" />
        <span className="mb__end">
          <QualityMenu ed={ed} phone />
          <Pop label="Ratio" className="pill" keepOpen button={ed.project.ratio}><RatioPicker ed={ed} /></Pop>
          <IconButton icon="expand" label="Full screen" size={16} onClick={() => toggleFullscreen(stage.current)} />
        </span>
      </div>

      <div className="mb__work">
        <Timeline ed={ed} variant="mobile" />
        <nav key={view} className="mb__tools" aria-label="Tools">
          {item && view !== 'export' ? (
            <>
              <Tool icon="down" name="Done" className="mb__tool--done" onClick={() => { ed.setSelected(null); setSheet(null); }} />
              {tabs.map(([icon, id, name]) => <Tool key={id} icon={icon} name={name} open={sheet === id} onClick={() => setSheet(id)} />)}
              {ALSO[view]?.map(([icon, name]) => <Tool key={name} icon={icon} name={name} open={sheet === name} onClick={() => setSheet(name)} />)}
              <Tool icon="split" name="Split" onClick={ed.split} />
              {view === 'edit' && item.type !== 'audio' && item.type !== 'effect' && <Tool icon="transitions" name="Transition" open={sheet === 'Transition'} onClick={() => setSheet('Transition')} />}
              {(view === 'edit' || view === 'effects') && item.type !== 'audio' && <Tool icon="key" name="Keyframes" open={sheet === 'Keyframes'} onClick={() => setSheet('Keyframes')} />}
              {view === 'color' && <Tool icon={item.gradeOff ? 'eyeOff' : 'eye'} name={item.gradeOff ? 'Colors off' : 'Bypass'} open={item.gradeOff} onClick={colorActions(ed, item).off} />}
              {view === 'color' && <Tool icon="reset" name="Reset colors" onClick={colorActions(ed, item).reset} />}
              {view === 'color' && <Tool icon="copyGrade" name="Copy colors" onClick={ed.color.copyGrade} />}
              {view === 'color' && ed.color.hasCopy && <Tool icon="pasteGrade" name="Paste colors" onClick={ed.color.pasteGrade} />}
              {view !== 'color' && <Tool icon="copy" name="Duplicate" onClick={ed.duplicate} />}
              {(view === 'edit' || view === 'audio') && item.type === 'video' && <Tool icon="detach" name="Take sound" onClick={ed.detach} />}
              <Tool icon="trash" name="Delete" onClick={() => { ed.remove(); setSheet(null); }} />
            </>
          ) : (
            TOOLS[view].map(([icon, name]) => <Tool key={name} icon={icon} name={name} open={sheet === name} onClick={() => (name === 'Settings' ? ed.setAdjusting(true) : name === 'Find' ? ed.setFinding(true) : setSheet(name))} />)
          )}
        </nav>

        {open && (
          <div className="sheet" role="dialog" aria-label={sheet}>
            <SheetHead title={tabs.find(([, id]) => id === sheet)?.[2] ?? sheet} tall={tall} onTall={setTall} onClose={() => setSheet(null)} />
            <div className={`sheet__body ${WIDE.includes(sheet) ? 'sheet__body--panel' : ''}`}>
              {sheet === 'Mixer' && <Mixer ed={ed} />}
              {sheet === 'Meters' && <Meters ed={ed} />}
              {sheet === 'Loudness' && <WholeSoundPanel ed={ed} />}
              {sheet === 'Basic' && <ColorTool ed={ed} tool="basic" />}
              {sheet === 'HSL' && <ColorTool ed={ed} tool="hsl" />}
              {sheet === 'Toning' && <ColorTool ed={ed} tool="toning" />}
              {sheet === 'Film' && <ColorTool ed={ed} tool="film" />}
              {sheet === 'Masks' && <ColorTool ed={ed} tool="parts" />}
              {sheet === 'LUTs' && <ColorTool ed={ed} tool="luts" />}
              {sheet === 'Wheels' && <ColorWheels ed={ed} />}
              {sheet === 'Curves' && <CurvesPanel ed={ed} />}
              {sheet === 'Scopes' && <><LookTools ed={ed} /><Scopes ed={ed} /></>}
              {sheet === 'Transcript' && <TranscriptPanel ed={ed} />}
              {view === 'subtitles' && subtitlePage && <SubtitlePage ed={ed} page={subtitlePage} />}
              {sheet === 'Export' && <ExportPanel ed={ed} onNow={() => setSheet('Queue')} />}
              {sheet === 'Queue' && <QueuePanel />}
              {sheet === 'Keyframes' && <KeysPanel ed={ed} />}
              {sheet === 'History' && <StepsPanel ed={ed} />}
              {tab && <Inspector ed={ed} tab={tab as Tab} />}
              {sheet === 'Transition' && <TransitionLibrary ed={ed} />}
              {sheet === 'Media' && <MediaPanel ed={ed} onOpen={onOpen} />}
              {sheet === 'Text' && <TextLibrary ed={ed} />}
              {sheet === 'Sounds' && <SoundLibrary ed={ed} onOpen={onOpen} />}
              {sheet === 'Captions' && <CaptionPanel ed={ed} onOpen={onOpen} />}
              {(sheet === 'Effects' || sheet === 'Add effect') && <EffectLibrary ed={ed} />}
              {sheet === 'Shapes' && <ShapePanel ed={ed} />}
              {sheet === 'Templates' && <TemplatePanel ed={ed} />}
              {sheet === 'Presets' && <PresetLibrary ed={ed} />}
              {sheet === 'Scene' && <ScenePanel ed={ed} />}
              {sheet === 'Brand' && <BrandPanel ed={ed} />}
              {sheet === 'Projects' && <ProjectsPanel ed={ed} />}
            </div>
          </div>
        )}
      </div>

      <div className="mb__views" role="radiogroup" aria-label="Screen">
        {VIEWS.map(([id, name, icon]) => (
          <button key={id} type="button" role="radio" aria-checked={view === id} aria-label={name} onClick={() => go(id)}>
            <span className="mb__pill"><Icon name={icon} size={18} /></span><span>{name}</span>
          </button>
        ))}
      </div>

      {ed.adjusting && <SettingsPage ed={ed} />}
    </div>
  );
}

/** The head of a sheet. Its grip makes the sheet taller or smaller: a tap, or a pull up or down. A pull down on a small sheet closes it. */
function SheetHead({ title, tall, onTall, onClose }: { title: string; tall: boolean; onTall(tall: boolean): void; onClose(): void }) {
  // The head holds the pointer while it is pulled, so the pull ends here even outside of it. Its buttons keep their own clicks.
  const from = useRef<{ y: number; grip: boolean } | null>(null);
  const PULL = 40;
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('.ibtn')) return;
    from.current = { y: e.clientY, grip: target.classList.contains('sheet__grip') };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const up = (e: React.PointerEvent) => {
    const start = from.current;
    from.current = null;
    if (!start) return;
    const moved = e.clientY - start.y;
    if (moved < -PULL) onTall(true);
    else if (moved > PULL) { if (tall) onTall(false); else onClose(); }
    else if (start.grip && Math.abs(moved) < 8) onTall(!tall);
  };
  return (
    <div className="sheet__head" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { from.current = null; }}>
      {/* A tap is told by the head above; a key press clicks the grip itself. */}
      <button type="button" className="sheet__grip" aria-label={tall ? 'Make the sheet smaller' : 'Make the sheet larger'} onClick={(e) => { if (e.detail === 0) onTall(!tall); }} />
      <b>{title}</b>
      <span className="grow" />
      <IconButton icon={tall ? 'shrink' : 'expand'} label={tall ? 'Show the picture' : 'Larger sheet'} size={16} onClick={() => onTall(!tall)} />
      <IconButton icon="x" label="Close" size={16} onClick={onClose} />
    </div>
  );
}

function Tool({ icon, name, open, className = '', onClick }: { icon: string; name: string; open?: boolean; className?: string; onClick(): void }) {
  return (
    <button type="button" className={`mb__tool ${className}`} aria-pressed={open === undefined ? undefined : open} onClick={onClick}>
      <Icon name={icon} size={20} /><span>{name}</span>
    </button>
  );
}

function Clock({ ed }: { ed: Editor }) {
  const time = useTime(ed.engine);
  return <span className="mb__time"><ScrubTime time={time} total={ed.total} onSeek={(s) => ed.engine.seek(s)} onStart={() => ed.engine.pause()}>{tc(time, false)}</ScrubTime> / {tc(ed.total, false)}</span>;
}
