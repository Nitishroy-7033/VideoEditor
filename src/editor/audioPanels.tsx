// The panels for sound: one clip, several clips, and the whole project when nothing is selected.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EQ_PRESETS } from '../data/catalog';
import type { SoundKind, SoundQuality } from '../engine/listen';
import { ECHO_GAP, ownSound, pauseSeconds, pausesOf, type PressKind, type Scan, type SoundFx } from '../model/audio';
import { itemById, lengthOf, noAuto, placeItem, type Eq, type Item } from '../model/project';
import { cutPauses, makeCrossfade, minus, pairOf, repeatSound, saveSound, setLoudness, SYNC_WAYS, syncClips, type SyncWay } from './audioTools';
import { Button, NumField, PickRow, Row, Section, Segmented, Select, SliderRow } from './ui';
import { keyedOf, type Editor } from './useEditor';

/** `children`: what the clip has besides its sound, like its time. */
export function SoundPanel({ ed, item, children }: { ed: Editor; item: Item; children?: ReactNode }) {
  const most = Math.max(0.1, Math.min(10, Math.round(lengthOf(item) * 10) / 10));
  const eq: Eq = item.eq ?? { low: 0, mid: 0, high: 0 };
  const fx = item.fx ?? {};
  const setFx = (patch: Partial<SoundFx>, group?: string) => ed.edit({ fx: { ...item.fx, ...patch } }, group);
  const without = (...keys: (keyof SoundFx)[]) => ({ fx: { ...item.fx, ...Object.fromEntries(keys.map((k) => [k, undefined])) } });
  const amount = (key: 'hum' | 'wind' | 'hiss' | 'press' | 'limit' | 'chorus' | 'dirt' | 'echo' | 'reverb', label: string) => (
    <SliderRow label={label} min={0} max={100} value={Math.round(fx[key] ?? 0)} onChange={(v) => setFx({ [key]: v || undefined }, `fx-${key}`)} keyed={keyedOf(ed, item, `fx.${key}`)} />
  );
  /** With keyframes an effect can be at 0 just now. What belongs to it stays there. */
  const uses = (key: keyof SoundFx) => !!fx[key] || !!item.auto?.[`fx.${key}`];
  return (
    <div className="panel-body">
      <header className="panel-head"><h2 className="ellipsis" title={item.name}>{item.type === 'audio' ? item.name : 'Sound'}</h2></header>
      <Section title="Volume" onReset={() => ed.edit({ ...noAuto(item, 'volume'), volume: 1, fadeIn: 0, fadeOut: 0 })}>
        <SliderRow label="Volume %" min={0} max={200} value={Math.round(item.volume * 100)} onChange={(v) => ed.edit({ volume: v / 100 }, 'volume')} keyed={keyedOf(ed, item, 'volume')} />
        <SliderRow label="Fade in s" min={0} max={most} step={0.1} value={Math.min(most, item.fadeIn)} onChange={(fadeIn) => ed.edit({ fadeIn }, 'fadeIn')} />
        <SliderRow label="Fade out s" min={0} max={most} step={0.1} value={Math.min(most, item.fadeOut)} onChange={(fadeOut) => ed.edit({ fadeOut }, 'fadeOut')} />
        <LoudnessRow ed={ed} ids={[item.id]} />
        <Button icon={item.volume ? 'mute' : 'volume'} onClick={() => ed.edit({ ...noAuto(item, 'volume'), volume: item.volume ? 0 : 1 })}>{item.volume ? 'Mute clip' : 'Unmute clip'}</Button>
      </Section>
      <Section title="Clean" onReset={() => ed.edit({ denoise: undefined, ...without('hum', 'wind', 'hiss'), ...noAuto(item, 'denoise', 'fx.hum', 'fx.wind', 'fx.hiss') })}>
        <SliderRow label="Noise" min={0} max={100} value={Math.round(item.denoise ?? 0)} onChange={(v) => ed.edit({ denoise: v || undefined }, 'denoise')} keyed={keyedOf(ed, item, 'denoise')} />
        {amount('hum', 'Hum')}
        {uses('hum') && <Row label="Power line"><Segmented label="Power line" options={['50', '60'] as const} value={fx.humHz === 60 ? '60' : '50'} onChange={(v) => setFx({ humHz: v === '60' ? 60 : undefined })} render={(v) => `${v} Hz`} /></Row>}
        {amount('wind', 'Wind')}
        {amount('hiss', 'Sharp S')}
        <p className="hint">How much of it is taken away.</p>
      </Section>
      <Section title="Even volume" closed onReset={() => ed.edit({ duck: undefined, ...without('press', 'pressKind', 'limit'), ...noAuto(item, 'duck', 'fx.press', 'fx.limit') })}>
        <Segmented label="Compressor for" options={['voice', 'music', 'strong'] as const} value={(uses('press') ? fx.pressKind ?? 'voice' : '') as PressKind}
          onChange={(pressKind) => setFx({ pressKind, press: uses('press') ? fx.press : 50 })} render={(k) => ({ voice: 'Voice', music: 'Music', strong: 'Strong' })[k]} />
        {amount('press', 'Compressor')}
        {amount('limit', 'Limiter')}
        <SliderRow label="Give way" min={0} max={100} value={Math.round(item.duck ?? 0)} onChange={(v) => ed.edit({ duck: v || undefined }, 'duck')} keyed={keyedOf(ed, item, 'duck')} />
        <p className="hint">The compressor lifts quiet words. The limiter makes all of it louder, but never too loud. "Give way" is for music: it gets quieter while another clip can be heard.</p>
      </Section>
      <Section title="Equalizer" closed onReset={() => ed.edit({ eq: undefined, ...noAuto(item, 'eq') })}>
        {([['low', 'Bass'], ['mid', 'Middle'], ['high', 'Treble']] as const).map(([key, name]) => (
          <SliderRow key={key} label={name} min={-12} max={12} value={Math.round(eq[key] * 10) / 10} onChange={(v) => ed.edit({ eq: { ...eq, [key]: v } }, `eq-${key}`)} keyed={keyedOf(ed, item, `eq.${key}`)} />
        ))}
        <div className="grid2">{EQ_PRESETS.map((e) => <Button key={e.name} onClick={() => ed.edit({ eq: e.eq })}>{e.name}</Button>)}</div>
      </Section>
      <Section title="Sound effects" closed onReset={() => ed.edit({ pitch: undefined, ...without('reverb', 'echo', 'gap', 'chorus', 'dirt'), ...noAuto(item, 'pitch', 'fx.reverb', 'fx.echo', 'fx.gap', 'fx.chorus', 'fx.dirt') })}>
        <SliderRow label="Pitch" min={-12} max={12} value={Math.round((item.pitch ?? 0) * 10) / 10} onChange={(v) => ed.edit({ pitch: v || undefined }, 'pitch')} keyed={keyedOf(ed, item, 'pitch')} />
        {amount('reverb', 'Reverb')}
        {amount('echo', 'Echo')}
        {(uses('echo') || item.auto?.['fx.gap']) && <SliderRow label="Echo gap s" min={0.05} max={1} step={0.05} value={fx.gap ?? ECHO_GAP} onChange={(gap) => setFx({ gap }, 'fx-gap')} keyed={keyedOf(ed, item, 'fx.gap')} />}
        {amount('chorus', 'Chorus')}
        {amount('dirt', 'Distortion')}
      </Section>
      <Section title="Cut out silence" closed><Silence ed={ed} item={item} /></Section>
      {item.type === 'audio' && <Section title="Repeat" closed><Repeat ed={ed} item={item} /></Section>}
      {children}
      <Section title="Save sound" closed><SaveSound ed={ed} ids={[item.id]} /></Section>
      {item.type === 'video' && (
        <Section title="Layer">
          <Button icon="music" onClick={ed.detach}>Put sound on its own layer</Button>
        </Section>
      )}
    </div>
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
  return (
    <Section title="Sync clips">
      <PickRow label="Line up by">
        <Select label="Line up by" value={way} options={SYNC_WAYS} onChange={(v) => setWay(v as SyncWay)} />
        <Button icon="magnet" disabled={!!ed.working} onClick={() => void syncClips(ed, way)}>Sync</Button>
      </PickRow>
      <p className="hint">{SYNC_HINT[way]}</p>
    </Section>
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

const KIND_NAMES = [['mp3', 'MP3'], ['wav', 'WAV, no loss'], ['m4a', 'M4A (AAC)']] as const;
const QUALITIES = ['small', 'good', 'best'] as const;
let lastKind: SoundKind = 'mp3';
let lastQuality: SoundQuality = 'good';

function SaveSound({ ed, ids }: { ed: Editor; ids: string[] | null }) {
  const [kind, setKindState] = useState(lastKind);
  const [quality, setQualityState] = useState(lastQuality);
  const [m4a, setM4a] = useState(false);
  useEffect(() => { void import('../engine/listen').then((m) => m.canWriteM4a()).then(setM4a, () => {}); }, []);
  const setKind = (k: string) => { lastKind = k as SoundKind; setKindState(lastKind); };
  const setQuality = (q: SoundQuality) => { lastQuality = q; setQualityState(q); };
  const many = ids && ids.length > 1;
  return (
    <>
      <Select label="Kind of sound file" value={kind} options={KIND_NAMES.filter(([k]) => k !== 'm4a' || m4a || kind === k)} onChange={setKind} />
      {kind !== 'wav' && <Segmented label="Quality of the sound file" options={QUALITIES} value={quality} onChange={setQuality} render={(q) => ({ small: 'Small file', good: 'Good', best: 'Best' })[q]} />}
      <Button icon="music" disabled={!!ed.working || !ed.total} onClick={() => void saveSound(ed, ids, kind, quality)}>{many ? `Save ${ids.length} sounds` : 'Save sound'}</Button>
    </>
  );
}
