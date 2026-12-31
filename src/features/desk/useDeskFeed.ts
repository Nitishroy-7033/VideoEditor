// Gives the phone desk what only the record view has: small pictures of the scene, and which chats to read. Pictures are made only while a phone shows them.
import { useEffect, useRef } from 'react';
import { chatsNow, onChats, startLook, type Look, type Scene } from '../live';
import { useDesk } from './store';

/** `shape`: width by height of what viewers get. */
export function useDeskFeed(scene: Scene, shape: number) {
  const wanted = !!useDesk()?.wants.includes('picture');
  const latest = useRef(scene);
  latest.current = scene;
  const look = useRef<Look | null>(null);
  useEffect(() => {
    if (!wanted) return;
    const own = startLook(latest.current, shape, (jpeg) => window.desktop?.deskPicture?.(jpeg));
    look.current = own;
    return () => { look.current = null; own.stop(); };
  }, [wanted, shape]);
  useEffect(() => { look.current?.update(scene); });
  useEffect(() => {
    if (!window.desktop?.deskChats) return;
    const tell = () => { const { twitch, youtube } = chatsNow(); window.desktop!.deskChats!({ twitch, youtube }); };
    tell();
    const off = onChats(tell);
    return () => { off(); window.desktop!.deskChats!({}); };
  }, []);
}
