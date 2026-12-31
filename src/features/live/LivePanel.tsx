// Where the stream goes, and in a panel of its own how good it is. In words that need no knowledge.
import { FormatPick, FormatSettings, grouped } from '../formats';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import type { ReactNode } from 'react';
import { Note, Button, IconButton, NumField, Row, Section, Segmented, Select, Switch, SwitchRow } from '../../editor/ui';
import { usePlugins } from '../../editor/usePlugins';
import { offered, type PluginPlatform } from '../../model/plugins';
import type { LivePlatform } from '../../platform/desktop';
import { EFFECTS } from '../output';
import { COUNTDOWNS, DELAYS, LEAST_MBIT, LIVE_QUALITIES, LIVE_SIZES, liveLook, LOOKS, MOST_MBIT } from './advice';
import { aboutOf, KIND_LIST, KINDS, limitOf, plugOf, takesOf, tallestOf, WHY, type Kind } from './platforms';
import type { Live_ } from './useLive';

const STATE = { connecting: 'Connecting', live: 'Live', again: 'Trying again', failed: 'Failed' };
const BAD = { server: 'This address does not work. It begins with rtmp:// or rtmps://', key: 'This key does not look right. It has no spaces', failed: 'It could not be saved' };

/** The platforms. `onStream`: opens the panel with the settings of the stream. */
export function LivePanel({ live, onStream }: { live: Live_; onStream(): void }) {
  const { platforms, phase } = live;
  const [form, setForm] = useState<{ old?: LivePlatform } | null>(null);
  usePlugins();
  const busy = phase !== 'off';
  const sent = liveLook(live.settings, live.chosen.map(takesOf));
  const count = live.formats ? grouped(live.formats, live.takers).length : 1;
  return (
    <section className="recview__side livepanel" aria-label="Go live">
      <header className="screen__head"><h2>Where to</h2><span className="grow" />
        {!busy && <Button icon="plus" title="Add a platform" onClick={() => setForm({})}>Add</Button>}
      </header>
      <div className="livepanel__body">
        <div className="livepanel__list">
          {!platforms.length && <p className="hint recview__none">Add YouTube, Instagram or another platform. You can be live on several at once.</p>}
          {platforms.map((p) => <PlatformRow key={p.id} live={live} platform={p} busy={busy} onEdit={() => setForm({ old: p })} />)}
        </div>
      </div>
      <footer className="livepanel__sent">
        <span className="hint">{live.formats ? `${count === 1 ? '1 format is' : `${count} formats are`} sent, ${live.fps} frames` : `${sizeName(sent.size)}, ${sent.fps} frames, ${live.settings.shape === 'wide' ? 'wide' : 'tall'}`}</span>
        <Button icon="sliders" onClick={onStream}>Stream settings</Button>
      </footer>
      {form && !busy && <PlatformDialog live={live} old={form.old} onClose={() => setForm(null)} />}
    </section>
  );
}

/** How good the stream is and its shape. `onMore`: opens the page Live of the settings. */
export function StreamPanel({ live, onMore }: { live: Live_; onMore(): void }) {
  return (
    <section className="recview__side livepanel" aria-label="Stream settings">
      <header className="screen__head"><h2>Stream settings</h2></header>
      <div className="livepanel__body">
        {live.phase === 'off' ? (
          <>
            {live.formats ? <FormatsPart live={live} /> : <><QualityPart live={live} /><ShapePart live={live} /></>}
            <div className="livepanel__more"><Button icon="settings" onClick={onMore}>More live settings</Button></div>
          </>
        ) : <p className="hint livepanel__still">These can be changed when the stream has ended.</p>}
      </div>
    </section>
  );
}

/** With the plugin "Output formats": every platform can get another size and layout. */
function FormatsPart({ live }: { live: Live_ }) {
  return <FormatSettings formats={live.formats!} takers={live.takers} fps={live.fps} onFps={(fps) => live.setSettings({ fps, chosen: true })} speed={live.checked?.speed ?? null} heavy={live.heavy} check={<CheckButton live={live} />} />;
}

function CheckButton({ live }: { live: Live_ }) {
  const { checked, checking } = live;
  return <Button icon="speed" disabled={checking} title="Encodes a short test picture, then sends test data to speed.cloudflare.com. Nothing of yours is in it" onClick={() => void live.check()}>{checking ? 'Checking, about 10 seconds…' : checked ? 'Check again' : 'Check my internet'}</Button>;
}

