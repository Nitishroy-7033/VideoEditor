// Everything to choose and to follow an export: the panels of the Export screen, also used by the export window and on the phone.
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import type { Able } from '../engine/exporter';
import { logText, type Finished, type Job } from '../engine/queue';
import {
  bitsText, canClear, CODEC_NAME, fileSize, fitted, KINDS, LUFS, ownClips, partsOf, PRESETS, presetOf, rangeOf, setRange, shortFor, sizeText, SHORTS, SOUND_BITS, SOUND_NAME, spanText, videoBits, wantedRatio,
  type Codec, type Encoder, type Kind, type Output, type SoundCodec, type What,
} from '../model/output';
import { endOf, sceneSize } from '../model/project';
import { addExport, addSeveral, keepPresets, outputFor, timeFor, useOutput, useOwnPresets, useQueue, useShown } from './exports';
import { saveSound } from './audioTools';
import { ShapeRow } from './reframe';
import { shapeOf } from '../model/reframe';
import { subtitleTracks } from '../model/subtitles';
import { EFFECTS } from '../features/output';
import { getPlatform } from '../platform';
import { PRESET_TILES } from '../data/catalog';
import { Note, Button, IconButton, NumField, Pop, Row, Section, Segmented, Select, SwitchRow } from './ui';
import { tc, type Editor } from './useEditor';

export const SIZES = ['480', '720', '1080', '1440', '2160'] as const;
export const SIZE_NAME = { 480: 'Small', 720: 'HD', 1080: 'Full HD', 1440: '2K', 2160: '4K' };
export const RATES = ['24', '30', '60'] as const;
export const QUALITIES = ['small', 'good', 'best'] as const;
export const QUALITY_NAME = { small: 'Small file', good: 'Good', best: 'Best' };

/* ---------- Choosing ---------- */

/** The colored tile of a ready-made export. Its color is content, from the catalog. */
function PresetTile({ id }: { id: string }) {
  const tile = PRESET_TILES[id] ?? PRESET_TILES.custom;
  return <span className="preset__tile" style={{ background: tile.color }}><Icon name={tile.icon} size={13} /></span>;
}

/** What this device can write. Null until it is known. */
function useAble(ratio: string, o: Output): Able | null {
  const [able, setAble] = useState<Able | null>(null);
  const { kind, codec, short, fps } = o;
  useEffect(() => {
    let there = true;
    void import('../engine/exporter').then((m) => m.whatWorks(ratio, { ...o, bits: 0 })).then((a) => { if (there) setAble(a); }, () => {});
    return () => { there = false; };
  }, [ratio, kind, codec, short, fps]);
  return able;
}

const KIND_IDS = Object.keys(KINDS) as Kind[];
const SIZE_OPTIONS = [...SIZES.map((v) => [v, `${SIZE_NAME[v]} · ${v}`] as const), ['own', 'Own size']] as const;
const RATE_OPTIONS = [...['24', '25', '30', '50', '60'].map((v) => [v, `${v} a second`] as const), ['own', 'Own number']] as const;
const ENCODERS: Record<Encoder, string> = { auto: 'Automatic', graphics: 'Graphics card', processor: 'Processor' };
const LUFS_NAME: Record<(typeof LUFS)[number], string> = { 0: 'As it is', [-14]: '−14 LUFS · web video', [-16]: '−16 LUFS · podcast', [-23]: '−23 LUFS · television' };

