// The files of all recordings, written to the disk while they run, and the simple recorder for the voice over.
// Sources that are recorded together use the exact recorder in src/features/record.
import { LIVE_BITS, SOUND_BITS } from '../model/takes';

// Not H.264: the encoder of the computer sometimes starts late or not at all, and then the file has only sound.
const PICTURE = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const SOUND = ['audio/webm;codecs=opus', 'audio/webm'];
const PIECE = 8 * 1024 * 1024;

/** What a recording is for. It is kept beside the file, so it finds its place also after a crash. */
export interface RecordInfo {
  project: string;
  take: string;
  track: string;
  name: string;
  /** Second of the timeline at which it starts. */
  at: number;
  device: string;
  kind: 'phone' | 'camera' | 'mic' | 'screen' | 'sound' | 'voice';
  type: string;
  /** It has a sound, also when it has a picture too. */
  sound: boolean;
  /** Milliseconds, when it was made. */
  made: number;
  /** The phone keeps a better recording of the same. */
  waits?: boolean;
  clock?: number;
  /** Seconds of pause before it began. */
  skipped?: number;
  /** Its times come from the device itself, so it is in step without a comparison of the sound. */
  exact?: boolean;
}
export interface Recorded { info: RecordInfo; blob: Blob; /** Deletes it from the disk. Only after it is stored somewhere else. */ forget(keepAs?: string): Promise<void>; /** Nobody took it now: `leftRecordings` finds it again. */ leave(): void }
/** The name of a recording in the folder for recordings: the project, the source and when, as "Talk - Camera 2026-12-29 14.05.webm". `naming` is the choice in the settings of a recording: which part comes first. */
export function keepName(info: RecordInfo, project: string, naming: 'project' | 'date' | 'source' = 'project') {
  const d = new Date(info.made ?? Date.now());
  const two = (n: number) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
  const ext = info.type.includes('mp4') ? 'mp4' : info.type.includes('ogg') ? 'ogg' : 'webm';
  const name = naming === 'date' ? `${when} ${project} - ${info.name}` : naming === 'source' ? `${info.name} ${when}` : `${project} - ${info.name} ${when}`;
  return `${name}.${ext}`;
}
/** What this window has in its hands, so it is not found a second time. */
const taken = new Set<string>();
export interface Recording {
  info: RecordInfo;
  /** `performance.now()` at its start. */
  begun: number;
  /** False after it ended, also when it ended by itself because the device went away. */
  running(): boolean;
  /** Pictures that were left out because the computer was too slow. */
  lost?(): number;
  /** Null when nothing was recorded. */
  stop(): Promise<Recorded | null>;
}

async function fromDisk(id: string, size: number, type: string): Promise<Blob> {
  const parts: Blob[] = [];
  for (let at = 0; at < size; at += PIECE) parts.push(new Blob([await window.desktop!.recRead(id, at, Math.min(PIECE, size - at)) as BlobPart]));
  return new Blob(parts, { type });
}

/** The file of one recording. `bad`: nothing more can be written. */
export function keepOnDisk(info: RecordInfo, bad: () => void) {
  const bridge = window.desktop?.recOpen ? window.desktop : undefined;
  const memory: Blob[] = [];
  const file = bridge?.recOpen(JSON.stringify(info));
  // The pieces wait for the file and for each other, so their order stays.
  let work: Promise<unknown> = file ?? Promise.resolve();
  work.catch(bad);
  return {
    add(data: Blob | Uint8Array<ArrayBuffer>) {
      if (!bridge) { memory.push(data instanceof Blob ? data : new Blob([data])); return; }
      work = work.then(async () => bridge.recAdd(await file!, data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data));
      work.catch(bad);
    },
    /** Null when nothing was recorded. */
    async finish(): Promise<Recorded | null> {
      if (!bridge) return memory.length ? { info, blob: new Blob(memory, { type: info.type }), forget: async () => {}, leave() {} } : null;
      await work.catch(() => {}); // what was written until then is good
      const id = await file!.catch(() => null);
      if (id === null) return null;
      taken.add(id);
      const size = await bridge.recEnd(id).catch(() => 0);
      if (!size) { await bridge.recForget(id); return null; }
      return { info, blob: await fromDisk(id, size, info.type), forget: (keepAs?: string) => bridge.recForget(id, keepAs), leave: () => { taken.delete(id); } };
    },
  };
}

/** Records a stream until `stop`, or until all its tracks end. `ended`: it ended by itself, `why` is for the user when the disk is the reason. */
export function startRecording(stream: MediaStream, about: Omit<RecordInfo, 'type' | 'sound'>, ended?: (why?: string) => void): Recording {
  const picture = stream.getVideoTracks().length > 0;
  const mimeType = (picture ? PICTURE : SOUND).find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: picture ? LIVE_BITS : undefined, audioBitsPerSecond: SOUND_BITS, videoKeyFrameIntervalDuration: picture ? 1000 : undefined } as MediaRecorderOptions);
  const info: RecordInfo = { ...about, sound: stream.getAudioTracks().length > 0, type: rec.mimeType.split(';')[0] || (picture ? 'video/webm' : 'audio/webm') };
  let failed = '';
  let wanted = false;
  const file = keepOnDisk(info, () => { if (failed) return; failed = 'The disk is full or was removed'; if (rec.state !== 'inactive') rec.stop(); });
  rec.ondataavailable = ({ data }) => { if (data.size) file.add(data); };
  const over = new Promise<void>((done) => { rec.onstop = () => { done(); if (!wanted) ended?.(failed || undefined); }; });
  rec.start(1000);
  const begun = performance.now();
  let ending: Promise<Recorded | null> | undefined;
  const finish = async (): Promise<Recorded | null> => {
    wanted = true;
    if (rec.state !== 'inactive') rec.stop();
    await over;
    return file.finish();
  };
  return { info, begun, running: () => rec.state !== 'inactive', stop: () => (ending ??= finish()) };
}

/** Recordings of this project that were cut off by closing the app or by a crash. `known`: is there still a project with this id? */
export async function leftRecordings(project: string, known: (id: string) => boolean): Promise<Recorded[]> {
  const bridge = window.desktop;
  if (!bridge?.recLeft) return [];
  const out: Recorded[] = [];
  for (const { id, info: text, size } of await bridge.recLeft()) {
    if (taken.has(id)) continue;
    let info: RecordInfo;
    try { info = JSON.parse(text); } catch { continue; }
    if (!size) { await bridge.recForget(id); continue; }
    // The project is gone. The recording goes to the open one rather than nowhere.
    if (info.project !== project && known(info.project)) continue;
    taken.add(id);
    out.push({ info, blob: await fromDisk(id, size, info.type), forget: (keepAs?: string) => bridge.recForget(id, keepAs), leave: () => { taken.delete(id); } });
  }
  return out;
}
