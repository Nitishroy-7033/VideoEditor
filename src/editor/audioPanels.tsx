// The panels for sound: one clip, several clips, and the whole project when nothing is selected.
import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { EQ_PRESETS } from '../data/catalog';
import type { SoundKind, SoundQuality, SoundShape } from '../engine/listen';
import { DUCK, ECHO_GAP, ownSound, pauseSeconds, pausesOf, type PressKind, type DuckBy, type Scan, type SoundFx } from '../model/audio';
import { BAND_KINDS, BAND_PRESETS, cleanBand, dbAt, eqAt, hasDb, hasQ, hzAt, MOST_BANDS, placeOfDb, placeOfHz, type Band, type BandKind } from '../model/eq';
import { wayAsKeys } from '../engine/sound';
import { isChanged, type Strength } from '../model/enhance';
import { offered } from '../model/plugins';
import { listed } from '../model/plugs';
import { itemById, lengthOf, noAuto, placeItem, updateTrack, type Eq, type Item } from '../model/project';
import { copyOriginal, cutPauses, enhanceVoice, makeCrossfade, minus, pairOf, percent, removeNoise, repeatSound, saveSound, setLoudness, stopEnhance, SYNC_WAYS, syncClips, syncWithOther, type SyncWay } from './audioTools';
import { Icon } from '../components/Icon';
import { Note, PinGroup, Button, Keyable, PointCurve, IconButton, NumField, PickRow, Row, Section, Segmented, Select, SliderRow, SwitchRow } from './ui';
import { PlugList } from './plugList';
import { keyedOf, type Editor } from './useEditor';
import { usePlugins } from './usePlugins';
import { NOISE_NAMES, prepareNoiseAi, TextToVoice } from '../features/aimodels';
import { askSilenceCut } from '../features/silencecut';

const MODES = ['basic', 'advanced'] as const;
/** The sound of one clip: a few things that work by themselves, or every control. Both change the same values. `children`: what the clip has besides its sound, like its time. */
export function SoundPanel(props: { ed: Editor; item: Item; children?: ReactNode }) {
  const { ed, item } = props;
  const mode = ed.settings.soundMode;
  return (
    <div className="panel-body">
      <header className="panel-head"><h2 className="ellipsis" title={item.name}>{item.type === 'audio' ? item.name : 'Sound'}</h2></header>
      <Segmented label="Sound controls" options={MODES} value={mode} onChange={(soundMode) => ed.setSettings({ soundMode })} render={(m) => (m === 'basic' ? 'Basic' : 'Advanced')} />
      {isChanged(item) && <Compare ed={ed} id={item.id} />}
      {mode === 'basic' ? <BasicSound {...props} /> : <AdvancedSound {...props} />}
    </div>
  );
}

/** Before or after the changes of the sound. Only for listening: an export always has them. */
function Compare({ ed, id }: { ed: Editor; id: string }) {
  const [plain, setPlain] = useState(false);
  useEffect(() => {
    ed.engine.hearPlain(plain ? id : null);
    return () => ed.engine.hearPlain(null);
  }, [ed.engine, id, plain]);
  return (
    <Row label="Listen to">
      <Segmented label="Listen to" options={['before', 'after'] as const} value={plain ? 'before' : 'after'} onChange={(v) => setPlain(v === 'before')} render={(v) => (v === 'before' ? 'Before' : 'After')} />
    </Row>
  );
}

const STRENGTHS = ['light', 'balanced', 'strong'] as const satisfies readonly Strength[];

function SoundCard({ icon, name, hint, on, disabled, onClick }: { icon: string; name: string; hint: string; on?: boolean; disabled: boolean; onClick(): void }) {
  return (
    <button type="button" className={`card-btn ${on ? 'is-active' : ''}`} aria-label={name} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={18} />{name}<small>{hint}</small>
    </button>
  );
}

/** Which way the noise is taken out: the filter of the app, or an AI model. "AI best" is downloaded once, on the first use. */
function NoiseWay({ ed, item }: { ed: Editor; item: Item }) {
  const pick = (way: keyof typeof NOISE_NAMES) => {
    if (way === 'filter') return ed.edit({ denoiseBy: undefined });
    void prepareNoiseAi(way).then(() => ed.edit({ denoiseBy: way, denoise: item.denoise || 60 }), (e: Error) => { if (e.message !== 'Not downloaded') ed.say(`The model cannot be used: ${e.message}`); });
  };
  return <Row label="Method"><Segmented label="Method" options={['filter', 'ai', 'best'] as const} value={item.denoiseBy ?? 'filter'} onChange={pick} render={(w) => NOISE_NAMES[w]} /></Row>;
}