/** What the video will be, from the ready-made choice to the two buttons. `onNow` gets the jobs of "Export now". */
export function ExportForm({ ed, onNow }: { ed: Editor; onNow?(ids: string[]): void }) {
  const { project, media } = ed;
  const [wish, set] = useOutput(ed);
  const shape = shapeOf(project, wish);
  const able = useAble(shape, wish);
  const mine = useOwnPresets();
  const [own, setOwn] = useState({ size: false, rate: false });
  const [asking, setAsking] = useState(false);

  const works = (c: Codec) => !able || able.codecs.includes(c);
  const codecs = KINDS[wish.kind].codecs.filter(works);
  // The export would take the first one that works, so it is shown like that.
  const o = codecs.length && !codecs.includes(wish.codec) ? fitted({ ...wish, codec: codecs[0] }) : wish;
  const kinds = KIND_IDS.filter((k) => KINDS[k].codecs.some(works));
  const [w, h] = sceneSize(shape, o.short);
  const preset = presetOf(o);
  const ratio = wantedRatio({ ...project, ratio: shape }, preset);

  const parts = partsOf(project, ed.exportWhat, ed.selection);
  const seconds = parts.reduce((n, p) => n + p.to - p.from, 0);
  const longest = Math.max(0, ...parts.map((p) => p.to - p.from));
  const lost = new Set(parts.flatMap((p) => p.project.items.filter((i) => i.at < p.to && endOf(i) > p.from)).filter((i) => i.media && !media.find((m) => m.id === i.media)?.url).map((i) => i.name)).size;
  const cannot = !!able && !codecs.length;
  // The largest clip decides how many pixels there are. Text and shapes are sharp in every size.
  const files = new Set(project.items.filter((i) => i.type === 'video' || i.type === 'image').map((i) => i.media));
  const finest = Math.max(0, ...media.filter((m) => files.has(m.id)).map((m) => Math.min(m.width, m.height)));
  const upscaled = finest > 0 && o.short > finest * 1.15;
  const size = fileSize(shape, o, seconds);
  const takes = timeFor(w * h * o.fps * seconds, o.codec);
  const ownSize = own.size || !SIZES.some((v) => Number(v) === o.short);
  const ownRate = own.rate || !RATE_OPTIONS.some(([v]) => Number(v) === o.fps);

  const add = async (now: boolean) => {
    setAsking(true);
    const ids = await addExport(ed, now);
    setAsking(false);
    if (now && ids.length) onNow?.(ids);
  };

  return (
    <div className="exportform">
      <Row label="Preset">
        <Pop label="Preset" className="chipbtn preset__btn" button={<><PresetTile id={preset.id} /><span className="grow ellipsis">{preset.full}</span></>}>
          {PRESETS.map((x) => (
            <button key={x.id} type="button" role="menuitemradio" aria-checked={x === preset} className={`preset__item ${x === preset ? 'is-active' : ''}`} onClick={() => { setOwn({ size: false, rate: false }); set({ ...x.set, preset: x.id, ratio: '' }); }}>
              <PresetTile id={x.id} /><span className="grow">{x.full}</span><span className="preset__ratio">{x.ratios[0] ?? 'Any'}</span>
            </button>
          ))}
        </Pop>
      </Row>
      {ratio && (
        <div className="note exportform__fit">
          <span>{preset.full} is {ratio}, your project is {project.ratio}.</span>
          <Button icon="crop" onClick={() => set({ ratio })}>Only this video in {ratio}</Button>
          <Button icon="ratio" onClick={() => { set({ ratio: '' }); ed.change((p) => ({ ...p, ratio })); }}>Change to {ratio}</Button>
        </div>
      )}
      {!!preset.most && longest > preset.most + 0.05 && <Note>{preset.full} takes up to {preset.most >= 120 ? `${preset.most / 60} minutes` : `${preset.most} seconds`}. This is {tc(longest, false)}.</Note>}

      <OwnPresets o={o} list={mine} set={(next) => { setOwn({ size: false, rate: false }); set(next); }} />
      <WhatRow ed={ed} />
      <ShapeRow ed={ed} o={o} set={set} />

      <div className="grid2">
        <Row label="File"><Select label="Kind of file" value={o.kind} options={kinds.map((k) => [k, KINDS[k].name] as const)} onChange={(v) => set({ kind: v as Kind })} /></Row>
        <Row label="Codec"><Select label="Codec" value={o.codec} options={codecs.map((c) => [c, CODEC_NAME[c]] as const)} onChange={(v) => set({ codec: v as Codec })} /></Row>
        <Row label="Size"><Select label="Size" value={ownSize ? 'own' : String(o.short)} options={SIZE_OPTIONS} onChange={(v) => { setOwn({ ...own, size: v === 'own' }); if (v !== 'own') set({ short: Number(v), bits: 0 }); }} /></Row>
        <Row label="Frames"><Select label="Frames a second" value={ownRate ? 'own' : String(o.fps)} options={RATE_OPTIONS} onChange={(v) => { setOwn({ ...own, rate: v === 'own' }); if (v !== 'own') set({ fps: Number(v) }); }} /></Row>
      </div>
      {ownSize && (
        <div className="grid2">
          <NumField label="Width" unit="wide" min={SHORTS[0]} max={7680} step={2} value={w} onChange={(v) => set({ short: shortFor(shape, 'width', v), bits: 0 })} />
          <NumField label="Height" unit="high" min={SHORTS[0]} max={7680} step={2} value={h} onChange={(v) => set({ short: shortFor(shape, 'height', v), bits: 0 })} />
        </div>
      )}
      {ownRate && <NumField label="Own frames a second" unit="frames a second" min={1} max={120} value={o.fps} onChange={(fps) => set({ fps })} />}
      {finest > 0 && <button type="button" className="link" onClick={() => void asTheClips(ed).then((like) => { if (like) { setOwn({ size: false, rate: false }); set({ ...like, bits: 0 }); } })}>Size and frames as the clips</button>}
      {upscaled && <p className="hint" role="note">Your best clip has {finest} lines. A larger video is not sharper, only a larger file.</p>}
      <Row label="Quality"><Segmented label="Quality" options={QUALITIES} value={o.bits ? ('' as 'good') : o.quality} onChange={(quality) => set({ quality, bits: 0 })} render={(v) => QUALITY_NAME[v]} /></Row>
      <p className="hint">{EFFECTS.quality}</p>
      {canClear(o.kind, o.codec) && (
        <>
          <SwitchRow label="No background" on={o.clear} onChange={(clear) => set({ clear })} />
          {o.clear && <p className="hint">What no clip covers is see-through, to put it over another video. Many players show it black.</p>}
        </>
      )}
      {subtitleTracks(project).length > 0 && (
        <Row label="Subtitle files"><Select label="Subtitle files" value={o.subs} options={[['', 'Only in the picture'], ['srt', 'Also as SRT'], ['vtt', 'Also as WebVTT'], ['ass', 'Also as ASS']]} onChange={(v) => set({ subs: v as Output['subs'] })} /></Row>
      )}
      <Advanced o={o} set={set} able={able} ratio={shape} />
      <Several ed={ed} ready={parts.length > 0 && !asking} onNow={onNow} />
      {parts.length > 0 && <Estimate o={o} ratio={shape} size={size} takes={takes} quality={upscaled ? 'As good as the clips' : QUALITY_NAME[o.quality]} />}

      <div className="exportform__end">
        {parts.length > 0 && <p className="dialog__facts">{parts.length > 1 && `${parts.length} files · `}{KINDS[o.kind].name} · {CODEC_NAME[o.codec]} · {w} × {h} · {tc(seconds, false)} · up to {sizeText(size)}</p>}
        {cannot && <Note bad>This device cannot make a video of this size. Choose a smaller one.</Note>}
        {lost > 0 && <Note>{lost} file{lost > 1 ? 's are' : ' is'} missing, so {lost > 1 ? 'they' : 'it'} will not be in the video.</Note>}
        {ed.studio.waiting > 0 && <Note>{ed.studio.waiting === 1 ? 'One clip still waits' : `${ed.studio.waiting} clips still wait`} for the original of the phone. Now the video would have the live quality there.</Note>}
        <div className="grid2">
          <Button icon="plus" disabled={!parts.length || cannot || asking} onClick={() => void add(false)}>Add to queue</Button>
          <Button icon="export" variant="primary" disabled={!parts.length || cannot || asking} onClick={() => void add(true)}>Export now</Button>
        </div>
      </div>
    </div>
  );
}

