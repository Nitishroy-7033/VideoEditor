// The sounds of the library: made by the app, the starter pack, found on the internet, and the files of the user.
import { Fragment, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { makeSound, SOUND_GROUPS, SOUNDS } from '../data/catalog';
import PACK from '../data/soundPack.json';
import { creditsOf, creditsText, isSoundPage, type OpenSound, packSound, type SoundKind } from '../model/sounds';
import { carry, has, MediaPanel, stand } from './library';
import { searchSounds } from './soundSearch';
import { Button, IconButton, Search, Segmented, Select, SwitchRow } from './ui';
import type { Editor } from './useEditor';

type Place = { at: number; track?: string };
/** One line of the list. `key` marks it in the settings: sounds made by the app have had their name there from the start. */
interface Line { key: string; name: string; group: string; seconds: number; address(): string; add(place?: Place): Promise<unknown> }

const PACK_GROUPS = ['Songs', 'Nature', 'People', 'Things'];
/** Real recordings come first, then the sounds made by the app. */
const GROUPS: string[] = [...PACK_GROUPS, ...SOUND_GROUPS];
const SHOWN = [['all', 'All sounds'], ['star', 'With a star'], ['last', 'Used lately'], ...GROUPS.map((g) => [g, g] as const)] as const;

/** Plays one sound at a time, outside the timeline. */
function useListen(ed: Editor) {
  const [playing, setPlaying] = useState('');
  const player = useRef<HTMLAudioElement | null>(null);
  const end = () => { if (player.current) { player.current.pause(); URL.revokeObjectURL(player.current.src); player.current = null; } };
  const stop = () => { end(); setPlaying(''); };
  useEffect(() => end, []);
  const listen = (key: string, address: () => string) => {
    stop();
    if (playing === key) return;
    ed.engine.pause();
    const audio = new Audio(address());
    audio.volume = ed.settings.volume;
    audio.onended = stop;
    player.current = audio;
    setPlaying(key);
    audio.play().catch(() => {
      if (player.current !== audio) return; // stopped before it began
      stop();
      ed.say('This sound cannot be played right now');
    });
  };
  return { playing, listen, stop };
}

const length = (s: number) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

/** The sounds that work without the internet: find one, listen to it, then add it with a click or drag it to the timeline. */
function BuiltInSounds({ ed }: { ed: Editor }) {
  const [find, setFind] = useState('');
  const [shown, setShown] = useState<string>('all');
  const { playing, listen, stop } = useListen(ed);
  const { starSounds, lastSounds } = ed.settings;
  const lines: Line[] = [
    ...SOUNDS.map((s, i) => ({ key: s.name, name: s.name, group: s.group, seconds: s.seconds, address: () => URL.createObjectURL(makeSound(i)), add: (place?: Place) => ed.addSound(i, place) })),
    ...PACK.map((line) => { const s = packSound(line); return { key: s.id, name: s.name, group: line.group, seconds: s.seconds, address: () => s.url, add: (place?: Place) => ed.addOpenSound(s, place) }; }),
  ];
  const add = (s: Line, place?: Place) => {
    stop();
    ed.setSettings({ lastSounds: [s.key, ...lastSounds.filter((k) => k !== s.key)].slice(0, 8) });
    void s.add(place);
  };
  const star = (key: string) => ed.setSettings({ starSounds: starSounds.includes(key) ? starSounds.filter((k) => k !== key) : [...starSounds, key] });
  const all = lines.filter((s) => has(`${s.name} ${s.group}`, find) && (shown === 'all' || s.group === shown || (shown === 'star' && starSounds.includes(s.key)) || (shown === 'last' && lastSounds.includes(s.key))));
  if (shown === 'last') all.sort((a, b) => lastSounds.indexOf(a.key) - lastSounds.indexOf(b.key));
  if (shown === 'all') all.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
  return (
    <>
      <Search label="Search built-in sounds" value={find} onChange={setFind} />
      <Select label="Which built-in sounds" value={shown} options={SHOWN} onChange={setShown} />
      <div className="sounds">
        {all.map((s, i) => (
          <Fragment key={s.key}>
          {shown === 'all' && s.group !== all[i - 1]?.group && <span className="caption sounds__group">{s.group}</span>}
          <div className={`sounds__row ${playing === s.key ? 'is-active' : ''}`}>
            <IconButton icon={playing === s.key ? 'pause' : 'play'} size={13} label={playing === s.key ? `Stop ${s.name}` : `Listen to ${s.name}`} onClick={() => listen(s.key, s.address)} />
            <button type="button" className="sounds__name" aria-label={`Add ${s.name}`} title="Add at the playhead, or drag it to the timeline" onClick={() => add(s)}
              {...carry(() => ({ item: stand('audio', s.name, s.seconds), drop: (at, track) => add(s, { at, track }) }))}>
              <span className="ellipsis">{s.name}</span><small>{length(s.seconds)}</small>
            </button>
            <IconButton icon="star" size={13} label={starSounds.includes(s.key) ? `Take the star from ${s.name}` : `Give ${s.name} a star`} active={starSounds.includes(s.key)} onClick={() => star(s.key)} />
          </div>
          </Fragment>
        ))}
        {!all.length && <p className="hint">{shown === 'star' && !find ? 'Give a sound a star to find it here.' : shown === 'last' && !find ? 'Sounds that you add are shown here.' : 'No sound with this name.'}</p>}
      </div>
    </>
  );
}

const KINDS = [['all', 'Music and effects'], ['music', 'Music'], ['effects', 'Sound effects']] as const;

/** Sounds with an open licence, found with Openverse. It searches only on Enter or the button: only a few searches a day are allowed. */
function OnlineSounds({ ed }: { ed: Editor }) {
  const [find, setFind] = useState('');
  const [kind, setKind] = useState<SoundKind>('all');
  const [free, setFree] = useState(false);
  const [list, setList] = useState<OpenSound[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const [getting, setGetting] = useState<string[]>([]);
  const asked = useRef({ n: 0, find: '', page: 1 });
  const { playing, listen, stop } = useListen(ed);
  /** Answers of an older search are dropped. */
  const search = async (words: string, next: SoundKind, onlyFree: boolean, page = 1) => {
    if (!words.trim()) return;
    const n = asked.current.n + 1;
    asked.current = { n, find: words, page };
    stop(); setBusy(true); setBad('');
    if (page === 1) { setList(null); setMore(false); }
    try {
      const found = await searchSounds(words, next, onlyFree, page);
      if (asked.current.n !== n) return;
      setList((old) => { const had = new Set(page === 1 ? [] : old?.map((s) => s.id)); return [...(page === 1 ? [] : old ?? []), ...found.sounds.filter((s) => !had.has(s.id))]; });
      setMore(found.more);
    } catch (e) {
      if (asked.current.n === n) setBad((e as Error).message);
    } finally {
      if (asked.current.n === n) setBusy(false);
    }
  };
  const add = async (s: OpenSound, place?: Place) => {
    if (getting.includes(s.id)) return;
    stop();
    setGetting((all) => [...all, s.id]);
    await ed.addOpenSound(s, place);
    setGetting((all) => all.filter((id) => id !== s.id));
  };
  // Another kind or licence asks again for what is shown now.
  const again = (next: SoundKind, onlyFree: boolean) => { setKind(next); setFree(onlyFree); if (asked.current.find) void search(asked.current.find, next, onlyFree); };
  return (
    <>
      <form className="sounds__form" onSubmit={(e) => { e.preventDefault(); void search(find, kind, free); }}>
        <Search label="Search online sounds" value={find} onChange={setFind} />
        <Button disabled={busy || !find.trim()} onClick={() => void search(find, kind, free)}>Search</Button>
      </form>
      <Select label="Which online sounds" value={kind} options={KINDS} onChange={(k) => again(k as SoundKind, free)} />
      <SwitchRow label="Only sounds without credit" on={free} onChange={(on) => again(kind, on)} />
      {bad && <p className="hint" role="alert">{bad}</p>}
      <div className="sounds">
        {list?.map((s) => (
          <div key={s.id} className={`sounds__row ${playing === s.id ? 'is-active' : ''}`}>
            <IconButton icon={playing === s.id ? 'pause' : 'play'} size={13} label={playing === s.id ? `Stop ${s.name}` : `Listen to ${s.name}`} onClick={() => listen(s.id, () => s.url)} />
            <button type="button" className="sounds__name sounds__name--two" aria-label={`Add ${s.name}`} title={`${s.name}: add at the playhead, or drag it to the timeline`} disabled={getting.includes(s.id)} onClick={() => void add(s)}
              {...carry(() => ({ item: stand('audio', s.name, s.seconds), drop: (at, track) => void add(s, { at, track }) }))}>
              <span className="sounds__text"><span className="ellipsis">{s.name}</span><span className="sounds__by ellipsis">{s.credit.licence === 'CC0' ? 'No credit needed' : 'Credit needed'}, by {s.credit.by}</span></span>
              <small>{getting.includes(s.id) ? 'Loading' : length(s.seconds)}</small>
            </button>
            <a className="ibtn" href={s.credit.page} target="_blank" rel="noreferrer" aria-label={`Page of ${s.name} on ${s.credit.from}`} title={`Page on ${s.credit.from}, ${s.credit.licence} ${s.credit.version}`}><Icon name="link" size={13} /></a>
          </div>
        ))}
      </div>
      {busy && <p className="hint" role="status">Searching…</p>}
      {list && !list.length && !busy && <p className="hint">Nothing found. Try one simple English word.</p>}
      {more && !busy && <Button onClick={() => void search(asked.current.find, kind, free, asked.current.page + 1)}>Show more</Button>}
      <p className="hint">Found with Openverse, which is not part of this app and does not endorse it. Your words are sent there. Look at the page of a sound to check its licence before you publish.</p>
    </>
  );
}

/** Who made the sounds on the timeline. Only there when some are from other people. */
function Credits({ ed }: { ed: Editor }) {
  const credits = creditsOf(ed.project, ed.media);
  if (!credits.length) return null;
  const needed = credits.filter((c) => c.licence === 'CC BY').length;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(creditsText(credits));
      ed.say('Credits copied. Paste them in the description of the video', true);
    } catch {
      ed.say('The clipboard cannot be used here');
    }
  };
  return (
    <>
      <span className="caption">Credits</span>
      <p className="hint">{needed ? `${needed} sound${needed > 1 ? 's' : ''} in this video must be credited where you publish it.` : 'No sound in this video needs a credit. You can still thank the makers.'}</p>
      <div className="sounds">
        {credits.map((c) => (
          <div key={c.page} className="sounds__row">
            <span className="sounds__text grow"><span className="ellipsis">{c.title}</span><span className="sounds__by ellipsis">{c.licence} {c.version}, by {c.by}</span></span>
            {isSoundPage(c.page) && <a className="ibtn" href={c.page} target="_blank" rel="noreferrer" aria-label={`Page of ${c.title}`} title={`Page on ${c.from}`}><Icon name="link" size={13} /></a>}
          </div>
        ))}
      </div>
      <Button icon="copy" onClick={() => void copy()}>Copy credits</Button>
    </>
  );
}

const WHERE = ['Built-in', 'Online', 'Yours'] as const;
export function SoundLibrary({ ed, onOpen }: { ed: Editor; onOpen(): void }) {
  const [where, setWhere] = useState<(typeof WHERE)[number]>('Built-in');
  return (
    <>
      <div className="pad stack">
        <Button icon="mic" variant={ed.recording ? 'danger' : 'soft'} onClick={ed.recording ? ed.stopVoice : ed.record}>{ed.recording ? 'Stop recording' : 'Record voice'}</Button>
        <Segmented label="Sounds" options={WHERE} value={where} onChange={setWhere} />
        {where === 'Online' && <OnlineSounds ed={ed} />}
        {where === 'Built-in' && <BuiltInSounds ed={ed} />}
        {where !== 'Yours' && <Credits ed={ed} />}
      </div>
      {where === 'Yours' && <MediaPanel ed={ed} onOpen={onOpen} only="audio" />}
      {where === 'Yours' && <div className="pad stack"><Credits ed={ed} /></div>}
    </>
  );
}
