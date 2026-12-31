// Phones as live cameras: CreatorCam sends its picture over the Wi-Fi. What they are recorded to is in studioTools.ts. See docs/live-studio-plan.md.
import { useCallback, useEffect, useRef, useState } from 'react';

const SEARCH = 2000; // ms to find the ways to the phone
const MOST = 6;
const PING = 5000; // ms between two looks at the clock of a phone
const PATIENCE = 12000; // ms until the picture of a phone has to be there
const START = 4000; // ms a phone has to start its own recording

/** How the phone is. Older phones do not tell it. */
export interface Power { battery?: number; charging?: boolean; /** Free bytes. */ free?: number; hot?: boolean }
export interface LivePhone {
  id: string; name: string; stream: MediaStream; /** The picture goes through. */ on: boolean; front?: boolean;
  /** It can record in full quality on itself at the same time. */
  records?: boolean;
  power?: Power;
  /** The phone is locked on its live screen: OneClick records or streams it. Off while it only shows a preview. */
  onAir?: boolean;
  /** Somebody paused it on the phone while OneClick wanted it live. OneClick can resume it. */
  held?: boolean;
  /** An older CreatorCam: it sends its picture only while it is locked. */
  onlyLocked?: boolean;
  /** What the camera of the phone can do and does now. Older phones do not tell it. */
  camera?: PhoneCamera;
}
/** The camera of a phone as CreatorCam reports it. */
export interface PhoneCamera {
  facing?: 'front' | 'back'; zoom?: number; maxZoom?: number; ev?: number; wb?: string; wbChoices?: string[];
  filter?: string; filters?: { value: string; label: string }[]; focusLocked?: boolean;
}
/** A command that steers the camera of a phone. */
export type PhoneSteer = Partial<{ facing: 'front' | 'back'; zoom: number; ev: number; wb: string; filter: string; focusLock: boolean }>;
/** What the phone tells of its own recording. `at`: `performance.now()` here at its first picture. */
export interface OwnRecording { take: string; on: boolean; at?: number; lost?: boolean }
interface Line { pc: RTCPeerConnection; ctl?: RTCDataChannel; /** Its clock is this many ms ahead. `way`: how long the best question took. */ clock?: { ahead: number; way: number }; ping?: number }

interface Said {
  state?: { camera?: PhoneCamera | null; power?: Power; records?: boolean; onAir?: boolean; held?: boolean };
  clock?: number;
  at?: number;
  recording?: { take: string; on: boolean; at?: number; lost?: boolean };
}