/** The size and the pictures a second of the largest clip, read from its file. */
async function asTheClips(ed: Editor): Promise<Partial<Output> | null> {
  const used = new Set(ed.project.items.map((i) => i.media));
  const [best] = ed.media.filter((m) => used.has(m.id) && m.kind !== 'audio' && m.url).sort((a, b) => Math.min(b.width, b.height) - Math.min(a.width, a.height));
  if (!best) return null;
  const short = Math.round(Math.min(best.width, best.height) / 2) * 2;
  if (best.kind !== 'video') return { short };
  try {
    const { openInput } = await import('../engine/files');
    const input = await openInput(best);
    const track = await input.getPrimaryVideoTrack();
    const rate = (await track?.computePacketStats(120))?.averagePacketRate ?? 0;
    input.dispose();
    return rate ? { short, fps: Math.min(120, Math.max(1, Math.round(rate))) } : { short };
  } catch { return { short }; }
}

/** Choices of one's own, kept for every project. */
function OwnPresets({ o, list, set }: { o: Output; list: ReturnType<typeof useOwnPresets>; set(next: Output): void }) {
  const [name, setName] = useState('');
  const save = () => { const as = name.trim(); if (!as) return; keepPresets([...list.filter((x) => x.name !== as), { name: as, set: { ...o, preset: 'custom' } }]); setName(''); };
  return (
    <Section title="Own choices" closed>
      {list.map((x) => (
        <div key={x.name} className="langrow">
          <button type="button" className="langrow__name" onClick={() => set(x.set)}><b>{x.name}</b><small>{KINDS[x.set.kind].name}, {CODEC_NAME[x.set.codec]}, {x.set.short}, {x.set.fps} a second{x.set.ratio ? `, ${x.set.ratio}` : ''}</small></button>
          <IconButton icon="trash" label={`Delete ${x.name}`} size={14} onClick={() => keepPresets(list.filter((y) => y !== x))} />
        </div>
      ))}
      <div className="subs__save"><input className="textline" aria-label="Name of the choices" placeholder="Name of these choices" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} /><Button disabled={!name.trim()} onClick={save}>Save</Button></div>
    </Section>
  );
}

