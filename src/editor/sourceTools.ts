// Three-point editing (a marked part of a source file goes in at the playhead) and proxies for large videos.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Engine } from '../engine/Engine';
import { makeProxy, needsProxy, proxyHeight, proxyKey } from '../engine/proxy';
import * as db from '../model/db';
import type { Media } from '../model/media';
import * as P from '../model/project';
import type { History, Project } from '../model/project';
import type { Settings } from '../model/settings';
import { stackedVideos } from '../model/smooth';
import { clearRange } from '../model/trims';

/** A file of the library with the part that is marked in it, in seconds of the file. */
export interface Source { id: string; from: number; to: number }

interface Parts {
  engine: Engine;
  history: MutableRefObject<History>;
  media: MutableRefObject<Media[]>;
  settings: Settings;
  mediaItem(p: Project, m: Media, o: { at?: number; track?: string; now: number; stillLength: number; more?: Partial<P.Item> }): P.Item;
  change(fn: (p: Project) => Project): void;
  setSelected(id: string | null): void;
  touched(): void;
  say(text: string, ok?: boolean): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useSourceTools({ engine, history, media, settings, mediaItem, change, setSelected, touched, say }: Parts) {
  const [source, setSourceState] = useState<Source | null>(null);

  /** Opens a file of the library as the source, with all of it marked. */
  const setSource = useCallback((id: string | null) => {
    const m = media.current.find((x) => x.id === id);
    setSourceState(m && m.kind !== 'image' ? { id: m.id, from: 0, to: m.duration } : null);
  }, [media]);

  /** Sets the start or the end of the marked part. The other side moves along when they would cross. */
  const markSource = useCallback((side: 'from' | 'to', time: number) => {
    setSourceState((s) => {
      const m = s && media.current.find((x) => x.id === s.id);
      if (!s || !m) return s;
      const t = P.clamp(time, 0, m.duration);
      if (side === 'from') return { ...s, from: Math.min(t, m.duration - P.SHORTEST), to: Math.max(s.to, Math.min(m.duration, t + P.SHORTEST)) };
      return { ...s, to: Math.max(t, P.SHORTEST), from: Math.min(s.from, Math.max(0, t - P.SHORTEST)) };
    });
  }, [media]);

  /**
   * Puts the marked part in at the playhead, on the layer of the selected clip or the lowest free one.
   * Insert moves what is after the playhead to the right, overwrite covers it.
   */
  const placeSource = useCallback((mode: 'insert' | 'overwrite', track?: string) => {
    const m = source && media.current.find((x) => x.id === source.id && x.url);
    if (!source || !m) return say('Open a video or sound as the source first: press "Use as source" on a file in the library');
    const at = engine.time;
    let made: P.Item | undefined;
    change((p) => {
      const item = mediaItem(p, m, { at, track, now: at, stillLength: settings.stillLength, more: { start: source.from, end: source.to } });
      if (!item.track) return p;
      made = item;
      if (mode === 'insert') return P.insertItems(p, [item]);
      const cleared = clearRange(p, item.track, at, P.endOf(item));
      return { ...cleared, items: [...cleared.items, item] };
    });
    if (!made) return say('No free layer for this file');
    setSelected(made.id);
    engine.seek(P.endOf(made));
  }, [change, engine, media, mediaItem, say, setSelected, settings.stillLength, source]);

  /* ---------- Proxies ---------- */

  const [proxying, setProxying] = useState<{ name: string; done: number } | null>(null);
  const failed = useRef(new Set<string>());
  const busy = useRef(false);

  const setProxyUrl = useCallback((id: string, url: string | undefined) => {
    media.current = media.current.map((m) => {
      if (m.id !== id) return m;
      if (m.proxyUrl && m.proxyUrl !== url) URL.revokeObjectURL(m.proxyUrl);
      return { ...m, proxyUrl: url, proxy: url ? true : m.proxy };
    });
    touched();
  }, [media, touched]);

  /** Makes or loads the proxies that are missing, one after the other. */
  const runProxies = useCallback(async () => {
    if (busy.current || !settings.proxies) return;
    busy.current = true;
    try {
      for (;;) {
        const owner = history.current.now.id;
        const stacked = stackedVideos(history.current.now);
        const m = media.current.find((x) => x.url && !x.removed && !x.proxyUrl && needsProxy(x, stacked.has(x.id)) && !failed.current.has(x.id));
        if (!m) break;
        try {
          let blob = await db.loadFile(proxyKey(m.id)).catch(() => undefined);
          if (!blob) {
            setProxying({ name: m.name, done: 0 });
            const file = (await db.loadFile(m.id).catch(() => undefined)) ?? (await (await fetch(m.url)).blob());
            blob = await makeProxy(file, proxyHeight(m), (done) => setProxying({ name: m.name, done }));
            await db.saveFile(proxyKey(m.id), blob).catch(() => undefined); // it still works for now
          }
          if (history.current.now.id !== owner || !media.current.some((x) => x.id === m.id)) continue;
          setProxyUrl(m.id, URL.createObjectURL(blob));
        } catch (e) {
          failed.current.add(m.id);
          say(`No proxy for "${m.name}": ${message(e)}. It plays from the real file.`);
        }
      }
    } finally {
      busy.current = false;
      setProxying(null);
    }
  }, [history, media, say, setProxyUrl, settings.proxies]);

  // Without proxies every video plays from its real file again.
  useEffect(() => {
    if (settings.proxies) return;
    for (const m of media.current) if (m.proxyUrl) setProxyUrl(m.id, undefined);
  }, [media, setProxyUrl, settings.proxies]);

  return { source, setSource, markSource, placeSource, proxying, runProxies };
}
