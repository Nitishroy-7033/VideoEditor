// The page About of the settings: the version of this app, and a look for a newer one.
import { useEffect, useState } from 'react';
import { Button } from '../../editor/ui';
import type { UpdateCheck } from '../../platform/desktop';
import { useUpdate } from './useUpdate';

const FOUND: Record<UpdateCheck, string> = {
  newer: '',
  newest: 'You have the newest version.',
  nothing: 'No released version was found. Try again later.',
  offline: 'The check did not work. Look at your internet connection and try again.',
  development: 'Updates work only in the installed app.',
};

/** The version of the app that is open. */
export function VersionText() {
  const [version, setVersion] = useState('');
  useEffect(() => { void window.desktop?.appVersion?.().then((v) => setVersion(v ?? '')); }, []);
  return <output>{version ? `Version ${version}` : ''}</output>;
}

/** Looks for a newer version now, and goes on with it step by step. */
export function UpdateCheckButton() {
  const up = useUpdate();
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<UpdateCheck | null>(null);
  const bridge = window.desktop;
  if (!bridge) return null;
  const look = async () => {
    setLooking(true);
    setFound(null);
    setFound(await bridge.updateCheck().catch(() => 'offline' as const));
    setLooking(false);
  };
  const [text, label, act] =
    up.state === 'available' ? [`Version ${up.version} is here.`, 'Update', () => bridge.updateDo('download')] as const
    : up.state === 'downloading' ? [`Version ${up.version} is on its way. You can go on working.`, `Downloading ${up.percent ?? 0}%`, undefined] as const
    : up.state === 'ready' ? [`Version ${up.version} is ready.`, 'Restart now', () => bridge.updateDo('install')] as const
    : up.state === 'failed' ? [`Version ${up.version} did not load. Look at your internet connection.`, 'Try again', () => bridge.updateDo('download')] as const
    : [found ? FOUND[found] : '', looking ? 'Checking' : 'Check for updates', looking ? undefined : () => void look()] as const;
  return (
    <>
      <span className="hint" role="status">{text}</span>
      <Button icon="update" variant={up.state === 'available' || up.state === 'ready' ? 'primary' : 'soft'} disabled={!act} onClick={act}>{label}</Button>
    </>
  );
}
