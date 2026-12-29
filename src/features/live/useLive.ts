// The state of a live stream: platforms, settings, the check, and the way from "Go live" to the end.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from '../../editor/useEditor';
import { keepName } from '../../engine/recorder';
import { newId, newItem, newTrack, placeItem, totalLength, type Project } from '../../model/project';
import type { LiveLook, LivePlatform, LiveState } from '../../platform/desktop';
import { advise, cleanChecked, cleanLive, fitting, flow, LOOKS, mbitFor, type Checked, type Flow, type LiveSettings } from './advice';
import { startCopy } from './copy';
import { measureSpeed, SOUND_BITS, startMix, type Mix } from './mixer';
import { KINDS } from './platforms';
import type { Scene } from './scene';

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

interface Run { mix: Mix; copy: ReturnType<typeof startCopy> | null; track: string; at: number; ids: string[]; target: number; flow: Flow; slow: number; done(ok: boolean): void }

/** `beside`: ends what runs beside the stream. The copy waits for it, because it goes below. */
export function useLive(ed: Editor, scene: Scene, beside: () => Promise<unknown>) {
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
  const [muted, setMuted] = useState(false);
  const run = useRef<Run | null>(null);

  const reload = useCallback(async () => { setPlatforms((await bridge?.liveList?.().catch(() => [])) ?? []); }, [bridge]);
  useEffect(() => { void reload(); }, [reload]);

  const chosen = platforms.filter((p) => p.on);
  const kinds = chosen.map((p) => p.kind);
  const tip = advise(checked, kinds);
  const mbit = mbitFor(settings, kinds);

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
      if (!settings.chosen) setSettings({ quality: advise(next, kinds).quality, mbit: undefined });
    } finally { setChecking(false); }
  };
  /** Takes the wish as far as it fits. */
  const wish = (quality: LiveSettings['quality']) => { const fits = fitting(quality, checked, kinds); setSettings({ quality: fits, mbit: undefined, chosen: true }); return fits === quality; };

  /* ---------- While it is live ---------- */

  useEffect(() => { run.current?.mix.update(scene); });
  useEffect(() => { run.current?.mix.mute(muted); }, [muted]);

  const latest = useRef({ scene, muted, beside });
  latest.current = { scene, muted, beside };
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
    // The slowest one counts, because all get the same picture.
    const next = flow(r.flow, Math.max(...live.map((l) => (l.waiting * 8) / r.flow.bits)), r.target);
    if (next.bits !== r.flow.bits) { r.mix.bits(next.bits); window.desktop!.liveBits(next.bits); }
    r.flow = next;
    setHealth(next.bits < r.target * 0.95 || next.calm < 0 ? 'internet' : r.slow >= BUSY ? 'computer' : 'good');
  };

  /** True when at least one platform took the stream. */
  /** `keep`: a recording of the stream is made, to keep it in the project. Without it only the stream is made, which is light work. */
  const start = async (keep: boolean): Promise<boolean> => {
    if (phase !== 'off' || run.current) return false;
    const ready = chosen.filter((p) => p.ready);
    if (!ready.length) { say(chosen.length ? 'The stream key is missing' : 'Choose a platform first'); return false; }
    setPhase('starting');
    setHealth('good');
    setLines(Object.fromEntries(ready.map((p) => [p.id, { state: 'connecting', why: '' }])));
    const look = LOOKS[settings.quality];
    const long = Math.round((look.size * 16) / 9 / 2) * 2;
    const [width, height] = settings.shape === 'tall' ? [look.size, long] : [long, look.size];
    const bits = Math.round(mbit * 1e6);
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
      width, height, fps: look.fps, bits, scene: latest.current.scene, muted: latest.current.muted,
      hear(m) {
        const r = run.current;
        if (m.is === 'head') { bridge!.liveHead(m.of, m.config.description); copy?.head(m.of, m.config); }
        else if (m.is === 'piece') { bridge!.liveSend(m.of, m.whole, m.time * 1000, m.data); copy?.add(m); }
        else if (m.is === 'failed') broken(m.why);
        else if (m.is === 'speed' && r) r.slow = m.fps < look.fps * 0.8 ? r.slow + 1 : 0;
      },
    });
    run.current = { mix, copy, track: layer.id, at, ids, target: bits, flow: { bits, calm: 0 }, slow: 0, done };
    const began = await bridge!.liveStart(ids, { width, height, fps: look.fps, bits, sound: SOUND_BITS }).catch(() => false);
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
        const shaped = p.items.length ? p : { ...p, ratio: settings.shape === 'tall' ? '9:16' : '16:9' };
        const q = { ...shaped, tracks: shaped.tracks.map((t) => (t.id === r.track ? { ...t, hidden: covers, muted: covers } : t)) };
        return placeItem(q, newItem({ type: 'video', name: file.name, media: id, track: r.track, at: r.at, start: 0, end: file.duration, source: file.duration }));
      });
      const kept = await ed.stored(id);
      await ed.save();
      if (kept) await rec.forget(keepName(rec.info, ed.project.name));
      say('The stream has ended. The copy is in your project', true);
    } catch { say('The copy could not be added. It comes back when you open the project again'); } finally {
      setPhase('off');
      setLines((all) => Object.fromEntries(Object.entries(all).filter(([, l]) => l.state === 'failed')));
      await reload();
    }
  };
  const end = () => finish(true);
  endNow.current = end;
  useEffect(() => () => { void run.current?.mix.stop(); if (run.current) void window.desktop?.liveStop(run.current.ids); }, []);

  return {
    settings, setSettings, platforms, chosen, savePlatform, removePlatform, checked, checking, check, tip, wish, mbit,
    phase, since, lines, health, muted, setMuted, start, end, again: (id: string) => bridge?.liveAgain(id),
    /** Wide and tall platforms are chosen together. */
    mixed: new Set(kinds.filter((k) => k !== 'other').map((k) => KINDS[k].shape)).size > 1,
  };
}
export type Live_ = ReturnType<typeof useLive>;
