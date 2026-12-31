/** Where the chat of a stream is read: Twitch by its channel, YouTube by the link of the live video. Only to read and write in it, as on the site. */

/** The name of a Twitch channel, from the name or a link to it. */
export function twitchChannel(text: string): string | null {
  const t = text.trim().replace(/^@/, '');
  const name = /twitch\.tv\/([^/?#]+)/i.exec(t)?.[1] ?? t;
  return /^[a-z0-9_]{3,25}$/i.test(name) ? name.toLowerCase() : null;
}

/** The name of a Kick channel, from the name or a link to it. */
export function kickChannel(text: string): string | null {
  const t = text.trim().replace(/^@/, '');
  const name = /kick\.com\/(?:popout\/)?([^/?#]+)/i.exec(t)?.[1] ?? t;
  return /^[a-z0-9_-]{3,25}$/i.test(name) ? name.toLowerCase() : null;
}

/** The id of a YouTube video, from its link or the id itself. */
export function youtubeId(text: string): string | null {
  const t = text.trim();
  const id = /[?&]v=([\w-]{11})/.exec(t)?.[1] ?? /(?:youtu\.be\/|\/live\/|\/shorts\/|\/embed\/)([\w-]{11})/.exec(t)?.[1] ?? t;
  return /^[\w-]{11}$/.test(id) ? id : null;
}

/**
 * The page of the chat. In the desktop app the page of the chat that opens on its own is used, which the app lets into a frame (electron/chat.cjs).
 * In a browser the page made for frames, which needs the name of the site it is shown on.
 */
export function chatAddress(kind: ChatKind, id: string, desktop: boolean, host: string, dark = true): string {
  if (kind === 'kick') return `https://kick.com/popout/${id}/chat`;
  if (kind === 'twitch') return desktop ? `https://www.twitch.tv/popout/${id}/chat?popout=${dark ? '&darkpopout' : ''}` : `https://www.twitch.tv/embed/${id}/chat?parent=${encodeURIComponent(host)}${dark ? '&darkpopout' : ''}`;
  return `https://www.youtube.com/live_chat?v=${id}${desktop ? '' : `&embed_domain=${encodeURIComponent(host)}`}${dark ? '&dark_theme=1' : ''}`;
}

export type ChatKind = 'twitch' | 'youtube' | 'kick';
export const CHAT_KINDS: ChatKind[] = ['twitch', 'youtube', 'kick'];
export interface Chats { twitch?: string; youtube?: string; kick?: string; shown?: ChatKind }
const KEY = 'video-editor:chat';
const chatWatchers = new Set<() => void>();
/** The chats that are chosen in the Chat panel. */
export const chatsNow = (): Chats => { try { const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Chats; return { twitch: twitchChannel(r.twitch ?? '') ?? undefined, youtube: youtubeId(r.youtube ?? '') ?? undefined, kick: kickChannel(r.kick ?? '') ?? undefined, shown: r.shown === 'youtube' || r.shown === 'kick' ? r.shown : 'twitch' }; } catch { return {}; } };
export const keepChats = (next: Chats) => { localStorage.setItem(KEY, JSON.stringify(next)); for (const w of chatWatchers) w(); };
export const onChats = (cb: () => void) => { chatWatchers.add(cb); return () => { chatWatchers.delete(cb); }; };
