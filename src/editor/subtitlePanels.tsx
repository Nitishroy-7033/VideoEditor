// The right side of the Subtitles screen: listen, style, movement, languages and files. The transcript is in transcript.tsx.
import { DubVoice } from '../features/aimodels';
import { useRef, useState } from 'react';
import { FONTS, LANGUAGES, LOOPS, NEW_COLORS, SAFE_AREAS, SUBTITLE_LOOKS, SUBTITLE_MOVES, TEXT, type SubtitleLook } from '../data/catalog';
import { boxOf } from '../engine/draw';
import { canTranslate, modelFor } from '../engine/translate';
import { TINY_LANGUAGES, tinyLanguage } from '../features/tinyasr';
import { captionsOf } from '../model/captions';
import { allMoves } from '../model/effects';
import { endOf, itemById, ratioValue, removeTrack, updateTrack, type Item, type Spoken, type TextStyle, type Transition } from '../model/project';
import { cuesIn, followTimes, heardBefore, isOld, keywordsIn, LIMITS, markKeywords, pairsOf, renameSpeaker, speakersIn, styleMany } from '../model/subtitles';
import * as T from './subtitleTools';
import { Sample } from './library';
import { Note, Button, ColorField, IconButton, NumField, PairRow, PickRow, Row, Section, Segmented, Select, SliderRow, SwitchRow, Tabs } from './ui';
import type { Editor } from './useEditor';

export const PAGES = [['mic', 'listen', 'Write'], ['text', 'style', 'Style'], ['sparkles', 'move', 'Animate'], ['language', 'translate', 'Translate'], ['folder', 'files', 'Files']] as const;

export function SubtitlesPanel({ ed }: { ed: Editor }) {
  const { page, failed } = T.useSubtitleChoices();
  T.keepCurrent(ed);
  return (
    <div className="inspector subtools">
      <Tabs tabs={PAGES} value={page} onChange={(p) => T.choose({ page: p as T.Page })} />
      <div className="inspector__scroll">
        {failed && (
          <Note bad role="alert">{failed.text}. <button type="button" className="link" onClick={failed.again}>Try again</button> <button type="button" className="link" onClick={() => T.choose({ failed: null })}>Close</button></Note>
        )}
        <SubtitlePage ed={ed} page={page} />
      </div>
    </div>
  );
}
export function SubtitlePage({ ed, page }: { ed: Editor; page: T.Page }) {
  T.keepCurrent(ed);
  switch (page) {
    case 'listen': return <ListenPage ed={ed} />;
    case 'style': return <StylePage ed={ed} />;
    case 'move': return <MovePage ed={ed} />;
    case 'translate': return <TranslatePage ed={ed} />;
    case 'files': return <FilesPage ed={ed} />;
  }
}

/* ---------- Write ---------- */