/** One project for many places: a video for each, all with their own choices. */
function Several({ ed, ready, onNow }: { ed: Editor; ready: boolean; onNow?(ids: string[]): void }) {
  const mine = useOwnPresets();
  const [ids, setIds] = useState<string[]>([]);
  const all = [...PRESETS.filter((x) => x.id !== 'custom').map((x) => [x.id, x.full] as const), ...mine.map((x) => [`own:${x.name}`, x.name] as const)];
  const chosen = ids.filter((id) => all.some(([x]) => x === id));
  const add = async (now: boolean) => { const made = await addSeveral(ed, chosen, now); if (made.length) setIds([]); if (now && made.length) onNow?.(made); };
  return (
    <Section title="Several places at once" closed>
      <div className="exportform__places">
        {all.map(([id, name]) => <button key={id} type="button" className={`chip ${chosen.includes(id) ? 'is-active' : ''}`} aria-pressed={chosen.includes(id)} onClick={() => setIds(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id])}>{name}</button>)}
      </div>
      {chosen.map((id) => { const o = outputFor(ed, id); return o && <p key={id} className="hint">{all.find(([x]) => x === id)![1]}: {sceneSize(shapeOf(ed.project, o), o.short).join(' × ')}, {CODEC_NAME[o.codec]}</p>; })}
      <div className="grid2">
        <Button disabled={!ready || !chosen.length} onClick={() => void add(false)}>Add {chosen.length || ''} to queue</Button>
        <Button disabled={!ready || !chosen.length} onClick={() => void add(true)}>Make {chosen.length || ''} now</Button>
      </div>
    </Section>
  );
}

