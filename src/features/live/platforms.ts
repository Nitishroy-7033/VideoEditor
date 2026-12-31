/** The platforms: their names, where they take a stream, and what people have to do there. Those of plugins are saved as `other`, so they go on without the plugin. */
import { plugged, type PluginPlatform } from '../../model/plugins.ts';
export type Kind = 'youtube' | 'instagram' | 'facebook' | 'twitch' | 'kick' | 'other';
export interface About { name: string; icon: string; /** The same for everybody. Missing: it has to be pasted. */ server?: string; shape: 'wide' | 'tall'; steps: string[]; /** What has to be done there after Go live. */ after?: string }

export const KINDS: Record<Kind, About> = {
  youtube: {
    name: 'YouTube', icon: 'live', shape: 'wide', server: 'rtmps://a.rtmps.youtube.com:443/live2',
    steps: ['Open YouTube Studio and choose Create, then Go live.', 'Under Stream, copy the stream key and paste it here.', 'The first time, YouTube may need up to a day to allow it.'],
    after: 'Title and who can watch are set in YouTube Studio.',
  },
  instagram: {
    name: 'Instagram', icon: 'camera', shape: 'tall',
    steps: ['Open instagram.com on this computer and choose Create, then Live video.', 'Copy the address and the stream key and paste both here.', 'Instagram gives a new key for each stream. Not every account can do this.'],
    after: 'Click Go live on the page of Instagram too. Before that nobody sees you.',
  },
  facebook: {
    name: 'Facebook', icon: 'share', shape: 'wide', server: 'rtmps://live-api-s.facebook.com:443/rtmp/',
    steps: ['Open Live Producer on Facebook and choose Streaming software.', 'Copy the stream key and paste it here.'],
    after: 'Click Go live on the page of Facebook too. Before that nobody sees you.',
  },
  twitch: {
    name: 'Twitch', icon: 'live', shape: 'wide', server: 'rtmps://ingest.global-contribute.live-video.net:443/app',
    steps: ['Open the settings of your channel on Twitch, then Stream.', 'Copy the primary stream key and paste it here.', 'Twitch allows you to be live on other platforms at the same time.'],
  },
  kick: {
    name: 'Kick', icon: 'live', shape: 'wide',
    steps: ['Open the Creator dashboard on kick.com, then Settings, then Stream URL and key.', 'Copy the stream URL and the stream key and paste both here.'],
  },
  other: { name: 'Other', icon: 'link', shape: 'wide', steps: ['Look for "RTMP" or "Streaming software" on your platform.', 'Copy the address and the stream key and paste both here.'] },
};
export const KIND_LIST = Object.keys(KINDS) as Kind[];
/** The most megabits a second for the picture. */
export const LIMIT: Record<Kind, number> = { youtube: 51, instagram: 6, facebook: 6, twitch: 6, kick: 8, other: 51 };
/** The largest shorter side that a platform takes. YouTube takes 4K, the others 1080p. */
export const TALLEST: Record<Kind, number> = { youtube: 2160, instagram: 1080, facebook: 1080, twitch: 1080, kick: 1080, other: 2160 };

/** What a platform takes: that of its kind, or numbers of its own when it comes from a plugin. */
export type Takes = Kind | Pick<PluginPlatform, 'mbit' | 'tallest'>;
export const limitOf = (t: Takes) => (typeof t === 'string' ? LIMIT[t] : t.mbit);
export const tallestOf = (t: Takes) => (typeof t === 'string' ? TALLEST[t] : t.tallest);
/** The plugin that knows this platform. It is found by its address. */
export const plugOf = (p: { kind: Kind; server?: string }) => (p.kind === 'other' && p.server ? [...plugged.platforms.values()].find((x) => x.server === p.server) : undefined);
export const takesOf = (p: { kind: Kind; server?: string }): Takes => plugOf(p) ?? p.kind;
export const aboutOf = (kind: Kind, plug?: PluginPlatform): About => (plug ? { name: plug.name, icon: 'plugin', shape: 'wide', server: plug.server || undefined, steps: [plug.help, plug.server ? 'Copy the stream key and paste it here.' : 'Copy the address and the stream key and paste both here.'].filter(Boolean) } : KINDS[kind]);

/** What went wrong, for people. */
export const WHY: Record<string, string> = {
  server: 'Not reached. Check the internet and the address',
  refused: 'Not accepted. The stream key may be old or wrong',
  slow: 'No answer',
  lost: 'The connection was lost',
  unsafe: 'The connection is not safe',
  odd: 'This is not a server for live streams',
};
