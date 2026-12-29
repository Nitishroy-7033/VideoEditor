// From one long video to a first cut of a Short: upright, pauses cut out, face kept in the picture, captions.
import { CAPTION_LOOKS, TEXT } from '../../data/catalog';
import { cutOut, pausesOf } from '../../model/audio';
import { addCaptions, cuesOf } from '../../model/captions';
import type { Media } from '../../model/media';
import { ratioValue, totalLength, type Project } from '../../model/project';
import { faceKeys } from './frame';

export const SHORT = '9:16';
export interface Told { (text: string, done: number): void }

/** `p` has the whole video as one clip. A step that cannot run is named in `missed`, and the others still run. */
export async function makeShort(p: Project, media: Media, signal: AbortSignal, told: Told): Promise<{ project: Project; missed: string[] }> {
  const missed: string[] = [];
  const step = async (name: string, work: () => Promise<void>) => {
    signal.throwIfAborted();
    try { await work(); } catch (e) { if (signal.aborted) throw e; missed.push(name); }
  };
  const mediaOf = (id?: string) => (id === media.id ? media : undefined);
  let now: Project = { ...p, ratio: SHORT, items: p.items.map((i) => (i.media === media.id && i.type === 'video' ? { ...i, fit: 'fill' as const } : i)) };

  await step('pauses', async () => {
    told('Looking for long pauses', 0);
    const { scan } = await import('../../engine/listen');
    const heard = await scan(media);
    const clip = now.items.find((i) => i.media === media.id && i.type === 'video');
    if (!heard || !clip) throw new Error('no sound');
    const cuts = pausesOf(clip, heard.peak, -40, 0.5);
    if (cuts.length) now = cutOut(now, clip.id, cuts);
  });
  await step('face', async () => {
    told('Keeping the face in the picture', 0);
    const { findLooks } = await import('../../engine/reframe');
    const wide = { ...now, ratio: `${media.width}:${media.height}` };
    const { looks } = await findLooks(wide, [media], 0, totalLength(wide), signal, (done) => told('Keeping the face in the picture', done));
    const wider = media.width / media.height / ratioValue(SHORT);
    now = { ...now, items: now.items.map((i) => (i.media === media.id && i.type === 'video' ? faceKeys(i, looks, wider) : i)) };
  });
  await step('captions', async () => {
    const { hear } = await import('../../engine/speech');
    const heard = await hear(now, mediaOf, 'good', undefined, signal, told);
    const look = CAPTION_LOOKS[0];
    if (!heard.length) throw new Error('no speech');
    now = addCaptions(now, cuesOf(heard, 24), { ...TEXT, ...look.style }, look.y);
  });
  signal.throwIfAborted();
  return { project: now, missed };
}