function BasicSound({ ed, item, children }: { ed: Editor; item: Item; children?: ReactNode }) {
  const busy = !!ed.working;
  const { enhanced } = item;
  const track = ed.project.tracks.find((t) => t.id === item.track);
  const clean = !!(item.denoise || item.fx?.hum || item.fx?.wind);
  const noNoise = () => ed.edit({ denoise: undefined, denoiseBy: undefined, fx: { ...item.fx, hum: undefined, wind: undefined }, ...noAuto(item, 'denoise', 'fx.hum', 'fx.wind') });
  return (
    <PinGroup name="sound-basic">
      <Section key="improve" title="Improve">
        <div className="cards cards--2">
          <SoundCard icon="wand" name="Enhance voice" hint="Clear speech" on={!!enhanced} disabled={busy} onClick={() => (enhanced ? stopEnhance(ed, item.id) : void enhanceVoice(ed, item.id, 'balanced'))} />
          <SoundCard icon="sound" name="Remove noise" hint="Quiet background" on={clean} disabled={busy} onClick={() => (clean ? noNoise() : void removeNoise(ed, item.id))} />
          <SoundCard icon="volume" name="Even loudness" hint="As loud as others" disabled={busy} onClick={() => void setLoudness(ed, [item.id], -14)} />
          <SoundCard icon="magnet" name="Sync recordings" hint="Camera and mic" disabled={busy} onClick={() => syncWithOther(ed, item)} />
        </div>
        {enhanced && <Row label="Strength"><Segmented label="Strength" options={STRENGTHS} value={enhanced.how} onChange={(how) => { if (!busy) void enhanceVoice(ed, item.id, how); }} render={(s) => ({ light: 'Light', balanced: 'Balanced', strong: 'Strong' })[s]} /></Row>}
{clean && <NoiseWay ed={ed} item={item} />}
        {clean && <SliderRow label="Noise" min={0} max={100} value={Math.round(item.denoise ?? 0)} onChange={(v) => ed.edit({ denoise: v || undefined }, 'denoise')} keyed={keyedOf(ed, item, 'denoise')} />}
      </Section>
      <VolumeSection key="volume" ed={ed} item={item} />
      <Section key="more" title="Pitch and sides" closed onReset={() => { ed.edit({ pitch: undefined, ...noAuto(item, 'pitch') }); }}>
        <SliderRow label="Pitch" min={-12} max={12} value={Math.round((item.pitch ?? 0) * 10) / 10} onChange={(v) => ed.edit({ pitch: v || undefined }, 'pitch')} keyed={keyedOf(ed, item, 'pitch')} />
        <SliderRow label="Left or right" min={-100} max={100} value={Math.round((track?.pan ?? 0) * 100)} onChange={(v) => ed.change((p) => updateTrack(p, item.track, { pan: v / 100 || undefined }), `${item.track}:pan`)} />
        <p className="hint">Left or right moves the whole layer "{track?.name}".</p>
      </Section>
      {children && <Fragment key="own">{children}</Fragment>}
      <Section key="save" title="Save sound" closed><SaveSound ed={ed} ids={[item.id]} /></Section>
      {item.type === 'video' && <LayerSection key="layer" ed={ed} />}
    </PinGroup>
  );
}

const LayerSection = ({ ed }: { ed: Editor }) => <Section title="Layer"><Button icon="music" onClick={ed.detach}>Put sound on its own layer</Button></Section>;

function VolumeSection({ ed, item, children }: { ed: Editor; item: Item; children?: ReactNode }) {
  const most = Math.max(0.1, Math.min(10, Math.round(lengthOf(item) * 10) / 10));
  return (
    <Section title="Volume" onReset={() => ed.edit({ ...noAuto(item, 'volume'), volume: 1, fadeIn: 0, fadeOut: 0 })}>
      <SliderRow label="Volume %" min={0} max={200} value={Math.round(item.volume * 100)} onChange={(v) => ed.edit({ volume: v / 100 }, 'volume')} keyed={keyedOf(ed, item, 'volume')} />
      <SliderRow label="Fade in s" min={0} max={most} step={0.1} value={Math.min(most, item.fadeIn)} onChange={(fadeIn) => ed.edit({ fadeIn }, 'fadeIn')} />
      <SliderRow label="Fade out s" min={0} max={most} step={0.1} value={Math.min(most, item.fadeOut)} onChange={(fadeOut) => ed.edit({ fadeOut }, 'fadeOut')} />
      {children}
      <Button icon={item.volume ? 'mute' : 'volume'} onClick={() => ed.edit({ ...noAuto(item, 'volume'), volume: item.volume ? 0 : 1 })}>{item.volume ? 'Mute clip' : 'Unmute clip'}</Button>
    </Section>
  );
}

type NumberFx = { [K in keyof SoundFx]-?: number extends NonNullable<SoundFx[K]> ? K : never }[keyof SoundFx];
const OWN_PRESS = ['pressAt', 'pressRatio', 'pressKnee', 'pressIn', 'pressOut', 'pressGain'] as const satisfies readonly NumberFx[];
const GATE = ['gateAt', 'gateIn', 'gateHold', 'gateOut'] as const satisfies readonly NumberFx[];
const CHANNELS = [['', 'As it is'], ['mono', 'Mono'], ['swap', 'Swap left and right'], ['left', 'Left on both sides'], ['right', 'Right on both sides']] as const;
const FLIPS = [['', 'No side'], ['both', 'Both sides'], ['left', 'Left'], ['right', 'Right']] as const;