const PARTS: Record<'all' | 'clip' | 'range' | 'chosen', string> = { all: 'Everything', clip: 'Selected clip', range: 'In to out', chosen: 'Chosen' };
const MODEL_NAMES = { good: 'Careful', fast: 'Fast', tiny: 'Tiny' } as const;
function ListenPage({ ed }: { ed: Editor }) {
  const c = T.useSubtitleChoices();
  const { main } = T.subtitlesNow(ed);
  const span = T.spanFor(ed);
  const before = span && heardBefore(ed.project, ...span);
  const [all, edited] = [before?.all.length ?? 0, before?.edited.length ?? 0];
  const speakers = speakersIn(ed.project);
  const { limits } = c;
  return (
    <div className="panel-body">
      <Section title="Make captions with AI">
        <p className="hint">AI listens to the sound and writes the captions. It runs on this device.</p>
        <p className="caption">1. Choose the model</p>
        <Segmented label="Model" options={['good', 'fast', 'tiny'] as const} value={c.model} onChange={(model) => T.choose({ model })} render={(v) => MODEL_NAMES[v]} />
        <p className="hint">{c.model === 'tiny' ? `The first time it downloads about ${Math.round(tinyLanguage(c.language).pack.mb)} MB for ${tinyLanguage(c.language).name} and keeps it.` : 'The first time it loads the model.'}</p>
        <p className="caption">2. Choose the language</p>
        {c.model === 'tiny'
          ? <Select label="Language" value={tinyLanguage(c.language).code} options={TINY_LANGUAGES.map((l) => [l.code, l.name] as const)} onChange={(language) => T.choose({ language })} />
          : <Select label="Language" value={c.language} options={LANGUAGES} onChange={(language) => T.choose({ language })} />}
        <p className="caption">3. Make the captions</p>
        {c.part === 'range' && !span && <p className="hint">Set an in and an out point with I and O.</p>}
        {c.part === 'clip' && !span && <p className="hint">Select a video or sound clip on the timeline.</p>}
        {all > 0 && <p className="hint">{all} subtitle{all === 1 ? ' is' : 's are'} written again{edited ? `. You corrected ${edited} of them` : ''}.</p>}
        {edited > 0 && <Segmented label="Corrected ones" options={['keep', 'aside'] as const} value={c.corrected} onChange={(corrected) => T.choose({ corrected })} render={(v) => (v === 'keep' ? 'Keep them' : 'Put on a hidden layer')} />}
        <Button variant="primary" icon="sparkles" disabled={!span || !!ed.working} onClick={() => T.listenNow(ed)}>{all ? 'Make them again' : 'Make captions'}</Button>
      </Section>
      <Section title="Options" closed>
        <Segmented label="Time of" options={['words', 'sentences'] as const} value={c.level} onChange={(level) => T.choose({ level })} render={(v) => (v === 'words' ? 'Every word' : 'Sentences')} />
        <Segmented label="Part" options={['all', 'clip', 'range', 'chosen'] as const} value={c.part} onChange={(part) => T.choose({ part })} render={(v) => PARTS[v]} />
        <SwitchRow label="Large letters and stops" on={c.tidy} onChange={(tidy) => T.choose({ tidy })} />
      </Section>
      {main && (
        <Section title="Speakers">
          <PickRow label="How many"><NumField label="Number of speakers" value={c.people} min={1} max={8} onChange={(people) => T.choose({ people: Math.round(people) })} /><Button disabled={!!ed.working} onClick={() => T.findSpeakers(ed)}>Find them</Button></PickRow>
          {speakers.map((name) => <input key={name} className="textline" aria-label={`Name of ${name}`} defaultValue={name} onBlur={(e) => { const { value } = e.target; if (value.trim() && value !== name) ed.change((p) => renameSpeaker(p, name, value)); else e.target.value = name; }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />)}
          <p className="hint">With a microphone layer for each person, the loudest one counts. Else the voices are compared, which is a guess.</p>
        </Section>
      )}
      <Section title="Easy to read" closed onReset={() => T.choose({ limits: LIMITS })}>
        <SliderRow label="Letters a second" min={8} max={35} value={limits.cps} normal={LIMITS.cps} onChange={(cps) => T.choose({ limits: { ...limits, cps } })} />
        <SliderRow label="Letters in a line" min={10} max={60} value={limits.cpl} normal={LIMITS.cpl} onChange={(cpl) => T.choose({ limits: { ...limits, cpl } })} />
        <SliderRow label="Lines" min={1} max={4} value={limits.lines} normal={LIMITS.lines} onChange={(lines) => T.choose({ limits: { ...limits, lines } })} />
        <SliderRow label="Shortest, seconds" min={0.3} max={3} step={0.1} value={limits.least} normal={LIMITS.least} onChange={(least) => T.choose({ limits: { ...limits, least } })} />
        <p className="hint">The transcript marks what is over these.</p>
      </Section>
    </div>
  );
}

/* ---------- What the style and the movement change ---------- */

function useScope(ed: Editor) {
  const [only, setOnly] = useState(false);
  const { main, chosen } = T.subtitlesNow(ed);
  const mine = only && chosen.length > 0;
  const items = mine ? chosen : main ? cuesIn(ed.project, main.id) : [];
  const ids = mine ? items.map((i) => i.id) : [...items.map((i) => i.id), ...T.translationsOf(ed.project, items.map((i) => i.id))];
  // What the controls show: the chosen one, also while all of them change.
  const first = chosen[0] ?? items[0];
  const edit = (text: Partial<TextStyle>, group: string, rest: Partial<Item> = {}) => ed.change((p) => styleMany(p, ids, text, rest), `subs:${mine ? ids.join() : 'all'}:${group}`);
  const choice = main && <Segmented label="Change" options={['all', 'chosen'] as const} value={mine ? 'chosen' : 'all'} onChange={(v) => { if (v === 'chosen' && !chosen.length) ed.say('Choose subtitles in the transcript first'); setOnly(v === 'chosen'); }} render={(v) => (v === 'all' ? 'All subtitles' : `Chosen${chosen.length ? ` (${chosen.length})` : ''}`)} />;
  return { ids, items, first, edit, choice };
}
function Level() {
  const { advanced } = T.useSubtitleChoices();
  return <Segmented label="Controls" options={['basic', 'advanced'] as const} value={advanced ? 'advanced' : 'basic'} onChange={(v) => T.choose({ advanced: v === 'advanced' })} render={(v) => (v === 'basic' ? 'Basic' : 'Advanced')} />;
}

/* ---------- Style ---------- */

function StylePage({ ed }: { ed: Editor }) {
  const c = T.useSubtitleChoices();
  const { ids, items, first, edit, choice } = useScope(ed);
  const [name, setName] = useState('');
  const t: TextStyle = first?.text ?? { ...TEXT, ...SUBTITLE_LOOKS[0].style };
  const has = !!first;
  const { guides } = ed.settings;
  const save = () => {
    if (!first || !name.trim()) return;
    const { content: _, ...style } = t;
    T.choose({ own: [...c.own.filter((l) => l.name !== name.trim()), { name: name.trim(), x: first.x, y: first.y, style, tIn: first.tIn ?? undefined, tOut: first.tOut ?? undefined }] });
    setName('');
    ed.say('Style saved for every project', true);
  };
  /** Moves those that the buttons of the app would cover. */
  const intoArea = () => {
    if (!T.isArea(guides)) return;
    const [W, H] = [1080 * ratioValue(ed.project.ratio), 1080];
    const moves = new Map(ids.flatMap((id) => {
      const item = itemById(ed.project, id);
      const b = item && boxOf(item, undefined, W, H);
      const to = b && T.intoArea(guides, { x: item.x, y: item.y, w: b.w / W, h: b.h / H });
      return to ? [[id, to] as const] : [];
    }));
    ed.change((p) => ({ ...p, items: p.items.map((i) => (moves.has(i.id) ? { ...i, ...moves.get(i.id)! } : i)) }));
    ed.say(moves.size ? `${moves.size} moved into the free area` : 'All of them are in the free area already', true);
  };
  const card = (look: SubtitleLook) => <button key={look.name} type="button" aria-pressed={c.look === look.name} className={`card-btn textcard ${c.look === look.name ? 'is-active' : ''}`} onClick={() => T.applyLook(ed, look, ids)}><Sample name={look.name} style={{ ...look.style, back: look.style.back }} /></button>;
  return (
    <div className="panel-body">
      {choice}
      <Section title="Templates"><div className="looks">{SUBTITLE_LOOKS.map(card)}</div></Section>
      <Section title="My styles" closed={!c.own.length}>
        {c.own.length > 0 && <div className="looks">{c.own.map(card)}</div>}
        {c.own.some((l) => l.name === c.look) && <Button icon="trash" onClick={() => T.choose({ own: c.own.filter((l) => l.name !== c.look) })}>Delete “{c.look}”</Button>}
        <div className="subs__save"><input className="textline" aria-label="Name of the style" placeholder="Name of the style" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} /><Button disabled={!has || !name.trim()} onClick={save}>Save</Button></div>
      </Section>
      {!has ? <p className="hint">The style is used for the next subtitles.</p> : (
        <>
          <Level />
          <Section title="Letters">
            <Select label="Font" fonts value={t.font} options={FONTS.map((f) => [f, f] as const)} onChange={(font) => edit({ font }, 'font')} />
            <SliderRow label="Size" min={20} max={200} value={t.size} onChange={(size) => edit({ size }, 'size')} />
            <Row label="Color"><ColorField label="Color" value={t.color} onChange={(color) => edit({ color, gradient: undefined }, 'color')} /></Row>
            <Segmented label="Align" options={['left', 'center', 'right'] as const} value={t.align} onChange={(align) => edit({ align }, 'align')} render={(v) => (v === 'left' ? 'Left' : v === 'center' ? 'Middle' : 'Right')} />
            {c.advanced && (
              <>
                <SliderRow label="Weight" min={100} max={900} step={100} value={t.weight} normal={600} onChange={(weight) => edit({ weight }, 'weight')} />
                <SliderRow label="Letter space" min={-5} max={30} value={t.spacing} normal={0} onChange={(spacing) => edit({ spacing }, 'spacing')} />
                <SliderRow label="Line height" min={0.8} max={2} step={0.05} value={t.height} normal={TEXT.height} onChange={(height) => edit({ height }, 'height')} />
                <SliderRow label="See-through" min={0} max={100} value={100 - t.colorAlpha} normal={0} onChange={(v) => edit({ colorAlpha: 100 - v }, 'alpha')} />
                <Select label="Letters" value={t.textCase} options={[['none', 'As written'], ['uppercase', 'All large'], ['lowercase', 'All small'], ['capitalize', 'Large first letters']]} onChange={(v) => edit({ textCase: v as TextStyle['textCase'] }, 'case')} />
              </>
            )}
          </Section>
          <Section title="Box" on={!!t.back} onToggle={(on) => edit({ back: on ? NEW_COLORS.edge : null }, 'back')}>
            <Row label="Color"><ColorField label="Color of the box" value={t.back ?? NEW_COLORS.edge} onChange={(back) => edit({ back }, 'back')} /></Row>
            <SliderRow label="Strength" min={0} max={100} value={t.backAlpha ?? 100} normal={100} onChange={(backAlpha) => edit({ backAlpha }, 'backAlpha')} />
            {c.advanced && <><SliderRow label="Room" min={0} max={120} value={t.pad ?? 30} normal={30} onChange={(pad) => edit({ pad }, 'pad')} /><SliderRow label="Round corners" min={0} max={100} value={t.round ?? 18} normal={18} onChange={(round) => edit({ round }, 'round')} /></>}
          </Section>
          <Section title="Outline" on={!!t.border} onToggle={(on) => edit({ border: on ? NEW_COLORS.edge : null }, 'border')}>
            <Row label="Color"><ColorField label="Color of the outline" value={t.border ?? NEW_COLORS.edge} onChange={(border) => edit({ border }, 'border')} /></Row>
            <SliderRow label="Width" min={1} max={30} value={t.borderWidth} onChange={(borderWidth) => edit({ borderWidth }, 'borderWidth')} />
          </Section>
          {c.advanced && (
            <Section title="Shadow">
              <Row label="Color"><ColorField label="Color of the shadow" value={t.shadow} onChange={(shadow) => edit({ shadow }, 'shadow')} /></Row>
              <SliderRow label="Strength" min={0} max={100} value={t.shadowAlpha} normal={TEXT.shadowAlpha} onChange={(shadowAlpha) => edit({ shadowAlpha }, 'shadowAlpha')} />
            </Section>
          )}
          <Section title="Lines">
            <SliderRow label="Letters in a line" min={8} max={60} value={t.wrap ?? c.limits.cpl} normal={42} onChange={(wrap) => edit({ wrap }, 'wrap')} />
          </Section>
          <Section title="Place">
            <Segmented label="Height" options={['top', 'middle', 'bottom'] as const} value={first.y < 0.34 ? 'top' : first.y < 0.67 ? 'middle' : 'bottom'} onChange={(v) => edit({}, 'y', { y: v === 'top' ? 0.14 : v === 'middle' ? 0.5 : 0.86 })} render={(v) => (v === 'top' ? 'Top' : v === 'middle' ? 'Middle' : 'Bottom')} />
            {c.advanced && <PairRow label="Place"><NumField label="Place X" caption="X" unit="%" value={first.x * 100} step={0.5} onChange={(v) => edit({}, 'xy', { x: v / 100 })} /><NumField label="Place Y" caption="Y" unit="%" value={first.y * 100} step={0.5} onChange={(v) => edit({}, 'xy', { y: v / 100 })} /></PairRow>}
            <Select label="Show the free area of" value={guides} options={[['none', 'No help lines'], ['safe', 'Safe area'], ...Object.entries(SAFE_AREAS).map(([id, a]) => [id, a.name] as const), ...(guides === 'thirds' || guides === 'center' ? [[guides, 'Other help lines'] as const] : [])]} onChange={(v) => ed.setSettings({ guides: v as typeof guides })} />
            {T.isArea(guides) && <Button onClick={intoArea}>Move into the free area</Button>}
            <p className="hint">Drag a subtitle in the preview to move only that one.</p>
            {ids.length > 1 && first && <Button onClick={() => edit({}, 'same', { x: first.x, y: first.y })}>Same place for {ids.length === items.length ? `these ${ids.length}` : 'all of them'}</Button>}
          </Section>
        </>
      )}
    </div>
  );
}

