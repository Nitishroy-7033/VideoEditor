// The parts of the phone desk. The same ones are on the phone and in the editor of the layout on the computer.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyTile, Range, SwitchTile } from '../../editor/ui';
import type { DeskLine, DeskView } from '../../platform/desktop';
import { setOf, type Tile } from './grid';

/** What the parts know and can do. `picture`: the address of the newest picture. `clock`: how far the clock of the computer is ahead of this one. */
export interface DeskData { view: DeskView | null; picture?: string; chat: DeskLine[]; clock: number; act(what: string, ...args: unknown[]): void }

export const KIND_NAME: Record<string, string> = {
  picture: 'Live picture', status: 'Status and time', scenes: 'All scenes', live: 'Go live', record: 'Record', pause: 'Pause', mark: 'Mark a moment', mixer: 'Sound mixer', chat: 'Live chat',
  scene: 'Scene', mute: 'Mute', show: 'Show or hide',
};
const PLATFORM = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick' };

/** What a button is about. One that names nothing takes the first microphone or the first camera, so the start layout works for everybody. */
export function targetOf(t: Tile, view: DeskView | null) {
  if (t.kind === 'mute') return t.of === undefined ? view?.sounds.find((s) => s.kind === 'mic') ?? view?.sounds[0] : view?.sounds.find((s) => s.name === t.of);
  if (t.kind !== 'show') return undefined;
  const items = view?.scenes.find((s) => s.id === view.scene)?.items ?? [];
  return t.of === undefined ? items.find((i) => i.kind === 'camera' || i.kind === 'phone') : items.find((i) => i.name === t.of);
}
export const nameOf = (t: Tile, view: DeskView | null) => (t.set?.name?.trim() || t.of || (targetOf(t, view)?.name ?? (t.kind === 'mute' ? 'Microphone' : t.kind === 'show' ? 'Camera' : KIND_NAME[t.kind])));

const two = (n: number) => String(n).padStart(2, '0');
const timeOf = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };

/** Counts by itself. It stands still while a recording is paused. */
function Clock({ since, still, clock, day }: { since: number; still: boolean; clock: number; /** The time of day instead. */ day?: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if ((!since || still) && !day) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [since, still, day]);
  if (day) { const d = new Date(now); return <span className="deskpart__time">{`${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`}</span>; }
  return <span className="deskpart__time">{timeOf(since ? now + clock - since : 0)}</span>;
}

const Card = ({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) => (
  <section className={`deskpart ${className}`} aria-label={title}><h3 className="deskpart__head">{title}</h3><div className="deskpart__body">{children}</div></section>
);

function Fader({ sound, act, mute = true }: { sound: DeskView['sounds'][number]; act: DeskData['act']; mute?: boolean }) {
  // While a finger moves it, the slider shows the finger. What the computer tells in the meantime is older.
  const [own, setOwn] = useState<number | null>(null);
  const sent = useRef(0);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (own === null) return;
    const free = setTimeout(() => setOwn(null), 700);
    return () => clearTimeout(free);
  }, [own]);
  useEffect(() => () => clearTimeout(later.current), []);
  const slide = (raw: number) => {
    const v = Math.abs(raw - 1) < 0.02 ? 1 : Math.round(raw * 100) / 100;
    setOwn(v);
    clearTimeout(later.current);
    const go = () => { sent.current = Date.now(); act('sound.volume', sound.id, v); };
    const wait = sent.current + 60 - Date.now();
    if (wait <= 0) go(); else later.current = setTimeout(go, wait);
  };
  const v = own ?? sound.volume;
  return (
    <div className="deskfader" role="group" aria-label={sound.name}>
      <span className="ellipsis">{sound.name}</span>
      {mute && <SwitchTile icon={sound.muted ? 'mute' : 'volume'} label={sound.muted ? 'Muted' : 'On'} title={`Mute ${sound.name}`} tone="bad" on={sound.muted} onPress={() => act('sound.mute', sound.id, !sound.muted)} />}
      <Range fader step="any" min={0} max={2} label={`Volume of ${sound.name}`} says={`${Math.round(v * 100)} percent`} value={v} onChange={slide} />
    </div>
  );
}