/** The equalizer as a curve with points. The drawing has the three sliders in it too, because both are heard. */
function EqPoints({ ed, item }: { ed: Editor; item: Item }) {
  const [chosen, setChosen] = useState(0);
  const eq: Eq = item.eq ?? { low: 0, mid: 0, high: 0 };
  const bands = eq.bands ?? [];
  const put = (next: Band[], group?: string) => ed.edit({ eq: { ...eq, bands: next } }, group);
  /** Another number or kind of points cannot blend from keyframe to keyframe, so all keyframes get it. */
  const all = (change: (b: Band[]) => Band[]) => ed.change((p) => ({ ...p, items: p.items.map((i) => {
    if (i.id !== item.id) return i;
    const next = change((i.eq ?? eq).bands ?? []);
    const stops = i.auto?.['eq.bands'];
    return { ...i, eq: { ...eq, ...i.eq, bands: next.length ? next : undefined }, ...(!next.length ? noAuto(i, 'eq.bands') : stops && { auto: { ...i.auto, 'eq.bands': stops.map((s) => ({ ...s, value: change(s.value as Band[]) })) } }) };
  }) }));
  const set = (n: number, patch: Partial<Band>, group = 'eq-point') => put(bands.map((b, i) => (i === n ? cleanBand({ ...b, ...patch }) : b)), `${group}-${n}`);
  const remove = (n: number) => { all((list) => list.filter((_, i) => i !== n)); setChosen(Math.max(0, n - 1)); };
  const add = (hz: number, db: number) => {
    if (bands.length >= MOST_BANDS) return ed.say(`There can be ${MOST_BANDS} points`);
    all((list) => [...list, cleanBand({ kind: 'bell', hz, db, q: 1 })]);
    setChosen(bands.length);
  };
  const now = bands[chosen];
  return (
    <>
      <Keyable label="the equalizer points" keyed={keyedOf(ed, item, 'eq.bands')}><p className="hint">Double-click the curve for a new point. Drag it left or right for the tone, up or down for louder or quieter.</p></Keyable>
      <PointCurve label="Equalizer curve" tone="sound" scale={['20', '200', '2k', '20k Hz']} chosen={chosen} onChoose={setChosen}
        points={bands.map((b) => [placeOfHz(b.hz), placeOfDb(hasDb(b.kind) ? b.db : 0)] as const)} read={(x) => placeOfDb(eqAt(eq, hzAt(x)))} name={(i) => `${bands[i].hz} Hz, ${hasDb(bands[i].kind) ? `${bands[i].db} dB` : BAND_KINDS.find(([k]) => k === bands[i].kind)![1]}`}
        onMove={(i, x, y) => set(i, { hz: hzAt(x), ...(hasDb(bands[i].kind) && { db: dbAt(y) }) })} onAdd={(x, y) => add(hzAt(x), dbAt(y))} onRemove={remove} />
      {now ? (
        <>
          <PickRow label={`Point ${chosen + 1}`}>
            <Select label="Kind of the point" value={now.kind} options={BAND_KINDS} onChange={(kind) => all((list) => list.map((b, i) => (i === chosen ? { ...b, kind: kind as BandKind } : b)))} />
            <Button icon="trash" onClick={() => remove(chosen)}>Remove</Button>
          </PickRow>
          <Row label="Hz"><NumField label="Frequency of the point" unit="Hz" step={10} min={20} max={20000} value={now.hz} onChange={(hz) => set(chosen, { hz })} /></Row>
          {hasDb(now.kind) && <SliderRow label="Louder dB" min={-18} max={18} step={0.5} value={now.db} normal={0} onChange={(db) => set(chosen, { db })} />}
          {hasQ(now.kind) && <SliderRow label="Narrow Q" min={0.1} max={20} step={0.1} value={now.q} normal={1} onChange={(q) => set(chosen, { q })} />}
          <SwitchRow label="Use this point" on={!now.off} onChange={(on) => all((list) => list.map((b, i) => (i === chosen ? { ...b, off: on ? undefined : true } : b)))} />
        </>
      ) : <Button icon="plus" onClick={() => add(1000, 0)}>Add a point</Button>}
      <div className="grid2">{BAND_PRESETS.map((e) => <Button key={e.name} onClick={() => { all(() => e.bands); setChosen(0); }}>{e.name}</Button>)}</div>
    </>
  );
}