/* ---------- Movement ---------- */

const KINDS: readonly (readonly [Spoken['kind'] | '', string])[] = [['', 'Like the others'], ['color', 'Own color'], ['karaoke', 'Karaoke: fills up'], ['box', 'Colored box'], ['grow', 'Bigger'], ['one', 'Only this word'], ['show', 'Comes when it is said'], ['phrase', 'Its whole phrase'], ['keys', 'Only the keywords']];
const SPEEDS = [['', 'Even'], ['smooth', 'Smooth'], ['in', 'Slow start'], ['out', 'Slow end']] as const;

function MovePage({ ed }: { ed: Editor }) {
  const { advanced } = T.useSubtitleChoices();
  const { ids, items, first, edit, choice } = useScope(ed);
  if (!first) return <div className="panel-body"><p className="hint">Write or open subtitles first.</p></div>;
  const s = first.text!.spoken;
  const set = (patch: Partial<Spoken>, group: string) => s && edit({ spoken: { ...s, ...patch } }, group);
  const now = T.moveOf(first);
  const marked = items.filter((i) => i.strong && Object.keys(i.strong).length).length;
  return (
    <div className="panel-body">
      {choice}
      <Section title="Animations">
        <div className="cards cards--2">
          {SUBTITLE_MOVES.map((m) => <button key={m.name} type="button" className={`card-btn ${now === m.name ? 'is-active' : ''}`} aria-pressed={now === m.name} onClick={() => T.applyMove(ed, m, ids)}>{m.name}<small>{m.note}</small></button>)}
        </div>
      </Section>
      <Level />
      <Section title="The said word">
        <Select label="The said word" value={s?.kind ?? ''} options={KINDS} onChange={(kind) => edit({ spoken: kind ? { color: NEW_COLORS.shape, ...s, kind: kind as Spoken['kind'] } : undefined }, 'spoken')} />
        {s && s.kind !== 'one' && <Row label="Color"><ColorField label="Color of the said word" value={s.color} onChange={(color) => set({ color }, 'said')} /></Row>}
        {s && s.kind !== 'one' && <SliderRow label="Other words" min={0} max={100} value={s.dim ?? 100} normal={100} onChange={(dim) => set({ dim }, 'dim')} />}
        {s && advanced && (
          <>
            <SliderRow label="Bigger by" min={0} max={80} value={s.grow ?? 0} normal={0} onChange={(grow) => set({ grow }, 'grow')} />
            <SliderRow label="Change, seconds" min={0} max={0.6} step={0.02} value={s.seconds ?? 0} normal={0} onChange={(seconds) => set({ seconds }, 'seconds')} />
            <SwitchRow label="Line below" on={!!s.line} onChange={(line) => set({ line: line || undefined }, 'line')} />
            <SwitchRow label="Box behind" on={!!s.box} onChange={(on) => set({ box: on ? NEW_COLORS.edge : undefined }, 'box')} />
            {s.box && <Row label="Box"><ColorField label="Color of the box behind the word" value={s.box} onChange={(box) => set({ box }, 'box')} /></Row>}
            <SwitchRow label="Own color for the others" on={!!s.rest} onChange={(on) => set({ rest: on ? first.text!.color : undefined }, 'rest')} />
            {s.rest && <Row label="Others"><ColorField label="Color of the other words" value={s.rest} onChange={(rest) => set({ rest }, 'rest')} /></Row>}
            {s.kind === 'show' && <Segmented label="A word comes with" options={['fade', 'pop', 'rise'] as const} value={s.enter ?? 'fade'} onChange={(enter) => set({ enter }, 'enter')} render={(v) => (v === 'fade' ? 'Fade' : v === 'pop' ? 'Pop' : 'Rise')} />}
          </>
        )}
      </Section>
      <Section title="Keywords" onReset={marked ? () => ed.change((p) => ({ ...p, items: p.items.map((i) => (ids.includes(i.id) ? { ...i, strong: undefined } : i)) })) : undefined}>
        <p className="hint">{marked ? `${marked} subtitle${marked === 1 ? ' has' : 's have'} marked words.` : 'Marked words keep their own color.'} Click a word in the transcript to mark it.</p>
        <Button icon="star" disabled={!items.some((i) => keywordsIn(i.text!.content).length)} onClick={() => ed.change((p) => markKeywords(p, ids))}>Find the keywords</Button>
      </Section>
      <Edge title="Start" value={first.tIn} advanced={advanced} onChange={(tIn, group) => edit({}, `in${group}`, { tIn })} />
      <Edge title="End" value={first.tOut} advanced={advanced} onChange={(tOut, group) => edit({}, `out${group}`, { tOut })} />
      {advanced && (
        <Section title="Again and again" closed={!first.loop}>
          <Select label="Movement" value={first.loop?.kind ?? ''} options={[['', 'None'], ...LOOPS.map((l) => [l.id, l.name] as const)]} onChange={(kind) => { const l = LOOPS.find((x) => x.id === kind); edit({}, 'loop', { loop: l && { kind: l.id, seconds: l.seconds, amount: 40 } }); }} />
          {first.loop && <><SliderRow label="Strength" min={0} max={100} value={first.loop.amount} onChange={(amount) => edit({}, 'loopA', { loop: { ...first.loop!, amount } })} /><SliderRow label="Seconds" min={0.3} max={6} step={0.1} value={first.loop.seconds} onChange={(seconds) => edit({}, 'loopS', { loop: { ...first.loop!, seconds } })} /></>}
        </Section>
      )}
    </div>
  );
}
function Edge({ title, value, advanced, onChange }: { title: string; value: Transition | null | undefined; advanced: boolean; onChange(t: Transition | null, group: string): void }) {
  const v = value ?? null;
  return (
    <Section title={title} onReset={v ? () => onChange(null, '') : undefined}>
      <Select label={title} value={v?.kind ?? ''} options={[['', 'No movement'], ...allMoves(v?.kind).map((t) => [t.id, t.name] as const)]} onChange={(kind) => onChange(kind ? { ...(v ?? { seconds: 0.3 }), kind } : null, '')} />
      {v && <SliderRow label="Seconds" min={0.05} max={2} step={0.05} value={v.seconds} onChange={(seconds) => onChange({ ...v, seconds }, 's')} />}
      {v && advanced && (
        <>
          <SliderRow label="Wait, seconds" min={0} max={2} step={0.05} value={v.delay ?? 0} normal={0} onChange={(delay) => onChange({ ...v, delay }, 'd')} />
          <SliderRow label="Strength" min={5} max={200} value={v.power ?? 100} normal={100} onChange={(power) => onChange({ ...v, power }, 'p')} />
          <Select label={`${title}: speed`} value={v.ease ?? ''} options={SPEEDS} onChange={(ease) => onChange({ ...v, ease: (ease || undefined) as Transition['ease'] }, 'e')} />
        </>
      )}
    </Section>
  );
}