export function useLive({ say }: { say(text: string, ok?: boolean): void }) {
  const [phones, setPhones] = useState<LivePhone[]>([]);
  const lines = useRef(new Map<string, Line>());
  /** Phones the user was told about: seen, or that their picture does not get through. */
  const told = useRef(new Map<string, 'seen' | 'lost'>());
  const waits = useRef(new Map<string, (r: OwnRecording | null) => void>());
  /** Phones that are recorded or streamed now. One that comes back in the middle of it is locked again. */
  const aired = useRef(new Set<string>());
  /** Gets everything a phone says about its own recording. */
  const onRecording = useRef<((id: string, r: OwnRecording) => void) | null>(null);
  const patch = useCallback((id: string, p: Partial<LivePhone>) => setPhones((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x))), []);
  const tell = useCallback((id: string, command: object) => {
    const c = lines.current.get(id)?.ctl;
    if (c?.readyState !== 'open') return false;
    c.send(JSON.stringify(command));
    return true;
  }, []);

  const drop = useCallback((id: string) => {
    const line = lines.current.get(id);
    clearInterval(line?.ping);
    line?.pc.close();
    lines.current.delete(id);
    setPhones((all) => all.filter((x) => x.id !== id));
  }, []);
  useEffect(() => { const all = lines.current; return () => { for (const l of all.values()) { clearInterval(l.ping); l.pc.close(); } all.clear(); }; }, []);

  const listen = useCallback((id: string, line: Line, said: Said) => {
    const { camera, power, records, onAir, held } = said.state ?? {};
    if (camera && typeof camera === 'object') patch(id, { camera, ...(camera.facing ? { front: camera.facing === 'front' } : {}) });
    // CreatorCam tells of `held` since it can send a preview.
    if (typeof onAir === 'boolean') patch(id, { onAir, held: held === true, onlyLocked: held === undefined });
    if (power && typeof power === 'object') patch(id, { power });
    if (records !== undefined) patch(id, { records: records === true });
    if (typeof said.clock === 'number' && typeof said.at === 'number') {
      const now = performance.now();
      const way = now - said.clock;
      // The answer that took the shortest way tells the clock best.
      if (way >= 0 && (!line.clock || way < line.clock.way)) line.clock = { way, ahead: said.at - (said.clock + now) / 2 };
    }
    const r = said.recording;
    if (r && typeof r.take === 'string') {
      const own: OwnRecording = { take: r.take, on: r.on === true, lost: r.lost === true, at: typeof r.at === 'number' && line.clock ? r.at - line.clock.ahead : undefined };
      waits.current.get(id)?.(own.on ? own : null);
      onRecording.current?.(id, own);
    }
  }, [patch]);

  /** A phone asks to be shown. Gives the answer for its connection, or null for anything that is not a phone. */
  const answerLive = useCallback(async (json: string) => {
    const { id, name, offer } = JSON.parse(json) as { id?: unknown; name?: unknown; offer?: unknown };
    if (typeof id !== 'string' || typeof offer !== 'string') return null;
    if (!lines.current.has(id) && lines.current.size >= MOST) return null;
    drop(id); // the same phone again
    const label = String(name ?? '').slice(0, 40).trim() || 'Phone';
    const pc = new RTCPeerConnection();
    const line: Line = { pc };
    lines.current.set(id, line);
    const own = () => lines.current.get(id) === line;
    const stream = new MediaStream();
    pc.ontrack = (e) => stream.addTrack(e.track);
    pc.ondatachannel = ({ channel }) => {
      line.ctl = channel;
      const ask = () => { if (channel.readyState === 'open') channel.send(JSON.stringify({ clock: performance.now() })); };
      const begin = () => {
        // Only the picture: the phone stays free. It locks on its live screen when a recording or a stream starts (airLive).
        channel.send(JSON.stringify({ preview: true, hello: true, ...(aired.current.has(id) && { onAir: true }) }));
        for (let i = 0; i < 5; i++) setTimeout(ask, i * 200);
        line.ping = window.setInterval(ask, PING);
      };
      if (channel.readyState === 'open') begin(); else channel.onopen = begin;
      channel.onmessage = (e) => {
        try { if (own()) listen(id, line, JSON.parse(e.data)); } catch { /* a newer phone may say other things */ }
      };
    };
    pc.onconnectionstatechange = () => {
      if (!own()) return;
      if (pc.connectionState === 'connected') {
        patch(id, { on: true });
        if (told.current.get(id) !== 'seen') say(`${label} is a live camera now. Open the live studio to record it`, true);
        told.current.set(id, 'seen');
      }
      if (pc.connectionState === 'disconnected') patch(id, { on: false });
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { drop(id); told.current.delete(id); }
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
    setPhones((all) => [...all, { id, name: label, stream, on: pc.connectionState === 'connected' }]);
    // The offer comes over another line than the picture, so an answer does not yet mean that there is a picture.
    setTimeout(() => {
      if (!own() || pc.connectionState === 'connected' || told.current.has(id)) return;
      told.current.set(id, 'lost');
      say(`The picture of ${label} does not get through. Put the phone and this computer in the same Wi-Fi. The phone's own hotspot does not work for this`);
    }, PATIENCE);
    return { answer: pc.localDescription!.sdp };
  }, [drop, listen, patch, say]);

  const turnLive = useCallback((p: LivePhone) => { tell(p.id, { facing: p.front ? 'back' : 'front' }); }, [tell]);
  /** Locks the phone on its live screen while OneClick records or streams, and gives it back after. */
  const airLive = useCallback((id: string, on: boolean) => {
    if (on) aired.current.add(id); else aired.current.delete(id);
    tell(id, { onAir: on });
  }, [tell]);
  /** Zoom, brightness, white balance, look and focus of the camera of the phone. */
  const steerLive = useCallback((id: string, command: PhoneSteer) => { tell(id, command); }, [tell]);
  /** Lets the phone go, so it can be used again. */
  const endLive = useCallback((id: string) => { aired.current.delete(id); tell(id, { onAir: false, bye: true }); told.current.delete(id); setTimeout(() => drop(id), 200); }, [drop, tell]);

  /** Starts the recording on the phone itself. Null when it cannot or does not answer in time. */
  const startOn = useCallback((id: string, take: string, project: string) => new Promise<OwnRecording | null>((resolve) => {
    if (!tell(id, { record: { on: true, take, project } })) return resolve(null);
    const done = (r: OwnRecording | null) => { if (r && r.take !== take) return; clearTimeout(late); waits.current.delete(id); resolve(r); };
    const late = setTimeout(() => done(null), START);
    waits.current.set(id, done);
  }), [tell]);
  const stopOn = useCallback((id: string, take: string) => tell(id, { record: { on: false, take } }), [tell]);

  return { answerLive, live: { phones, turnLive, airLive, steerLive, endLive, startOn, stopOn, onRecording } };
}

/**
 * Before the start, a phone only sends its picture and stays free. It locks on its live screen when the recording or the
 * stream starts, so nothing on it changes the picture by accident. After the end it is free again.
 */
export function usePhoneAir(live: ReturnType<typeof useLive>['live'], phones: LivePhone[], busy: boolean) {
  const { airLive } = live;
  const locked = useRef<string[]>([]);
  const ids = busy ? phones.map((p) => p.id).sort().join('\n') : '';
  useEffect(() => {
    const next = ids ? ids.split('\n') : [];
    for (const id of locked.current) if (!next.includes(id)) airLive(id, false);
    for (const id of next) if (!locked.current.includes(id)) airLive(id, true);
    locked.current = next;
  }, [airLive, ids]);
  useEffect(() => () => { for (const id of locked.current) airLive(id, false); locked.current = []; }, [airLive]);
}
