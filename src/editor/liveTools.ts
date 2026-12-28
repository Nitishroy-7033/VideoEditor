// Phones as live cameras: CreatorCam sends its picture over the Wi-Fi, and all phones are recorded at once. See docs/phone-link-plan.md.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Media } from '../model/media';
import * as P from '../model/project';
import type { History, Project } from '../model/project';

// Not H.264: the encoder of the computer sometimes starts late or not at all, and then the file has only sound.
const TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const RATE = 12e6;
const SEARCH = 2000; // ms to find the ways to the phone
const MOST = 6;
const NEAR = 0.8; // seconds that two phones can be apart. A match farther away is a sound that only repeats

export interface LivePhone { id: string; name: string; stream: MediaStream; /** The picture goes through. */ on: boolean; front?: boolean }
interface Line { pc: RTCPeerConnection; ctl?: RTCDataChannel }

interface Parts {
  history: RefObject<History>;
  media: RefObject<Media[]>;
  change(fn: (p: Project) => Project): void;
  importFiles(files: Iterable<File>): Promise<string[]>;
  say(text: string, ok?: boolean): void;
}

export function useLive({ history, media, change, importFiles, say }: Parts) {
  const [phones, setPhones] = useState<LivePhone[]>([]);
  /** When the recording began, or null. */
  const [liveSince, setLiveSince] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const lines = useRef(new Map<string, Line>());
  const takes = useRef<{ name: string; rec: MediaRecorder; parts: Blob[]; begun: number; done: Promise<void> }[]>([]);
  const patch = useCallback((id: string, p: Partial<LivePhone>) => setPhones((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x))), []);
  const tell = (id: string, command: object) => { const c = lines.current.get(id)?.ctl; if (c?.readyState === 'open') c.send(JSON.stringify(command)); };

  const drop = useCallback((id: string) => {
    lines.current.get(id)?.pc.close();
    lines.current.delete(id);
    setPhones((all) => all.filter((x) => x.id !== id));
  }, []);
  useEffect(() => { const all = lines.current; return () => { for (const l of all.values()) l.pc.close(); all.clear(); }; }, []);

  /** A phone asks to be shown. Gives the answer for its connection, or null for anything that is not a phone. */
  const answerLive = useCallback(async (json: string) => {
    const { id, name, offer } = JSON.parse(json) as { id?: unknown; name?: unknown; offer?: unknown };
    if (typeof id !== 'string' || typeof offer !== 'string') return null;
    if (!lines.current.has(id) && lines.current.size >= MOST) return null;
    drop(id); // the same phone again
    const pc = new RTCPeerConnection();
    const line: Line = { pc };
    lines.current.set(id, line);
    const own = () => lines.current.get(id) === line;
    const stream = new MediaStream();
    pc.ontrack = (e) => stream.addTrack(e.track);
    pc.ondatachannel = ({ channel }) => {
      line.ctl = channel;
      const begin = () => channel.send(JSON.stringify({ onAir: true })); // a stream waits until somebody looks
      if (channel.readyState === 'open') begin(); else channel.onopen = begin;
      channel.onmessage = (e) => {
        try {
          const { facing } = (JSON.parse(e.data) as { state?: { camera?: { facing?: string } } }).state?.camera ?? {};
          if (facing && own()) patch(id, { front: facing === 'front' });
        } catch { /* a newer phone may say other things */ }
      };
    };
    pc.onconnectionstatechange = () => {
      if (!own()) return;
      if (pc.connectionState === 'connected') patch(id, { on: true });
      if (pc.connectionState === 'disconnected') patch(id, { on: false });
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(id);
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: offer });
      await pc.setLocalDescription(await pc.createAnswer());
      if (pc.iceGatheringState !== 'complete') {
        await new Promise<void>((done) => {
          const late = setTimeout(done, SEARCH);
          pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(late); done(); } });
        });
      }
    } catch (e) {
      if (own()) drop(id);
      throw e;
    }
    if (!own()) return null;
    const label = String(name ?? '').slice(0, 40).trim() || 'Phone';
    setPhones((all) => [...all, { id, name: label, stream, on: pc.connectionState === 'connected' }]);
    say(`${label} is a live camera now. See the library page "Phone"`, true);
    return { answer: pc.localDescription!.sdp };
  }, [drop, patch, say]);

  const recordLive = useCallback(() => {
    if (takes.current.length) return;
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    for (const p of phones.filter((x) => x.on)) {
      try {
        const rec = new MediaRecorder(p.stream, { mimeType: type, videoBitsPerSecond: RATE });
        const parts: Blob[] = [];
        rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        // It also stops by itself, when the phone goes away. What there is until then is kept.
        const done = new Promise<void>((r) => { rec.onstop = () => r(); });
        rec.start(1000);
        takes.current.push({ name: p.name, rec, parts, begun: performance.now(), done });
      } catch {
        say(`${p.name} cannot be recorded`);
      }
    }
    if (takes.current.length) setLiveSince(Date.now());
  }, [phones, say]);

  /** Ends the recording and puts one clip for each phone behind the video, each on its own layer and in step. */
  const stopLive = useCallback(async () => {
    const all = takes.current;
    if (!all.length || saving) return;
    setSaving(true);
    try {
      for (const t of all) if (t.rec.state !== 'inactive') t.rec.stop();
      await Promise.all(all.map((t) => t.done));
      const good = all.filter((t) => t.parts.length);
      const time = new Date().toTimeString().slice(0, 5).replace(':', '-');
      const names = good.map((t, i) => (good.findIndex((x) => x.name === t.name) === i ? t.name : `${t.name} ${i + 1}`));
      const owner = history.current.now.id;
      const items: { item: P.Item; file: Media }[] = [];
      for (const [i, t] of good.entries()) {
        const kind = t.rec.mimeType.split(';')[0];
        const [id] = await importFiles([new File(t.parts, `${names[i]} ${time}.webm`, { type: kind })]);
        const file = media.current.find((m) => m.id === id);
        if (file) items.push({ file, item: P.newItem({ type: 'video', name: file.name, media: file.id, end: file.duration, source: file.duration, at: (t.begun - all[0].begun) / 1000 }) });
      }
      const moved = () => { if (history.current.now.id === owner) return false; say('Another project was opened, so the recording is only in the library'); return true; };
      if (!items.length) return say('Nothing was recorded');
      if (moved()) return;
      const start = P.totalLength(history.current.now);
      const [first, ...others] = items;
      // The way through the air takes a different time for each phone. The same sound puts them exactly in step.
      const unsure: string[] = [];
      const { matchClips } = await import('../engine/listen');
      for (const o of others) {
        const by = await matchClips(first.item, first.file, o.item, o.file, () => {}, NEAR).catch(() => null);
        if (by === null) unsure.push(o.item.name); else o.item = { ...o.item, at: o.item.at + by };
      }
      if (moved()) return;
      const early = Math.min(...items.map((x) => x.item.at));
      change((p) => items.reduce((q, { item, file }, i) => {
        const empty = !q.items.some((x) => x.type === 'video' || x.type === 'image');
        const sized = !i && empty ? { ...q, ratio: P.ratioFor(file.width, file.height) } : q;
        return P.placeItem(sized, { ...item, at: start + item.at - early });
      }, p));
      say(unsure.length ? `Recorded. ${unsure.map((n) => `"${n}"`).join(', ')} may be a moment off, because the sound did not match` : `Recorded ${items.length === 1 ? 'one camera' : `${items.length} cameras, in step`}`, !unsure.length);
    } catch (e) {
      say(`The recording could not be added: ${e instanceof Error ? e.message : 'something went wrong'}`);
    } finally {
      takes.current = [];
      setLiveSince(null);
      setSaving(false);
    }
  }, [change, history, importFiles, media, saving, say]);

  const turnLive = useCallback((p: LivePhone) => tell(p.id, { facing: p.front ? 'back' : 'front' }), []);
  /** Lets the phone go, so it can be used again. */
  const endLive = useCallback((id: string) => { tell(id, { onAir: false, bye: true }); setTimeout(() => drop(id), 200); }, [drop]);

  return { answerLive, live: { phones, since: liveSince, saving, recordLive, stopLive, turnLive, endLive } };
}
