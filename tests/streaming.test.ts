// Streaming help: sound in step with the picture, the chat of a platform, pages over the picture, the delay and "Starting soon".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLive, LIVE_NORMAL } from '../src/features/live/advice.ts';
import { chatAddress, kickChannel, twitchChannel, youtubeId } from '../src/features/live/chat.ts';
import { pageAddress } from '../src/features/live/webPage.ts';
import { cleanCare, syncRecorded, type SoundCare } from '../src/features/record/soundCare.ts';
import type { Project } from '../src/model/project.ts';

test('stored care for the sound is made safe', () => {
  assert.deepEqual(cleanCare(null), { sync: {}, duck: false });
  assert.deepEqual(cleanCare({ sync: { mic: 120.4, cam: -5, x: 'a', far: 9000 }, duck: true }), { sync: { mic: 120, far: 1000 }, duck: true });
});

test('a sound that waits in the stream also waits in the recording, but only sound alone', () => {
  const care: SoundCare = { sync: { mic: 200, cam: 300 }, duck: false };
  const p = {
    tracks: [{ id: 't1', source: { device: 'mic' } }, { id: 't2', source: { device: 'cam' } }, { id: 't3', source: { device: 'mic' }, cut: true }],
    items: [{ id: 'a', track: 't1', at: 10 }, { id: 'b', track: 't1', at: 2 }, { id: 'c', track: 't2', at: 10 }, { id: 'd', track: 't3', at: 10 }],
  } as unknown as Project;
  const q = syncRecorded(p, 10, 20, care, (d) => d === 'mic');
  assert.deepEqual(q.items.map((i) => i.at), [10.2, 2, 10, 10]); // only the new clip of the microphone moves
  assert.equal(syncRecorded(p, 10, 20, { sync: {}, duck: false }, () => true), p);
});

test('the chat of a platform is found from what people paste', () => {
  assert.equal(twitchChannel('https://www.twitch.tv/Some_Name'), 'some_name');
  assert.equal(twitchChannel('@some_name'), 'some_name');
  assert.equal(kickChannel('https://kick.com/XQC'), 'xqc');
  assert.equal(kickChannel('https://kick.com/popout/my-room/chat'), 'my-room');
  assert.equal(kickChannel('not a name!'), null);
  assert.equal(chatAddress('kick', 'xqc', true, 'localhost'), 'https://kick.com/popout/xqc/chat');
  assert.equal(twitchChannel('no spaces allowed'), null);
  for (const link of ['https://www.youtube.com/watch?v=abcdefghijk&t=3', 'https://youtu.be/abcdefghijk', 'https://www.youtube.com/live/abcdefghijk?si=x', 'abcdefghijk']) assert.equal(youtubeId(link), 'abcdefghijk');
  assert.equal(youtubeId('https://www.youtube.com/@channel'), null);
  assert.equal(chatAddress('twitch', 'name', true, 'editor'), 'https://www.twitch.tv/popout/name/chat?popout=&darkpopout');
  assert.equal(chatAddress('twitch', 'name', false, 'localhost'), 'https://www.twitch.tv/embed/name/chat?parent=localhost&darkpopout');
  assert.equal(chatAddress('youtube', 'abcdefghijk', false, 'localhost', false), 'https://www.youtube.com/live_chat?v=abcdefghijk&embed_domain=localhost');
});

test('only pages of the web can lie over the picture', () => {
  assert.equal(pageAddress('streamelements.com/overlay/abc'), 'https://streamelements.com/overlay/abc');
  assert.equal(pageAddress('http://localhost:8080/x'), null); // no dot: not a page of the web
  assert.equal(pageAddress('file:///c:/secret.txt'), null);
  assert.equal(pageAddress('javascript:alert(1)'), null);
});

test('the delay and the countdown keep only the choices that exist', () => {
  assert.equal(LIVE_NORMAL.delay, 0);
  assert.equal(LIVE_NORMAL.countdown, 0);
  const s = cleanLive({ delay: 30, countdown: 120, countFrom: 'a', countTo: 'b' });
  assert.deepEqual([s.delay, s.countdown, s.countFrom, s.countTo], [30, 120, 'a', 'b']);
  assert.deepEqual([s.breakScene, s.breakMute], [undefined, true], 'a break mutes, until that is switched off');
  assert.deepEqual([cleanLive({ breakScene: 'c', breakMute: false }).breakScene, cleanLive({ breakMute: false }).breakMute, cleanLive({ breakScene: 5 }).breakScene], ['c', false, undefined]);
  const bad = cleanLive({ delay: 7, countdown: -1, countFrom: 5 });
  assert.deepEqual([bad.delay, bad.countdown, bad.countFrom], [0, 0, undefined]);
});
