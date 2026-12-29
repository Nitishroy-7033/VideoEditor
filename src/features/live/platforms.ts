/** The platforms: their names, where they take a stream, and what people have to do there. */
export type Kind = 'youtube' | 'instagram' | 'facebook' | 'twitch' | 'other';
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
    steps: ['Open the settings of your channel on Twitch, then Stream.', 'Copy the primary stream key and paste it here.', 'Twitch has rules for being live on other platforms at the same time.'],
  },
  other: { name: 'Other', icon: 'link', shape: 'wide', steps: ['Look for "RTMP" or "Streaming software" on your platform.', 'Copy the address and the stream key and paste both here.'] },
};
export const KIND_LIST = Object.keys(KINDS) as Kind[];
/** The most megabits a second for the picture. */
export const LIMIT: Record<Kind, number> = { youtube: 12, instagram: 6, facebook: 6, twitch: 6, other: 12 };

/** What went wrong, for people. */
export const WHY: Record<string, string> = {
  server: 'Not reached. Check the internet and the address',
  refused: 'Not accepted. The stream key may be old or wrong',
  slow: 'No answer',
  lost: 'The connection was lost',
  unsafe: 'The connection is not safe',
  odd: 'This is not a server for live streams',
};
