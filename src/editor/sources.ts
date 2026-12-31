// Everything a layer can be recorded from, in one list: phones, cameras, capture cards, microphones, screens and the sound of the computer.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cleanStream } from '../features/aimodels';
import { findPrograms, isProgram, onSettings, openProgram, readSettings } from '../features/record';
import type { LivePhone } from './liveTools';

export type SourceKind = 'phone' | 'camera' | 'mic' | 'screen' | 'sound';
/** Something that can be recorded. `stream` is there while it is open. */
export interface Source {
  id: string; name: string; kind: SourceKind; picture: boolean; sound: boolean;
  /** `off`: there, but not open. */
  state: 'off' | 'opening' | 'on' | 'failed';
  stream?: MediaStream;
  phone?: LivePhone;
}
interface Device { id: string; name: string; kind: Exclude<SourceKind, 'phone'>; picture: boolean; sound: boolean; /** The microphone in the same device. */ mic?: string }

export const SOURCE_ICON: Record<SourceKind, string> = { phone: 'phone', camera: 'webcam', mic: 'mic', screen: 'screen', sound: 'volume' };
// The recording is for a podcast: the browser must not change the sound as for a phone call, unless it is wished in the settings.
const careOf = () => { const { echo, noise, noiseBy, level } = readSettings(); return { echoCancellation: echo, noiseSuppression: noise && noiseBy === 'browser', autoGainControl: level }; };
/** With an AI model chosen, the sound of a microphone goes through it. */
const cleaned = async (stream: MediaStream) => { const { noise, noiseBy } = readSettings(); return noise && noiseBy !== 'browser' ? cleanStream(stream, noiseBy).catch(() => stream) : stream; };
/** The settings that a source is opened with. When they change it is opened again. */
const settingsOf = (id: string) => { const s = readSettings(); return id.startsWith('screen:') ? [s.fps, s.pointer] : id.startsWith('camera:') ? [s.camera, careOf(), s.noise && s.noiseBy] : id.startsWith('mic:') ? [careOf(), s.noise && s.noiseBy] : undefined; };
const COMPUTER = 'sound:computer';

/** Cameras and microphones. The first question after the start of the app can take a few seconds. */
async function findDevices(): Promise<Device[]> {
  const all = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? [];
  // The browser lists the standard device a second time.
  const real = all.filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const mics = real.filter((d) => d.kind === 'audioinput');
  const list: Device[] = real.filter((d) => d.kind === 'videoinput').map((d, i) => {
    const mic = mics.find((m) => m.groupId && m.groupId === d.groupId)?.deviceId;
    return { id: `camera:${d.deviceId}`, name: d.label || `Camera ${i + 1}`, kind: 'camera', picture: true, sound: !!mic, mic };
  });
  list.push(...mics.map((d, i): Device => ({ id: `mic:${d.deviceId}`, name: d.label || `Microphone ${i + 1}`, kind: 'mic', picture: false, sound: true })));
  return list;
}
async function findScreens(): Promise<Device[]> {
  const bridge = window.desktop;
  if (bridge?.screenList) return (await bridge.screenList().catch(() => [])).map((s): Device => ({ id: `screen:${s.id}`, name: s.name, kind: 'screen', picture: true, sound: false }));
  return navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices ? [{ id: 'screen:', name: 'Screen or window', kind: 'screen', picture: true, sound: false }] : [];
}
const findSounds = async () => (await findPrograms()).map((p): Device => ({ ...p, kind: 'sound', picture: false, sound: true }));
/** This one needs no search. */
const computer = (): Device[] => (window.desktop?.screenList ? [{ id: COMPUTER, name: 'Sound of the computer', kind: 'sound', picture: false, sound: true }] : []);

// The choice of the screen and the question for it belong together, so only one at a time.
let screens: Promise<unknown> = Promise.resolve();
/** The sound of the computer as it is. What is made for voices would make it mono, and on Linux it turns the sound down until nothing is heard. */
const UNTOUCHED = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } satisfies MediaTrackConstraints;
function openScreen(id: string, sound: boolean, fps = 30): Promise<MediaStream> {
  const next = screens.catch(() => {}).then(async () => {
    if (id) await window.desktop?.screenPick(id, sound);
    return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: fps }, ...(!readSettings().pointer && { cursor: 'never' }) } as MediaTrackConstraints, audio: sound && UNTOUCHED });
  });
  screens = next;
  return next;
}

async function openDevice(d: Device, want: Want = {}): Promise<MediaStream> {
  if (isProgram(d.id)) return openProgram(d.id);
  const own = d.id.slice(d.id.indexOf(':') + 1);
  if (d.kind === 'mic') return cleaned(await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: own }, ...careOf() } }));
  const height = want.height ?? readSettings().camera;
  if (d.kind === 'camera') return cleaned(await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: own }, width: { ideal: Math.round((height * 16) / 9) }, height: { ideal: height }, frameRate: { ideal: want.fps ?? 30 } }, audio: d.mic ? { deviceId: { exact: d.mic }, ...careOf() } : false }));
  if (d.kind === 'screen') {
    const stream = await openScreen(own, false, readSettings().fps);
    for (const t of stream.getVideoTracks()) t.contentHint = 'detail'; // sharp text rather than smooth movement
    return stream;
  }
  const first = (await window.desktop!.screenList()).find((s) => s.id.startsWith('screen:'));
  const stream = await openScreen(first?.id ?? '', true);
  // The sound comes only together with a picture, which nobody needs here.
  for (const t of stream.getVideoTracks()) { t.stop(); stream.removeTrack(t); }
  if (!stream.getAudioTracks().length) throw new Error('The sound of the computer cannot be recorded here');
  return stream;
}