function Chat({ lines, title, text, names, linked }: { lines: DeskLine[]; title: string; text: string; names: boolean; linked: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLParagraphElement>(null);
  const atEnd = useRef(true);
  // Follows the newest line, but not while somebody reads further up.
  useEffect(() => { if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines]);
  const both = new Set(lines.map((l) => l.from)).size > 1;
  return (
    <section className="deskpart" aria-label={title}>
      <h3 className="deskpart__head">{title}</h3>
      <div ref={box} className={`deskpart__body deskchat deskchat--${text}`} tabIndex={0} role="log" aria-label="Messages" onScroll={(e) => { const b = e.currentTarget; atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24; }}>
        {lines.length ? lines.map((l) => <p key={l.id} ref={last}>{names && <b>{l.name} </b>}{both && <small>{PLATFORM[l.from]}</small>} {l.text}</p>) : <p className="hint">{linked ? 'Reading the chat. The newest messages come in a few seconds.' : 'Nothing yet. Press Edit, then the gear of this part, and paste the link of your chat.'}</p>}
      </div>
    </section>
  );
}

export function DeskPart({ tile, data }: { tile: Tile; data: DeskData }) {
  const { view, act, picture, chat, clock } = data;
  const name = nameOf(tile, view);
  const set = setOf(tile);
  const own = set.name.trim();
  const icon = (normal: string) => set.icon || normal;
  const shownOf = <T extends { name: string }>(list: T[]) => (set.only.length ? list.filter((x) => set.only.includes(x.name)) : list);
  const live = view?.live.phase === 'live';
  const rec = view?.record;
  switch (tile.kind) {
    case 'picture': return <section className={`deskpart deskpicture deskpicture--${set.fit}`} aria-label={name}>{picture ? <img src={picture} alt="What viewers see now" /> : <span className="hint">{view ? 'The picture comes in a moment' : 'No picture'}</span>}</section>;
    case 'status': {
      const phase = !view ? 'Closed' : live ? 'Live' : view.live.phase === 'starting' ? 'Going live' : view.live.phase === 'ending' ? 'Ending' : rec!.on ? (rec!.paused ? 'Paused' : 'Recording') : 'Ready';
      return (
        <Card title={own ? `${own}: ${phase}` : phase} className={live ? 'is-air' : ''}>
          <div className="deskstatus">
            {set.clock !== 'none' && <Clock since={live ? view.live.since : rec?.on ? rec.since : 0} still={!live && !!rec?.paused} clock={clock} day={set.clock === 'day'} />}
            {set.details && <span className="hint">{!view ? 'Open Record or Go live on the computer' : live ? `${Math.round(view.live.fps)} pictures a second, ${view.live.left} lost${rec!.on ? '. Recording' : ''}` : rec!.on ? 'Not live' : 'Not live, not recording'}</span>}
          </div>
        </Card>
      );
    }
    case 'scenes': return (
      <Card title={own || 'Scenes'}>
        <div className="deskscenes">{view && shownOf(view.scenes).map((s) => <SwitchTile key={s.id} label={s.name} on={s.id === view.scene} onPress={() => act('scene.show', s.id)} />)}{!view && <span className="hint">No scenes</span>}</div>
      </Card>
    );
    case 'scene': {
      const scene = view?.scenes.find((s) => s.name === tile.of);
      const on = !!scene && scene.id === view!.scene;
      return <KeyTile icon={icon('layout')} label={name} note={!view ? 'Scene' : !scene ? 'Not there' : on ? 'Shown now' : 'Scene'} on={on} disabled={!scene} onPress={() => act('scene.show', scene!.id)} />;
    }
    case 'mute': {
      const sound = targetOf(tile, view) as DeskView['sounds'][number] | undefined;
      return <KeyTile icon={icon(sound?.muted ? 'mute' : 'mic')} label={name} note={!sound ? 'Not there' : sound.muted ? 'Muted' : 'On'} tone="bad" on={!!sound?.muted} disabled={!sound} onPress={() => act('sound.mute', sound!.id, !sound!.muted)} />;
    }
    case 'show': {
      const item = targetOf(tile, view) as DeskView['scenes'][number]['items'][number] | undefined;
      return <KeyTile icon={icon(item?.on === false ? 'eyeOff' : 'eye')} label={name} note={!item ? 'Not in this scene' : item.on ? 'Shown' : 'Hidden'} tone="bad" on={item?.on === false} disabled={!item} onPress={() => act('source.show', item!.id, !item!.on)} />;
    }
    case 'live': {
      const phase = view?.live.phase ?? 'off';
      return <KeyTile hold={set.hold} icon={icon('live')} label={own || (phase === 'live' ? 'End the stream' : phase === 'off' ? 'Go live' : phase === 'starting' ? 'Going live' : 'Ending')} note={phase === 'off' || phase === 'live' ? (set.hold ? 'Hold' : phase === 'live' ? 'Live' : 'Tap') : 'Wait'} tone="bad" on={phase === 'live'} disabled={!view || phase === 'starting' || phase === 'ending'} onPress={() => act(phase === 'live' ? 'live.end' : 'live.start')} />;
    }
    case 'record': return <KeyTile hold={set.hold} icon={icon(rec?.on ? 'stop' : 'source')} label={own || (rec?.on ? 'Stop recording' : 'Record')} note={set.hold ? 'Hold' : rec?.on ? 'Recording' : 'Tap'} tone="bad" on={!!rec?.on} disabled={!view} onPress={() => act(rec!.on ? 'record.stop' : 'record.start')} />;
    case 'pause': return <KeyTile icon={icon(rec?.paused ? 'play' : 'pause')} label={own || (rec?.paused ? 'Go on' : 'Pause')} note={rec?.on ? (rec.paused ? 'Paused' : 'Recording') : 'No recording'} on={!!rec?.paused} disabled={!rec?.on} onPress={() => act(rec!.paused ? 'record.resume' : 'record.pause')} />;
    case 'mark': return <KeyTile icon={icon('chapter')} label={own || 'Mark'} note={rec?.on ? 'This moment' : 'No recording'} disabled={!rec?.on} onPress={() => act('record.mark')} />;
    case 'mixer': return <Card title={own || 'Sound'}>{view?.sounds.length ? shownOf(view.sounds).map((s) => <Fader key={s.id} sound={s} act={act} mute={set.mutes} />) : <p className="hint">No sound yet</p>}</Card>;
    case 'chat': return <Chat lines={chat} title={own || 'Chat'} text={set.text} names={set.names} linked={!!(set.youtube || set.twitch || set.kick)} />;
    default: return null;
  }
}

/** Every part that can be added, with the scenes, sounds and sources that are there now. */
export function choicesOf(view: DeskView | null): { kind: string; of?: string; name: string; icon: string }[] {
  const items = new Map((view?.scenes ?? []).flatMap((s) => s.items).filter((i) => i.kind !== 'mic' && i.kind !== 'sound').map((i) => [i.name, i]));
  return [
    { kind: 'picture', name: KIND_NAME.picture, icon: 'image' }, { kind: 'status', name: KIND_NAME.status, icon: 'timer' }, { kind: 'chat', name: KIND_NAME.chat, icon: 'chat' }, { kind: 'mixer', name: KIND_NAME.mixer, icon: 'sliders' },
    { kind: 'live', name: KIND_NAME.live, icon: 'live' }, { kind: 'record', name: KIND_NAME.record, icon: 'source' }, { kind: 'pause', name: KIND_NAME.pause, icon: 'pause' }, { kind: 'mark', name: KIND_NAME.mark, icon: 'chapter' },
    { kind: 'scenes', name: KIND_NAME.scenes, icon: 'layout' }, ...(view?.scenes ?? []).map((s) => ({ kind: 'scene', of: s.name, name: `Scene: ${s.name}`, icon: 'layout' })),
    ...(view?.sounds.length ? view.sounds.map((s) => ({ kind: 'mute', of: s.name, name: `Mute: ${s.name}`, icon: 'mic' })) : [{ kind: 'mute', name: 'Mute the microphone', icon: 'mic' }]),
    ...(items.size ? [...items.values()].map((i) => ({ kind: 'show', of: i.name, name: `Show or hide: ${i.name}`, icon: 'eye' })) : [{ kind: 'show', name: 'Show or hide the camera', icon: 'eye' }]),
  ];
}
