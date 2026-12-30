// The sound mixer of the record view: how loud each source is, and whether it is heard. It counts for the stream and for the recording.
// Vertical: strips side by side, as on a mixing desk. Horizontal: rows under each other. Auto takes the one that fits the shape of the panel.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Level } from '../../editor/LiveStudio';
import { IconButton, NumField, Range, Segmented, SwitchRow } from '../../editor/ui';
import { keepMixerView, lastMixerView, MIXER_VIEWS, uprightFor, type MixerView } from './mixerView';
import { LONGEST_SYNC } from './soundCare';
import type { Editor } from '../../editor/useEditor';
import { updateTrack, type Track } from '../../model/project';
import type { Record_ } from './useRecord';

const VIEW_NAME: Record<MixerView, string> = { auto: 'Auto', vertical: 'Vertical', horizontal: 'Horizontal' };

export function SoundMixerPanel({ ed, rec }: { ed: Editor; rec: Record_ }) {
  const box = useRef<HTMLElement>(null);
  const [view, setView] = useState(lastMixerView);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const seen = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height }));
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);
  const sounds = rec.tracks.filter((t) => t.source!.sound);
  const upright = uprightFor(view, size.width, size.height);
  const changed = sounds.filter((t) => t.volume !== undefined);
  return (
    <section ref={box} className="soundmix" aria-label="Sound mixer">
      {!sounds.length ? <p className="hint recview__none">Add a microphone, or a source with sound.</p> : (
        <>
          <div className="soundmix__bar">
            <Segmented label="View" options={MIXER_VIEWS} value={view} render={(v) => VIEW_NAME[v]} onChange={(v) => { setView(v); keepMixerView(v); }} />
            <IconButton icon="reset" label="Every volume back to 100 %" size={14} disabled={!changed.length}
              onClick={() => ed.change((p) => changed.reduce((q, t) => updateTrack(q, t.id, { volume: undefined }), p))} />
          </div>
          <div className={`soundmix__list ${upright ? 'is-upright' : ''}`}>
            {sounds.map((t) => <Channel key={t.id} ed={ed} rec={rec} track={t} upright={upright} />)}
          </div>
          <SwitchRow label="Music gets quieter when you talk" on={rec.care.duck} onChange={(duck) => rec.setCare({ duck })} />
          <p className="hint">Changes the stream at once. In a recording each source keeps its whole sound, and this volume is set on its layer. The delay also moves the clip of a microphone. Quieter music is only in the stream.</p>
        </>
      )}
    </section>
  );
}

function Channel({ ed, rec, track, upright }: { ed: Editor; rec: Record_; track: Track; upright: boolean }) {
  const peak = useRef<HTMLOutputElement>(null);
  const { name, device, off } = track.source!;
  const source = ed.studio.sources.find((s) => s.id === device);
  const percent = Math.round((track.volume ?? 1) * 100);
  const heard = rec.heard.includes(device);
  const silent = !!track.muted || !!off;
  const set = (patch: Partial<Track>, group: string) => ed.change((p) => updateTrack(p, track.id, patch), `${track.id}:${group}`);
  /** The fader moves without steps. Close to 100 % it goes to 100 %. */
  const slide = (v: number) => setVolume(Math.abs(v - 100) < 1 ? 100 : Math.round(v * 10) / 10);
  const setVolume = (v: number) => set({ volume: v === 100 ? undefined : v / 100 }, 'volume');
  return (
    <div className={`soundmix__one ${silent ? 'is-off' : ''}`} role="group" aria-label={name}>
      <div className="soundmix__head">
        <Icon name={source?.kind === 'mic' ? 'mic' : 'sound'} size={14} />
        <span className="soundmix__name" title={name}>{name}</span>
      </div>
      <div className="soundmix__level">
        <Range look={upright ? 'vertical' : undefined} label={`Volume of ${name}`} title="Double-click for 100 %" says={`${percent} %`} min={0} max={200} step="any" fader value={(track.volume ?? 1) * 100} onChange={slide} onReset={() => setVolume(100)} />
        {source?.stream ? <Level stream={source.stream} upright={upright} scale gain={silent ? 0 : percent / 100} peak={peak} /> : <span className="hint">Not connected</span>}
      </div>
      <output ref={peak} className="soundmix__peak" title="The loudest moment just now, in dB. Red: too loud, turn it down" aria-hidden />
      <div className="soundmix__num"><NumField label={`Volume of ${name} in percent`} unit="%" min={0} max={200} value={percent} onChange={setVolume} /></div>
      <div className="soundmix__btns">
        <IconButton icon={track.muted ? 'mute' : 'volume'} label={track.muted ? `Unmute ${name}` : `Mute ${name}`} active={!!track.muted} size={14} onClick={() => set({ muted: !track.muted }, 'mute')} />
        <IconButton icon="hear" label={heard ? `Stop hearing ${name}` : `Hear ${name} here. Use headphones, else it comes back into the microphone`} active={heard} size={14}
          onClick={() => rec.setHeard(heard ? rec.heard.filter((d) => d !== device) : [...rec.heard, device])} />
      </div>
      <div className="soundmix__delay" title="When the sound comes before the picture, as with a camera that is slow. Lips and words are in step again.">
        <span className="caption">Delay</span>
        <NumField label={`Delay of ${name}`} unit="ms" min={0} max={LONGEST_SYNC} step={10} value={rec.care.sync[device] ?? 0} onChange={(ms) => rec.setCare({ sync: { ...rec.care.sync, [device]: ms } })} />
      </div>
    </div>
  );
}
