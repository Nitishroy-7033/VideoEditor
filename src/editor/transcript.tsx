// The transcript: every subtitle as a line of text beside its translation, with its times, its speaker and its words.
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as Press } from 'react';
import { Icon } from '../components/Icon';
import { NEW_COLORS } from '../data/catalog';
import { timesOf, wordsOf } from '../model/captions';
import { endOf, lengthOf, removeItem, type Item, type Project } from '../model/project';
import * as S from '../model/subtitles';
import { choose, displayOf, languageName, setDisplay, subtitleChoices, subtitlesNow, trackName, useSubtitleChoices, type Display } from './subtitleTools';
import { Note, Button, ColorField, IconButton, MenuItem, Pop, Search, Select, Switch, TimeField } from './ui';
import { onTime, usePlaying, type Editor } from './useEditor';

const SURE = 0.45; // below this a word is shown as one to check
const unsure = (i: Item) => (i.edited ? [] : (i.sure ?? []).flatMap((v, n) => (v < SURE ? [n] : [])));

/** The subtitle at the playhead. It changes far less often than the time, so the list is drawn only then. */
const useNow = (ed: Editor, items: Item[]) => useSyncExternalStore((fn) => onTime(ed.engine, fn), () => { const t = ed.engine.time; return items.find((i) => i.at <= t + 1e-3 && endOf(i) > t + 1e-3)?.id ?? null; });
/** The number of the word at the playhead, in one subtitle. */
const useWord = (ed: Editor, item: Item) => useSyncExternalStore((fn) => onTime(ed.engine, fn), () => { const into = ed.engine.time - item.at; return into < 0 || into > lengthOf(item) ? -1 : timesOf(item).filter((w) => w <= into + 1e-3).length - 1; });

/** Everything that can be done with the chosen subtitles. */
export function subtitleActions(ed: Editor) {
  const { chosen, main } = subtitlesNow(ed);
  const ids = chosen.map((i) => i.id);
  const all = main ? S.cuesIn(ed.project, chosen[0]?.track ?? main.id) : [];
  const go = (item?: Item) => { if (!item) return; ed.engine.pause(); ed.setSelected(item.id); ed.engine.seek(item.at); };
  const at = () => { const n = all.findIndex((i) => i.id === ids[0]); return n >= 0 ? n : all.findIndex((i) => endOf(i) > ed.engine.time) - 0.5; };
  /** Changes the project and chooses what came out of it. */
  const use = (run: (p: Project) => [Project, string] | null, why: string) => {
    const made = run(ed.project);
    if (!made) return ed.say(why);
    ed.change(() => made[0]);
    ed.setSelected(made[1]);
  };
  return {
    all, chosen,
    before: () => go(all[Math.ceil(at()) - 1]),
    after: () => go(all[Math.floor(at()) + 1]),
    add: () => { if (main) use((p) => S.addSubtitle(p, chosen[0]?.track ?? main.id, ed.engine.time, all[0].text!, all[0].y), 'There is a subtitle here already. Move the playhead to an empty place'); },
    split: () => {
      const item = chosen[0];
      if (!item) return;
      const into = ed.engine.time - item.at;
      const n = into > 0 && into < lengthOf(item) ? timesOf(item).findIndex((w) => w >= into - 0.02) : Math.ceil(wordsOf(item.text!.content).length / 2);
      use((p) => S.splitBefore(p, item.id, n), 'Put the playhead between two words first');
    },
    merge: () => {
      const next = chosen.length === 1 ? all[all.findIndex((i) => i.id === ids[0]) + 1] : null;
      use((p) => S.mergeSubtitles(p, next ? [ids[0], next.id] : ids), 'Choose subtitles that follow each other');
    },
    remove: () => { ed.change((p) => ids.reduce((q, id) => removeItem(q, id), p)); ed.select([]); },
    chooseAll: () => ed.select(all.map((i) => i.id)),
  };
}

