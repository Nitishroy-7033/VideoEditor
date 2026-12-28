/**
 * How the phone was turned at each picture of a video. CreatorCam writes it at the end of the file (TurnTrail.kt there), from its
 * motion sensor. With it a shaky video becomes steady without looking at its pictures, also in the dark and with people walking by.
 */
import type { Step } from './steady.ts';

/** `turn` is a quaternion (w, x, y, z) from the axes of the phone to the world. `focal`: the lens, when the long side of the camera picture is 1. */
export interface Turn { at: number; focal: number; front: boolean; /** The recording was paused before it. */ fresh?: boolean; turn: [number, number, number, number] }
/** `held`: how far the phone was turned clockwise. `flip`: the front camera is saved as others see you. `wide` and `tall`: the size of the video, for an upright phone. */
export interface Trail { held: number; flip: boolean; wide: number; tall: number; turns: Turn[] }

const ID = 'OneClickTurns001';
const HEAD = 24;
const ONE = 24; // bytes
const MOST = 64e6;
const BREAK = 0.5; // seconds without a value: another camera, or a pause

/** Finds the box in an MP4 file. Null when it has none. */
export async function readTrail(file: Blob): Promise<Trail | null> {
  let at = 0;
  for (let n = 0; n < 1000 && at + 24 <= file.size; n++) {
    const head = new DataView(await file.slice(at, at + 24).arrayBuffer());
    const kind = head.getUint32(4);
    let length = head.getUint32(0);
    if (length === 1) length = Number(head.getBigUint64(8));
    else if (length === 0) length = file.size - at;
    if (length < 8 || at + length > file.size) return null;
    const own = kind === 0x75756964 /* uuid */ && [...ID].every((c, i) => head.getUint8(8 + i) === c.charCodeAt(0));
    if (own && length < MOST) return parse(new DataView(await file.slice(at + 24, at + length).arrayBuffer()));
    at += length;
  }
  return null;
}

function parse(v: DataView): Trail | null {
  if (v.byteLength < HEAD || v.getUint32(0) !== 1) return null;
  const count = v.getUint32(20);
  if (v.byteLength < HEAD + count * ONE) return null;
  const turns = Array.from({ length: count }, (_, i): Turn => {
    const f = (n: number) => v.getFloat32(HEAD + i * ONE + n * 4);
    return { at: Math.abs(f(0)), ...(f(0) < 0 && { fresh: true }), focal: Math.abs(f(1)), front: f(1) < 0, turn: [f(2), f(3), f(4), f(5)] };
  });
  const trail = { held: v.getUint32(4), flip: v.getUint32(8) === 1, wide: v.getFloat32(12), tall: v.getFloat32(16), turns };
  const fine = trail.wide > 0 && trail.tall > 0 && turns.every((t) => t.focal > 0 && t.turn.every(Number.isFinite));
  return fine ? trail : null;
}

/** Where this direction points in the axes of `b`, when it is given in the axes of `a`. */
function seenFrom(a: Turn['turn'], b: Turn['turn'], v: number[]): number[] {
  const spin = ([w, x, y, z]: number[], [vx, vy, vz]: number[]) => {
    const [tx, ty, tz] = [2 * (y * vz - z * vy), 2 * (z * vx - x * vz), 2 * (x * vy - y * vx)];
    return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx];
  };
  return spin([b[0], -b[1], -b[2], -b[3]], spin(a, v));
}

/** How the picture moved from one value to the next, as `movement` of steady.ts finds it in the pictures. */
function stepOf(t: Trail, a: Turn, b: Turn): Step {
  if (b.fresh || a.front !== b.front || b.at - a.at > BREAK) return { x: 0, y: 0, turn: 0, cut: true };
  const side = a.front ? 1 : -1; // the camera at the back looks away from the screen
  const place = (x: number, y: number) => {
    const [px, py, pz] = seenFrom(a.turn, b.turn, [x, y, side * a.focal]);
    return [(px * b.focal) / (side * pz), (py * b.focal) / (side * pz)];
  };
  const [cx, cy] = place(0, 0);
  const [ex, ey] = place(0.1, 0);
  const mirror = a.front && t.flip ? -1 : 1;
  // From the axes of the screen (y up) to those of the video, which stands upright however the phone was held.
  const h = (t.held * Math.PI) / 180;
  const x = cx * Math.cos(h) + cy * Math.sin(h);
  const y = -cx * Math.sin(h) + cy * Math.cos(h);
  const side90 = t.held % 180 !== 0;
  // A mirrored file is turned over after it was stood up, so only its left and right change.
  return {
    x: (mirror * x) / (side90 ? t.tall : t.wide), y: -y / (side90 ? t.wide : t.tall),
    turn: (-mirror * Math.atan2(ey - cy, ex - cx) * 180) / Math.PI,
  };
}

/** The steps between the pictures from `from` to `to`, ready for `makeSteady`. Null when too much of this part is missing. */
export function stepsOf(t: Trail, from: number, to: number): { steps: Step[]; at: number[] } | null {
  const own = t.turns.filter((x) => x.at >= from - 0.05 && x.at <= to);
  if (own.length < 3 || own[0].at > from + 0.3 || own[own.length - 1].at < to - 0.3) return null;
  return { steps: own.map((b, i) => (i ? stepOf(t, own[i - 1], b) : { x: 0, y: 0, turn: 0 })), at: own.map((x) => x.at) };
}
