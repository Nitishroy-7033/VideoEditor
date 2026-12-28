// Chapters for YouTube: named parts of the video. They are kept in the project and never drawn in the video.
import { useEffect, useRef } from 'react';
import { chapterTime, chaptersText, removeChapter, updateChapter } from '../model/project';
import { rangeOf } from '../model/output';
import type { Editor } from './useEditor';
import { Button, IconButton, Section, SwitchRow } from './ui';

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

/** Seconds as 12 s or 3 min 05 s. */
const span = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`);

export function ChaptersPanel({ ed }: { ed: Editor }) {
  const { project, engine } = ed;
  const list = project.chapters ?? [];
  const text = chaptersText(project, ...exported(ed));
  const ends = list.map((c, i) => list[i + 1]?.at ?? Math.max(ed.total, c.at));
  const now = engine.time;
  const current = list.reduce<string | null>((id, c) => (c.at <= now + 0.05 ? c.id : id), null);
  const names = useRef<Record<string, HTMLInputElement | null>>({});
  const fresh = ed.chapterNew;
  // A new chapter, or one picked in the timeline: put the cursor in its name.
  useEffect(() => {
    if (!fresh) return;
    const field = names.current[fresh];
    if (!field) return;
    field.scrollIntoView({ block: 'nearest' });
    field.focus(); field.select();
    ed.setChapterNew(null);
  }, [fresh, list.length, ed]);
  const needsStart = !!list.length && list[0].at > 0;
  const tooFew = !!list.length && list.length + (needsStart ? 1 : 0) < 3;
  return (
    <div className="inspector">
      <div className="inspector__scroll">
        <header className="panel-head"><h2>Chapters</h2>{!!list.length && <span className="caption">{list.length}</span>}</header>
        <div className="stack">
          <Button variant="primary" icon="chapter" onClick={ed.chapter}>Mark chapter at {chapterTime(now)}</Button>
          <p className="hint">Move the playhead to where a part starts, then mark it, or press Shift + M. Chapters are not shown in the video.</p>
          {!list.length && <p className="note">No chapters yet. Your first one appears here.</p>}
          <ol className="chapters">
            {list.map((c, i) => {
              const length = ends[i] - c.at;
              const short = i < list.length - 1 && length < 10;
              return (
                <li key={c.id} className={`chapters__row ${current === c.id ? 'is-active' : ''}`}>
                  <button type="button" className="chapters__num" title="Go to this chapter" aria-label={`Go to chapter ${i + 1}`} onClick={() => engine.seek(c.at)}>{i + 1}</button>
                  <div className="chapters__body">
                    <input className="chapters__name" aria-label="Name of the chapter" defaultValue={c.title} key={`${c.id}:${c.title}`} maxLength={100} placeholder="Name of the chapter"
                      ref={(el) => { names.current[c.id] = el; }}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
                      onBlur={(e) => { const title = e.target.value.trim(); if (title !== c.title) ed.change((p) => updateChapter(p, c.id, { title })); }} />
                    <div className="chapters__meta">
                      <input className="chapters__time" aria-label={`Start of ${c.title || 'the chapter'}`} title="Start. Type a time like 05:39" defaultValue={chapterTime(c.at)} key={c.at}
                        onFocus={() => engine.seek(c.at)}
                        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
                        onBlur={(e) => {
                          const at = readTime(e.target.value);
                          if (at === null) { e.target.value = chapterTime(c.at); return ed.say('Write the time like 05:39 or 01:05:39'); }
                          if (at !== c.at) ed.change((p) => updateChapter(p, c.id, { at }));
                        }} />
                      <span className={short ? 'chapters__len is-bad' : 'chapters__len'} title={short ? 'YouTube needs at least 10 seconds for each chapter' : 'Length'}>{span(length)}</span>
                      <span className="chapters__tools">
                        <IconButton icon="target" label="Start at the playhead" size={14} onClick={() => ed.change((p) => updateChapter(p, c.id, { at: engine.time }))} />
                        <IconButton icon="trash" label="Delete chapter" size={14} onClick={() => ed.change((p) => removeChapter(p, c.id))} />
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {needsStart && <p className="note">YouTube needs a chapter at 00:00:00, so "Intro" is added when you copy.</p>}
          {tooFew && <p className="note">YouTube shows chapters only with 3 or more.</p>}
          {text && (
            <Section title="For YouTube" closed>
              <pre className="chapters__text">{text}</pre>
            </Section>
          )}
          <Button icon="copy" disabled={!text} onClick={() => void copyChapters(ed)}>Copy for YouTube</Button>
          <SwitchRow label="Chapter lane in the timeline" on={ed.settings.chapterLane} onChange={(chapterLane) => ed.setSettings({ chapterLane })} />
          {window.desktop && <SwitchRow label="Save a text file with the video" on={ed.settings.chapterFile} onChange={(chapterFile) => ed.setSettings({ chapterFile })} />}
        </div>
      </div>
    </div>
  );
}