function QualityPart({ live }: { live: Live_ }) {
  const { settings, setSettings, checked, checking, tip } = live;
  const quality = LIVE_QUALITIES.find(([id]) => id === settings.quality)!;
  return (
      <Section title="Quality">
              <Segmented label="Quality" options={LIVE_QUALITIES.map(([id]) => id)} value={settings.quality} render={(v) => LIVE_QUALITIES.find(([id]) => id === v)![1]} onChange={(q) => setSettings({ quality: q, mbit: undefined, chosen: true })} />
              <p className="hint">{quality[2]}.</p>
              <Note className="livepanel__tip" role="status"><b>{tip.quality === settings.quality ? 'This is what we advise.' : `We advise ${LIVE_QUALITIES.find(([id]) => id === tip.quality)![1]}.`}</b> {tip.why}</Note>
              <div className="recview__acts">
                <CheckButton live={live} />
                {tip.quality !== settings.quality && <Button onClick={() => setSettings({ quality: tip.quality, mbit: undefined, chosen: false })}>Use it</Button>}
              </div>
            </Section>
  );
}

function ShapePart({ live }: { live: Live_ }) {
  const { settings, setSettings } = live;
  return (
            <Section title="Shape">
              <Segmented label="Shape" options={['wide', 'tall']} value={settings.shape} render={(v) => (v === 'wide' ? 'Wide' : 'Tall')} onChange={(shape) => setSettings({ shape })} />
              <p className="hint">{live.mixed ? 'All platforms get the same shape. The ones that want the other shape show black bars.' : 'Wide for YouTube, Facebook and Twitch. Tall for Instagram.'}</p>
            </Section>
  );
}

/** The page Live of the settings. `onCopy`: takes the settings of the recording. `onGive`: the other way. */
const sizeName = (v: number) => (v === 2160 ? '4K (2160p)' : v === 1440 ? '2K (1440p)' : `${v}p`);

