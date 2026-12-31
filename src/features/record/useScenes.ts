// The scenes of the record view: which one is shown, changes between them, and what each part of a recording looked like.
import { useEffect, useRef, useState } from 'react';
import { newId, type Project, type Track } from '../../model/project';
import type { Source } from '../../editor/sources';
import type { Editor } from '../../editor/useEditor';
import { passed } from './clock';
import type { Extra } from './extras';
import { applyScene, keepScenes, LONGEST_SCENE, nameSource, newScene, readScenes, snapshot, type Move, type SceneOf, type Scenes, type Stretch } from './scenes';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function useScenes(ed: Editor, all: Track[], extras: Extra[], setExtras: (x: Extra[]) => void) {
  const { studio, change } = ed;
  const [scenes, setScenesState] = useState<Scenes>(() => readScenes(newId));
  const setScenes = (next: Scenes) => { keepScenes(next); setScenesState(next); };
  const now = scenes.list.find((s) => s.id === scenes.on)!;
  /** Goes up with each change of scene, so the stream knows when to move. */
  const [moved, setMoved] = useState(0);
  /** Studio mode: a scene is first chosen as the next one, seen beside the live one, and then switched to. */
  const [studioMode, setStudioState] = useState(() => localStorage.getItem('video-editor:studio-mode') === '1');
  const setStudio = (on: boolean) => { localStorage.setItem('video-editor:studio-mode', on ? '1' : '0'); setStudioState(on); setNext(null); };
  const [next, setNext] = useState<string | null>(null);

  // What is changed in the view is kept in the scene that is shown, as in other streaming programs.
  // An empty view does not empty a scene, unless the last source was removed on purpose.
  const emptied = useRef(false);
  const shot = snapshot(all, extras);
  useEffect(() => {
    if (!shot.sources.length && !shot.extras.length && !emptied.current) return;
    emptied.current = false;
    if (same({ sources: now.sources, extras: now.extras }, shot)) return;
    setScenes({ ...scenes, list: scenes.list.map((s) => (s.id === now.id ? { ...s, ...shot } : s)) });
  });

  /** Every source of every scene gets its layer, so all of them are recorded. Those that are not connected are left out. */
  const connectAll = (list: SceneOf[]) => {
    const devices = [...new Set(list.flatMap((s) => s.sources.map((k) => k.device)))];
    for (const d of devices) {
      const source = studio.sources.find((s: Source) => s.id === d);
      if (source && !all.some((t) => t.source?.device === d)) studio.addSource(source);
    }
  };
  const show = (scene: SceneOf, list = scenes.list) => {
    connectAll(list);
    change((p: Project) => applyScene(p, scene));
    setExtras(scene.extras.map((x) => ({ ...x })));
  };

  // On opening, the scene that was shown last comes back with its sources, once the devices are known.
  const restored = useRef(false);
  /** The sources of the last time are back, so others can be added to them. */
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (restored.current || !studio.looked) return;
    restored.current = true;
    setReady(true);
    if (!all.length && !extras.length && (now.sources.length || now.extras.length)) show(now);
  });

  /* ---------- What a recording looked like ---------- */

  const stretches = useRef<Stretch[]>([]);
  const running = studio.running;
  const wasRunning = useRef(false);
  useEffect(() => {
    if (running && !wasRunning.current) stretches.current = [];
    wasRunning.current = !!running;
  }, [running]);
  /** After the recording: the parts, the last one ending now. Empty when the scene was never changed, but for `always`. */
  const takeStretches = (always = false): Stretch[] => {
    const done = stretches.current;
    stretches.current = [];
    return done.length || always ? [...done, { until: Infinity, ...snapshot(all, extras) }] : [];
  };

  /* ---------- Changes of the list ---------- */

  const choose = (id: string) => {
    const next = scenes.list.find((s) => s.id === id);
    if (!next || id === scenes.on) return;
    if (running) stretches.current.push({ until: passed(running.clock, performance.now()), ...shot });
    const list = scenes.list.map((s) => (s.id === now.id ? { ...s, ...shot } : s));
    setScenes({ ...scenes, list, on: id });
    setMoved((n) => n + 1);
    show(next, list);
  };
  const nameFor = (base: string) => { let n = 1; while (scenes.list.some((s) => s.name === (n === 1 ? base : `${base} ${n}`))) n++; return n === 1 ? base : `${base} ${n}`; };
  /** A new scene begins empty, as in other programs. A copy has the same sources. */
  const add = (copy?: boolean) => {
    const scene = newScene(newId(), copy ? nameFor(`${now.name} copy`) : nameFor('Scene'), copy ? { ...shot, extras: shot.extras.map((x) => ({ ...x, id: newId() })) } : undefined);
    const list = [...scenes.list.map((s) => (s.id === now.id ? { ...s, ...shot } : s)), scene];
    if (running) stretches.current.push({ until: passed(running.clock, performance.now()), ...shot });
    setScenes({ ...scenes, list, on: scene.id });
    setMoved((n) => n + 1);
    show(scene, list);
  };
  const remove = (id: string) => {
    if (scenes.list.length < 2) return;
    const list = scenes.list.filter((s) => s.id !== id);
    if (id !== scenes.on) return setScenes({ ...scenes, list });
    const next = list[Math.max(0, scenes.list.findIndex((s) => s.id === id) - 1)];
    setScenes({ ...scenes, list, on: next.id });
    show(next, list);
  };
  const rename = (id: string, name: string) => { if (name.trim()) setScenes({ ...scenes, list: scenes.list.map((s) => (s.id === id ? { ...s, name: name.trim().slice(0, LONGEST_SCENE) } : s)) }); };
  const renameSource = (device: string, name: string) => setScenes({ ...scenes, list: nameSource(scenes.list, device, name) });
  const shift = (id: string, by: -1 | 1) => {
    const i = scenes.list.findIndex((s) => s.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= scenes.list.length) return;
    const list = [...scenes.list];
    [list[i], list[j]] = [list[j], list[i]];
    setScenes({ ...scenes, list });
  };
  /** A thing that lies over the picture of a scene that is not shown now. */
  const editExtra = (id: string, next: Partial<Extra>) => setScenes({ ...scenes, list: scenes.list.map((s) => (s.id === scenes.on ? s : { ...s, extras: s.extras.map((x) => (x.id === id ? { ...x, ...next } : x)) })) });
  const setMove = (move: Partial<Move>) => setScenes({ ...scenes, move: { ...scenes.move, ...move } });
  /** Is this source in another scene? Then removing it here only takes it out of this scene. */
  const elsewhere = (device: string) => scenes.list.some((s) => s.id !== scenes.on && s.sources.some((k) => k.device === device));
  /** Shows everything of the scene that is chosen: for "Same as last time". */
  const showNow = () => show(now);

  /** In studio mode a click only gets the scene ready. */
  const pick = (id: string) => (studioMode ? setNext(id === scenes.on ? null : id) : choose(id));
  const nextScene = scenes.list.find((s) => s.id === next) ?? null;
  const switchNow = () => { if (nextScene) { choose(nextScene.id); setNext(null); } };
  return { list: scenes.list, on: scenes.on, now, move: scenes.move, moved, studioMode, setStudio, next: nextScene, pick, switchNow, choose, add, remove, rename, renameSource, shift, setMove, editExtra, elsewhere, showNow, takeStretches, emptied, ready };
}
export type ScenesOf = ReturnType<typeof useScenes>;