/** What to expect. All of it is a guess, and says so. */
function Estimate({ o, ratio, size, takes, quality }: { o: Output; ratio: string; size: number; takes: number | null; quality: string }) {
  const [free, setFree] = useState<number | null>(null);
  useEffect(() => { let there = true; void getPlatform().free?.().then((n) => { if (there) setFree(n); }, () => {}); return () => { there = false; }; }, []);
  const facts: [string, string][] = [
    ['Size', `about ${sizeText(size)}`], ['Takes', takes ? `about ${spanText(takes)}` : 'known after the first export'], ['Picture', bitsText(videoBits(ratio, o))],
    ['Sound', o.silent ? 'none' : o.sound === 'pcm-s16' ? 'no loss' : `${o.soundBits} kbit/s`], ['Quality', quality], ...(free ? [['Free on the disk', sizeText(free)] as [string, string]] : []),
  ];
  return (
    <Section title="Estimate" closed>
      <dl className="exportform__facts">{facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {free !== null && size > free && <Note bad>This may not fit on the disk.</Note>}
    </Section>
  );
}

const WHATS = ['all', 'range', 'clips'] as const satisfies readonly What[];
const WHAT_NAME: Record<What, string> = { all: 'Everything', range: 'Range', clips: 'Clips' };

function WhatRow({ ed }: { ed: Editor }) {
  const { project, exportWhat: what } = ed;
  const range = rangeOf(project);
  const clips = ownClips(project, ed.selection).length;
  const move = (side: 'from' | 'to') => (v: number) => ed.change((p) => setRange(p, side, v), 'range');
  return (
    <Row label="What">
      <Segmented label="What to export" options={WHATS} value={what} onChange={ed.setExportWhat} render={(v) => WHAT_NAME[v]} />
      {what === 'range' && range && (
        <div className="exportform__range">
          <IconButton icon="rangeIn" label="Start at the playhead (I)" size={15} onClick={() => ed.markRange('from')} />
          <NumField label="Start of the range" unit="s" step={0.1} min={0} max={ed.total} value={range.from} onChange={move('from')} />
          <IconButton icon="rangeOut" label="End at the playhead (O)" size={15} onClick={() => ed.markRange('to')} />
          <NumField label="End of the range" unit="s" step={0.1} min={0} max={ed.total} value={range.to} onChange={move('to')} />
          <button type="button" className="link" onClick={ed.dropRange}>Clear</button>
        </div>
      )}
      {what === 'range' && !range && <p className="hint">No range is set, so everything is exported.</p>}
      {what === 'clips' && <p className="hint">{clips ? `${clips === 1 ? 'One file' : `${clips} files, one for each clip`}, with only that clip in the picture.` : 'Select video, picture or text clips on the timeline.'}</p>}
    </Row>
  );
}

function Advanced({ o, set, able, ratio }: { o: Output; set(patch: Partial<Output>): void; able: Able | null; ratio: string }) {
  const auto = videoBits(ratio, o, 0);
  const encoders = able?.encoders ?? ['auto'];
  const sounds = KINDS[o.kind].sounds.filter((s) => !able || able.sounds.includes(s));
  return (
    <Section title="Advanced" closed>
      <Row label="Bits for the picture">
        <Select label="Bits for the picture" value={o.bits ? 'own' : 'auto'} options={[['auto', `Automatic · ${bitsText(auto)}`], ['own', 'Own number']]} onChange={(v) => set({ bits: v === 'own' ? Math.max(0.1, Math.round(auto / 1e5) / 10) : 0 })} />
        {o.bits > 0 && <NumField label="Own bits for the picture" unit="Mbit/s" min={0.1} max={400} step={0.5} value={o.bits} onChange={(bits) => set({ bits })} />}
        <p className="hint">{EFFECTS.bits}</p>
        <Segmented label="Bits over time" options={['variable', 'constant'] as const} value={o.constant ? 'constant' : 'variable'} onChange={(v) => set({ constant: v === 'constant' })} render={(v) => (v === 'constant' ? 'Always the same' : 'As needed')} />
        <p className="hint">{EFFECTS.steady}</p>
      </Row>
      <div className="grid2">
        <Row label="Key frame every"><NumField label="Key frame every" unit="s" min={0.5} max={10} step={0.5} value={o.keySeconds} onChange={(keySeconds) => set({ keySeconds })} /></Row>
        {encoders.length > 1 && <Row label="Made by"><Select label="Made by" value={encoders.includes(o.encoder) ? o.encoder : 'auto'} options={encoders.map((e) => [e, ENCODERS[e]] as const)} onChange={(v) => set({ encoder: v as Encoder })} /></Row>}
        <Row label="Sound"><Select label="Sound codec" value={sounds.includes(o.sound) ? o.sound : sounds[0]} options={sounds.map((s) => [s, SOUND_NAME[s]] as const)} onChange={(v) => set({ sound: v as SoundCodec })} /></Row>
        {o.sound !== 'pcm-s16' && <Row label="Bits for the sound"><Select label="Bits for the sound" value={String(o.soundBits)} options={SOUND_BITS[o.sound].map((b) => [String(b), `${b} kbit/s`] as const)} onChange={(v) => set({ soundBits: Number(v) })} /></Row>}
      </div>
      <p className="hint">Key frame. {EFFECTS.whole}</p>
      {encoders.length > 1 && <p className="hint">Made by. {EFFECTS.encoder}</p>}
      <p className="hint">Bits for the sound. {EFFECTS.sound}</p>
      {o.codec === 'avc' && <Row label="Profile"><Select label="Profile" value={o.profile} options={[['auto', 'Automatic'], ['high', 'High · best picture'], ['main', 'Main · older devices'], ['base', 'Baseline · very old devices']]} onChange={(v) => set({ profile: v as Output['profile'] })} /></Row>}
      <SwitchRow label="Faster, a little less good" on={o.fast} onChange={(fast) => set({ fast })} />
      <p className="hint">Color: Rec. 709, 8 bit, for every screen. HDR is not offered, because the picture is made in 8 bit.</p>
      <SwitchRow label="Sound in the video" on={!o.silent} onChange={(on) => set({ silent: !on })} />
      <Segmented label="Channels" options={['stereo', 'mono'] as const} value={o.mono ? 'mono' : 'stereo'} onChange={(v) => set({ mono: v === 'mono' })} render={(v) => (v === 'mono' ? 'Mono' : 'Stereo')} />
      {o.sound !== 'opus' && <Segmented label="Sample rate" options={['44100', '48000'] as const} value={String(o.rate) as '48000'} onChange={(v) => set({ rate: Number(v) as Output['rate'] })} render={(v) => (v === '44100' ? '44.1 kHz' : '48 kHz')} />}
      <Row label="Loudness">
        <Select label="Loudness" value={String(o.lufs)} options={LUFS.map((l) => [String(l), LUFS_NAME[l]] as const)} onChange={(v) => set({ lufs: Number(v) as Output['lufs'] })} />
        {o.lufs !== 0 && <p className="hint">The whole video is made that loud. The preview stays as it is.</p>}
      </Row>
    </Section>
  );
}

export function ExportPanel({ ed, onNow }: { ed: Editor; onNow?(): void }) {
  return (
    <div className="screen">
      <header className="screen__head"><h2>Export video</h2></header>
      <div className="exportpanel">
        <ExportForm ed={ed} onNow={onNow} />
        <h3 className="caption">Also save</h3>
        <div className="grid2">
          <Button icon="camera" disabled={!ed.total} onClick={() => void ed.snapshot()}>This picture</Button>
          <Button icon="captions" disabled={!ed.project.items.some((i) => i.caption)} onClick={ed.saveCaptions}>Captions</Button>
          <Button icon="music" disabled={!ed.total || !!ed.working} onClick={() => void saveSound(ed, null, 'mp3', 'best')}>Sound as MP3</Button>
          <Button icon="music" disabled={!ed.total || !!ed.working} onClick={() => void saveSound(ed, null, 'wav', 'best')}>Sound as WAV</Button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Following ---------- */

export const Bar = ({ job }: { job: Job }) => <progress className="dialog__bar" value={job.done} max={1} aria-label={`Progress of ${job.name}`} />;
/** Like "43% · about 12 s left · 58 frames a second". */
export const progressText = (job: Job) =>
  [`${Math.floor(job.done * 100)}%`, job.state === 'paused' ? 'paused' : job.left !== null && `about ${spanText(job.left)} left`, job.state === 'working' && job.speed >= 1 && `${Math.round(job.speed)} frames a second`].filter(Boolean).join(' · ');

/** One line with its buttons. The log opens below it. */
function Entry({ name, log, buttons, children }: { name: string; log?: string; buttons: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <li className="job">
      <div className="job__head">
        <b className="ellipsis" title={name}>{name}</b>
        {log && <IconButton icon="log" label="Log" size={14} active={open} onClick={() => { setOpen(!open); setCopied(false); }} />}
        {buttons}
      </div>
      {children}
      {open && log && (
        <div className="job__log">
          <pre>{log}</pre>
          <button type="button" className="link" onClick={() => void navigator.clipboard.writeText(log).then(() => setCopied(true), () => {})}><Icon name="copy" size={12} /> {copied ? 'Copied' : 'Copy'}</button>
        </div>
      )}
    </li>
  );
}

function JobRow({ job, first }: { job: Job; first: boolean }) {
  const queue = useQueue();
  const { state } = job;
  const over = state === 'failed' || state === 'stopped';
  const busy = state === 'working' || state === 'paused';
  return (
    <Entry name={job.name} log={job.log.length ? logText(job) : undefined} buttons={(
      <>
        {state === 'working' && <IconButton icon="pause" label="Pause" size={14} onClick={() => queue.pause()} />}
        {state === 'paused' && <IconButton icon="play" label="Continue" size={14} onClick={() => queue.resume()} />}
        {state === 'waiting' && <IconButton icon="up" label="Move up" size={14} disabled={first} onClick={() => queue.up(job.id)} />}
        {over && <IconButton icon="rotate" label="Try again" size={14} onClick={() => void queue.retry(job.id)} />}
        <IconButton icon="x" label={busy ? 'Cancel' : 'Remove'} size={14} onClick={() => (busy ? queue.cancel(job.id) : queue.remove(job.id))} />
      </>
    )}>
      {busy && <Bar job={job} />}
      <p className={`hint ${state === 'failed' ? 'is-bad' : ''}`} role={busy ? 'status' : state === 'failed' ? 'alert' : undefined}>
        {busy ? progressText(job) : state === 'waiting' ? `Waiting · ${tc(job.part.to - job.part.from, false)}` : state === 'stopped' ? 'Cancelled' : `Not made: ${job.error}`}
      </p>
    </Entry>
  );
}

const clock = (at: number) => {
  const day = new Date(at);
  const time = day.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return day.toDateString() === new Date().toDateString() ? time : `${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
};

function DoneRow({ done }: { done: Finished }) {
  const queue = useQueue();
  return (
    <Entry name={done.name} log={done.log} buttons={(
      <>
        {queue.canReveal(done.id) && <IconButton icon="folder" label="Show in folder" size={14} onClick={() => queue.reveal(done.id)} />}
        <IconButton icon="x" label="Take off the list" size={14} onClick={() => queue.forget(done.id)} />
      </>
    )}>
      <p className="hint" title={done.place}>{sizeText(done.size)} · {tc(done.seconds, false)} · made in {spanText(done.took)} · {clock(done.at)}</p>
      {done.warnings > 0 && <p className="hint job__warn">Not everything went as chosen. See the log.</p>}
    </Entry>
  );
}

export function QueueList() {
  const queue = useQueue();
  const first = queue.waiting[0];
  return <ul className="jobs">{queue.jobs.map((j) => <JobRow key={j.id} job={j} first={j === first} />)}</ul>;
}

/** Starts the jobs that wait. Not there while they run by themselves. */
export function StartQueue() {
  const queue = useQueue();
  return queue.waiting.length > 0 && !queue.going ? <Button icon="play" onClick={() => queue.start()}>Start</Button> : null;
}

export function QueuePanel() {
  const queue = useQueue();
  useShown();
  return (
    <div className="screen">
      <header className="screen__head"><h2>Queue</h2><StartQueue /></header>
      {!queue.jobs.length && !queue.finished.length && <p className="screen__none">Your exports are listed here. Add some to the queue and start them together. You can go on editing.</p>}
      <div className="exportpanel">
        {queue.jobs.length > 0 && <QueueList />}
        {queue.finished.length > 0 && (
          <>
            <header className="sect__head"><h3 className="caption">Finished</h3><button type="button" className="link" title="Empties this list. The files stay." onClick={() => queue.forget()}>Clear list</button></header>
            <ul className="jobs">{queue.finished.map((f) => <DoneRow key={f.id} done={f} />)}</ul>
          </>
        )}
      </div>
    </div>
  );
}

/** For the top bar, while an export is running. */
export function ExportChip({ onOpen }: { onOpen(): void }) {
  const queue = useQueue();
  const job = queue.current;
  if (!job) return null;
  const more = queue.waiting.length;
  return (
    <button type="button" className="exportchip" title={`${job.name}: ${progressText(job)}${more ? `. ${more} more after it` : ''}`} aria-label={`Export: ${Math.floor(job.done * 100)}%`} onClick={onOpen}>
      <Icon name={job.state === 'paused' ? 'pause' : 'export'} size={13} /> <b>{Math.floor(job.done * 100)}%</b><Bar job={job} />
    </button>
  );
}