function AdvancedSound({ ed, item, children }: { ed: Editor; item: Item; children?: ReactNode }) {
  const eq: Eq = item.eq ?? { low: 0, mid: 0, high: 0 };
  const fx = item.fx ?? {};
  const setFx = (patch: Partial<SoundFx>, group?: string) => ed.edit({ fx: { ...item.fx, ...patch } }, group);
  const without = (...keys: (keyof SoundFx)[]) => ({ fx: { ...item.fx, ...Object.fromEntries(keys.map((k) => [k, undefined])) } });
  const amount = (key: 'room' | 'hum' | 'wind' | 'hiss' | 'press' | 'limit' | 'gate' | 'chorus' | 'flanger' | 'phaser' | 'excite' | 'dirt' | 'echo' | 'reverb', label: string) => (
    <SliderRow label={label} min={0} max={100} value={Math.round(fx[key] ?? 0)} onChange={(v) => setFx({ [key]: v || undefined }, `fx-${key}`)} keyed={keyedOf(ed, item, `fx.${key}`)} />
  );
  /** A value that says how an effect works. */
  const detail = (key: NumberFx, label: string, min: number, max: number, normal: number, step = 1) => (
    <SliderRow label={label} min={min} max={max} step={step} value={Math.round((fx[key] ?? normal) * 10) / 10} normal={normal} onChange={(v) => setFx({ [key]: v }, `fx-${key}`)} keyed={keyedOf(ed, item, `fx.${key}`)} />
  );
  const by = { ...DUCK, ...item.duckBy };
  const setBy = (patch: Partial<DuckBy>, group?: string) => ed.edit({ duckBy: { ...by, ...patch } }, group);
  const layers = ed.project.tracks.filter((t) => t.id !== item.track && (t.kind === 'audio' || t.kind === 'video'));
  /** With keyframes an effect can be at 0 just now. What belongs to it stays there. */
  const uses = (key: keyof SoundFx) => !!fx[key] || !!item.auto?.[`fx.${key}`];
  return (
      <PinGroup name="sound">
      <VolumeSection ed={ed} item={item}><LoudnessRow ed={ed} ids={[item.id]} /></VolumeSection>
      <Section title="Clean" onReset={() => ed.edit({ denoise: undefined, denoiseBy: undefined, ...without('room', 'roomFor', 'hum', 'wind', 'hiss', 'hissHz'), ...noAuto(item, 'denoise', 'fx.room', 'fx.roomFor', 'fx.hum', 'fx.wind', 'fx.hiss', 'fx.hissHz') })}>
        <NoiseWay ed={ed} item={item} />
        <SliderRow label="Noise" min={0} max={100} value={Math.round(item.denoise ?? 0)} onChange={(v) => ed.edit({ denoise: v || undefined }, 'denoise')} keyed={keyedOf(ed, item, 'denoise')} />
        {amount('room', 'Room echo')}
        {uses('room') && detail('roomFor', 'Echo lasts s', 0.2, 2, 0.6, 0.1)}
        {amount('hum', 'Hum')}
        {uses('hum') && <Row label="Power line"><Segmented label="Power line" options={['50', '60'] as const} value={fx.humHz === 60 ? '60' : '50'} onChange={(v) => setFx({ humHz: v === '60' ? 60 : undefined })} render={(v) => `${v} Hz`} /></Row>}
        {amount('wind', 'Wind')}
        {amount('hiss', 'Sharp S')}
        {uses('hiss') && detail('hissHz', 'Sharp from Hz', 3000, 10000, 5000, 100)}
        <p className="hint">How much of it is taken away.</p>
      </Section>
      <Section title="Even volume" closed onReset={() => ed.edit({ duck: undefined, duckBy: undefined, ...without('press', 'pressKind', ...OWN_PRESS, 'limit', 'limitTop'), ...noAuto(item, 'duck', 'fx.press', 'fx.limit', 'fx.limitTop', ...OWN_PRESS.map((k) => `fx.${k}`)) })}>
        <Segmented label="Compressor for" options={['voice', 'music', 'strong', 'own'] as const} value={(uses('press') ? fx.pressKind ?? 'voice' : '') as PressKind}
          onChange={(pressKind) => setFx({ pressKind, press: pressKind === 'own' && fx.pressKind !== 'own' ? 100 : uses('press') ? fx.press : 50 })} render={(k) => ({ voice: 'Voice', music: 'Music', strong: 'Strong', own: 'Own' })[k]} />
        {amount('press', 'Compressor')}
        {uses('press') && fx.pressKind === 'own' && (
          <>
            {detail('pressAt', 'From dB', -60, 0, -24)}
            {detail('pressRatio', 'Ratio to 1', 1, 20, 4, 0.5)}
            {detail('pressKnee', 'Knee dB', 0, 30, 6)}
            {detail('pressIn', 'Attack ms', 0.1, 200, 5, 0.1)}
            {detail('pressOut', 'Release ms', 10, 2000, 150, 10)}
            {detail('pressGain', 'Gain dB', -12, 24, 0, 0.5)}
          </>
        )}
        {amount('limit', 'Limiter')}
        {uses('limit') && detail('limitTop', 'Ceiling dB', -12, 0, -1, 0.1)}
        <SliderRow label="Give way" min={0} max={100} value={Math.round(item.duck ?? 0)} onChange={(v) => ed.edit({ duck: v || undefined }, 'duck')} keyed={keyedOf(ed, item, 'duck')} />
        {(!!item.duck || !!item.auto?.duck) && (
          <>
            <Row label="To the layer"><Select label="Give way to the layer" value={layers.some((t) => t.id === by.track) ? by.track! : ''} options={[['', 'All layers'], ...layers.map((t) => [t.id, t.name] as const)]} onChange={(track) => setBy({ track: track || undefined })} /></Row>
            <SliderRow label="Louder than dB" min={-60} max={-6} value={by.above} normal={DUCK.above} onChange={(above) => setBy({ above }, 'duck-above')} />
            <SliderRow label="Down in s" min={0} max={2} step={0.05} value={by.in} normal={DUCK.in} onChange={(v) => setBy({ in: v }, 'duck-in')} />
            <SliderRow label="Stay s" min={0} max={3} step={0.05} value={by.hold} normal={DUCK.hold} onChange={(hold) => setBy({ hold }, 'duck-hold')} />
            <SliderRow label="Up in s" min={0} max={3} step={0.05} value={by.out} normal={DUCK.out} onChange={(out) => setBy({ out }, 'duck-out')} />
            <Button icon="key" title="Turns it into keyframes of the volume, so each of them can be moved" onClick={() => ed.change((p) => { const now = itemById(p, item.id); return now ? { ...p, items: p.items.map((i) => (i === now ? wayAsKeys(p, now, (id) => ed.media.find((m) => m.id === id)) : i)) } : p; })}>Make keyframes of it</Button>
          </>
        )}
        <p className="hint">The compressor lifts quiet words. The limiter makes all of it louder, but never too loud. "Give way" is for music: it gets quieter while another clip can be heard.</p>
      </Section>
      <Section title="Equalizer" closed onReset={() => ed.edit({ eq: item.eq?.bands && { low: 0, mid: 0, high: 0, bands: item.eq.bands }, ...noAuto(item, 'eq.low', 'eq.mid', 'eq.high') })}>
        {([['low', 'Bass'], ['mid', 'Middle'], ['high', 'Treble']] as const).map(([key, name]) => (
          <SliderRow key={key} label={name} min={-12} max={12} value={Math.round(eq[key] * 10) / 10} onChange={(v) => ed.edit({ eq: { ...eq, [key]: v } }, `eq-${key}`)} keyed={keyedOf(ed, item, `eq.${key}`)} />
        ))}
        <div className="grid2">{EQ_PRESETS.map((e) => <Button key={e.name} onClick={() => ed.edit({ eq: { ...e.eq, bands: eq.bands } })}>{e.name}</Button>)}</div>
      </Section>
      <Section title="Points" closed onReset={() => ed.edit({ eq: { ...eq, bands: undefined }, ...noAuto(item, 'eq.bands') })}><EqPoints key={item.id} ed={ed} item={item} /></Section>
      <Section title="Gate" closed onReset={() => ed.edit({ ...without('gate', 'gateKind', ...GATE), ...noAuto(item, 'fx.gate', ...GATE.map((k) => `fx.${k}`)) })}>
        <Segmented label="Quieter pauses" options={['gate', 'expand'] as const} value={(uses('gate') ? fx.gateKind ?? 'gate' : '') as 'gate'} onChange={(gateKind) => setFx({ gateKind, gate: uses('gate') ? fx.gate : 50 })} render={(k) => (k === 'gate' ? 'Gate' : 'Expander')} />
        {amount('gate', 'Quieter')}
        {uses('gate') && (
          <>
            {detail('gateAt', 'Opens at dB', -80, -10, -45)}
            {detail('gateIn', 'Attack ms', 0.1, 100, 2, 0.1)}
            {detail('gateHold', 'Hold ms', 0, 1000, 100, 10)}
            {detail('gateOut', 'Release ms', 10, 2000, 150, 10)}
          </>
        )}
        <p className="hint">Makes the pauses between words quieter. The gate shuts at once, the expander the more the quieter it is.</p>
      </Section>
      <Section title="Left and right" closed onReset={() => ed.edit({ ...without('channels', 'flip', 'width'), ...noAuto(item, 'fx.width') })}>
        <Row label="Channels"><Select label="Channels of the clip" value={fx.channels ?? ''} options={CHANNELS} onChange={(v) => setFx({ channels: (v || undefined) as SoundFx['channels'] })} /></Row>
        <Row label="Turn phase"><Select label="Turn the phase" value={fx.flip ?? ''} options={FLIPS} onChange={(v) => setFx({ flip: (v || undefined) as SoundFx['flip'] })} /></Row>
        <SliderRow label="Width" min={-100} max={100} value={Math.round(fx.width ?? 0)} onChange={(v) => setFx({ width: v || undefined }, 'fx-width')} keyed={keyedOf(ed, item, 'fx.width')} />
        <p className="hint">When two microphones make each other thin, turn the phase of one of them.</p>
      </Section>
      <Section title="Sound effects" closed onReset={() => ed.edit({ pitch: undefined, ...without('reverb', 'echo', 'gap', 'back', 'sides', 'chorus', 'flanger', 'phaser', 'excite', 'dirt'), ...noAuto(item, 'pitch', 'fx.reverb', 'fx.echo', 'fx.gap', 'fx.back', 'fx.chorus', 'fx.flanger', 'fx.phaser', 'fx.excite', 'fx.dirt') })}>
        <SliderRow label="Pitch" min={-12} max={12} value={Math.round((item.pitch ?? 0) * 10) / 10} onChange={(v) => ed.edit({ pitch: v || undefined }, 'pitch')} keyed={keyedOf(ed, item, 'pitch')} />
        {amount('reverb', 'Reverb')}
        {amount('echo', 'Echo')}
        {(uses('echo') || item.auto?.['fx.gap']) && <SliderRow label="Echo gap s" min={0.05} max={1} step={0.05} value={fx.gap ?? ECHO_GAP} onChange={(gap) => setFx({ gap }, 'fx-gap')} keyed={keyedOf(ed, item, 'fx.gap')} />}
        {uses('echo') && detail('back', 'Echo again %', 0, 80, 40)}
        {uses('echo') && <SwitchRow label="Echo from side to side" on={!!fx.sides} onChange={(sides) => setFx({ sides: sides || undefined })} />}
        {amount('chorus', 'Chorus')}
        {amount('flanger', 'Flanger')}
        {amount('phaser', 'Phaser')}
        {amount('excite', 'Exciter')}
        {amount('dirt', 'Distortion')}
      </Section>
      <SoundPlugins ed={ed} item={item} />
      <Section title="Cut out silence" closed><Silence ed={ed} item={item} /></Section>
      {item.type === 'audio' && <Section title="Repeat" closed><Repeat ed={ed} item={item} /></Section>}
      {children}
      <Section title="Save sound" closed><SaveSound ed={ed} ids={[item.id]} /></Section>
      {item.type === 'video' && <LayerSection ed={ed} />}
      </PinGroup>
  );
}

