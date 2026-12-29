// All keyframes of a clip, one row for each value. Several can be chosen, moved, copied and deleted at once.
import { useRef, useState } from 'react';
import { allKeys, copyKeys, deleteKeys, dragKey, easeKeys, handlesOf, inPercent, isIn, moveKeys, numberRows, pasteKeys, rowsOf, same, type Copied, type Key } from '../model/keys';
import { CURVE, isLocked, isVisual, lengthOf, updateItem, valueAt, type Ease, type Item } from '../model/project';
import { EASES } from './panels';
import { CurveBox, IconButton, KeyButton, KeyGraph, Segmented, Select } from './ui';
import { keyedOf, tc, useTime, type Editor } from './useEditor';

let copied: Copied | null = null; // also for another clip
const FRAME = 1 / 30;
const NEAR = 6; // pixels to the playhead or another keyframe

export function KeysPanel({ ed }: { ed: Editor }) {
  const { item } = ed;
  if (!item || !isVisual(item)) return <div className="inspector"><header className="panel-head"><h2>Keyframes</h2></header><p className="hint pad">Select a video, picture, text or effect on the timeline to see its keyframes.</p></div>;
  return <Keys key={item.id} ed={ed} item={item} />;
}

interface Drag { x: number; y: number; base: Item; keys: Key[]; at: number; add: Key[]; moved: boolean; box: boolean }

