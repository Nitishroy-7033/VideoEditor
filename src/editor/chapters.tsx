// Chapters for YouTube: named parts of the video. They are kept in the project and never drawn in the video.
import { addChapter, chapterTime, chaptersText, removeChapter, updateChapter } from '../model/project';
import { rangeOf } from '../model/output';
import type { Editor } from './useEditor';
import { Button, IconButton, SwitchRow } from './ui';

/** The part that is exported, so the times in the text fit the exported video. */
function exported(ed: Editor): [number, number] {
  const range = ed.exportWhat === 'range' ? rangeOf(ed.project) : null;
  return range ? [range.from, range.to] : [0, Infinity];
}

/** Puts the chapters on the clipboard, ready to paste under a YouTube video. */
export async function copyChapters(ed: Editor) {
  const text = chaptersText(ed.project, ...exported(ed));
  if (!text) return ed.say('Add a chapter first');
  try {
    await navigator.clipboard.writeText(text);
    ed.say('Chapters copied. Paste them in the description on YouTube', true);
  } catch {
    ed.say('The clipboard cannot be used here');
  }
}

/** Reads 5:39, 05:39 or 1:05:39. Null when it is not a time. */
export function readTime(text: string): number | null {
  const parts = text.trim().split(':');
  if (parts.length > 3 || parts.some((x) => !/^\d+$/.test(x))) return null;
  return parts.reduce((s, x) => s * 60 + Number(x), 0);
}

export function ChaptersPanel({ ed }: { ed: Editor }) {
  const { project, engine } = ed;
  const list = project.chapters ?? [];
  const text = chaptersText(project, ...exported(ed));
  const short = list.some((c, i) => (list[i + 1]?.at ?? Math.max(ed.total, c.at + 10)) - c.at < 10);
  const add = () => {
    if (list.some((c) => Math.round(c.at) === Math.round(engine.time))) return ed.say('There is a chapter at this second already');
    ed.change((p) => addChapter(p, engine.time));
  };
  return (
    <div className="inspector">
      <div className="inspector__scroll">
        <header className="panel-head"><h2>Chapters</h2></header>
        <div className="stack">
          <p className="hint">Mark where each part of the video starts. Chapters are not shown in the video.</p>
          <Button icon="plus" onClick={add}>Add at the playhead</Button>
          {list.map((c) => (
            <div key={c.id} className="chapters__row">
              <input className="chapters__time" aria-label={`Start of ${c.title || 'the chapter'}`} defaultValue={chapterTime(c.at)} key={c.at}
                onFocus={() => engine.seek(c.at)}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
                onBlur={(e) => {
                  const at = readTime(e.target.value);
                  if (at === null) { e.target.value = chapterTime(c.at); return ed.say('Write the time like 05:39 or 01:05:39'); }
                  if (at !== c.at) ed.change((p) => updateChapter(p, c.id, { at }));
                }} />
              <input className="chapters__name" aria-label="Name of the chapter" defaultValue={c.title} maxLength={100} placeholder="Name of the chapter"
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
                onBlur={(e) => { const title = e.target.value.trim(); if (title !== c.title) ed.change((p) => updateChapter(p, c.id, { title })); }} />
              <IconButton icon="target" label="Start at the playhead" size={14} onClick={() => ed.change((p) => updateChapter(p, c.id, { at: engine.time }))} />
              <IconButton icon="trash" label="Delete chapter" size={14} onClick={() => ed.change((p) => removeChapter(p, c.id))} />
            </div>
          ))}
          {!!list.length && list[0].at > 0 && <p className="note">YouTube needs a chapter at 00:00:00, so "Intro" is added when you copy.</p>}
          {!!list.length && (list.length + (list[0].at > 0 ? 1 : 0) < 3 || short) && <p className="note">YouTube shows chapters only with 3 or more, each at least 10 seconds long.</p>}
          {text && <pre className="chapters__text">{text}</pre>}
          <Button variant="primary" icon="copy" disabled={!text} onClick={() => void copyChapters(ed)}>Copy for YouTube</Button>
          <SwitchRow label="Chapter lane in the timeline" on={ed.settings.chapterLane} onChange={(chapterLane) => ed.setSettings({ chapterLane })} />
          {window.desktop && <SwitchRow label="Save a text file with the video" on={ed.settings.chapterFile} onChange={(chapterFile) => ed.setSettings({ chapterFile })} />}
        </div>
      </div>
    </div>
  );
}
