// The state of a live stream: platforms, settings, the check, and the way from "Go live" to the end.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from '../../editor/useEditor';
import { keepName } from '../../engine/recorder';
import { newId, newItem, newTrack, placeItem, ratioFor, totalLength, type Project } from '../../model/project';
import type { LiveLook, LivePlatform, LiveState } from '../../platform/desktop';
import { advise, cleanChecked, cleanLive, fitting, flow, liveLook, LOOKS, mbitFor, mbitOf, uploadFor, type Checked, type Flow, type LiveSettings } from './advice';
import { startCopy } from './copy';
import { measureSpeed, SOUND_BITS, startMix, type Mix } from './mixer';
import { formatOf, grouped, largest, tooLarge, useFormats, type Taker } from '../formats';
import { aboutOf, limitOf, plugOf, takesOf, KINDS, tallestOf } from './platforms';
import type { OutputOf, Scene } from './scene';

const SETTINGS = 'video-editor:live';
const CHECKED = 'video-editor:live-check';
const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const FIRST = 45000; // ms that at least one platform has to take the stream
const BUSY = 4; // seconds with too few pictures, before it is said

export const canGoLive = () => !!window.desktop?.liveStart;
export type Phase = 'off' | 'starting' | 'live' | 'ending';
/** `good`, or what is in the way. */
export type Health = 'good' | 'internet' | 'computer';
export interface Line { state: LiveState; why: string }

/** One picture that is sent, and the platforms that get it. `target`: bits a second that are wanted. */
interface Part extends OutputOf { ids: string[]; target: number; flow: Flow }
/** `main`: the output that is kept as the copy. */
interface Run { parts: Part[]; main: string; mix: Mix; copy: ReturnType<typeof startCopy> | null; track: string; at: number; /** The project had no clips when the stream began. */ empty: boolean; ids: string[]; slow: number; done(ok: boolean): void }