/** What "Tidy up" can do, on the chosen subtitles or on all of them. */
export function tidyActions(ed: Editor, items: Item[]): [icon: string, name: string, run: () => void][] {
  const ids = items.map((i) => i.id);
  const { lang } = subtitlesNow(ed);
  const { limits } = subtitleChoices();
  const run = (name: string, fn: (p: Project) => Project) => () => { ed.change(fn); ed.say(name, true); };
  return [
    ['captions', 'Large letters and stops', run('Large letters and stops are set', (p) => S.polish(p, ids, lang))],
    ['scissors', 'Remove filler words', () => { const [next, n] = S.removeFillers(ed.project, ids, lang); if (n) ed.change(() => next); ed.say(n ? `${n} filler word${n === 1 ? '' : 's'} removed` : 'No filler words were found', true); }],
    ['mute', 'No subtitle in silence', run('Subtitles end where nobody speaks', (p) => S.removeSilence(p, ids))],
    ['speed', 'More time to read', run('Every subtitle has time to be read, where there is room', (p) => S.retime(p, ids, limits))],
    ['split', `At most ${limits.lines} line${limits.lines === 1 ? '' : 's'} of ${limits.cpl} letters`, run('Long subtitles are cut', (p) => S.fitLines(p, ids, limits.cpl, limits.lines))],
    ['star', 'Mark the keywords', run('Keywords are marked. Click a word to change it', (p) => S.markKeywords(p, ids))],
  ];
}

const SHOWN: [Display, string][] = [['one', 'Original'], ['two', 'Translated'], ['both', 'Original + translated'], ['none', 'No subtitles']];