/** The sound effects of plugins. Without any plugin there is nothing to show. */
function SoundPlugins({ ed, item }: { ed: Editor; item: Item }) {
  usePlugins();
  if (!offered('sounds').length && !item.plugs) return null;
  return (
    <Section title="Sound plugins" closed={!item.plugs} onReset={() => ed.edit({ plugs: undefined, ...noAuto(item, 'plugs') })}>
      <PlugList kind="sounds" list={item.plugs ?? []} addLabel="Add a sound effect" keyedOf={(path) => keyedOf(ed, item, `plugs.${path}`)}
        onChange={(plugs, group) => { const gone = (ed.item?.plugs ?? []).filter((e) => !plugs.some((x) => x.id === e.id)); ed.edit({ plugs: listed(plugs), ...(gone.length && noAuto(ed.item!, ...gone.map((e) => `plugs.${e.id}`))) }, group && `plugs-${group}`); }} />
      <p className="hint">They come before the compressor and the limiter.</p>
    </Section>
  );
}

/** What two or more selected clips can do with their sound. */
export function ManySound({ ed, items }: { ed: Editor; items: Item[] }) {
  const pair = pairOf(ed);
  const own = ownSound(items);
  const ids = own.map((i) => i.id);
  return (
    <>
      <Section title="Sound">
        <SliderRow label="Volume %" min={0} max={200} value={Math.round(own[0].volume * 100)} onChange={(v) => ed.editAll({ volume: v / 100 }, (i) => ids.includes(i.id), 'volume')} />
        <LoudnessRow ed={ed} ids={ids} />
      </Section>
      <SyncSection ed={ed} />
      {pair?.every((i) => i.type === 'audio') && (
        <Section title="Two sounds"><Button icon="transitions" onClick={() => makeCrossfade(ed)}>Crossfade</Button></Section>
      )}
      <Section title="Save sound" closed><SaveSound ed={ed} ids={ids} /></Section>
    </>
  );
}