function Keys({ ed, item }: { ed: Editor; item: Item }) {
  const [picked, setPicked] = useState<Key[]>([]);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [show, setShow] = useState<'rows' | 'value' | 'speed'>('rows');
  const [drawn, setDrawn] = useState(''); // the value in the graph
  const [, again] = useState(0);
  const lanes = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const time = useTime(ed.engine);
  const rows = rowsOf(item);
  const every = allKeys(item);
  const chosen = picked.filter((k) => isIn(every, k)); // an undo can take some away
  const long = lengthOf(item);
  const locked = isLocked(ed.project, item);
  const into = Math.max(0, Math.min(long, time - item.at));

  const put = (next: Item, group?: string) => ed.change((p) => updateItem(p, item.id, next), group);
  const seek = (at: number) => { ed.engine.pause(); ed.engine.seek(item.at + Math.max(0, Math.min(long - 1e-3, at))); };
  const remove = () => { put(deleteKeys(item, chosen)); setPicked([]); };
  const copy = () => { copied = copyKeys(item, chosen); ed.say(chosen.length === 1 ? 'Keyframe copied' : `${chosen.length} keyframes copied`, true); again((n) => n + 1); };
  const paste = () => {
    if (!copied?.length) return;
    const next = pasteKeys(item, copied, into);
    if (!next.keys.length) return ed.say('These keyframes do not fit here');
    put(next.item);
    setPicked(next.keys);
  };
  const shift = (by: number) => { const next = moveKeys(item, chosen, by); put(next.item, 'keys-step'); setPicked(next.keys); };

  /** The place in the lanes: seconds into the clip and pixels from the top. */
  const spot = (e: { clientX: number; clientY: number }) => {
    const r = lanes.current!.querySelector('.keys__lane')!.getBoundingClientRect();
    return { at: ((e.clientX - r.left) / r.width) * long, width: r.width, left: r.left };
  };
  const down = (e: React.PointerEvent) => {
    if (e.button || (e.target as HTMLElement).closest('.keys__name')) return;
    const own = (e.target as HTMLElement).closest<HTMLElement>('.keys__key');
    const more = e.ctrlKey || e.metaKey || e.shiftKey;
    e.currentTarget.setPointerCapture(e.pointerId);
    lanes.current!.focus({ preventScroll: true });
    const start = { x: e.clientX, y: e.clientY, base: item, moved: false };
    if (!own) { drag.current = { ...start, keys: [], at: 0, add: more ? chosen : [], box: true }; return; }
    const key = { path: own.dataset.path!, at: Number(own.dataset.at) };
    const next = more ? (isIn(chosen, key) ? chosen.filter((k) => !same(k, key)) : [...chosen, key]) : isIn(chosen, key) ? chosen : [key];
    setPicked(next);
    drag.current = { ...start, keys: isIn(next, key) ? next : [], at: key.at, add: [], box: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3)) return;
    d.moved = true;
    if (d.box) {
      const r = lanes.current!.getBoundingClientRect();
      const [l, t, w, h] = [Math.min(d.x, e.clientX), Math.min(d.y, e.clientY), Math.abs(e.clientX - d.x), Math.abs(e.clientY - d.y)];
      setBox({ left: l - r.left + lanes.current!.scrollLeft, top: t - r.top + lanes.current!.scrollTop, width: w, height: h });
      const hit = [...lanes.current!.querySelectorAll<HTMLElement>('.keys__key')].filter((el) => { const k = el.getBoundingClientRect(); return k.right > l && k.left < l + w && k.bottom > t && k.top < t + h; })
        .map((el) => ({ path: el.dataset.path!, at: Number(el.dataset.at) }));
      setPicked([...d.add, ...hit.filter((k) => !isIn(d.add, k))]);
      return;
    }
    if (!d.keys.length || locked) return;
    const { width } = spot(e);
    let to = Math.round((d.at + ((e.clientX - d.x) / width) * long) / FRAME) * FRAME;
    const stay = allKeys(d.base).filter((k) => !isIn(d.keys, k)).map((k) => k.at);
    const near = [into, 0, long, ...stay].filter((t) => Math.abs(t - to) * (width / long) < NEAR).sort((a, b) => Math.abs(a - to) - Math.abs(b - to))[0];
    if (near !== undefined) to = near;
    const next = moveKeys(d.base, d.keys, to - d.at);
    put(next.item, 'keys-move');
    setPicked(next.keys);
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setBox(null);
    if (d?.box && !d.moved) { if (!d.add.length) setPicked([]); seek(spot(e).at); }
  };
  const keys = (e: React.KeyboardEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const run = e.key === 'Delete' || e.key === 'Backspace' ? chosen.length && !locked && remove
      : ctrl && e.key.toLowerCase() === 'a' ? () => setPicked(every)
      : ctrl && e.key.toLowerCase() === 'c' ? chosen.length && copy
      : ctrl && e.key.toLowerCase() === 'v' ? copied && !locked && paste
      : e.key === 'Escape' ? chosen.length && (() => setPicked([]))
      : e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? chosen.length && !locked && (() => shift((e.key === 'ArrowLeft' ? -1 : 1) * FRAME * (e.shiftKey ? 10 : 1))) : null;
    if (run === null || (e.target as HTMLElement).closest('.keybtn')) return;
    e.preventDefault();
    e.stopPropagation(); // else the clip is deleted or copied, or the playhead moves
    if (run) run();
  };

  const numbers = numberRows(item);
  const row = numbers.find((r) => r.path === drawn) ?? numbers.find((r) => chosen.some((k) => k.path === r.path)) ?? numbers[0];
  const graph = () => {
    if (!row) return <p className="hint pad">Only values that are a number have a graph. These keyframes are colors or choices.</p>;
    const { path, stops } = row;
    const percent = inPercent(path);
    const at = stops.findIndex((s) => isIn(chosen, { path, at: s.at }));
    const pick = (i: number) => setPicked([{ path, at: stops[i].at }]);
    return (
      <div className="pad stack">
        <Select label="Value in the graph" value={path} options={numbers.map((r) => [r.path, r.name] as const)} onChange={(v) => { setDrawn(v); setPicked([]); }} />
        <KeyGraph label={row.name} long={long} points={stops} head={time - item.at} speed={show === 'speed'} disabled={locked} chosen={at}
          read={(t) => valueAt(item, path, item.at + t)} curveOf={(i) => handlesOf(stops[i])} format={(v) => (percent ? `${Math.round(v * 100)}%` : String(Math.round(v * 10) / 10))}
          onChoose={pick} onSeek={seek}
          onMove={(i, to, value) => {
            const near = Math.abs(to - into) < long / 100 ? into : Math.round(to / FRAME) * FRAME;
            // Never onto its neighbour: that one would be lost.
            const [least, most] = [i ? stops[i - 1].at + FRAME : 0, i < stops.length - 1 ? stops[i + 1].at - FRAME : long];
            const next = dragKey(item, { path, at: stops[i].at }, Math.max(least, Math.min(most, near)), value);
            put(next.item, 'keys-graph');
            setPicked([{ path, at: next.at }]);
          }}
          onCurve={(i, curve) => put(easeKeys(item, [{ path, at: stops[i].at }], { ease: 'curve', curve }), 'keys-curve')} />
        <p className="hint">{show === 'speed' ? 'How fast the value changes. Drag a point to another time.' : 'Drag a point to change its time and value. A chosen point has handles for the curve. A click beside it moves the playhead.'}</p>
      </div>
    );
  };

  const stopsOf = chosen.map((k) => item.auto![k.path].find((s) => Math.abs(s.at - k.at) < 1e-6)!);
  const ease = stopsOf.length && stopsOf.every((s) => s.ease === stopsOf[0].ease) ? stopsOf[0].ease : '';
  return (
    <div className="inspector">
      <header className="panel-head">
        <h2>Keyframes</h2>
        <span className="tlbar__group">
          <IconButton icon="copy" label="Copy the chosen keyframes" size={14} disabled={!chosen.length} onClick={copy} />
          <IconButton icon="paste" label="Paste keyframes at the playhead" size={14} disabled={!copied || locked} onClick={paste} />
          <IconButton icon="trash" label="Delete the chosen keyframes" size={14} disabled={!chosen.length || locked} onClick={remove} />
        </span>
      </header>
      {!rows.length ? <p className="hint pad">No keyframes yet. Click the diamond next to a value of this clip. Then move the playhead and change the value.</p> : (
        <>
          <div className="pad"><Segmented label="View of the keyframes" options={['rows', 'value', 'speed'] as const} value={show} onChange={setShow} render={(v) => ({ rows: 'Rows', value: 'Value', speed: 'Speed' })[v]} /></div>
          {show !== 'rows' ? graph() : <div className="keys" ref={lanes} tabIndex={0} role="group" aria-label="Keyframes of the clip"
            onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('.keys__name')) e.preventDefault(); /* the focus stays, else a drag is two steps */ }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
            {rows.map((r) => (
              <div key={r.path} className="keys__row">
                <span className="keys__name">
                  <button type="button" title={`Choose all of ${r.name}`} onClick={(e) => { const own = r.stops.map((s) => ({ path: r.path, at: s.at })); setPicked(e.ctrlKey || e.shiftKey ? [...chosen.filter((k) => k.path !== r.path), ...own] : own); }}>{r.name}</button>
                  <KeyButton label={r.name} keyed={keyedOf(ed, item, r.path)} />
                </span>
                <span className="keys__lane">
                  {r.stops.map((s, i) => {
                    const on = isIn(chosen, { path: r.path, at: s.at });
                    return <button key={i} type="button" tabIndex={-1} className={`keys__key ${on ? 'is-active' : ''} ${s.ease === 'hold' ? 'is-hold' : ''}`} data-path={r.path} data-at={s.at} style={{ left: `${Math.max(0, Math.min(1, s.at / long)) * 100}%` }}
                      aria-pressed={on} aria-label={`${r.name} at ${tc(s.at)}`} title={tc(s.at)} />;
                  })}
                  {time >= item.at && time <= item.at + long && <i className="keys__head" style={{ left: `${(into / long) * 100}%` }} />}
                </span>
              </div>
            ))}
            {box && <span className="keys__box" style={box} />}
          </div>}
          <div className="keys__foot">
            <span className="hint">{chosen.length ? `${chosen.length} chosen` : every.length === 1 ? '1 keyframe' : `${every.length} keyframes`}</span>
            {!!chosen.length && !locked && (
              <Select label="Speed after the chosen keyframes" value={ease} options={[...(ease ? [] : [['', 'Different'] as const]), ...EASES]}
                onChange={(v) => { if (v) put(easeKeys(item, chosen, { ease: v as Ease })); }} />
            )}
          </div>
          {ease === 'curve' && !locked && show === 'rows' && <div className="pad"><CurveBox label="Speed curve of the chosen keyframes" value={stopsOf[0].curve ?? CURVE} onChange={(curve) => put(easeKeys(item, chosen, { curve }), 'keys-curve')} /></div>}
          {show === 'rows' && <p className="hint pad">Drag to move. Ctrl + click or a box chooses several. A click in a row moves the playhead.</p>}
        </>
      )}
    </div>
  );
}
