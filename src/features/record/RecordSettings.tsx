// Everything that can be set for a recording: the page Recording of the settings. The first part looks at the computer and says what fits it.
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { FolderButtons, FolderPath } from '../../editor/SettingsPage';
import { SOURCE_ICON } from '../../editor/sources';
import { Button, Note, NumField, Segmented, Select, Switch } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import { PAUSE_KEY, MARK_KEY, NEXT_KEY, RECORD_KEY, SCENE_KEYS } from './keys';
import { ADVISED, type Advised } from './recommend';
import { bitsFor, CAMERAS, CODECS, COUNTS, FRAMES, LEAST, MOST, NAMINGS, QUALITIES, sizeFor, SIZES, SOUNDS, type RecordSettings as Settings } from './quality';
import { codecsHere } from './recorder';
import { MoveSettings } from './ScenesPanel';
import type { Record_ } from './useRecord';

const NAMES: Record<keyof Advised, string> = { size: 'Output resolution', fps: 'Frames a second', quality: 'Quality', encoder: 'Encoder', camera: 'Camera resolution', sound: 'Sound quality' };
const sizeName = (v: number) => (v === 0 ? 'As the source' : v === 2160 ? '4K (2160p)' : `${v}p`);
const said: { [K in keyof Advised]: (v: Advised[K]) => string } = {
  size: sizeName, fps: (v) => `${v}`, quality: (v) => QUALITIES.find(([id]) => id === v)![1], encoder: (v) => (v === 'auto' ? 'Automatic' : 'Processor'), camera: sizeName, sound: (v) => `${v} kbit/s`,
};
const say = <K extends keyof Advised>(key: K, s: Advised) => said[key](s[key]);
const GB = 1024 ** 3;