/* ---------- Translate ---------- */

const NAMED = LANGUAGES.filter(([code]) => code);
function TranslatePage({ ed }: { ed: Editor }) {
  const { main, others, lang } = T.subtitlesNow(ed);
  const [own, setFrom] = useState('');
  const [wish, setTo] = useState('');
  const { second } = T.useSubtitleChoices();
  if (!main) return <div className="panel-body"><p className="hint">Write or open subtitles first.</p></div>;
  const from = own || lang || 'en';
  const free = NAMED.filter(([code]) => canTranslate(from, code));
  const to = free.some(([c]) => c === wish) ? wish : free.find(([c]) => !others.some((t) => t.lang === c))?.[0] ?? '';
  const there = others.find((t) => t.lang === to);
  return (
    <div className="panel-body">
      <Section title="New language">
        <Row label="From"><Select label="From" value={from} options={NAMED} onChange={setFrom} /></Row>
        <Row label="To"><Select label="To" value={to} options={free} onChange={setTo} /></Row>
        {!lang && !own && <p className="hint">The language of the original is not known. Choose it above.</p>}
        {there ? (
          <>
            <Button variant="primary" icon="language" disabled={!!ed.working} onClick={() => T.translateTo(ed, from, to, true)}>Translate what is new or changed</Button>
            <Button disabled={!!ed.working} onClick={() => T.translateTo(ed, from, to)}>Translate again, keep my corrections</Button>
          </>
        ) : <Button variant="primary" icon="language" disabled={!to || !!ed.working} onClick={() => T.translateTo(ed, from, to)}>Translate</Button>}
        {to && <p className="hint">Runs on this device. The first time it loads about {modelFor(from, to).size} MB for this language. The original stays as it is.</p>}
      </Section>
      {others.length > 0 && (
        <Section title="Languages">
          {others.map((t) => {
            const pairs = pairsOf(ed.project, main.id, t.id);
            const [open, old] = [pairs.filter((r) => r.one && !r.two).length, pairs.filter(isOld).length];
            const name = T.trackName(t);
            return (
              <div key={t.id} className={`langrow ${second === t.id ? 'is-active' : ''}`}>
                <button type="button" className="langrow__name" title="Show it beside the original" onClick={() => T.choose({ second: t.id })}><b>{name}</b><small>{cuesIn(ed.project, t.id).length} subtitles{open ? `, ${open} missing` : ''}{old ? `, ${old} to check` : ''}</small></button>
                <IconButton icon={t.hidden ? 'eyeOff' : 'eye'} label={t.hidden ? `Show ${name} in the video` : `Hide ${name} in the video`} size={14} onClick={() => ed.change((p) => updateTrack(p, t.id, { hidden: !t.hidden }))} />
                <IconButton icon="speed" label={`Give ${name} the times of the original`} size={14} onClick={() => ed.change((p) => followTimes(p, t.id))} />
                <IconButton icon="trash" label={`Delete ${name}`} size={14} onClick={() => ed.change((p) => removeTrack(p, t.id))} />
              </div>
            );
          })}
        </Section>
      )}
      {others.length > 0 && (
        <Section title="Voice">
          <DubVoice ed={ed} tracks={others.map((t) => ({ id: t.id, name: T.trackName(t), lang: t.lang, lines: cuesIn(ed.project, t.id).map((c) => ({ text: c.text?.content ?? '', at: c.at, end: endOf(c) })) }))} />
        </Section>
      )}
    </div>
  );
}

