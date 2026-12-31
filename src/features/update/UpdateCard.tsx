import { useState } from 'react';
import { Button } from '../../editor/ui';
import type { UpdateState } from '../../platform/desktop';
import { useUpdate } from './useUpdate';

const WORDS = {
  available: ['is here', 'It downloads in the background. You can go on working.', 'Update', 'download'],
  downloading: ['is on its way', 'You can go on working.', '', 'download'],
  ready: ['is ready', 'It opens the next time you start the app. Or restart now.', 'Restart now', 'install'],
  failed: ['did not load', 'Check the internet connection.', 'Try again', 'download'],
} as const;

/** Asks once for each step of an update. Later closes it until the next step, or until the app starts again. */
export function UpdateCard() {
  const up = useUpdate();
  const [closed, setClosed] = useState<UpdateState['state']>('none');
  if (up.state === 'none' || up.state === closed) return null;
  const [title, hint, act, what] = WORDS[up.state];
  return (
    <section className="updcard" aria-label="Update">
      <div role="status"><h2>Version {up.version} {title}</h2><p className="hint">{hint}</p></div>
      {up.state === 'downloading' && <progress value={up.percent ?? 0} max={100} aria-label="Download" />}
      <div className="updcard__end">
        <Button onClick={() => setClosed(up.state)}>{up.state === 'downloading' ? 'Hide' : 'Later'}</Button>
        {act && <Button variant="primary" onClick={() => window.desktop?.updateDo(what)}>{act}</Button>}
      </div>
    </section>
  );
}