export function TranscriptPanel({ ed }: { ed: Editor }) {
  const c = useSubtitleChoices();
  const { main, others, beside, chosen, changed } = subtitlesNow(ed);
  const pairs = useMemo(() => S.pairsOf(ed.project, main?.id, beside?.id), [ed.project, main?.id, beside?.id]);
  const ones = useMemo(() => pairs.flatMap((r) => r.one ?? []), [pairs]);
  const now = useNow(ed, ones);
  const playing = usePlaying(ed.engine);
  const list = useRef<HTMLDivElement>(null);
  const [to, setTo] = useState('');
  const [check, setCheck] = useState(false);
  const found = c.find.trim() ? new Set([...S.findIn(ones, c.find), ...S.findIn(pairs.flatMap((r) => r.two ?? []), c.find)].map((i) => i.id)) : null;
  const wrong = (i?: Item) => !!i && (unsure(i).length > 0 || S.tooMuch(S.measure(i), c.limits).length > 0);
  const shown = pairs.filter((r) => (!found || (r.one && found.has(r.one.id)) || (r.two && found.has(r.two.id))) && (!check || wrong(r.one) || S.isOld(r)));
  const act = subtitleActions(ed);
  const latest = useRef(ed);
  latest.current = ed;

  useEffect(() => {
    // Also when the playhead is dragged, so the subtitle under it is always in sight.
    if (now) list.current?.querySelector(`[data-id="${now}"]`)?.scrollIntoView({ block: 'nearest', behavior: playing ? 'smooth' : 'auto' });
  }, [now, playing]);

  // The rows keep these, so typing in one does not draw all the others.
  const hands = useMemo<Hands>(() => ({
    ed: () => latest.current,
    pick: (item, e) => {
      const { selection, select, setSelected, engine } = latest.current;
      if (e.ctrlKey || e.metaKey) return select(selection.includes(item.id) ? selection.filter((id) => id !== item.id) : [...selection, item.id]);
      if (e.shiftKey && selection.length) {
        const all = S.cuesIn(latest.current.project, item.track);
        const [a, b] = [all.findIndex((i) => i.id === selection[0]), all.findIndex((i) => i.id === item.id)];
        if (a >= 0) return select(all.slice(Math.min(a, b), Math.max(a, b) + 1).map((i) => i.id));
      }
      setSelected(item.id);
      engine.pause();
      engine.seek(item.at);
    },
  }), []);

  if (!main) {
    return (
      <div className="screen">
        <header className="screen__head"><h2>Transcript</h2></header>
        <div className="subs__none">
          <Icon name="captions" size={28} />
          <b>No subtitles yet</b>
          <span>Let the app write what is said, or open a file with subtitles.</span>
          <Button variant="primary" icon="mic" onClick={() => choose({ page: 'listen' })}>Start with the sound</Button>
          <Button icon="openFile" onClick={() => choose({ page: 'files' })}>Open a file</Button>
        </div>
      </div>
    );
  }

  const speakers = S.speakersIn(ed.project);
  const many = chosen.length > 1;
  const toFix = pairs.filter((r) => wrong(r.one) || S.isOld(r)).length;
  return (
    <div className="screen subs">
      <header className="screen__head">
        <h2>Transcript</h2>
        <div className="subs__shown"><Select label="Shown in the video" value={displayOf(ed)} options={displayOf(ed) === 'more' ? [...SHOWN, ['more', 'Several languages']] : beside ? SHOWN : SHOWN.filter(([id]) => id === 'one' || id === 'none')} onChange={(v) => setDisplay(ed, v as Display)} /></div>
      </header>
      <div className="subs__bar">
        <Search label="Find in the subtitles" value={c.find} onChange={(find) => choose({ find })} />
        {toFix > 0 && <button type="button" className={`chip ${check ? 'is-active' : ''}`} aria-pressed={check} title="Only those that are hard to read, not sure, or changed after they were translated" onClick={() => setCheck(!check)}>{toFix} to check</button>}
        <Pop label="Tidy up" button={<><Icon name="wand" size={14} /> Tidy up</>}>
          <span className="pop__title">{many ? `${chosen.length} chosen` : 'All subtitles'}</span>
          {tidyActions(ed, many ? chosen : ones).map(([icon, name, run]) => <MenuItem key={name} icon={icon} onClick={run}>{name}</MenuItem>)}
        </Pop>
      </div>
      {found && (
        <form className="subs__bar" onSubmit={(e) => { e.preventDefault(); }}>
          <input className="textline" aria-label="Replace with" placeholder="Replace with" value={to} onChange={(e) => setTo(e.target.value)} />
          <Button disabled={!found.size} onClick={() => { const [next, n] = S.replaceIn(ed.project, [...found], c.find, to); ed.change(() => next); ed.say(`${n} replaced`, true); }}>Replace all</Button>
        </form>
      )}
      {changed && <Note className="subs__note">The sound was changed after the subtitles were made. <button type="button" className="link" onClick={() => choose({ page: 'listen', part: 'all' })}>Listen again</button></Note>}
      <div className="subs__langs">
        <b>{trackName(main)}</b>
        {others.length > 0 ? <Select label="Language beside it" value={beside?.id ?? ''} options={[['', 'No translation'], ...others.map((t) => [t.id, trackName(t)] as const)]} onChange={(second) => choose({ second })} /> : <button type="button" className="link" onClick={() => choose({ page: 'translate' })}>Add a language</button>}
      </div>
      <div className="subs__list" ref={list} role="list" aria-label="Subtitles">
        {shown.map((r) => (
          <Row key={r.id} n={r.one ? ones.indexOf(r.one) + 1 : 0} one={r.one} two={r.two} beside={!!beside} lang={main.lang} other={beside?.lang} old={S.isOld(r)} speakers={speakers.join('\n')} limits={c.limits}
            now={!!r.one && r.one.id === now} active={!!(r.one && ed.selection.includes(r.one.id)) || !!(r.two && ed.selection.includes(r.two.id))} alone={ed.selection.length === 1 ? ed.selection[0] : ''} hands={hands} />
        ))}
        {!shown.length && <p className="hint subs__empty">{found ? 'Nothing found' : 'Nothing to check'}</p>}
      </div>
      <div className="subs__tools" role="toolbar" aria-label="Subtitle tools">
        <IconButton icon="skipBack" label="Subtitle before" variant="soft" size={13} onClick={act.before} />
        <IconButton icon="skipFwd" label="Subtitle after" variant="soft" size={13} onClick={act.after} />
        <IconButton icon="plus" label="Add a subtitle at the playhead" variant="soft" size={15} onClick={act.add} />
        <IconButton icon="split" label="Split at the playhead" variant="soft" size={15} disabled={chosen.length !== 1} onClick={act.split} />
        <IconButton icon="merge" label={many ? 'Join the chosen ones' : 'Join with the next one'} variant="soft" size={15} disabled={!chosen.length} onClick={act.merge} />
        <IconButton icon="trash" label="Delete the chosen subtitles" variant="soft" size={15} disabled={!chosen.length} onClick={act.remove} />
        <span className="grow" />
        <span className="hint">{many ? `${chosen.length} chosen` : `${ones.length} subtitle${ones.length === 1 ? '' : 's'}`}</span>
        <Button onClick={many ? () => ed.select([]) : act.chooseAll}>{many ? 'Choose none' : 'Choose all'}</Button>
      </div>
    </div>
  );
}

interface Hands { ed(): Editor; pick(item: Item, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): void }
interface RowProps { n: number; one?: Item; two?: Item; beside: boolean; lang?: string; other?: string; old: boolean; speakers: string; limits: S.Limits; now: boolean; active: boolean; alone: string; hands: Hands }