const SYNC_HINT: Record<SyncWay, string> = {
  sound: 'Recordings of the same moment are moved to where their sound is in step.',
  start: 'All clips start where the clip that stays starts.',
  end: 'All clips end where the clip that stays ends.',
  playhead: 'All clips start at the playhead.',
  marker: 'The first marker inside each clip lines up with the one inside the clip that stays.',
};

/** Puts the selected clips in step. The video with sound stays; the others move. */
export function SyncSection({ ed }: { ed: Editor }) {
  const [way, setWay] = useState<SyncWay>('sound');
  const pair = pairOf(ed);
  return (
    <Section title="Sync clips">
      <PickRow label="Line up by">
        <Select label="Line up by" value={way} options={SYNC_WAYS} onChange={(v) => setWay(v as SyncWay)} />
        <Button icon="magnet" disabled={!!ed.working} onClick={() => void syncClips(ed, way)}>Sync</Button>
      </PickRow>
      <p className="hint">{SYNC_HINT[way]}</p>
      {pair?.[0].type === 'video' && pair[1].type === 'audio' && (
        <Button icon="replace" title="Puts both in step by their sound, mutes the video and links them" disabled={!!ed.working} onClick={() => void syncClips(ed, 'sound', true)}>Use this sound for the video</Button>
      )}
    </Section>
  );
}

const SYNC_ICON: Record<SyncWay, string> = { sound: 'volume', start: 'rangeIn', end: 'rangeOut', playhead: 'target', marker: 'bookmark' };
let lastWay: SyncWay = 'sound';

/** The window that opens from "Sync clips" on the timeline: pick how, then sync the selected clips. */
export function SyncDialog({ ed, onClose: close }: { ed: Editor; onClose(): void }) {
  const [way, setWay] = useState<SyncWay>(lastWay);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const sync = () => { lastWay = way; close(); void syncClips(ed, way); };
  return (
    <dialog ref={box} className="dialog" aria-label="Sync clips" onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog__box">
        <header className="dialog__head">
          <h2>Sync {ed.selection.length} clips</h2>
          <IconButton icon="x" label="Close" size={16} onClick={close} />
        </header>
        <span className="caption">Line up by</span>
        <div className="cards cards--3" role="radiogroup" aria-label="Line up by">
          {SYNC_WAYS.map(([id, name]) => (
            <button key={id} type="button" role="radio" aria-checked={way === id} className={`card-btn${way === id ? ' is-active' : ''}`}
              onClick={() => setWay(id)} onDoubleClick={() => { setWay(id); lastWay = id; close(); void syncClips(ed, id); }}>
              <Icon name={SYNC_ICON[id]} size={18} />{name}
            </button>
          ))}
        </div>
        <p className="dialog__facts">{SYNC_HINT[way]}</p>
        <div className="dialog__foot">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" icon="magnet" disabled={!!ed.working} onClick={sync}>Sync</Button>
        </div>
      </div>
    </dialog>
  );
}

/** Asks before clips are moved to a place that may be wrong. */
export function SyncDoubt({ ed, doubt }: { ed: Editor; doubt: NonNullable<Editor['doubt']> }) {
  const box = useRef<HTMLDialogElement>(null);
  const close = () => ed.setDoubt(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={box} className="dialog" aria-label="Is this the right place?" onCancel={(e) => { e.preventDefault(); close(); }}>
      <div className="dialog__box">
        <header className="dialog__head"><h2>Is this the right place?</h2><IconButton icon="x" label="Close" size={16} onClick={close} /></header>
        <p className="dialog__facts">The best match for {doubt.names} is only {percent(doubt.score)} alike. It may be wrong. Move it there and listen, or leave it where it is.</p>
        <div className="dialog__foot">
          <Button onClick={close}>Leave it</Button>
          <Button variant="primary" icon="magnet" onClick={() => { close(); doubt.go(); }}>Move it</Button>
        </div>
      </div>
    </dialog>
  );
}

/** The Audio screen when nothing is selected. */
export function WholeSoundPanel({ ed }: { ed: Editor }) {
  return (
    <div className="panel-body">
      <header className="panel-head"><h2>Whole project</h2></header>
      <Section title="Loudness" onReset={ed.project.volume === undefined ? undefined : () => ed.change((p) => ({ ...p, volume: undefined }))}>
        <SliderRow label="Volume %" min={0} max={200} value={Math.round((ed.project.volume ?? 1) * 100)} onChange={(v) => ed.change((p) => ({ ...p, volume: v / 100 }), 'mix:volume')} />
        <LoudnessRow ed={ed} ids={null} />
        <p className="hint">Listens to everything and sets the volume, so your video is as loud as others.</p>
      </Section>
      <Section title="Text to voice"><TextToVoice ed={ed} /></Section>
      <Section title="Save sound"><SaveSound ed={ed} ids={null} /></Section>
      <p className="hint">Select a clip on the timeline to change its sound.</p>
    </div>
  );
}

