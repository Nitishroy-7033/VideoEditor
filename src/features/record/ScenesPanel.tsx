// The list of scenes, as in streaming programs: one click shows another scene, with the movement chosen below.
import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { IconButton, Menu, MenuItem, NumField, Row, Select } from '../../editor/ui';
import { LONGEST_MOVE, MOVES, type MoveKind } from './scenes';
import type { ScenesOf } from './useScenes';

export function ScenesPanel({ scenes, busy }: { scenes: ScenesOf; /** While it counts down or saves, the scene stays. */ busy?: boolean }) {
  const [naming, setNaming] = useState<string | null>(null);
  const { list, on } = scenes;
  const i = list.findIndex((s) => s.id === on);
  // Keys 1 to 9 show a scene, when nothing is being typed.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (busy || e.ctrlKey || e.metaKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 9 && list[n - 1]) { e.preventDefault(); scenes.choose(list[n - 1].id); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; page: Document } | null>(null);
  const at = menu ? list.findIndex((s) => s.id === menu.id) : -1;
  return (
    <section className="recview__side" aria-label="Scenes">
      <header className="screen__head"><h2>Scenes</h2><span className="grow" /><IconButton icon="plus" label="New scene" size={16} disabled={busy} onClick={() => scenes.add()} /></header>
      <div className="recview__list" role="listbox" aria-label="Scenes">
        {list.map((s, n) => (
          <div key={s.id} className={`srcrow ${s.id === on ? 'is-active' : ''}`}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, id: s.id, page: e.currentTarget.ownerDocument }); }}>
            {naming === s.id ? (
              <input className="textline scenes__name" aria-label="Name of the scene" defaultValue={s.name} maxLength={40} autoFocus
                onBlur={(e) => { scenes.rename(s.id, e.target.value); setNaming(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(null); }} />
            ) : (
              <button type="button" role="option" aria-selected={s.id === on} className="srcrow__name" title={`${s.name}. Right-click for more`} disabled={busy}
                onClick={() => scenes.choose(s.id)} onDoubleClick={() => setNaming(s.id)}>
                <Icon name="layout" size={14} /><span>{s.name}</span>
                {n < 9 && <kbd className="scenes__key">{n + 1}</kbd>}
              </button>
            )}
          </div>
        ))}
      </div>
      {menu && at >= 0 && (
        <Menu label="Scene" at={{ left: menu.x, top: menu.y, bottom: menu.y }} page={menu.page} onClose={() => setMenu(null)}>
          <MenuItem icon="pencil" onClick={() => setNaming(menu.id)}>Rename</MenuItem>
          <MenuItem icon="copy" disabled={busy || menu.id !== on} onClick={() => scenes.add(true)}>Copy</MenuItem>
          <hr />
          <MenuItem icon="up" disabled={at < 1} onClick={() => scenes.shift(menu.id, -1)}>Move up</MenuItem>
          <MenuItem icon="down" disabled={at >= list.length - 1} onClick={() => scenes.shift(menu.id, 1)}>Move down</MenuItem>
          <hr />
          <MenuItem icon="trash" disabled={busy || list.length < 2} onClick={() => scenes.remove(menu.id)}>Delete</MenuItem>
        </Menu>
      )}
    </section>
  );
}

/** How one scene changes into the next. On the Recording page of the settings. */
export function MoveSettings({ scenes }: { scenes: ScenesOf }) {
  const { move } = scenes;
  return (
    <>
      <Row label="Movement"><Select label="Movement between scenes" value={move.kind} options={MOVES} onChange={(kind) => scenes.setMove({ kind: kind as MoveKind })} /></Row>
      {move.kind !== 'cut' && <Row label="Length"><NumField label="Length of the movement" unit="ms" min={50} max={LONGEST_MOVE} step={50} value={move.ms} onChange={(ms) => scenes.setMove({ ms })} /></Row>}
    </>
  );
}