/* ---------- Files ---------- */

function FilesPage({ ed }: { ed: Editor }) {
  const { kind } = T.useSubtitleChoices();
  const { tracks, main } = T.subtitlesNow(ed);
  const file = useRef<HTMLInputElement>(null);
  const [lang, setLang] = useState('');
  const [which, setWhich] = useState('');
  const chosen = tracks.find((t) => t.id === which) ?? main;
  return (
    <div className="panel-body">
      <Section title="Open">
        {main && <Select label="Open as" value={lang} options={[['', 'More of the original'], ...NAMED]} onChange={setLang} />}
        <Button icon="openFile" onClick={() => file.current?.click()}>Open a subtitle file</Button>
        <input ref={file} type="file" accept=".srt,.vtt,.ass,.ssa" hidden aria-label="Subtitle file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void T.openSubtitles(ed, f, lang); e.target.value = ''; }} />
        <p className="hint">SRT, WebVTT, ASS and SSA.</p>
      </Section>
      {chosen && (
        <Section title="Save">
          <Segmented label="Kind of file" options={['srt', 'vtt', 'ass'] as const} value={kind} onChange={(k) => T.choose({ kind: k })} render={(k) => k.toUpperCase()} />
          <p className="hint">{kind === 'ass' ? 'Keeps colors, place and karaoke. For players and other editors.' : kind === 'vtt' ? 'For websites. Keeps the speakers.' : 'Works nearly everywhere. Only the text and its times.'}</p>
          {tracks.length > 1 && <Select label="Language" value={chosen.id} options={tracks.map((t) => [t.id, T.trackName(t)] as const)} onChange={setWhich} />}
          <Button variant="primary" icon="export" onClick={() => void T.saveSubtitles(ed, [chosen], kind)}>Save {kind.toUpperCase()}</Button>
          {tracks.length > 1 && <Button onClick={() => void T.saveSubtitles(ed, tracks, kind)}>Save all {tracks.length} languages</Button>}
        </Section>
      )}
      {main && (
        <Section title="In the video">
          <p className="hint">{captionsOf(ed.project).length ? 'What you see in the preview is drawn into the video, with its style and its movement.' : 'The subtitles are hidden, so they are not in the video.'}</p>
          <Button icon="export" onClick={() => ed.setView('export')}>Go to Export</Button>
        </Section>
      )}
    </div>
  );
}