const Row = memo(function Row({ n, one, two, beside, lang, other, old, speakers, limits, now, active, alone, hands }: RowProps) {
  const item = one ?? two!;
  const m = S.measure(item);
  const bad = S.tooMuch(m, limits);
  const check = one ? unsure(one) : [];
  const change = (run: (p: Project) => Project, group: string) => hands.ed().change(run, `${item.id}:${group}`);
  // The words show for the chosen subtitle, and for the one under the playhead, where the spoken word is lit.
  const open = one && alone === one.id ? one : two && alone === two.id ? two : now && one?.text ? one : null;
  return (
    <div className={`subrow ${active ? 'is-active' : ''} ${now ? 'is-now' : ''}`} role="listitem" data-id={item.id}>
      <div className="subrow__side">
        <button type="button" className="subrow__n" aria-label={`Subtitle ${n || 'without an original'}`} title="Go to it. Ctrl or Shift: choose several" onClick={(e) => hands.pick(item, e)}>{n || '+'}</button>
        <TimeField label="Start" value={item.at} onChange={(v) => change((p) => S.setSpan(p, item.id, Math.min(v, endOf(item) - 0.1), endOf(item)), 'start')} />
        <TimeField label="End" value={endOf(item)} onChange={(v) => change((p) => S.setSpan(p, item.id, item.at, v), 'end')} />
      </div>
      <div className="subrow__main">
        <div className="subrow__head">
          <Pop label={`Speaker${item.speaker ? `: ${item.speaker}` : ''}`} className="subrow__who" button={<><Icon name="person" size={12} /> {item.speaker ?? 'Speaker'}</>} arrow={false}>
            {speakers.split('\n').filter(Boolean).map((name) => <MenuItem key={name} active={name === item.speaker} onClick={() => setSpeaker(hands.ed(), item, name)}>{name}</MenuItem>)}
            <MenuItem icon="plus" onClick={() => setSpeaker(hands.ed(), item, `Speaker ${speakers.split('\n').filter(Boolean).length + 1}`)}>New speaker</MenuItem>
            {item.speaker && <MenuItem icon="x" onClick={() => setSpeaker(hands.ed(), item)}>No speaker</MenuItem>}
          </Pop>
          {check.length > 0 && <span className="subrow__flag" title={`Not sure: ${check.map((i) => wordsOf(item.text!.content)[i]).join(', ')}`}>{check.length} word{check.length === 1 ? '' : 's'} to check</span>}
          {bad.map((b) => <span key={b} className="subrow__flag">{b}</span>)}
          {old && <span className="subrow__flag">The original has changed</span>}
          {item.edited && <span className="subrow__edited" title="Changed by hand. Listening again leaves it alone"><Icon name="pencil" size={11} /></span>}
        </div>
        <div className={`subrow__texts ${beside ? 'is-two' : ''}`}>
          {one ? <Text item={one} lang={lang} hands={hands} name="Text" /> : <span className="hint">No original here</span>}
          {beside && (two ? <Text item={two} lang={other} hands={hands} name={languageName(other) || 'Translation'} /> : <span className="hint">Not translated yet</span>)}
        </div>
        {open && <Words ed={hands.ed()} item={open} m={S.measure(open)} />}
      </div>
    </div>
  );
});

function setSpeaker(ed: Editor, item: Item, name?: string) {
  const ids = new Set(ed.selection.length > 1 && ed.selection.includes(item.id) ? ed.selection : [item.id]);
  ed.change((p) => ({ ...p, items: p.items.map((i) => (i.caption && (ids.has(i.id) || (i.twin && ids.has(i.twin))) ? { ...i, speaker: name } : i)) }));
}

function Text({ item, lang, hands, name }: { item: Item; lang?: string; hands: Hands; name: string }) {
  /** The word the cursor is in. */
  const wordOf = (el: HTMLTextAreaElement) => wordsOf(el.value.slice(0, el.selectionStart + 1)).length - 1;
  return (
    <textarea
      rows={1} aria-label={`${name}: ${item.text!.content}`} lang={lang} spellCheck value={item.text!.content}
      onClick={(e) => { // a click on a word goes to the moment it is said
        const n = Math.max(0, wordOf(e.currentTarget));
        const ed = hands.ed();
        if (e.ctrlKey || e.metaKey || e.shiftKey) return hands.pick(item, e);
        if (e.currentTarget.selectionStart !== e.currentTarget.selectionEnd) return;
        ed.setSelected(item.id);
        ed.engine.pause();
        ed.engine.seek(item.at + (timesOf(item)[n] ?? 0) + 0.001);
      }}
      onFocus={() => { const ed = hands.ed(); if (!ed.selection.includes(item.id)) ed.setSelected(item.id); }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        const ed = hands.ed();
        const made = S.splitBefore(ed.project, item.id, wordsOf(e.currentTarget.value.slice(0, e.currentTarget.selectionStart)).length);
        if (made) { ed.change(() => made[0]); ed.setSelected(made[1]); }
      }}
      onChange={(e) => { const { value } = e.target; hands.ed().change((p) => S.setText(p, item.id, value), `${item.id}:content`); }}
    />
  );
}

