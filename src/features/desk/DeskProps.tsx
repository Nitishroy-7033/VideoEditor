// The properties of one part of the phone desk: its name, its color, and what only its kind has.
import { useState } from 'react';
import { Button, IconButton, Note, Segmented, Select, SwitchRow } from '../../editor/ui';
import { kickChannel, twitchChannel, youtubeId } from '../live';
import type { DeskView } from '../../platform/desktop';
import { ICONS, PROPS, setOf, TONES, withSet, withTarget, type Tile, type TileSet } from './grid';
import { KIND_NAME, nameOf } from './parts';

const ICON_NAMES: Record<string, string> = { cameraOff: 'Camera off', eyeOff: 'Hidden', source: 'Record', chapter: 'Mark', webcam: 'Webcam', web: 'Web' };
const iconName = (i: string) => ICON_NAMES[i] ?? i[0].toUpperCase() + i.slice(1);

/** The scenes, sounds or sources that a button can be about. */
function targetsOf(kind: string, view: DeskView | null): string[] {
  if (kind === 'scene') return view?.scenes.map((s) => s.name) ?? [];
  if (kind === 'mute') return view?.sounds.map((s) => s.name) ?? [];
  if (kind === 'show') return [...new Set((view?.scenes ?? []).flatMap((s) => s.items).filter((i) => i.kind !== 'mic' && i.kind !== 'sound').map((i) => i.name))];
  return [];
}
/** One list of names to show, as for the mixer: each one with a switch. All off is the same as all on. */
function Only({ all, only, onChange }: { all: string[]; only: string[]; onChange(only: string[]): void }) {
  if (!all.length) return <p className="hint">Open Record or Go live to choose them.</p>;
  const shown = (n: string) => !only.length || only.includes(n);
  const flip = (n: string, on: boolean) => { const next = all.filter((x) => (x === n ? on : shown(x))); onChange(next.length === all.length ? [] : next); };
  return <>{all.map((n) => <SwitchRow key={n} label={n} on={shown(n)} onChange={(on) => flip(n, on)} />)}</>;
}