const TARGETS = [['-14', '−14 YouTube'], ['-16', '−16 Podcast'], ['-23', '−23 TV']] as const;
let lastTarget = '-14';
/** Without clips: the whole project. */
function LoudnessRow({ ed, ids }: { ed: Editor; ids: string[] | null }) {
  const [target, setTargetState] = useState(lastTarget);
  const setTarget = (t: string) => { lastTarget = t; setTargetState(t); };
  return (
    <PickRow label="Loudness" title="Loudness in LUFS, as the video sites measure it">
      <Select label="Loudness in LUFS" value={target} options={TARGETS} onChange={setTarget} />
      <Button disabled={!!ed.working || !ed.total} title="Listens to the sound and sets its volume" onClick={() => void setLoudness(ed, ids, Number(target))}>Set</Button>
    </PickRow>
  );
}

function Silence({ ed, item }: { ed: Editor; item: Item }) {
  const [below, setBelow] = useState(-40);
  const [shortest, setShortest] = useState(0.5);
  const [heard, setHeard] = useState<Scan | null | undefined>();
  const media = ed.media.find((m) => m.id === item.media);
  const file = useRef(media);
  file.current = media;
  useEffect(() => {
    let here = true;
    setHeard(undefined);
    if (file.current?.url) void import('../engine/listen').then((m) => m.scan(file.current!)).then((s) => { if (here) setHeard(s); }, () => { if (here) setHeard(null); });
    return () => { here = false; };
  }, [media?.id]);
  const { start, end, at, speed, ramp } = item;
  const cuts = useMemo(() => (heard ? pausesOf(item, heard.peak, below, shortest) : []), [heard, below, shortest, start, end, at, speed, ramp]);
  const all = pauseSeconds(cuts);
  const whole = all > lengthOf(item) - 0.01;
  return (
    <>
      <SliderRow label="Below dB" min={-60} max={-20} value={below} onChange={setBelow} />
      <SliderRow label="At least s" min={0.2} max={3} step={0.1} value={shortest} onChange={setShortest} />
      <p className="hint" role="status">{!media?.url ? 'The file of this clip is missing.' : heard === undefined ? 'Listening to the clip …' : heard === null ? 'This clip has no sound.' : whole ? 'All of it is quieter than this.'
        : cuts.length ? `${cuts.length} pause${cuts.length > 1 ? 's' : ''}: the clip gets ${minus(all)} s shorter.` : 'No pauses found.'}</p>
      <Button icon="scissors" disabled={!cuts.length || whole} onClick={() => cutPauses(ed, item, cuts)}>Cut out pauses</Button>
      <Button icon="scissors" title="Cuts every layer where this clip is quiet, and can keep the silent parts" disabled={!!ed.working} onClick={() => askSilenceCut(item.id)}>Cut all layers by silence…</Button>
    </>
  );
}

function Repeat({ ed, item }: { ed: Editor; item: Item }) {
  const [times, setTimes] = useState(2);
  return (
    <>
      <Button icon="fitWidth" onClick={() => repeatSound(ed, item.id, 'end')}>Repeat until the end</Button>
      <PickRow label="Or play it">
        <NumField label="Times to play it" unit="times" min={2} max={100} value={times} onChange={(v) => setTimes(Math.round(v))} />
        <Button onClick={() => repeatSound(ed, item.id, times)}>Repeat</Button>
      </PickRow>
    </>
  );
}

/** Moves a sound by thousandths of a second. When the clip is moved in another way, it counts from there. */
export function MoveBy({ ed, item }: { ed: Editor; item: Item }) {
  const [place, setPlace] = useState({ id: item.id, from: item.at, now: item.at });
  if (place.id !== item.id || place.now !== item.at) setPlace({ id: item.id, from: item.at, now: item.at });
  return (
    <Row label="Move by">
      <NumField label="Move by" unit="ms" step={10} min={-10000} max={10000} value={Math.round((item.at - place.from) * 1000)}
        onChange={(ms) => {
          const at = Math.max(0, place.from + ms / 1000);
          setPlace({ ...place, now: at });
          ed.change((p) => placeItem(p, { ...itemById(p, item.id)!, at }), `${item.id}:move`);
        }} />
    </Row>
  );
}

const KIND_NAMES = [['mp3', 'MP3'], ['wav', 'WAV, no loss'], ['m4a', 'M4A (AAC)'], ['flac', 'FLAC, no loss, smaller']] as const;
const AS_IS = ['copy', 'As in the file, unchanged'] as const;
const RATES = ['44100', '48000'] as const;
let lastShape: SoundShape = { rate: 48000, mono: false };
const QUALITIES = ['small', 'good', 'best'] as const;
let lastKind: SoundKind | 'copy' = 'mp3';
let lastQuality: SoundQuality = 'good';