interface Opened { stream?: MediaStream; state: Source['state']; want?: string }
/** The size and speed that a camera is asked for. */
type Want = { height?: number; fps?: number };

/** `looking`: the list of devices is needed. `wanted`: the ids that have to be open now. Without a reason no camera is on. `hold`: a recording runs, so nothing is closed. */
export function useSources(phones: LivePhone[], looking: boolean, wanted: string[], hold: boolean, say: (text: string) => void, wants: Record<string, Want> = {}) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [opened, setOpened] = useState<Record<string, Opened>>({});
  const streams = useRef(new Map<string, Opened>());
  const known = useRef(devices);
  known.current = devices;
  /** The cameras and microphones were looked for at least once. */
  const [looked, setLooked] = useState(false);
  // Each kind is shown as soon as it is known, so a slow one does not hide the others.
  const lookAgain = useCallback(async () => {
    const groupOf = (d: Device) => (isProgram(d.id) ? 'programs' : d.kind === 'screen' ? 'screens' : d.kind === 'sound' ? 'computer' : 'devices');
    const put = (group: ReturnType<typeof groupOf>, found: Device[]) => setDevices((old) => {
      // A program that is recorded stays in the list, also when it is quiet for a moment.
      const kept = group === 'programs' ? old.filter((d) => isProgram(d.id) && streams.current.has(d.id) && !found.some((x) => x.id === d.id)) : [];
      const list = (['devices', 'screens', 'computer', 'programs'] as const).flatMap((g) => (g === 'computer' ? computer() : g === group ? [...found, ...kept] : old.filter((d) => groupOf(d) === g)));
      return JSON.stringify(old) === JSON.stringify(list) ? old : list;
    });
    setDevices((old) => (old.length ? old : computer()));
    await Promise.all([findDevices().then((found) => { put('devices', found); setLooked(true); }), findScreens().then((found) => put('screens', found)), findSounds().then((found) => put('programs', found))]);
  }, []);
  useEffect(() => {
    if (!looking) return;
    void lookAgain();
    const media = navigator.mediaDevices;
    const changed = () => void lookAgain();
    media?.addEventListener?.('devicechange', changed);
    return () => media?.removeEventListener?.('devicechange', changed);
  }, [lookAgain, looking]);

  const wishes = useRef(wants);
  wishes.current = wants;
  const settings = useSyncExternalStore(onSettings, readSettings);
  const wanting = JSON.stringify(wants);
  const there = devices.map((d) => d.id).join('\n');
  const wish = [...new Set(wanted)].filter((id) => !id.startsWith('phone:')).sort().join('\n');
  useEffect(() => {
    const wantOf = (id: string) => JSON.stringify([wishes.current[id], settingsOf(id)]);
    const show = () => setOpened(Object.fromEntries(streams.current));
    const ids = wish ? wish.split('\n') : [];
    if (!hold) for (const [id, o] of streams.current) if (!ids.includes(id) || o.want !== wantOf(id)) { streams.current.delete(id); o.stream?.getTracks().forEach((t) => t.stop()); }
    for (const id of ids) {
      const device = known.current.find((d) => d.id === id);
      if (!device || streams.current.has(id)) continue;
      const want = wantOf(id);
      const mine: Opened = { state: 'opening', want };
      streams.current.set(id, mine);
      openDevice(device, wishes.current[id]).then((stream) => {
        // It was closed while it was still opening.
        if (streams.current.get(id) !== mine) return stream.getTracks().forEach((t) => t.stop());
        streams.current.set(id, { stream, state: 'on', want });
        // Unplugged, or the sharing was stopped. It opens again when it is back.
        for (const t of stream.getTracks()) t.addEventListener('ended', () => { if (streams.current.get(id)?.stream === stream) { stream.getTracks().forEach((x) => x.stop()); streams.current.delete(id); show(); void lookAgain(); } });
        show();
      }, () => {
        if (streams.current.get(id) !== mine) return;
        streams.current.set(id, { state: 'failed', want });
        say(`${device.name} cannot be used. Another program may be using it`);
        show();
      });
    }
    show();
  }, [hold, lookAgain, say, there, wish, wanting, settings]);
  useEffect(() => { const all = streams.current; return () => { for (const o of all.values()) o.stream?.getTracks().forEach((t) => t.stop()); all.clear(); }; }, []);

  /** After a failure: tries once more. */
  const tryAgain = useCallback((id: string) => { if (streams.current.get(id)?.state === 'failed') { streams.current.delete(id); setOpened(Object.fromEntries(streams.current)); setDevices((d) => [...d]); void lookAgain(); } }, [lookAgain]);

  const sources: Source[] = [
    ...phones.map((p): Source => ({ id: `phone:${p.id}`, name: p.name, kind: 'phone', picture: p.stream.getVideoTracks().length > 0, sound: true, state: p.on ? 'on' : 'opening', stream: p.stream, phone: p })),
    ...devices.map(({ mic: _mic, ...d }): Source => ({ ...d, state: opened[d.id]?.state ?? 'off', stream: opened[d.id]?.stream })),
  ];
  return { sources, looked, lookAgain, tryAgain };
}
