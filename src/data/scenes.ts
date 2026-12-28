// Moving pictures for the examples of the website (src/site). They are drawn here, so the website needs no video files.
// Their colors are content, like the colors of a video.
import { NEW_COLORS } from './catalog.ts';

export type SceneKind = 'sunset' | 'city' | 'studio';
type Pen = CanvasRenderingContext2D;

/** Where the walking person is at a time, as parts of the picture. It walks to the right and back. */
export function figureAt(t: number): { x: number; y: number; right: boolean } {
  const round = (t / 9) % 2;
  const right = round < 1;
  return { x: 0.14 + 0.72 * (right ? round : 2 - round), y: 0.8, right };
}

function sky(c: Pen, w: number, h: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, 0, 0, h);
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

/** A row of hills that moves slowly to the left and repeats. */
function hills(c: Pen, w: number, h: number, base: number, height: number, shift: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, h);
  for (let x = 0; x <= w; x += 6) {
    const a = (x + shift) / w;
    c.lineTo(x, h * (base - height * (0.55 + 0.3 * Math.sin(a * 5.1) + 0.15 * Math.sin(a * 12.3 + 1))));
  }
  c.lineTo(w, h);
  c.fill();
}

function cloud(c: Pen, x: number, y: number, s: number, color: string) {
  c.fillStyle = color;
  for (const [dx, dy, r] of [[0, 0, 1], [0.9, 0.1, 0.8], [-0.9, 0.15, 0.7], [0.3, -0.45, 0.75]]) {
    c.beginPath();
    c.ellipse(x + dx * s, y + dy * s, r * s, r * s * 0.62, 0, 0, Math.PI * 2);
    c.fill();
  }
}

function sunset(c: Pen, w: number, h: number, t: number) {
  sky(c, w, h, [[0, '#1c2b52'], [0.45, '#b4567a'], [0.7, '#f2945a'], [1, '#ffd98a']]);
  c.fillStyle = '#fff1c4';
  c.beginPath();
  c.arc(w * 0.68, h * 0.56, h * 0.11, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < 3; i++) cloud(c, ((w * (0.2 + i * 0.37) + t * (9 + i * 4)) % (w * 1.3)) - w * 0.15, h * (0.16 + i * 0.09), h * 0.07, 'rgba(255, 214, 196, .55)');
  hills(c, w, h, 0.8, 0.34, t * 6, '#5b3a66');
  hills(c, w, h, 0.9, 0.24, t * 14 + 300, '#33264a');
  c.fillStyle = '#1f1a30';
  c.fillRect(0, h * 0.86, w, h * 0.14);
}

function city(c: Pen, w: number, h: number, t: number) {
  sky(c, w, h, [[0, '#070b1c'], [0.7, '#1b2a55'], [1, '#3a2f63']]);
  c.fillStyle = '#e8ecff';
  c.beginPath();
  c.arc(w * 0.2, h * 0.22, h * 0.07, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < 14; i++) {
    const bw = w / 12;
    const x = ((i * bw - t * 10) % (w + bw * 2) + w + bw * 2) % (w + bw * 2) - bw;
    const bh = h * (0.28 + 0.3 * Math.abs(Math.sin(i * 2.7)));
    c.fillStyle = i % 2 ? '#141a33' : '#0f1428';
    c.fillRect(x, h * 0.86 - bh, bw * 0.9, bh);
    for (let r = 0; r < 6; r++) for (let k = 0; k < 3; k++) {
      if (Math.sin(i * 7 + r * 3 + k * 5) < 0.1) continue;
      c.fillStyle = Math.sin(i + r + k + Math.floor(t / 2)) > 0.6 ? '#ffe08a' : '#6c7bd1';
      c.fillRect(x + bw * (0.14 + k * 0.24), h * 0.86 - bh + bh * (0.08 + r * 0.14), bw * 0.13, bh * 0.07);
    }
  }
  c.fillStyle = '#090c1a';
  c.fillRect(0, h * 0.86, w, h * 0.14);
}

/** The person: a head, a body, two arms and two legs that swing. */
export function drawFigure(c: Pen, w: number, h: number, t: number) {
  const { x, y, right } = figureAt(t);
  const s = h * 0.3;
  const swing = Math.sin(t * 6) * 0.35;
  c.save();
  c.translate(x * w, y * h + Math.abs(Math.sin(t * 6)) * -s * 0.03);
  c.scale(right ? 1 : -1, 1);
  c.lineCap = 'round';
  const limb = (fromY: number, length: number, turn: number, color: string, wide: number) => {
    c.strokeStyle = color;
    c.lineWidth = s * wide;
    c.beginPath();
    c.moveTo(0, fromY);
    c.lineTo(Math.sin(turn) * length, fromY + Math.cos(turn) * length);
    c.stroke();
  };
  limb(-s * 0.42, s * 0.42, swing, '#28324d', 0.11);
  limb(-s * 0.42, s * 0.42, -swing, '#303c5c', 0.11);
  limb(-s * 0.74, s * 0.3, -swing * 1.2, '#d9472f', 0.08);
  c.fillStyle = '#ef5b3f';
  c.beginPath();
  c.roundRect(-s * 0.13, -s * 0.8, s * 0.26, s * 0.42, s * 0.09);
  c.fill();
  limb(-s * 0.74, s * 0.3, swing * 1.2, '#ef5b3f', 0.08);
  c.fillStyle = '#f2c9a5';
  c.beginPath();
  c.arc(0, -s * 0.92, s * 0.1, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#3b2a22';
  c.beginPath();
  c.arc(-s * 0.01, -s * 0.95, s * 0.1, Math.PI * 0.9, Math.PI * 2.1);
  c.fill();
  c.restore();
}

/** One moment of a scene. `studio` is a person in front of a green screen. */
export function drawScene(c: Pen, w: number, h: number, t: number, kind: SceneKind, person = true) {
  if (kind === 'studio') {
    c.fillStyle = NEW_COLORS.screen;
    c.fillRect(0, 0, w, h);
  } else if (kind === 'city') city(c, w, h, t);
  else sunset(c, w, h, t);
  if (person) drawFigure(c, w, h, t);
}

/** The picture of a clip in a small timeline: a few colors that tell the clips apart. */
export const CLIP_COLORS = ['#f2945a', '#5b8def', '#b4567a', '#3fb58a'];
