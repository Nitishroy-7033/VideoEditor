// Dubbing: a subtitle language becomes a voice track, each line at the time of its subtitle.
import { useState } from 'react';
import type { Editor } from '../../editor/useEditor';
import { Button, Row, Segmented, Select } from '../../editor/ui';
import { newTrack } from '../../model/project';
import { dubLines, fitSpeed, LOWER_BY, ORIGINAL_NAMES, type DubLine, type Original } from './dub';
import { toWav, VOICES, type VoiceId } from './models';
import { speak } from './voice';

/** A subtitle language that can get a voice. Only English voices exist for now. */
export interface DubTrack { id: string; name: string; lang?: string; lines: DubLine[] }
export const canDub = (t: DubTrack) => (t.lang ?? '').toLowerCase().startsWith('en');

/** Reads each line of a language at its own time onto a new sound layer. Gives how many lines were made. */
export async function dubTrack(ed: Editor, t: DubTrack, voice: VoiceId, original: Original): Promise<number> {
  const lines = dubLines(t.lines);
  const label = `Making the ${t.name} voice`;
  const layer = { ...newTrack('audio', ed.project.tracks), name: `${t.name} voice` };
  const others = ed.project.items.filter((i) => i.type === 'video' || i.type === 'audio').map((i) => i.id);
  let over = 0;
  let made = 0;
  ed.setWorking({ text: label, done: 0 });
  try {
    for (const [k, line] of lines.entries()) {
      const step = (d: number) => ed.setWorking({ text: label, done: (k + d) / lines.length });
      let said = await speak(line.text, voice, 1, step);
      const fit = fitSpeed(said.sound.length / said.rate, line.end - line.at);
      if (fit.speed > 1) said = await speak(line.text, voice, fit.speed, step);
      if (fit.over) over++;
      if (!made) ed.change((p) => ({ ...p, tracks: [...p.tracks, layer] }));
      const [id] = await ed.importFiles([new File([toWav(said.sound, said.rate) as BlobPart], `${t.name} ${k + 1}.wav`, { type: 'audio/wav' })]);
      if (id) { ed.addMedia(id, line.at, layer.id); made++; }
    }
    if (made && original !== 'keep') {
      ed.change((p) => ({ ...p, items: p.items.map((i) => (others.includes(i.id) ? (original === 'mute' ? { ...i, volume: 0 } : { ...i, duck: LOWER_BY }) : i)) }));
    }
    ed.say(`${made} lines are on the layer "${layer.name}"${over ? `. ${over} are too long for their time: shorten them and make the voice again` : ''}`, !over);
  } catch (e) {
    if ((e as Error).message !== 'Not downloaded') ed.say(`The voice was not made. ${(e as Error).message}`);
  } finally {
    ed.setWorking(null);
  }
  return made;
}

let last: { voice: VoiceId; original: Original } = { voice: 'af_heart', original: 'lower' };

export function DubVoice({ ed, tracks }: { ed: Editor; tracks: DubTrack[] }) {
  const usable = tracks.filter(canDub);
  const [pick, setPick] = useState('');
  const [voice, setVoiceState] = useState(last.voice);
  const [original, setOriginalState] = useState(last.original);
  const setVoice = (v: VoiceId) => { last = { ...last, voice: v }; setVoiceState(v); };
  const setOriginal = (v: Original) => { last = { ...last, original: v }; setOriginalState(v); };
  const track = usable.find((t) => t.id === pick) ?? usable[0];
  const busy = !!ed.working;

  const run = (t: DubTrack) => dubTrack(ed, t, voice, original);

  if (!usable.length) return <p className="hint">Translate the subtitles to English first. Voices for other languages come later.</p>;
  return (
    <div className="stack">
      {usable.length > 1 && <Row label="Language"><Select label="Language" value={track.id} options={usable.map((t) => [t.id, t.name] as const)} onChange={setPick} /></Row>}
      <Row label="Voice"><Select label="Voice" value={voice} options={VOICES.map(([id, n, what]) => [id, `${n} (${what})`] as const)} onChange={(v) => setVoice(v as VoiceId)} /></Row>
      <Row label="Original"><Segmented label="Original sound" options={['lower', 'mute', 'keep'] as const} value={original} render={(o) => ORIGINAL_NAMES[o]} onChange={setOriginal} /></Row>
      <Button variant="primary" icon="sparkles" disabled={busy || !dubLines(track.lines).length} onClick={() => void run(track)}>Make {track.name} voice</Button>
      <p className="hint">Each subtitle is read at its own time, a little faster when it is long. The voice goes on a new layer. English only for now. The first time it downloads the voice model (92 MB) once.</p>
    </div>
  );
}
