// Where the stream goes, and how good it is. In words that need no knowledge.
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { Note, Button, IconButton, MenuItem, NumField, Pop, Row, Section, Segmented, Switch, SwitchRow } from '../../editor/ui';
import type { LivePlatform } from '../../platform/desktop';
import { LEAST_MBIT, LIVE_QUALITIES, LOOKS, MOST_MBIT } from './advice';
import { KIND_LIST, KINDS, LIMIT, WHY, type Kind } from './platforms';
import type { Live_ } from './useLive';

const STATE = { connecting: 'Connecting', live: 'Live', again: 'Trying again', failed: 'Failed' };
const BAD = { server: 'This address does not work. It begins with rtmp:// or rtmps://', key: 'This key does not look right. It has no spaces', failed: 'It could not be saved' };

/** `onCopy`: takes the settings of the recording. False: they were lowered. `onGive`: the other way. */
/** `onMore`: opens the page Live of the settings. */
export function LivePanel({ live, onMore }: { live: Live_; onMore(): void }) {
  const { platforms, phase } = live;
  const [form, setForm] = useState<{ kind: Kind; old?: LivePlatform } | null>(null);
  const busy = phase !== 'off';
  return (
    <section className="recview__side livepanel" aria-label="Go live">
      <header className="screen__head"><h2>Where to</h2><span className="grow" />
        {!busy && <Pop label="Add a platform" button={<><Icon name="plus" size={14} />Add</>}>{KIND_LIST.map((k) => <MenuItem key={k} icon={KINDS[k].icon} onClick={() => setForm({ kind: k })}>{KINDS[k].name}</MenuItem>)}</Pop>}
      </header>
      <div className="livepanel__body">
        <div className="livepanel__list">
          {!platforms.length && !form && <p className="hint recview__none">Add YouTube, Instagram or another platform. You can be live on several at once.</p>}
          {platforms.map((p) => <PlatformRow key={p.id} live={live} platform={p} busy={busy} onEdit={() => setForm({ kind: p.kind, old: p })} />)}
        </div>
        {form && !busy && <PlatformForm key={form.old?.id ?? form.kind} live={live} kind={form.kind} old={form.old} onClose={() => setForm(null)} />}
        {!busy && (
          <>
            <QualityPart live={live} />
            <ShapePart live={live} />
            <div className="recview__acts"><Button icon="settings" onClick={onMore}>More live settings</Button></div>
          </>
        )}
      </div>
    </section>
  );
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
                <Button icon="speed" disabled={checking} title="Encodes a short test picture, then sends test data to speed.cloudflare.com. Nothing of yours is in it" onClick={() => void live.check()}>{checking ? 'Checking, about 10 seconds…' : checked ? 'Check again' : 'Check my internet'}</Button>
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
export function LiveSettings({ live, onCopy, onGive }: { live: Live_; onCopy(): void; onGive(): void }) {
  const { settings, setSettings } = live;
  return (
    <>
      <Section title="Keep a recording">
        <Segmented label="Keep a recording" options={['ask', 'always', 'never']} value={settings.keep} render={(v) => (v === 'ask' ? 'Ask each time' : v === 'always' ? 'Always' : 'Never')} onChange={(keep) => setSettings({ keep })} />
        <p className="hint">A recording has every source on its own layer, as in Record, so you can edit the stream afterwards. Without it, going live is light work for the computer.</p>
      </Section>
      <QualityPart live={live} />
      <ShapePart live={live} />
            <Section title="Amount">
              <Row label="Megabits"><NumField label="Megabits a second" unit="Mbit/s" min={LEAST_MBIT} max={MOST_MBIT} step={0.5} value={settings.mbit ?? LOOKS[settings.quality].mbit} onChange={(mbit) => setSettings({ mbit, chosen: true })} /></Row>
              <p className="hint">More is sharper, but needs faster internet. It is sent to each platform{live.chosen.some((p) => LIMIT[p.kind] < MOST_MBIT) ? `. Now at most ${live.mbit}, because of the platforms` : ''}.</p>
              <div className="recview__acts"><Button onClick={onCopy}>Copy from recording</Button><Button onClick={onGive}>Copy to recording</Button></div>
            </Section>
    </>
  );
}

function PlatformRow({ live, platform: p, busy, onEdit }: { live: Live_; platform: LivePlatform; busy: boolean; onEdit(): void }) {
  const line = live.lines[p.id];
  const about = KINDS[p.kind];
  if (busy && !line) return null;
  return (
    <div>
      <div className={`srcrow ${p.on ? '' : 'is-off'}`}>
        <button type="button" className="srcrow__name" title={p.name} disabled={busy} onClick={onEdit}><Icon name={about.icon} size={14} /><span>{p.name}</span></button>
        {line ? <span className={`caption livepanel__state is-${line.state}`}>{STATE[line.state]}</span> : !p.ready && <span className="caption">Key missing</span>}
        {busy ? line?.state === 'failed' && live.phase === 'live' && <IconButton icon="rotate" label={`Try ${p.name} again`} size={13} onClick={() => live.again(p.id)} />
          : <Switch label={`Go live on ${p.name}`} on={p.on} onChange={(on) => void live.savePlatform({ id: p.id, on })} />}
      </div>
      {line?.why && line.state !== 'live' && <p className="hint recview__none">{WHY[line.why] ?? WHY.lost}.</p>}
      {line?.state === 'live' && about.after && <p className="hint recview__none">{about.after}</p>}
    </div>
  );
}

function PlatformForm({ live, kind, old, onClose }: { live: Live_; kind: Kind; old?: LivePlatform; onClose(): void }) {
  const about = KINDS[kind];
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
      <span className="caption">{old ? old.name : about.name}</span>
      <ol className="hint">{about.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {kind !== 'other' && <Button icon="popout" onClick={() => window.desktop!.livePage(kind)}>Open {about.name}</Button>}
      {kind === 'other' && <input className="textline" aria-label="Name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}
      {!about.server && <input className="textline" aria-label="Address" placeholder="Address, like rtmps://…" value={server} spellCheck={false} onChange={(e) => { setServer(e.target.value); setBad(null); }} />}
      <input className="textline" type="password" autoComplete="off" aria-label="Stream key" placeholder={old?.ready ? 'Stream key is saved. Paste a new one' : 'Stream key'} value={key} onChange={(e) => { setKey(e.target.value); setBad(null); }} />
      <p className="hint">Never show this key to anybody. {kind === 'instagram' ? 'It is good for one stream and is not kept.' : 'It is kept encrypted on this computer.'}</p>
      {bad && <Note bad className="livepanel__tip" role="alert">{BAD[bad]}.</Note>}
      <div className="recview__acts">
        <button type="submit" className="btn btn--soft" disabled={saving || !server.trim() || !(key.trim() || old?.ready)}>Save</button>
        <Button onClick={onClose}>Cancel</Button>
        {old && <Button variant="danger" icon="trash" onClick={() => { void live.removePlatform(old.id); onClose(); }}>Remove</Button>}
      </div>
    </form>
  );
}
