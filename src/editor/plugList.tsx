// A list of effects with their values, for places that have no panel of effects: the sound of a clip, and the sources of the record view.
import { useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { allEffects } from '../model/effects';
import { offered as offeredOf, troubleOf } from '../model/plugins';
import { changePlug, movePlug, newPlug, plugInfo, plugName, type PlugKind } from '../model/plugs';
import type { Effect } from '../model/project';
import type { Keyed } from './ui';
import { MenuItem, Note, Pop, SliderRow, SortList } from './ui';
import { usePlugins } from './usePlugins';

/** `keyedOf` gives the keyframes of a value, by its name in the entry. `group` puts a drag into one step of undo. */
export function PlugList({ kind, list, addLabel, only, keyedOf, onChange, children }: {
  kind: PlugKind; list: Effect[]; addLabel: string; /** Which of the effects can be used here. */ only?(kind: string): boolean; keyedOf?(path: string): Keyed; onChange(list: Effect[], group?: string): void; children?: ReactNode;
}) {
  usePlugins();
  const [picked, setPicked] = useState<string | null>(null);
  const offered = kind === 'sounds' ? offeredOf('sounds') : allEffects().filter((e) => !only || only(e.id));
  const chosen = list.find((e) => e.id === picked) ?? list[0];
  const info = chosen && plugInfo(kind, chosen.kind);
  const set = (key: string, value: number) => onChange(changePlug(list, chosen!.id, { [key]: value }), `${chosen!.id}-${key}`);
  return (
    <>
      {!!list.length && (
        <SortList label="Effects" chosen={chosen?.id ?? null} onChoose={setPicked} onOff={(id, off) => onChange(changePlug(list, id, { off: off || undefined }))} onMove={(id, to) => onChange(movePlug(list, id, to))}
          rows={list.map((e, i) => ({
            id: e.id, name: plugName(kind, e.kind), off: e.off, note: `${Math.round(e.amount)}%`,
            menu: (
              <>
                <MenuItem icon="up" disabled={!i} onClick={() => onChange(movePlug(list, e.id, i - 1))}>Move up</MenuItem>
                <MenuItem icon="down" disabled={i === list.length - 1} onClick={() => onChange(movePlug(list, e.id, i + 1))}>Move down</MenuItem>
                <hr />
                <MenuItem icon="trash" onClick={() => onChange(list.filter((x) => x.id !== e.id))}>Delete</MenuItem>
              </>
            ),
          }))} />
      )}
      {!!offered.length && (
        <Pop label={addLabel} className="btn btn--soft" button={<><Icon name="plus" size={16} /> {addLabel}</>}>
          {offered.map((o) => <MenuItem key={o.id} onClick={() => { const next = newPlug(kind, o.id); onChange([...list, next]); setPicked(next.id); }}>{o.name}</MenuItem>)}
        </Pop>
      )}
      {children}
      {chosen && (
        <>
          <span className="caption">{plugName(kind, chosen.kind)}</span>
          <SliderRow label="Strength" min={info?.both ? -100 : 0} max={100} value={Math.round(chosen.amount)} normal={info?.amount ?? 60} onChange={(v) => set('amount', v)} keyed={keyedOf?.(`${chosen.id}.amount`)} />
          {info?.values?.map((v) => {
            const times = v.part ? 100 : 1;
            const step = v.max - v.min <= 4 && !v.part ? 0.01 : v.max - v.min <= 20 && !v.part ? 0.1 : 1;
            const now = (chosen as unknown as Record<string, number | undefined>)[v.key] ?? v.normal;
            return <SliderRow key={v.key} label={v.label} min={v.min} max={v.max} step={step} value={Math.round((now * times) / step) * step} normal={Math.round((v.normal * times) / step) * step} onChange={(n) => set(v.key, n / times)} keyed={keyedOf?.(`${chosen.id}.${v.key}`)} />;
          })}
          {!info && <Note>{plugName(kind, chosen.kind)}. The settings are kept, but it does nothing now.</Note>}
          {troubleOf(chosen.kind) && <Note bad>This effect of a plugin has a mistake and is not used. {troubleOf(chosen.kind)}</Note>}
        </>
      )}
    </>
  );
}