function Line({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return <div className="setrow"><div className="setrow__text"><b>{title}</b>{hint && <p>{hint}</p>}</div><div className="setrow__ctl">{children}</div></div>;
}

/** `bundle`: the choice of a bundle for the recording and the stream, at the top. */
export function RecordSettings({ ed, rec, bundle }: { ed: Editor; rec: Record_; bundle?: ReactNode }) {
  const { settings: s, setSettings: set, facts, look } = rec;
  useEffect(() => { if (!facts) void look(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const desktop = !!window.desktop;
  const on = (key: { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings], label: string) => <Switch label={label} on={s[key]} onChange={(v) => set({ [key]: v })} />;
  return (
    <>
      {bundle && <><h3><Icon name="sliders" size={14} /> Bundle</h3>{bundle}</>}
      <h3><Icon name="wand" size={14} /> Recommended</h3>
      <Recommended rec={rec} />
      <h3><Icon name="layout" size={14} /> Change between scenes</h3>
      <MoveSettings scenes={rec.scenes} />
      <h3><Icon name="screen" size={14} /> Picture</h3>
      <>
              <Line title="Output resolution" hint="The largest picture that is written. A smaller source keeps its size.">
                <Select label="Output resolution" value={String(s.size)} options={SIZES.map((v) => [String(v), sizeName(v)] as const)} onChange={(v) => set({ size: SIZES.find((x) => String(x) === v) })} />
              </Line>
              <Line title="Frames a second" hint="60 for movement and games, 30 for smaller files. 24 looks like a film, 50 fits TV in Europe and India.">
                <Segmented label="Frames a second" options={FRAMES.map(String)} value={String(s.fps)} onChange={(v) => set({ fps: FRAMES.find((x) => String(x) === v) })} />
              </Line>
              <Line title="Quality" hint={QUALITIES.find(([id]) => id === s.quality)![2]}>
                <Segmented label="Quality" options={QUALITIES.map(([id]) => id)} value={s.quality} render={(v) => QUALITIES.find(([id]) => id === v)![1]} onChange={(quality) => set({ quality })} />
              </Line>
              {s.quality === 'custom' && <Line title="Amount" hint="For each picture. 25 is sharp for Full HD with 60 frames."><NumField label="Megabits a second" unit="Mbit/s" min={LEAST} max={MOST} value={s.mbit} onChange={(mbit) => set({ mbit })} /></Line>}
              <Line title="Encoder" hint="Automatic uses the graphics card when it can, so your other programs stay fast. Choose the processor only when a recording has faults.">
                <Segmented label="Encoder" options={['auto', 'processor']} value={s.encoder} render={(v) => (v === 'auto' ? 'Automatic' : 'Processor')} onChange={(encoder) => set({ encoder })} />
              </Line>
              <Line title="Camera resolution" hint="For every camera without a size of its own in the list of sources.">
                <Segmented label="Camera resolution" options={CAMERAS.map(String)} value={String(s.camera)} render={(v) => sizeName(Number(v))} onChange={(v) => set({ camera: CAMERAS.find((x) => String(x) === v) })} />
              </Line>
              {desktop && <Line title="Mouse pointer" hint="Shows it in recordings of a screen or window.">{on('pointer', 'Mouse pointer')}</Line>}
            </>
      <h3><Icon name="folder" size={14} /> Files</h3>
      <Files rec={rec} />
      <h3><Icon name="sound" size={14} /> Sound</h3>
      <>
              <Line title="Sound quality" hint="For each sound. All are written with 48 kHz.">
                <Select label="Sound quality" value={String(s.sound)} options={SOUNDS.map((v) => [String(v), `${v} kbit/s`] as const)} onChange={(v) => set({ sound: SOUNDS.find((x) => String(x) === v) })} />
              </Line>
              <Line title="Less noise in microphones" hint="Takes out a fan or a hum. Music can suffer.">{on('noise', 'Less noise in microphones')}</Line>
              <Line title="No echo in microphones" hint="Takes out what your speakers play. Not needed with headphones.">{on('echo', 'No echo in microphones')}</Line>
              <Line title="Even loudness" hint="Makes quiet words louder and loud ones quieter.">{on('level', 'Even loudness')}</Line>
            </>
      <h3><Icon name="proxy" size={14} /> Tracks</h3>
      <Tracks ed={ed} rec={rec} />
      <h3><Icon name="sliders" size={14} /> While recording</h3>
      <>
              <Line title="Count down" hint="Seconds before a recording begins.">
                <Segmented label="Count down" options={COUNTS.map(String)} value={String(s.countdown)} render={(v) => (v === '0' ? 'Off' : `${v} s`)} onChange={(v) => set({ countdown: COUNTS.find((x) => String(x) === v) })} />
              </Line>
              {window.desktop?.canHide && <Line title="Show OneClick in recordings and screenshots" hint="Off: its windows are not seen in a recording of the screen. On: for a demo of the app.">
                <Switch label="Show OneClick in recordings and screenshots" on={!s.hideApp} onChange={(v) => set({ hideApp: !v })} />
              </Line>}
              <Line title="Stick to edges" hint="When you move a source in the picture.">{on('snap', 'Stick to edges')}</Line>
              {desktop && <Line title="Keys in every program" hint={`${RECORD_KEY} records and stops. ${PAUSE_KEY} pauses. ${MARK_KEY} marks a moment for the editor. ${NEXT_KEY} shows the next scene, ${SCENE_KEYS} one of the first nine.`} />}
            </>
    </>
  );
}

/** How the files are packed, named and where they go. */
function Files({ rec }: { rec: Record_ }) {
  const { settings: s, setSettings: set } = rec;
  const [here, setHere] = useState<string[] | null>(null);
  useEffect(() => { void codecsHere().then(setHere); }, []);
  const codec = CODECS.find(([id]) => id === s.codec)!;
  const missing = here && !here.includes(s.codec);
  return (
    <>
      <Line title="Codec" hint={missing ? 'This computer cannot record it, so H.264 is used.' : codec[2]}>
        <Select label="Codec" value={s.codec} options={CODECS.filter(([id]) => !here || here.includes(id) || id === s.codec).map(([id, name]) => [id, name] as const)} onChange={(v) => set({ codec: CODECS.find(([id]) => id === v)?.[0] })} />
      </Line>
      <Line title="Format" hint="Safe when the app or the computer stops suddenly: what was recorded until then stays.">
        <b>{s.codec === 'vp9' ? 'WebM' : 'MP4'}</b>
      </Line>
      <Line title="File name" hint="For the files in the folder for recordings.">
        <Select label="File name" value={s.naming} options={NAMINGS.map(([id, name]) => [id, name] as const)} onChange={(v) => set({ naming: NAMINGS.find(([id]) => id === v)?.[0] })} />
      </Line>
      {window.desktop && <><Line title="Folder for recordings" hint="Every finished recording is saved here as a file by itself. Without a folder it is only in the project."><FolderButtons kind="recordings" /></Line><FolderPath kind="recordings" /></>}
    </>
  );
}

function Recommended({ rec }: { rec: Record_ }) {
  const { settings, facts, advice, looking, look, advised, useAdvice } = rec;
  if (!facts || !advice) return <p className="setpage__none">{looking ? 'Looking at your computer…' : 'This computer could not be checked.'}</p>;
  const about = [facts.processor, facts.graphics, facts.memory > 0 && `${Math.round(facts.memory / GB)} GB memory`, facts.free !== null && `${Math.floor(facts.free / GB)} GB free`].filter(Boolean).join(' · ');
  return (
    <>
      <Line title={advised ? 'You use the recommended settings' : 'Recommended for this computer'} hint={about}>
        <Button icon="reset" disabled={looking} onClick={() => void look()}>{looking ? 'Checking…' : 'Check again'}</Button>
        <Button variant="primary" icon="check" disabled={advised || looking} onClick={() => void useAdvice()}>{advised ? 'In use' : 'Use all'}</Button>
      </Line>
      {advice.notes.map((n) => <Note key={n}>{n}</Note>)}
      {ADVISED.map((key) => {
        const same = settings[key] === advice.settings[key];
        return (
          <Line key={key} title={NAMES[key]} hint={advice.why[key]}>
            {!same && <span className="hint">now {say(key, settings)}</span>}
            <b>{say(key, advice.settings)}</b>
            {same && <Icon name="check" size={14} />}
          </Line>
        );
      })}
    </>
  );
}

/** What will be written, one line for each layer of the timeline. */
function Tracks({ ed, rec }: { ed: Editor; rec: Record_ }) {
  const { settings: s } = rec;
  if (!rec.tracks.length) return <p className="setpage__none">Add sources first. Each one gets a track of its own.</p>;
  return (
    <>
      <p className="hint">Each source is recorded on a track of its own, and comes into the editor like that. So you can cut, mute or change one without the others.</p>
      {rec.tracks.map((t) => {
        const source = ed.studio.sources.find((x) => x.id === t.source!.device);
        const { width, height, frameRate = 30 } = (t.source!.picture && source?.stream?.getVideoTracks()[0]?.getSettings()) || {};
        const [w, h] = width && height ? sizeFor(width, height, source?.phone ? 0 : s.size) : [0, 0];
        const fps = source?.kind === 'screen' ? s.fps : Math.min(s.fps, Math.round(frameRate));
        const parts = [t.source!.picture && (w ? `${w} × ${h}, up to ${fps} frames, ${Math.round(bitsFor(s, w, h, fps) / 1e6)} Mbit/s` : 'Picture'), t.source!.sound && `Sound, ${s.sound} kbit/s`].filter(Boolean).join(' · ');
        return (
          <Line key={t.id} title={t.source!.name} hint={parts}>
            {source && <Icon name={SOURCE_ICON[source.kind]} size={14} />}
            <Switch label={`Record ${t.source!.name}`} on={!t.source!.off} onChange={(on) => rec.editSource(t.id, { off: on ? undefined : true })} />
          </Line>
        );
      })}
    </>
  );
}
