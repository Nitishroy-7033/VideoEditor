// What the sound looks like while it plays: loudness, frequencies, and how left and right differ.
import { useEffect, useRef, useState } from 'react';
import { likeness } from '../engine/meter';
import { minus } from './audioTools';
import { token } from './look';
import type { Editor } from './useEditor';

const told = (v: number) => (v > -70 ? minus(v) : '−∞');

/** The numbers next to the volume of everything. "So far" starts again with every playback. */
export function LoudnessNumbers({ ed }: { ed: Editor }) {
  const { meter } = ed.engine;
  const read = () => ({ short: told(meter.short), whole: told(meter.integrated), peak: told(20 * Math.log10(meter.peak)), clipped: meter.clipped });
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setNow((old) => { const next = read(); return Object.entries(next).some(([k, v]) => old[k as keyof typeof old] !== v) ? next : old; }), 100);
    return () => clearInterval(timer);
  }, [meter]);
  return (
    <div className="loud">
      <span className="caption">LUFS</span>
      <dl>
        <dt title="Of the last three seconds">Now</dt><dd data-loud="short">{now.short}</dd>
        <dt title="Since the start of the playback, as YouTube measures it">So far</dt><dd data-loud="whole">{now.whole}</dd>
        <dt title="The loudest moment since the start of the playback">Peak dB</dt><dd data-loud="peak">{now.peak}</dd>
      </dl>
      <button type="button" className="loud__light" aria-pressed={now.clipped} disabled={!now.clipped} title={now.clipped ? 'The sound was cut off at the top. Click to switch the light off.' : 'Turns red when the sound is too loud, and stays red'}
        onClick={() => { meter.clipped = false; setNow(read()); }}>{now.clipped ? 'Too loud' : 'Not too loud'}</button>
    </div>
  );
}

const [LOW, HIGH] = [40, 16000]; // hertz
const MARKS = [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k']] as const;
const BARS = 56;
const [BW, BH] = [BARS * 10, 180];
const SIDE = 200;
const along = (hz: number) => Math.log(hz / LOW) / Math.log(HIGH / LOW);

export function Meters({ ed }: { ed: Editor }) {
  const { engine } = ed;
  const bars = useRef<HTMLCanvasElement>(null);
  const sides = useRef<HTMLCanvasElement>(null);
  const [same, setSame] = useState(1);
  useEffect(() => {
    const [one, two] = [bars.current!.getContext('2d')!, sides.current!.getContext('2d')!];
    const levels = new Float32Array(BARS);
    let still = false;
    const look = () => {
      // When it is stopped, the bars fall down once and then nothing is drawn any more.
      if (!engine.playing && still) return;
      const found = engine.meter.frequencies();
      one.clearRect(0, 0, BW, BH);
      one.strokeStyle = token('--tint-2');
      one.beginPath();
      for (let i = 1; i < 4; i++) { one.moveTo(0, (i * BH) / 4); one.lineTo(BW, (i * BH) / 4); }
      one.stroke();
      one.fillStyle = token('--value');
      for (let i = 0; i < BARS; i++) {
        let top = -120;
        if (found) {
          const at = (k: number) => ((LOW * (HIGH / LOW) ** (k / BARS)) / found.top) * found.values.length;
          for (let k = Math.floor(at(i)); k <= Math.max(Math.floor(at(i)), Math.ceil(at(i + 1)) - 1); k++) top = Math.max(top, found.values[k]);
        }
        // From -84 dB at the bottom to 0 dB at the top.
        levels[i] = Math.max(engine.playing ? Math.min(1, 1 + top / 84) : 0, levels[i] - 0.05, 0);
        one.fillRect(i * 10 + 1, BH * (1 - levels[i]), 8, BH * levels[i]);
      }
      const wave = engine.playing ? engine.meter.wave() : null;
      two.clearRect(0, 0, SIDE, SIDE);
      two.strokeStyle = token('--tint-2');
      two.beginPath();
      two.moveTo(SIDE / 2, 0); two.lineTo(SIDE / 2, SIDE); two.moveTo(0, SIDE / 2); two.lineTo(SIDE, SIDE / 2);
      two.stroke();
      if (wave) {
        // Turned by 45 degrees: the same sound on both sides is a line that stands up.
        const [left, right] = wave;
        two.fillStyle = token('--ok');
        two.globalAlpha = 0.6;
        const size = (SIDE / 2) * 0.95 * Math.SQRT1_2;
        left.forEach((l, i) => two.fillRect(SIDE / 2 + (right[i] - l) * size - 0.75, SIDE / 2 - (l + right[i]) * size - 0.75, 1.5, 1.5));
        two.globalAlpha = 1;
        const value = Math.round(likeness(wave) * 20) / 20;
        setSame(value);
      }
      still = !engine.playing && levels.every((v) => v === 0);
    };
    look();
    const timer = setInterval(look, 50);
    return () => clearInterval(timer);
  }, [engine]);
  return (
    <div className="screen">
      <header className="screen__head"><h2>Meters</h2></header>
      <div className="soundmeters">
        <figure className="soundmeters__bars">
          <figcaption className="caption">Frequencies in Hz</figcaption>
          <canvas ref={bars} width={BW} height={BH} aria-label="How loud low and high tones are" />
          <div className="soundmeters__marks" aria-hidden>{MARKS.map(([hz, name]) => <span key={hz} style={{ left: `${along(hz) * 100}%` }}>{name}</span>)}</div>
        </figure>
        <figure className="soundmeters__sides" title="A line that stands up: the same on both sides. A wide cloud: left and right differ. A line that lies down: they cancel each other on a phone speaker.">
          <figcaption className="caption">Left and right</figcaption>
          <canvas ref={sides} width={SIDE} height={SIDE} aria-label="How left and right differ" />
          <div className={`soundmeters__same ${same < 0 ? 'is-bad' : ''}`} role="img" aria-label={`Likeness of left and right: ${same}`}><i style={{ left: `${(same + 1) * 50}%` }} /><span>−1</span><span>0</span><span>+1</span></div>
        </figure>
      </div>
    </div>
  );
}
