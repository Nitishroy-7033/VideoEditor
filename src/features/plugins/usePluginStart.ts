// Loads the plugins with the app, and shows a picture again that a plugin changes.
import { useEffect, useRef } from 'react';
import { queue } from '../../engine/queue';
import type { Editor } from '../../editor/useEditor';
import { onPlugins } from '../../model/plugins';
import { startPlugins } from './load';

export function usePluginStart(ed: Editor) {
  const latest = useRef(ed);
  latest.current = ed;
  useEffect(() => startPlugins((text) => latest.current.say(text), () => !!queue.current), []);
  useEffect(() => onPlugins(() => { const now = latest.current; now.engine.clearReady(); now.engine.setProject(now.now(), now.media); }), []);
}