/** The links of the chat to read. A link is kept when it is right, as the id that is in it. */
function ChatLinks({ twitch, youtube, kick, onChange }: { twitch: string; youtube: string; kick: string; onChange(change: { twitch: string; youtube: string; kick: string }): void }) {
  const [text, setText] = useState({ twitch, kick, youtube: youtube ? `https://youtu.be/${youtube}` : '' });
  const bad = { twitch: !!text.twitch.trim() && !twitchChannel(text.twitch), youtube: !!text.youtube.trim() && !youtubeId(text.youtube), kick: !!text.kick.trim() && !kickChannel(text.kick) };
  const same = (twitchChannel(text.twitch) ?? '') === twitch && (youtubeId(text.youtube) ?? '') === youtube && (kickChannel(text.kick) ?? '') === kick;
  const save = () => { if (!bad.twitch && !bad.youtube && !bad.kick) onChange({ twitch: twitchChannel(text.twitch) ?? '', youtube: youtubeId(text.youtube) ?? '', kick: kickChannel(text.kick) ?? '' }); };
  return (
    <>
      <p className="caption">Chat links</p>
      <input className="textline" aria-label="YouTube chat link" placeholder="Link of the YouTube live video or its chat" spellCheck={false} value={text.youtube} onChange={(e) => setText({ ...text, youtube: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {bad.youtube && <Note bad>This is not a link of a YouTube video.</Note>}
      <input className="textline" aria-label="Twitch channel" placeholder="Twitch channel or its link" spellCheck={false} value={text.twitch} onChange={(e) => setText({ ...text, twitch: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {bad.twitch && <Note bad>This is not a name of a Twitch channel.</Note>}
      <input className="textline" aria-label="Kick channel" placeholder="Kick channel or its link" spellCheck={false} value={text.kick} onChange={(e) => setText({ ...text, kick: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {bad.kick && <Note bad>This is not a name of a Kick channel.</Note>}
      <div className="recview__acts"><Button icon={same ? 'check' : 'chat'} disabled={bad.twitch || bad.youtube || bad.kick || same} onClick={save}>{same ? 'Applied' : 'Use these links'}</Button></div>
      <p className="hint">Paste a link and press Use these links. The chat shows here in a few seconds. Empty: the chats of the Chat panel on the computer.</p>
    </>
  );
}

export function DeskProps({ tile, tiles, view, onChange, onClose }: { tile: Tile; tiles: Tile[]; view: DeskView | null; onChange(tiles: Tile[]): void; onClose(): void }) {
  const set = setOf(tile);
  const has = PROPS[tile.kind] ?? [];
  const put = (change: TileSet) => onChange(withSet(tiles, tile.id, change));
  const targets = targetsOf(tile.kind, view);
  const noTarget = tile.kind === 'mute' ? 'The first microphone' : tile.kind === 'show' ? 'The first camera' : 'Choose a scene';
  return (
    <section className="desksheet desksheet--props" aria-label={`Properties of ${nameOf(tile, view)}`}>
      <header className="screen__head"><h2>{KIND_NAME[tile.kind] ?? 'Part'}</h2><span className="grow" /><IconButton icon="x" size={16} label="Close" onClick={onClose} /></header>
      <div className="stack pad">
        <label className="stack"><span className="caption">Name</span>
          <input className="textline" aria-label="Name" placeholder={nameOf({ ...tile, set: undefined }, view)} maxLength={40} spellCheck={false} value={set.name} onChange={(e) => put({ name: e.target.value })} />
        </label>
        <p className="caption">Color</p>
        <Select label="Color" value={set.tone} options={Object.entries(TONES)} onChange={(tone) => put({ tone })} />
        {targets.length > 0 && <p className="caption">About</p>}
        {targets.length > 0 && <Select label="About" value={tile.of ?? ''} options={[...(tile.kind === 'scene' ? [] : [['', noTarget] as const]), ...targets.map((n) => [n, n] as const)]} onChange={(of) => onChange(withTarget(tiles, tile.id, of || undefined))} />}
        {has.includes('icon') && <p className="caption">Icon</p>}
        {has.includes('icon') && <Select label="Icon" value={set.icon} options={[['', 'Normal'], ...ICONS.map((i) => [i, iconName(i)] as const)]} onChange={(icon) => put({ icon })} />}
        {has.includes('hold') && <SwitchRow label="Hold to press" on={set.hold} onChange={(hold) => put({ hold })} />}
        {has.includes('fit') && <Segmented label="Picture" options={['fit', 'fill'] as const} value={set.fit} render={(v) => (v === 'fit' ? 'Show all of it' : 'Fill the part')} onChange={(fit) => put({ fit })} />}
        {has.includes('clock') && <Segmented label="Clock" options={['run', 'day', 'none'] as const} value={set.clock} render={(v) => (v === 'run' ? 'Time since start' : v === 'day' ? 'Time of day' : 'No clock')} onChange={(clock) => put({ clock })} />}
        {has.includes('details') && <SwitchRow label="Line under the clock" on={set.details} onChange={(details) => put({ details })} />}
        {has.includes('links') && <ChatLinks key={tile.id} twitch={set.twitch} youtube={set.youtube} kick={set.kick} onChange={put} />}
        {has.includes('text') && <Segmented label="Size of the letters" options={['small', 'normal', 'large'] as const} value={set.text} render={(v) => (v === 'small' ? 'Small' : v === 'normal' ? 'Normal' : 'Large')} onChange={(text) => put({ text })} />}
        {has.includes('names') && <SwitchRow label="Who wrote it" on={set.names} onChange={(names) => put({ names })} />}
        {has.includes('mutes') && <SwitchRow label="Mute buttons" on={set.mutes} onChange={(mutes) => put({ mutes })} />}
        {has.includes('only') && <><p className="caption">{tile.kind === 'mixer' ? 'Sounds to show' : 'Scenes to show'}</p>
          <Only all={tile.kind === 'mixer' ? view?.sounds.map((s) => s.name) ?? [] : view?.scenes.map((s) => s.name) ?? []} only={set.only} onChange={(only) => put({ only })} /></>}
      </div>
    </section>
  );
}
