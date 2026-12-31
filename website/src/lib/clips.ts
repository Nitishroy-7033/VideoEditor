// The moving pictures of the demos: real video files in public/clips. Where they come from is written in public/clips/CREDITS.md.
// One file is played once, however many demos show it. A demo draws the picture of the video on its own canvas.
import { recolor } from '../../../src/engine/chroma.ts';
import { calm } from './util';

export type Pen = CanvasRenderingContext2D;
export type Draw = (c: Pen, w: number, h: number, t: number) => void;
export type ClipName = 'game' | 'gamer' | 'host' | 'guest' | 'both' | 'talk' | 'green' | 'snow' | 'ride';
/** The part to keep when the picture is cut to another shape: the middle as parts of the width and height, and how much closer it is. */
export interface Frame { x?: number; y?: number; zoom?: number }

interface Player { video: HTMLVideoElement; used: number }
const players = new Map<string, Player>();
const file = (name: string, kind: 'mp4' | 'jpg') => `./clips/${name}.${kind}`;
/** Eight frames of a clip side by side, for the timelines. */
export const strip = (name: ClipName | 'app') => `url(${file(name, 'jpg')})`;

function player(name: ClipName, key: string) {
  let p = players.get(key);
  if (!p) {
    const video = document.createElement('video');
    Object.assign(video, { src: file(name, 'mp4'), muted: true, loop: true, playsInline: true, preload: 'auto' });
    players.set(key, p = { video, used: 0 });
  }
  p.used = performance.now();
  return p.video;
}
// A video that no demo draws any more is stopped.
window.setInterval(() => { for (const p of players.values()) if (!p.video.paused && performance.now() - p.used > 600) p.video.pause(); }, 500);

/** Fills the box with the picture and cuts away what is too much. */
function cover(c: Pen, pic: CanvasImageSource, pw: number, ph: number, x: number, y: number, w: number, h: number, { x: fx = 0.5, y: fy = 0.5, zoom = 1 }: Frame) {
  const s = Math.max(w / pw, h / ph) * zoom, sw = w / s, sh = h / s;
  c.drawImage(pic, Math.min(pw - sw, Math.max(0, pw * fx - sw / 2)), Math.min(ph - sh, Math.max(0, ph * fy - sh / 2)), sw, sh, x, y, w, h);
}
function paint(c: Pen, video: HTMLVideoElement, x: number, y: number, w: number, h: number, frame: Frame) {
  if (video.readyState >= 2) cover(c, video, video.videoWidth, video.videoHeight, x, y, w, h, frame);
  else { c.fillStyle = '#1c1e1e'; c.fillRect(x, y, w, h); }
}

/** A clip that plays by itself. */
export const clip = (name: ClipName, frame: Frame = {}): Draw => (c, w, h) => {
  const video = player(name, name);
  if (video.paused && !calm()) void video.play().catch(() => {}); // a browser that refuses to play shows the first picture
  paint(c, video, 0, 0, w, h, frame);
};

/** A clip at one moment, as under the playhead of a timeline. */
export function clipAt(c: Pen, w: number, h: number, name: ClipName, at: number) {
  const video = player(name, `${name} at`);
  if (video.duration && !video.seeking) {
    const to = at % video.duration;
    if (Math.abs(video.currentTime - to) > 0.03) video.currentTime = to;
  }
  paint(c, video, 0, 0, w, h, {});
}

let app: HTMLImageElement | undefined;
/** The screen of a creator: a real picture of the editor, with a clip in its preview. */
export const screen: Draw = (c, w, h, t) => {
  if (!app) { app = new Image(); app.src = file('app', 'jpg'); }
  const s = w / 1440;
  if (app.complete && app.naturalWidth) c.drawImage(app, 0, 0, w, h);
  c.fillStyle = '#000';
  c.fillRect(325 * s, 59 * s, 769 * s, 477 * s);
  c.save();
  c.translate(325 * s, 81 * s);
  c.beginPath(); c.rect(0, 0, 769 * s, 433 * s); c.clip();
  clip('ride')(c, 769 * s, 433 * s, t);
  c.restore();
  for (let i = 0; i < 4; i++) { c.save(); c.translate((447 + i * 59) * s, 797 * s); c.beginPath(); c.rect(0, 0, 59 * s, 33 * s); c.clip(); clip('ride')(c, 59 * s, 33 * s, t); c.restore(); }
};

/** The green of the wall in the clip `green`. */
export const WALL = '#66DD09';
const cutout = { t: -1, pic: document.createElement('canvas') };
/** The reporter without the green wall, cut out by the shader of the app. Once for each picture of the screen, however many demos show it. */
function reporter(t: number) {
  const { pic } = cutout;
  if (cutout.t === t) return pic;
  cutout.t = t;
  pic.width = 960; pic.height = 540; // this also makes it empty
  const c = pic.getContext('2d')!;
  clip('green')(c, 960, 540, t);
  const keyed = recolor(pic, 960, 540, { color: WALL, amount: 40, soft: 20, spill: 80 });
  if (keyed) { c.clearRect(0, 0, 960, 540); c.drawImage(keyed, 0, 0, 960, 540); }
  return pic;
}
/** A camera with a reporter in the snow. Its background can be blurred or taken away. */
export const report = (back: 'sharp' | 'blur' | 'none'): Draw => (c, w, h, t) => {
  c.clearRect(0, 0, w, h);
  if (back !== 'none') {
    c.filter = back === 'blur' ? `blur(${w / 60}px)` : 'none';
    clip('snow', { zoom: back === 'blur' ? 1.15 : 1 })(c, w, h, t);
    c.filter = 'none';
  }
  cover(c, reporter(t), 960, 540, 0, 0, w, h, { x: 0.52, y: 0.42, zoom: 1.2 });
};
