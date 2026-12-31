// Text to voice: a script becomes a sound clip at the playhead, or each caption is read at its own time.
import { useState } from 'react';
import type { Editor } from '../../editor/useEditor';
import { Button, Row, Select, SliderRow } from '../../editor/ui';
import { toWav, VOICES, type VoiceId } from './models';
import { speak } from './voice';

let last: { voice: VoiceId; speed: number; text: string } = { voice: 'af_heart', speed: 100, text: '' };

export function TextToVoice({ ed, captions = true }: { ed: Editor; captions?: boolean }) {
  const [text, setTextState] = useState(last.text);
  const [voice, setVoiceState] = useState<VoiceId>(last.voice);
  const [speed, setSpeedState] = useState(last.speed);
  const setText = (v: string) => { last = { ...last, text: v }; setTextState(v); };
  const setVoice = (v: VoiceId) => { last = { ...last, voice: v }; setVoiceState(v); };
  const setSpeed = (v: number) => { last = { ...last, speed: v }; setSpeedState(v); };
  const busy = !!ed.working;
  const lines = ed.project.items.filter((i) => i.caption && i.text?.content.trim()).sort((a, b) => a.at - b.at);

  /** Makes the sound of each part and puts it on the timeline. */
  const run = async (parts: { text: string; at: number }[], name: string) => {
    const label = 'Making the voice';
    ed.setWorking({ text: label, done: 0 });
    try {
      for (const [k, part] of parts.entries()) {
        const { sound, rate } = await speak(part.text, voice, speed / 100, (d) => ed.setWorking({ text: label, done: (k + d) / parts.length }));
        const [id] = await ed.importFiles([new File([toWav(sound, rate) as BlobPart], `${name}${parts.length > 1 ? ` ${k + 1}` : ''}.wav`, { type: 'audio/wav' })]);
        if (id) ed.addMedia(id, part.at);
      }
      ed.say(parts.length > 1 ? `${parts.length} voice clips are on the timeline` : 'The voice is on the timeline', true);
    } catch (e) {
      if ((e as Error).message !== 'Not downloaded') ed.say(`The voice was not made. ${(e as Error).message}`);
    } finally {
      ed.setWorking(null);
    }
  };
  const name = VOICES.find(([id]) => id === voice)?.[1] ?? 'Voice';
  return (
    <div className="stack">
      <textarea className="textarea" rows={4} aria-label="Script to read" placeholder="Write or paste the text that the voice reads." value={text} onChange={(e) => setText(e.target.value)} />
      <Row label="Voice"><Select label="Voice" value={voice} options={VOICES.map(([id, n, what]) => [id, `${n} (${what})`] as const)} onChange={(v) => setVoice(v as VoiceId)} /></Row>
      <SliderRow label="Speed %" min={50} max={200} value={speed} normal={100} onChange={setSpeed} />
      <Button icon="sparkles" disabled={busy || !text.trim()} onClick={() => void run([{ text, at: ed.engine.time }], `Voice ${name}`)}>Make voice</Button>
      {captions && <Button icon="captions" disabled={busy || !lines.length} onClick={() => void run(lines.map((c) => ({ text: c.text!.content, at: c.at })), `Captions ${name}`)}>Read the captions aloud</Button>}
      <p className="hint">English only. The first time it downloads the voice model (92 MB) once.</p>
    </div>
  );
}