/** `bundle`: the choice of a bundle for the recording and the stream, at the top. */
const waitName = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`);

/** `scenes`: for the countdown, which scene shows while it counts and which comes after. `keys`: the keys that work in every program. */
export function LiveSettings({ live, onCopy, onGive, bundle, scenes = [], keys }: { live: Live_; onCopy(): void; onGive(): void; bundle?: ReactNode; scenes?: { id: string; name: string }[]; keys?: ReactNode }) {
  const { settings, setSettings } = live;
  const sent = liveLook(settings, live.chosen.map(takesOf));
  const wish = settings.size ?? LOOKS[settings.quality].size;
  const strict = live.chosen.find((p) => tallestOf(takesOf(p)) < wish);
  return (
    <>
      {bundle && <Section title="Bundle">{bundle}</Section>}
      <Section title="Keep a recording">
        <Segmented label="Keep a recording" options={['ask', 'always', 'never']} value={settings.keep} render={(v) => (v === 'ask' ? 'Ask each time' : v === 'always' ? 'Always' : 'Never')} onChange={(keep) => setSettings({ keep })} />
        <p className="hint">A recording has every source on its own layer, as in Record, so you can edit the stream afterwards. Without it, going live is light work for the computer.</p>
      </Section>
            <Section title="Starting soon">
        <Row label="Countdown">
          <Select label="Countdown before the start" value={String(settings.countdown)} options={COUNTDOWNS.map((c) => [String(c), c ? waitName(c) : 'None'] as const)} onChange={(v) => setSettings({ countdown: COUNTDOWNS.find((c) => String(c) === v) ?? 0 })} />
        </Row>
        {settings.countdown > 0 && scenes.length > 1 && (
          <>
            <Row label="While it counts"><Select label="Scene while it counts" value={settings.countFrom ?? ''} options={[['', 'The scene that is shown'], ...scenes.map((x) => [x.id, x.name] as const)]} onChange={(v) => setSettings({ countFrom: v || undefined })} /></Row>
            <Row label="Then"><Select label="Scene after the countdown" value={settings.countTo ?? ''} options={[['', 'Stay on that scene'], ...scenes.map((x) => [x.id, x.name] as const)]} onChange={(v) => setSettings({ countTo: v || undefined })} /></Row>
          </>
        )}
        <p className="hint">The stream begins at once with "Starting in" and the time, so viewers can come in. Start now in the bar ends it earlier.</p>
      </Section>
      <Section title="Pause">
        <Row label="Scene"><Select label="Scene for the pause" value={scenes.some((x) => x.id === settings.breakScene) ? settings.breakScene! : ''} options={[['', 'Ask the first time'], ...scenes.map((x) => [x.id, x.name] as const)]} onChange={(v) => setSettings({ breakScene: v || undefined })} /></Row>
        <SwitchRow label="Mute the microphone in a pause" on={settings.breakMute} onChange={(breakMute) => setSettings({ breakMute })} />
        <p className="hint">The Pause button is in the bar under the picture. While you are live it shows this scene, and Resume goes back to the scene from before. The stream itself goes on.</p>
      </Section>
      <Section title="Delay">
        <Row label="Viewers see it">
          <Select label="Delay of the stream" value={String(settings.delay)} options={DELAYS.map((d) => [String(d), d ? `${d} s later` : 'At once'] as const)} onChange={(v) => setSettings({ delay: DELAYS.find((d) => String(d) === v) ?? 0 })} />
        </Row>
        <p className="hint">For games, so nobody can use your screen to find you. Chat comes later too, so answers come late.</p>
      </Section>
      {keys && <Section title="Keys in every program">{keys}</Section>}
      {live.formats ? <FormatsPart live={live} /> : <><QualityPart live={live} /><ShapePart live={live} /></>}
            <Section title="Amount">
              <Row label="Megabits"><NumField label="Megabits a second" unit="Mbit/s" min={LEAST_MBIT} max={MOST_MBIT} step={0.5} value={settings.mbit ?? live.mbit} onChange={(mbit) => setSettings({ mbit, chosen: true })} /></Row>
              <p className="hint">{EFFECTS.liveBits} {live.formats ? 'Each format has what its size needs, until you give a number for all. ' : ''}It is sent to each platform{live.chosen.some((p) => limitOf(takesOf(p)) < MOST_MBIT) ? `. Now at most ${live.mbit}, because of the platforms` : ''}.</p>
              <div className="recview__acts"><Button onClick={onCopy}>Copy from recording</Button><Button onClick={onGive}>Copy to recording</Button></div>
            </Section>
      <Section title="Advanced" closed>
        {!live.formats && <><Row label="Resolution">
          <Select label="Resolution" value={String(settings.size ?? 0)} options={[['0', `As the quality (${sizeName(LOOKS[settings.quality].size)})`], ...LIVE_SIZES.map((v) => [String(v), sizeName(v)] as const)]} onChange={(v) => setSettings({ size: LIVE_SIZES.find((x) => String(x) === v), mbit: undefined, chosen: true })} />
        </Row>
        <p className="hint">{EFFECTS.liveSize}</p>
        {strict && <p className="hint">{strict.name} takes at most {sizeName(LIVE_SIZES.filter((x) => x <= tallestOf(takesOf(strict))).at(-1) ?? 720)}, so {sizeName(sent.size)} is sent.</p>}
        <Row label="Frames">
          <Segmented label="Frames a second" options={['auto', '30', '60']} value={settings.fps ? String(settings.fps) : 'auto'} render={(v) => (v === 'auto' ? `As the quality` : v)} onChange={(v) => setSettings({ fps: v === '30' ? 30 : v === '60' ? 60 : undefined, mbit: undefined, chosen: true })} />
        </Row>
        <p className="hint">{EFFECTS.liveFps}</p>
        </>}
        <Row label="Whole picture">
          <Segmented label="Seconds between whole pictures" options={['1', '2', '3', '4']} value={String(settings.whole)} render={(v) => `${v} s`} onChange={(v) => setSettings({ whole: Number(v) as 1 | 2 | 3 | 4 })} />
        </Row>
        <p className="hint">{EFFECTS.liveWhole}</p>
        <Row label="Encoder">
          <Segmented label="Encoder" options={['auto', 'processor']} value={settings.encoder} render={(v) => (v === 'auto' ? 'Automatic' : 'Processor')} onChange={(encoder) => setSettings({ encoder })} />
        </Row>
        <p className="hint">{EFFECTS.encoder}</p>
        <Row label="Aim for">
          <Segmented label="Aim for" options={['fast', 'quality']} value={settings.speed} render={(v) => (v === 'fast' ? 'Less delay' : 'Better picture')} onChange={(speed) => setSettings({ speed })} />
        </Row>
        <p className="hint">{!live.formats && `Sent now: ${sizeName(sent.size)}, ${sent.fps} frames, ${live.mbit} Mbit/s. `}{EFFECTS.speed}</p>
      </Section>
    </>
  );
}

function PlatformRow({ live, platform: p, busy, onEdit }: { live: Live_; platform: LivePlatform; busy: boolean; onEdit(): void }) {
  const line = live.lines[p.id];
  const about = aboutOf(p.kind, plugOf(p));
  if (busy && !line) return null;
  return (
    <div>
      <div className={`srcrow ${p.on ? '' : 'is-off'}`}>
        <button type="button" className="srcrow__name" title={p.name} disabled={busy} onClick={onEdit}><Icon name={about.icon} size={14} /><span>{p.name}</span></button>
        {line ? <span className={`caption livepanel__state is-${line.state}`}>{STATE[line.state]}</span> : !p.ready && <span className="caption">Key missing</span>}
        {busy ? line?.state === 'failed' && live.phase === 'live' && <IconButton icon="rotate" label={`Try ${p.name} again`} size={13} onClick={() => live.again(p.id)} />
          : <Switch label={`Go live on ${p.name}`} on={p.on} onChange={(on) => void live.savePlatform({ id: p.id, on })} />}
      </div>
      {live.formats && (p.on || line) && <FormatPick formats={live.formats} taker={live.takerOf(p)} busy={busy} />}
      {line?.why && line.state !== 'live' && <p className="hint recview__none">{WHY[line.why] ?? WHY.lost}.</p>}
      {line?.state === 'live' && about.after && <p className="hint recview__none">{about.after}</p>}
    </div>
  );
}

/** The window to add a platform or to change one: first which one, then everything that it needs. */
function PlatformDialog({ live, old, onClose }: { live: Live_; old?: LivePlatform; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [{ kind, plug }, setPick] = useState<{ kind: Kind; plug?: PluginPlatform }>(() => (old ? { kind: old.kind, plug: plugOf(old) } : { kind: 'youtube' }));
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close(); }, []);
  const extra = offered('platforms');
  return (
    <dialog ref={box} className="dialog" aria-label={old ? `Change ${old.name}` : 'Add a platform'} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dialog__box">
        <header className="dialog__head"><h2>{old ? `Change ${old.name}` : 'Add a platform'}</h2><IconButton icon="x" label="Close without saving" size={16} onClick={onClose} /></header>
        {!old && (
          <div className="cards cards--3" role="radiogroup" aria-label="Platform">
            {KIND_LIST.map((k) => <PlatformCard key={k} icon={KINDS[k].icon} name={KINDS[k].name} on={!plug && kind === k} onPick={() => setPick({ kind: k })} />)}
            {extra.map((x) => <PlatformCard key={x.id} icon="plugin" name={x.name} on={plug?.id === x.id} onPick={() => setPick({ kind: 'other', plug: x })} />)}
          </div>
        )}
        <PlatformForm key={plug?.id ?? kind} live={live} kind={kind} old={old} plug={plug} onClose={onClose} />
      </div>
    </dialog>
  );
}

function PlatformCard({ icon, name, on, onPick }: { icon: string; name: string; on: boolean; onPick(): void }) {
  return <button type="button" role="radio" aria-checked={on} className={`card-btn ${on ? 'is-active' : ''}`} onClick={onPick}><Icon name={icon} size={20} />{name}</button>;
}

function PlatformForm({ live, kind, old, plug, onClose }: { live: Live_; kind: Kind; old?: LivePlatform; plug?: PluginPlatform; onClose(): void }) {
  const about = aboutOf(kind, plug);
  const [server, setServer] = useState(old?.server ?? about.server ?? '');
  const [key, setKey] = useState('');
  const [name, setName] = useState(old?.name ?? about.name);
  const [bad, setBad] = useState<keyof typeof BAD | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const wrong = await live.savePlatform({ id: old?.id, kind, name: name.trim() || about.name, server, key: key || undefined, on: true });
    setSaving(false);
    if (wrong) setBad(wrong as keyof typeof BAD); else onClose();
  };
  return (
    <form className="livepanel__form" aria-label={`${old ? 'Change' : 'Add'} ${about.name}`} onSubmit={(e) => { e.preventDefault(); if (server && (key || old?.ready)) void save(); }}>
      {!old?.ready && <ol className="hint">{about.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {kind !== 'other' && <Button icon="popout" onClick={() => window.desktop!.livePage(kind)}>Open {about.name}</Button>}
      <Row label="Name"><input className="textline" aria-label="Name" placeholder={about.name} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Row>
      {!about.server && <Row label="Address"><input className="textline" aria-label="Address" placeholder="rtmps://…" value={server} spellCheck={false} onChange={(e) => { setServer(e.target.value); setBad(null); }} /></Row>}
      <Row label="Stream key"><input className="textline" type="password" autoComplete="off" aria-label="Stream key" placeholder={old?.ready ? 'Saved. Paste a new one' : 'Paste it here'} value={key} onChange={(e) => { setKey(e.target.value); setBad(null); }} /></Row>
      <p className="hint">Never show this key to anybody. {kind === 'instagram' ? 'It is good for one stream and is not kept.' : 'It is kept encrypted on this computer.'}</p>
      {bad && <Note bad className="livepanel__tip" role="alert">{BAD[bad]}.</Note>}
      <div className="dialog__foot">
        {old && <Button variant="danger" icon="trash" onClick={() => { void live.removePlatform(old.id); onClose(); }}>Remove</Button>}
        <span className="grow" />
        <Button onClick={onClose}>Cancel</Button>
        <button type="submit" className="btn btn--primary" disabled={saving || !server.trim() || !(key.trim() || old?.ready)}>Save</button>
      </div>
    </form>
  );
}
