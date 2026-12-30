// Settings > Remote control: lets a Stream Deck, a phone or another tool for obs-websocket 5 control the studio.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button, IconButton, Note, NumField, Switch } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import type { RemoteState } from '../../platform/desktop';

let now: RemoteState | null = null;
const watchers = new Set<() => void>();
const put = (next: RemoteState) => { now = next; for (const w of watchers) w(); };
let asked = false;
const watch = (cb: () => void) => {
  watchers.add(cb);
  if (!asked) { asked = true; window.desktop?.onRemote?.(put); void window.desktop?.remoteState?.().then(put); }
  return () => { watchers.delete(cb); };
};
const useRemote = () => useSyncExternalStore(watch, () => now);
const set = (next: Parameters<NonNullable<NonNullable<typeof window.desktop>['remoteSet']>>[0]) => void window.desktop!.remoteSet!(next).then(put);

export function RemoteSwitch() {
  const r = useRemote();
  return <Switch label="Remote control" on={!!r?.on} onChange={(on) => set({ on })} />;
}
export function RemoteState() {
  const r = useRemote();
  if (!r?.on) return null;
  if (r.why) return <Note bad>{r.why}</Note>;
  return <p className="hint">{r.count ? `${r.count} connected. ` : 'Waiting for a tool. '}Address: {r.hosts.map((h) => `${h}:${r.port}`).join(' or ')}</p>;
}
export function RemotePassword({ ed }: { ed: Editor }) {
  const r = useRemote();
  const [seen, setSeen] = useState(false);
  if (!r) return null;
  return (
    <>
      <code className="remote__word">{seen ? r.password : '••••••••'}</code>
      <IconButton icon={seen ? 'eyeOff' : 'eye'} label={seen ? 'Hide the password' : 'Show the password'} size={14} onClick={() => setSeen(!seen)} />
      <IconButton icon="copy" label="Copy the password" size={14} onClick={() => void navigator.clipboard.writeText(r.password).then(() => ed.say('The password is copied', true), () => ed.say('It could not be copied'))} />
      <Button onClick={() => { set({ password: true }); ed.say('There is a new password. Give it to your tools again', true); }}>New</Button>
    </>
  );
}
export function RemotePort() {
  const r = useRemote();
  const [draft, setDraft] = useState<number | null>(null);
  // The server begins again with each new port, so it waits until the number stays.
  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(() => { set({ port: draft }); setDraft(null); }, 800);
    return () => clearTimeout(timer);
  }, [draft]);
  return r && <NumField label="Port" min={1024} max={65535} step={1} value={draft ?? r.port} onChange={setDraft} />;
}
export function RemoteNetwork() {
  const r = useRemote();
  return <Switch label="Other devices in your network" on={!!r?.network} onChange={(network) => set({ network })} />;
}