function SaveSound({ ed, ids }: { ed: Editor; ids: string[] | null }) {
  const [kind, setKindState] = useState(lastKind);
  const [quality, setQualityState] = useState(lastQuality);
  const [m4a, setM4a] = useState(false);
  useEffect(() => { void import('../engine/listen').then((m) => m.canWriteM4a()).then(setM4a, () => {}); }, []);
  const setKind = (k: string) => { lastKind = k as SoundKind | 'copy'; setKindState(lastKind); };
  const setQuality = (q: SoundQuality) => { lastQuality = q; setQualityState(q); };
  const [shape, setShapeState] = useState(lastShape);
  const setShape = (patch: Partial<SoundShape>) => { lastShape = { ...lastShape, ...patch }; setShapeState(lastShape); };
  const many = ids && ids.length > 1;
  // Only a clip that nothing was done to sounds like its file.
  const one = ids?.length === 1 ? itemById(ed.project, ids[0]) : undefined;
  const plain = one && !isChanged(one) && one.speed === 1 && !one.ramp && one.volume === 1 && !one.auto?.volume && !one.fadeIn && !one.fadeOut ? one : undefined;
  const now = kind === 'copy' && !plain ? 'mp3' : kind;
  const kinds = [...(plain ? [AS_IS] : []), ...KIND_NAMES.filter(([k]) => k !== 'm4a' || m4a || now === k)];
  return (
    <>
      <Select label="Kind of sound file" value={now} options={kinds} onChange={setKind} />
      {(now === 'mp3' || now === 'm4a') && <Segmented label="Quality of the sound file" options={QUALITIES} value={quality} onChange={setQuality} render={(q) => ({ small: 'Small file', good: 'Good', best: 'Best' })[q]} />}
      {now !== 'copy' && <Segmented label="Samples for each second" options={RATES} value={`${shape.rate}`} onChange={(r) => setShape({ rate: r === '44100' ? 44100 : 48000 })} render={(r) => (r === '44100' ? '44.1 kHz' : '48 kHz')} />}
      {now !== 'copy' && <Segmented label="Channels" options={['stereo', 'mono'] as const} value={shape.mono ? 'mono' : 'stereo'} onChange={(c) => setShape({ mono: c === 'mono' })} render={(c) => (c === 'mono' ? 'Mono' : 'Stereo')} />}
      <Button icon="music" disabled={!!ed.working || !ed.total} onClick={() => void (now === 'copy' ? copyOriginal(ed, plain!) : saveSound(ed, ids, now, quality, shape))}>{many ? `Save ${ids.length} sounds` : 'Save sound'}</Button>
    </>
  );
}

/** The microphone chosen the last time. */
const lastVoice = { device: '', hear: true };

/** The window that opens from the mic button: pick the microphone and the layer, see that the microphone hears you, then start. */
export function VoiceDialog({ ed, onClose: close }: { ed: Editor; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [mics, setMics] = useState<readonly (readonly [string, string])[]>([['', 'Default microphone']]);
  const [device, setDevice] = useState(lastVoice.device);
  const [hear, setHear] = useState(lastVoice.hear);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [from, setFrom] = useState<'mic' | 'text'>('mic');

  // Not modal: it floats over the editor, so the video stays in sight. Drag it by its head.
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const el = box.current!;
    el.show();
    return () => el.close();
  }, []);
  const drag = (e: ReactPointerEvent) => {
    if (e.button || (e.target as HTMLElement).closest('button')) return;
    const r = box.current!.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (m: PointerEvent) => setPlace({
      x: Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx)),
      y: Math.max(0, Math.min(innerHeight - r.height, m.clientY - dy)),
    });
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  // Listens to the chosen microphone, so the level shows that it works. The names of the microphones come after the first permission.
  useEffect(() => {
    let stream: MediaStream | undefined;
    let sound: AudioContext | undefined;
    let frame = 0;
    let gone = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: device ? { deviceId: { exact: device } } : true });
        if (gone) return stream.getTracks().forEach((t) => t.stop());
        setError('');
        const found = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default');
        setMics([['', 'Default microphone'], ...found.map((d, i) => [d.deviceId, d.label || `Microphone ${i + 1}`] as const)]);
        sound = new AudioContext();
        const meter = sound.createAnalyser();
        meter.fftSize = 1024;
        sound.createMediaStreamSource(stream).connect(meter);
        const samples = new Float32Array(meter.fftSize);
        const read = () => {
          meter.getFloatTimeDomainData(samples);
          let top = 0;
          for (const v of samples) top = Math.max(top, Math.abs(v));
          setLevel(Math.min(1, top * 1.5));
          frame = requestAnimationFrame(read);
        };
        read();
      } catch {
        if (!gone) setError('The microphone cannot be used. Check that one is connected and allowed.');
      }
    })();
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      void sound?.close();
    };
  }, [device]);

  const hearIt = (on: boolean) => { setHear(on); lastVoice.hear = on; ed.hearVoice(on); };
  useEffect(() => ed.hearVoice(lastVoice.hear), []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => {
    if (ed.recording) return ed.stopVoice();
    lastVoice.device = device;
    void ed.startVoice(device);
  };
  // Closing the panel ends the recording and puts it on the timeline.
  const shut = () => { if (ed.recording) ed.stopVoice(); close(); };
  return (
    <dialog ref={box} className="dialog dialog--float" aria-label="Record a voice over" style={place ? { left: place.x, top: place.y } : undefined}
      onKeyDown={(e) => { if (e.key === 'Escape') shut(); }}>
      <div className="dialog__box">
        <header className="dialog__head dialog__grip" onPointerDown={drag}>
          <h2>Voice over</h2>
          <IconButton icon="x" label={ed.recording ? 'Stop and close' : 'Close'} size={16} onClick={shut} />
        </header>
        <Segmented label="Voice from" options={['mic', 'text'] as const} value={from} onChange={(v) => { if (!ed.recording) setFrom(v); }} render={(v) => (v === 'mic' ? 'Microphone' : 'From text')} />
        {from === 'text' ? <TextToVoice ed={ed} captions={false} /> : <>
        <Row label="Mic"><Select label="Microphone" value={device} options={mics} onChange={(v) => { if (!ed.recording) setDevice(v); }} /></Row>
        <div className="voice__level" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
          <Icon name="mic" size={14} />
          <progress className="dialog__bar" max={1} value={level} />
        </div>
        <SwitchRow label="Hear the video" on={hear} onChange={hearIt} />
        {error && <Note bad>{error}</Note>}
        {ed.recording && <p className="dialog__facts" role="status">{ed.engine.playing ? 'Recording. Pause the video to pause.' : 'Paused. Play the video to go on.'}</p>}
        <Button variant={ed.recording ? 'danger' : 'primary'} icon="mic" disabled={!!error && !ed.recording} onClick={toggle}>{ed.recording ? 'Stop recording' : 'Start recording'}</Button>
        </>}
      </div>
    </dialog>
  );
}