/** `beside`: ends what runs beside the stream. The copy waits for it, because it goes below. */
/** `naming`: how a kept copy of the stream is named, as the recordings are. */
export function useLive(ed: Editor, scene: Scene, beside: () => Promise<unknown>, naming?: 'project' | 'date' | 'source') {
  const { say } = ed;
  const bridge = window.desktop;
  const [settings, setSettingsState] = useState<LiveSettings>(() => cleanLive(read(SETTINGS)));
  const setSettings = useCallback((next: Partial<LiveSettings>) => setSettingsState((old) => { const all = cleanLive({ ...old, ...next }); localStorage.setItem(SETTINGS, JSON.stringify(all)); return all; }), []);
  const [platforms, setPlatforms] = useState<LivePlatform[]>([]);
  const [checked, setChecked] = useState<Checked | null>(() => cleanChecked(read(CHECKED)));
  const [checking, setChecking] = useState(false);
  const [phase, setPhase] = useState<Phase>('off');
  /** `performance.now()` when the first platform took it. */
  const [since, setSince] = useState(0);
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [health, setHealth] = useState<Health>('good');
  /** Viewers hear nothing at all. */
  const [muted, setMuted] = useState(false);
  /** Only the microphones are silent: a pause does this. */
  const [quietMics, setQuietMics] = useState(false);
  /** Once a second while it is live: frames that went out in the last second, frames sent and left out since the start, and megabits a second now and wanted. */
  const [stats, setStats] = useState<{ fps: number; want: number; sent: number; left: number; mbit: number; target: number } | null>(null);
  const run = useRef<Run | null>(null);

  const reload = useCallback(async () => { setPlatforms((await bridge?.liveList?.().catch(() => [])) ?? []); }, [bridge]);
  useEffect(() => { void reload(); }, [reload]);

  const chosen = platforms.filter((p) => p.on);
  const kinds = chosen.map((p) => p.kind);
  const takes = chosen.map(takesOf);
  const formats = useFormats();
  /** What the output formats have to know of a platform. */
  const takerOf = (p: LivePlatform): Taker => ({ id: p.id, name: p.name, shape: aboutOf(p.kind, plugOf(p)).shape, tallest: tallestOf(takesOf(p)) });
  const takers = chosen.map(takerOf);
  /** Those that a stream would go to now. */
  const goes = chosen.filter((p) => p.ready).map(takerOf);
  const fps = settings.fps ?? LOOKS[settings.quality].fps;
  /** The pictures that these platforms are sent: one for each format, or one for all without formats. */
  const partsFor = (list: LivePlatform[]): (OutputOf & { ids: string[] })[] => {
    if (formats) return grouped(formats, list.map((p) => ({ ...takerOf(p), limit: limitOf(takesOf(p)) }))).map(({ format: { id, width, height }, takers }) =>
      ({ id, width, height, ids: takers.map((t) => t.id), bits: Math.round(Math.min(settings.mbit ?? mbitOf(width, height, fps, settings.quality), ...takers.map((t) => t.limit)) * 1e6) }));
    const { size } = liveLook(settings, list.map(takesOf));
    const long = Math.round((size * 16) / 9 / 2) * 2;
    const [width, height] = settings.shape === 'tall' ? [size, long] : [long, size];
    return [{ id: 'main', width, height, ids: list.map((p) => p.id), bits: Math.round(mbitFor(settings, list.map(takesOf)) * 1e6) }];
  };
  const advised = advise(checked, takes);
  const mbit = mbitFor(settings, takes);
  /** With output formats: why this internet is not enough for all of them, or nothing. */
  const need = formats ? partsFor(chosen).reduce((sum, p) => sum + uploadFor(p.bits / 1e6, p.ids.length), 0) : 0;
  const heavy = checked?.upload != null && need > checked.upload ? `Your internet sends ${checked.upload.toFixed(1)} Mbit/s, and this needs about ${need.toFixed(1)}. Use smaller formats or fewer platforms.` : undefined;
  const tip = formats ? { ...advised, enough: !heavy } : advised;

  const savePlatform = async (p: Parameters<NonNullable<typeof bridge>['liveSave']>[0]) => {
    const done = await bridge!.liveSave(p).catch(() => null);
    await reload();
    return done && 'bad' in done ? done.bad : done ? null : 'failed';
  };
  const removePlatform = async (id: string) => { await bridge!.liveRemove(id); await reload(); };

  const check = async () => {
    if (checking || phase !== 'off') return;
    setChecking(true);
    try {
      // One after the other, because each one would slow the other down.
      const speed = await measureSpeed();
      const upload = await bridge!.liveCheck();
      const next = { speed, upload };
      setChecked(next);
      localStorage.setItem(CHECKED, JSON.stringify(next));
      if (!settings.chosen && !formats) setSettings({ quality: advise(next, takes).quality, mbit: undefined });
    } finally { setChecking(false); }
  };
  /** Takes the wish as far as it fits. */
  /** The quality that the check finds for this internet and computer, with nothing chosen by hand. Checks first when that was not done. */
  const auto = () => { setSettings({ quality: advise(checked, takes).quality, size: undefined, fps: undefined, mbit: undefined, chosen: false }); if (!checked) void check(); };
  const wish = (quality: LiveSettings['quality']) => { const fits = fitting(quality, checked, takes); setSettings({ quality: fits, mbit: undefined, chosen: true }); return fits === quality; };

  /* ---------- While it is live ---------- */

  useEffect(() => { run.current?.mix.update(scene); });
  useEffect(() => { run.current?.mix.mute(muted, quietMics); }, [muted, quietMics]);

  const latest = useRef({ scene, muted, quietMics, beside });
  latest.current = { scene, muted, quietMics, beside };
  const endNow = useRef<() => Promise<void>>(async () => {});

  useEffect(() => bridge?.onLive?.((what) => {
    const r = run.current;
    if (!r) return;
    if ('look' in what) return watch(r, what.look);
    setLines((all) => {
      const next = { ...all, [what.id]: { state: what.state, why: what.why } };
      const states = Object.values(next).map((l) => l.state);
      if (what.state === 'live') r.done(true); else if (states.length === r.ids.length && states.every((s) => s === 'failed')) r.done(false);
      return next;
    });
  }), [bridge]);
  const watch = (r: Run, look: LiveLook[]) => {
    const live = look.filter((l) => l.state === 'live');
    if (!live.length) return;
    for (const p of r.parts) {
      const own = live.filter((l) => p.ids.includes(l.id));
      if (!own.length) continue;
      // The slowest one counts, because all platforms of a part get the same picture.
      const next = flow(p.flow, Math.max(...own.map((l) => (l.waiting * 8) / p.flow.bits)), p.target);
      if (next.bits !== p.flow.bits) { r.mix.bits(next.bits, p.id); window.desktop!.liveBits(next.bits, p.id); }
      p.flow = next;
    }
    setHealth(r.parts.some((p) => p.flow.bits < p.target * 0.95 || p.flow.calm < 0) ? 'internet' : r.slow >= BUSY ? 'computer' : 'good');
  };

  /** True when at least one platform took the stream. */
  /** `keep`: a recording of the stream is made, to keep it in the project. Without it only the stream is made, which is light work. */
  const start = async (keep: boolean): Promise<boolean> => {
    if (phase !== 'off' || run.current) return false;
    const ready = chosen.filter((p) => p.ready);
    if (!ready.length) { say(chosen.length ? 'The stream key is missing' : 'Choose a platform first'); return false; }
    const large = formats && ready.map(takerOf).find((t) => tooLarge(formatOf(formats, t), t));
    if (large) { say(`The format of ${large.name} is too large for it. Choose a smaller one in Where to`); return false; }
    setPhase('starting');
    setHealth('good');
    setLines(Object.fromEntries(ready.map((p) => [p.id, { state: 'connecting', why: '' }])));
    const parts = partsFor(ready);
    // One recording only, of the largest picture that is sent.
    const main = (formats && largest(parts.map((p) => ({ ...p, name: '' }))).id) || parts[0].id;
    const project = ed.now();
    const at = totalLength(project);
    const layer = { ...newTrack('video', project.tracks), name: 'Live stream' };
    const ids = ready.map((p) => p.id);
    let done!: (ok: boolean) => void;
    const taken = new Promise<boolean>((resolve) => { done = resolve; });
    const broken = (why: string) => { say(`The stream ended. ${why}`); done(false); void endNow.current(); };
    let copy = keep ? startCopy({ project: project.id, take: newId(), track: layer.id, name: 'Live stream', at, device: 'live', kind: 'screen', type: 'video/mp4', sound: true, made: Date.now(), exact: true }, () => { say('The copy cannot be written, because the disk is full or was removed. You are still live'); if (run.current) run.current.copy = null; copy = null; }) : null;
    // The layer comes first, so the copy finds its place also after a crash.
    if (copy) ed.change((p) => ({ ...p, tracks: [...p.tracks.filter((t) => t.kind === 'video'), layer, ...p.tracks.filter((t) => t.kind !== 'video')] }));
    const mix = startMix({
      outputs: parts.map(({ id, width, height, bits }) => ({ id, width, height, bits })), fps, how: { whole: settings.whole, encoder: settings.encoder, speed: settings.speed }, scene: latest.current.scene, muted: latest.current.muted, quietMics: latest.current.quietMics,
      hear(m) {
        const r = run.current;
        if (m.is === 'head') { bridge!.liveHead(m.of, m.config.description, m.out); if (m.of === 'audio' || m.out === main) copy?.head(m.of, m.config); }
        else if (m.is === 'piece') { bridge!.liveSend(m.of, m.whole, m.time * 1000, m.data, m.out); if (m.of === 'audio' || m.out === main) copy?.add(m); }
        else if (m.is === 'failed') broken(m.why);
        else if (m.is === 'speed' && r) { r.slow = m.fps < fps * 0.8 ? r.slow + 1 : 0; setStats((old) => ({ fps: m.fps, want: fps, sent: (old?.sent ?? 0) + m.fps, left: (old?.left ?? 0) + m.left, mbit: r.parts.reduce((sum, p) => sum + p.flow.bits, 0) / 1e6, target: r.parts.reduce((sum, p) => sum + p.target, 0) / 1e6 })); }
      },
    });
    run.current = { mix, copy, track: layer.id, at, empty: !project.items.length, ids, parts: parts.map((p) => ({ ...p, target: p.bits, flow: { bits: p.bits, calm: 0 } })), main, slow: 0, done };
    const began = await bridge!.liveStart(ids, { outputs: parts, fps, sound: SOUND_BITS, delay: settings.delay }).catch(() => false);
    const late = setTimeout(() => done(false), FIRST);
    const good = began && (await taken);
    clearTimeout(late);
    if (!good) { if (run.current) { await finish(false); say('You are not live. Look at the platforms for the reason'); } return false; }
    setSince(performance.now());
    setPhase('live');
    return true;
  };

  /** `keep`: the copy goes on the timeline. */
  const finish = async (keep: boolean) => {
    const r = run.current;
    if (!r) return;
    run.current = null;
    setPhase('ending');
    const others = latest.current.beside().catch(() => {});
    try {
      await r.mix.stop();
      await bridge!.liveStop(r.ids).catch(() => {});
      const rec = await r.copy?.finish();
      await others;
      const drop = (p: Project) => (p.items.some((i) => i.track === r.track) ? p : { ...p, tracks: p.tracks.filter((t) => t.id !== r.track) });
      if (!rec || !keep) { await rec?.forget(); ed.change(drop); return; }
      const { remux } = await import('../../engine/remux');
      const blob = await remux([{ blob: rec.blob, from: 0, rate: 1 }]).catch(() => rec.blob);
      const [id] = await ed.importFiles([new File([blob], `Live stream ${new Date(rec.info.made).toTimeString().slice(0, 5).replace(':', '-')}.mp4`, { type: 'video/mp4' })]);
      if (!id) { rec.leave(); say('The copy could not be added. It comes back when you open the project again'); return; }
      ed.change((p) => {
        // With every source on its own layer the copy would cover them, so it is only there when it is needed.
        const covers = p.items.some((i) => i.at >= r.at - 0.5 && i.track !== r.track);
        const file = ed.fileOf(id)!;
        const shape = r.parts.find((x) => x.id === r.main)!;
        const shaped = (formats ? !r.empty : p.items.length > 0) ? p : { ...p, ratio: formats ? ratioFor(shape.width, shape.height) : settings.shape === 'tall' ? '9:16' : '16:9' };
        const q = { ...shaped, tracks: shaped.tracks.map((t) => (t.id === r.track ? { ...t, hidden: covers, muted: covers } : t)) };
        return placeItem(q, newItem({ type: 'video', name: file.name, media: id, track: r.track, at: r.at, start: 0, end: file.duration, source: file.duration }));
      });
      const kept = await ed.stored(id);
      await ed.save();
      if (kept) await rec.forget(keepName(rec.info, ed.project.name, naming));
      say('The stream has ended. The copy is in your project', true);
    } catch { say('The copy could not be added. It comes back when you open the project again'); } finally {
      setStats(null);
      setPhase('off');
      setLines((all) => Object.fromEntries(Object.entries(all).filter(([, l]) => l.state === 'failed')));
      await reload();
    }
  };
  const end = () => finish(true);
  endNow.current = end;
  useEffect(() => () => { void run.current?.mix.stop(); if (run.current) void window.desktop?.liveStop(run.current.ids); }, []);

  return {
    settings, setSettings, platforms, chosen, savePlatform, removePlatform, checked, checking, check, auto, tip, wish, mbit,
    formats, takers, goes, takerOf, fps, heavy, phase, since, lines, health, stats, muted, setMuted, quietMics, setQuietMics, start, end, again: (id: string) => bridge?.liveAgain(id),
    /** Wide and tall platforms are chosen together. */
    mixed: new Set(kinds.filter((k) => k !== 'other').map((k) => KINDS[k].shape)).size > 1,
  };
}
export type Live_ = ReturnType<typeof useLive>;
