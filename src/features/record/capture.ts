// The helper of the desktop app (electron/capture): the sound of one program, and a screen that Windows and the graphics card record with up to 60 pictures a second.
// Its times are those of the computer, so what it sends goes on the shared clock without a guess.
import { AppendOnlyStreamTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import { keepOnDisk, type RecordInfo, type Recording } from '../../engine/recorder';
import { isLeftOut, passed, type Clock } from './clock';
import { codecOf } from './h264';

const FACTS = 1, PICTURE = 2, SOUND = 3, FAILED = 4, OVER = 0;
const START = 10000; // ms that the helper has for its first picture or sound. A busy computer needs more than 4 seconds. A failure is known at once
const END = 4000; // ms that it has for the last ones

type Piece = (kind: number, key: boolean, here: number, data: Uint8Array) => void;
/** Starts a task of the helper. `here` is `performance.now()`. Null: there is no helper, or it cannot do this. */
async function helper(what: Parameters<NonNullable<typeof window.desktop>['captureStart']>[0], piece: Piece) {
  const bridge = window.desktop;
  if (!bridge?.captureStart) return null;
  // Both clocks run alike, so one comparison is enough. The answer that came fastest says it best.
  let [ahead, quickest] = [0, Infinity];
  for (let i = 0; i < 8; i++) {
    const before = performance.now();
    const there = await bridge.captureNow();
    const took = performance.now() - before;
    if (took < quickest) [ahead, quickest] = [before + took / 2 - there, took];
  }
  const early: Parameters<Parameters<typeof bridge.onCapture>[0]>[] = [];
  let id: number | null = null;
  const take = (...[n, kind, key, time, data]: Parameters<Parameters<typeof bridge.onCapture>[0]>) => { if (n === id) { if (kind === OVER) off(); piece(kind, key, time + ahead, data ?? new Uint8Array()); } };
  const off = bridge.onCapture((...all) => { if (id === null) early.push(all); else take(...all); });
  id = await bridge.captureStart(what).catch(() => null);
  if (id === null) { off(); return null; }
  const mine = id;
  early.forEach((all) => take(...all));
  return { ask: () => bridge.captureDo(mine, 'key'), stop: () => bridge.captureDo(mine, 'stop') };
}
/** A promise that is settled from outside. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (why: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const textOf = (data: Uint8Array) => new TextDecoder().decode(data);

/* ---------- The sound of one program ---------- */

/** In Chromium, but not yet in the types of TypeScript. */
declare class MediaStreamTrackGenerator<T> extends MediaStreamTrack { constructor(init: { kind: 'audio' | 'video' }); readonly writable: WritableStream<T> }

const PROGRAM = 'sound:app:';
export const isProgram = (id: string) => id.startsWith(PROGRAM);
/** The programs that have sound now. */
export async function findPrograms(): Promise<{ id: string; name: string }[]> {
  return ((await window.desktop?.capturePrograms?.().catch(() => [])) ?? []).map((p) => ({ id: PROGRAM + p.exe.toLowerCase(), name: p.name }));
}

/** The sound of one program as a stream, like that of a microphone. */
export async function openProgram(id: string): Promise<MediaStream> {
  const track = new MediaStreamTrackGenerator<AudioData>({ kind: 'audio' });
  const writer = track.writable.getWriter();
  const { promise, resolve, reject } = later<void>();
  const h = await helper({ kind: 'program', exe: id.slice(PROGRAM.length) }, (kind, _key, here, data) => {
    if (kind === SOUND && track.readyState === 'live') {
      const numberOfFrames = data.byteLength / 8;
      void writer.write(new AudioData({ format: 'f32', sampleRate: 48000, numberOfChannels: 2, numberOfFrames, timestamp: Math.round(here * 1000), data: data as BufferSource })).catch(() => {});
      resolve();
    } else if (kind === FAILED) reject(new Error(textOf(data)));
    else if (kind === OVER) { reject(new Error('It ended')); void writer.close().catch(() => {}); } // the track ends with it
  });
  if (!h) throw new Error('There is no helper');
  const stop = track.stop.bind(track);
  track.stop = () => { h.stop(); stop(); };
  const late = setTimeout(() => reject(new Error('It gives no sound')), START);
  try { await promise; } catch (e) { track.stop(); throw e; } finally { clearTimeout(late); }
  return new MediaStream([track]);
}

/* ---------- A screen ---------- */

interface Picture { key: boolean; here: number; data: Uint8Array }
/** A screen that the helper already sends. It waits for the recording to begin. */
export interface Grab {
  width: number;
  height: number;
  used: boolean;
  late(): number;
  ask(): void;
  stop(): void;
  /** Gives every picture from now on. `over`: it ended. */
  listen(give: (p: Picture) => void, over: () => void): void;
}

/** Null: this screen has to be recorded in the usual way. */
export async function openGrab(device: string, fps: number, bits: number, short: number, pointer: boolean, whole: number, steady: boolean): Promise<Grab | null> {
  const [size, first] = [later<{ width: number; height: number } | null>(), later<boolean>()];
  let give: ((p: Picture) => void) | undefined;
  let over: (() => void) | undefined;
  let done = false;
  let late = 0;
  const h = await helper({ kind: 'screen', id: device.slice('screen:'.length), fps, bits, short, pointer, whole, steady }, (kind, key, here, data) => {
    if (kind === PICTURE) { first.resolve(true); give?.({ key, here, data }); }
    else if (kind === FACTS) { const facts = JSON.parse(textOf(data)); if (facts.width) size.resolve(facts); if (facts.late) late = facts.late; }
    else { if (kind === FAILED) console.info('The helper:', textOf(data)); size.resolve(null); first.resolve(false); if (kind === OVER) { done = true; over?.(); } }
  });
  if (!h) return null;
  const timer = setTimeout(() => { size.resolve(null); first.resolve(false); }, START);
  const facts = (await first.promise) ? await size.promise : null;
  clearTimeout(timer);
  if (!facts) { h.stop(); return null; }
  return { ...facts, ...h, used: false, late: () => late, listen(g, o) { give = g; over = o; if (done) o(); } };
}

/** Writes what the helper sends into a file. The same as `startExact`, but nothing has to be encoded here. */
export function startGrab(grab: Grab, about: Omit<RecordInfo, 'type' | 'sound'>, { clock, fps, from }: { clock(): Clock; fps: number; from: number }, ended?: (why?: string) => void): Recording {
  grab.used = true;
  const info: RecordInfo = { ...about, sound: false, type: 'video/mp4' };
  let failure = '';
  let over = false;
  let wanted = false;
  const { promise: closed, resolve: close } = later<void>();
  const finishEarly = (why?: string) => { if (over) return; over = true; grab.stop(); if (!wanted) ended?.(why); };
  const fail = (why: string) => { failure ||= why; finishEarly(why); };
  const file = keepOnDisk(info, () => fail('The disk is full or was removed'));
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1 }), target: new AppendOnlyStreamTarget(new WritableStream({ write: (data) => { file.add(data.slice()); } })) });
  const pictures = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(pictures);
  let line: Promise<unknown> = output.start();
  let meta: EncodedVideoChunkMetadata | undefined;
  let lastAt = -1;
  let whole = false; // after a pause only a whole picture can be the next one
  let until = Infinity; // the recording ended here
  grab.ask();
  grab.listen(({ key, here, data }) => {
    if (over) return;
    if (isLeftOut(clock(), Math.min(here, until))) { whole = false; return; }
    if (!whole && !key) { grab.ask(); return; }
    whole = true;
    const second = Math.max(0, passed(clock(), Math.min(here, until)) - from);
    // The first picture stands from the start on. Every picture has to be written, because the next one builds on it.
    const at = lastAt < 0 ? 0 : Math.max(second, lastAt + 0.0005);
    lastAt = at;
    if (!meta) meta = { decoderConfig: { codec: codecOf(data) ?? 'avc1.640033', codedWidth: grab.width, codedHeight: grab.height, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } } };
    const packet = new EncodedPacket(data, key ? 'key' : 'delta', at, 1 / fps);
    line = line.then(() => (failure ? undefined : pictures.add(packet, meta))).catch(() => fail('This computer cannot write it'));
  }, () => { finishEarly(); close(); });

  let ending: ReturnType<Recording['stop']> | undefined;
  const finish = async () => {
    wanted = true;
    until = performance.now();
    grab.stop(); // it sends the last picture once more, so the file is as long as the others
    await Promise.race([closed, new Promise((done) => setTimeout(done, END))]);
    over = true;
    await line;
    try { await output.finalize(); } catch { await output.cancel().catch(() => {}); }
    return file.finish();
  };
  return { info, begun: performance.now(), running: () => !over, lost: () => grab.late(), stop: () => (ending ??= finish()) };
}
