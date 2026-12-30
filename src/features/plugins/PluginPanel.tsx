// A panel of a plugin in the record view: its page in a frame. The page talks with the app only by messages, see electron/plugin-client.js.
import { useEffect, useRef } from 'react';
import { Note } from '../../editor/ui';
import { usePlugins } from '../../editor/usePlugins';
import { onEachWindow } from '../../editor/windows';
import { plugged } from '../../model/plugins';
import { onStudio, studioNow } from '../remote';

/** The colors, letters and corners of the app, so a panel can look like a part of it. */
const LOOK = ['--app', '--inset', '--panel', '--panel-head', '--raised', '--line', '--line-strong', '--text', '--text-2', '--text-3', '--accent', '--on-accent', '--primary', '--on-primary', '--value', '--ok', '--warn', '--bad', '--font', '--font-mono', '--radius-s', '--radius', '--radius-l'];
const lookNow = () => { const s = getComputedStyle(document.documentElement); return Object.fromEntries(LOOK.map((k) => [k, s.getPropertyValue(k).trim()]).filter(([, v]) => v)); };
/** What a panel may ask for. */
const ASKS = new Set(['do', 'save', 'say', 'send']);

export function PluginPanel({ id }: { id: string }) {
  usePlugins();
  const panel = plugged.panels.get(id);
  const frame = useRef<HTMLIFrameElement>(null);
  const plugin = panel?.plugin;
  useEffect(() => {
    if (!plugin) return;
    const bridge = window.desktop!;
    const tell = (m: object) => frame.current?.contentWindow?.postMessage({ oneclick: 1, ...m }, `plugin://${plugin}`);
    const hear = async (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== `plugin://${plugin}` || e.data?.oneclick !== 1) return;
      const { is, n, ...body } = e.data as { is: string; n?: number };
      if (is === 'hello') {
        const settings = await bridge.pluginAsk!(plugin, 'settings', {});
        tell({ is: 'look', tokens: lookNow() });
        tell({ is: 'settings', settings: settings.value ?? {} });
        tell({ is: 'state', state: studioNow() });
      } else if (ASKS.has(is)) tell({ is: 'answer', n, answer: await bridge.pluginAsk!(plugin, is, body) });
    };
    // The panel can be in a window of its own, and a frame talks to the window that it is in.
    const offWindows = onEachWindow((w) => { w.addEventListener('message', hear); return () => w.removeEventListener('message', hear); });
    const offStudio = onStudio((state) => tell({ is: 'state', state }));
    const offNews = bridge.onPlugins!((news) => {
      if (news.is !== 'tell' || news.id !== plugin) return;
      tell(news.kind === 'settings' ? { is: 'settings', settings: news.value } : { is: 'message', message: news.value });
    });
    const look = new MutationObserver(() => tell({ is: 'look', tokens: lookNow() }));
    look.observe(document.documentElement, { attributes: true });
    return () => { offWindows(); offStudio(); offNews(); look.disconnect(); };
  }, [plugin]);
  if (!panel) return <div className="recview__side"><Note>This panel belongs to a plugin that is not here: {id}</Note></div>;
  return <iframe key={panel.stamp} ref={frame} className="plugframe" title={panel.name} src={panel.url} sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="no-referrer" />;
}