/** The words of one subtitle over its time. A word can be dragged to the moment it is said. */
function Words({ ed, item, m }: { ed: Editor; item: Item; m: S.Measured }) {
  const now = useWord(ed, item);
  const [chosen, setChosen] = useState<number | null>(null);
  const lane = useRef<HTMLDivElement>(null);
  const words = wordsOf(item.text!.content);
  const times = timesOf(item);
  const long = lengthOf(item);
  const n = chosen !== null && chosen < words.length ? chosen : null;
  const at = (s: number) => `${(s / long) * 100}%`;
  const grab = (e: Press<HTMLButtonElement>, i: number) => {
    const { width } = lane.current!.getBoundingClientRect();
    const from = e.clientX;
    const el = e.currentTarget;
    let moved = false;
    setChosen(i);
    ed.engine.pause();
    ed.engine.seek(item.at + times[i] + 0.001);
    el.setPointerCapture(e.pointerId);
    const move = (u: PointerEvent) => {
      if (!moved && Math.abs(u.clientX - from) < 3) return;
      moved = true;
      ed.change((p) => S.setWordTime(p, item.id, i, times[i] + ((u.clientX - from) / width) * long), `${item.id}:word${i}`);
    };
    const end = () => { el.removeEventListener('pointermove', move); if (moved) ed.settle(); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end, { once: true });
    el.addEventListener('pointercancel', end, { once: true });
  };
  const mark = n === null ? undefined : item.strong?.[n];
  return (
    <div className="words">
      <div className="words__lane" ref={lane} role="group" aria-label="Words">
        {words.map((w, i) => (
          <button key={i} type="button" className={`words__word ${i === now ? 'is-now' : ''} ${i === n ? 'is-active' : ''} ${item.strong && i in item.strong ? 'is-strong' : ''} ${(item.sure?.[i] ?? 1) < SURE && !item.edited ? 'is-unsure' : ''}`}
            style={{ left: at(times[i]), width: at((times[i + 1] ?? long) - times[i]) }} title={`${w}: drag to the moment it is said`} aria-label={`Word ${i + 1}: ${w}`} onPointerDown={(e) => grab(e, i)} onClick={(e) => { if (e.detail === 0) { setChosen(i); ed.engine.seek(item.at + times[i] + 0.001); } }}>{w}</button>
        ))}
      </div>
      {n !== null && (
        <div className="words__one">
          <input key={`${n}:${words[n]}`} className="textline" aria-label="Word" defaultValue={words[n]} onBlur={(e) => { const { value } = e.target; if (value.trim() && value !== words[n]) ed.change((p) => S.setWord(p, item.id, n, value)); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <TimeField label="Said at" value={item.at + times[n]} onChange={(v) => ed.change((p) => S.setWordTime(p, item.id, n, v - item.at), `${item.id}:word${n}`)} />
          <label className="words__mark"><span>Keyword</span><Switch label="Keyword" on={mark !== undefined} onChange={(on) => ed.change((p) => S.markWord(p, item.id, n, !on ? null : item.text!.spoken ? '' : NEW_COLORS.shape))} /></label>
          {mark !== undefined && <ColorField label="Color of this word" value={mark || item.text!.spoken?.color || NEW_COLORS.shape} onChange={(color) => ed.change((p) => S.markWord(p, item.id, n, color), `${item.id}:mark${n}`)} />}
          <IconButton icon="split" label="Split before this word" size={14} disabled={!n} onClick={() => { const made = S.splitBefore(ed.project, item.id, n); if (made) { ed.change(() => made[0]); ed.setSelected(made[1]); } }} />
          <IconButton icon="trash" label="Delete this word" size={14} onClick={() => { ed.change((p) => S.removeWords(p, item.id, [n])); setChosen(null); }} />
        </div>
      )}
      <p className="hint">{long.toFixed(2)} s, {m.cps.toFixed(1)} letters a second, {m.cpl} in a line, {m.lines} line{m.lines === 1 ? '' : 's'}, {m.all} in all</p>
    </div>
  );
}
