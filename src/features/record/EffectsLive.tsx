// A source with effects, as the stream and the recording will show it. Everything else in the preview is drawn by the browser alone, which costs less.
import { useEffect, useRef } from 'react';
import { usePlugins } from '../../editor/usePlugins';
import { isOnCard, onCard } from '../../engine/fx';
import { camerasUseBest, loadBestPeople, loadPeople } from '../../engine/vision';
import { plugged } from '../../model/plugins';
import type { Effect, TrackSource } from '../../model/project';
import type { cssOf } from '../filters';

const WIDE = 960; // pixels. The box is seldom larger on the screen, and the stream has its own picture
const [GAP, SLOW_GAP] = [33, 66]; // ms between two pictures. Finding people takes longer

export function EffectsLive({ stream, effects, crop, tone }: { stream?: MediaStream; effects: Effect[]; crop?: TrackSource['crop']; tone: ReturnType<typeof cssOf> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const version = usePlugins();
  const latest = useRef({ effects, crop, tone });
  latest.current = { effects, crop, tone };
  const people = effects.some((e) => !e.off && plugged.effects.get(e.kind)?.people);
  useEffect(() => { if (people) (camerasUseBest() ? loadBestPeople() : loadPeople()).catch(() => {}); }, [people, version]);
  useEffect(() => {
    if (!stream) return;
    const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
    video.srcObject = stream;
    void video.play().catch(() => {});
    const work = document.createElement('canvas');
    let last = 0;
    let next = 0;
    const draw = (now: number) => {
      next = requestAnimationFrame(draw);
      const el = canvas.current;
      const { effects, crop, tone } = latest.current;
      if (!el || !video.videoWidth || now - last < (people ? SLOW_GAP : GAP) - 4) return;
      last = now;
      const c = crop ?? { l: 0, t: 0, r: 0, b: 0 };
      const [x, y, w, h] = [c.l * video.videoWidth, c.t * video.videoHeight, (1 - c.l - c.r) * video.videoWidth, (1 - c.t - c.b) * video.videoHeight];
      const k = Math.min(1, WIDE / Math.max(w, h));
      const [W, H] = [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))];
      for (const it of [work, el]) if (it.width !== W || it.height !== H) { it.width = W; it.height = H; }
      const pen = work.getContext('2d')!;
      pen.globalCompositeOperation = 'copy';
      pen.filter = tone?.css ?? 'none';
      pen.drawImage(video, x, y, w, h, 0, 0, W, H);
      pen.filter = 'none';
      if (tone?.tint) { pen.globalCompositeOperation = 'multiply'; pen.fillStyle = `rgb(${tone.tint.join(',')})`; pen.fillRect(0, 0, W, H); }
      pen.globalCompositeOperation = 'copy';
      for (const e of effects) {
        const made = !e.off && isOnCard(e.kind) ? onCard(work, e, now / 1000) : null;
        if (made) pen.drawImage(made, 0, 0);
      }
      const out = el.getContext('2d')!;
      out.globalCompositeOperation = 'copy';
      out.drawImage(work, 0, 0);
    };
    next = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(next); video.srcObject = null; };
  }, [stream, people]);
  return <canvas ref={canvas} className="recview__page" />;
}
