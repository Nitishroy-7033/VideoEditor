// Turns the chosen Shorts into projects: pauses cut out, upright with the face in the picture, captions. The long video is stored once for all of them.
import { CAPTION_LOOKS, TEXT } from '../../data/catalog';
import { cutOut, pausesOf } from '../../model/audio';
import * as db from '../../model/db';
import type { Media } from '../../model/media';
import { ratioValue, totalLength, type Project } from '../../model/project';
import { faceKeys } from '../quickstart';
import { captionsIn, SHAPE, shortProject, wholePicture } from './build';
import type { FoundShort, Told } from './find';
import type { Said } from './lines';

const QUIET = -40; // dB
const PAUSE = 0.5; // seconds
const FACED = 0.2; // of the time a face is seen: the picture is about a person

/** One Short. A step that cannot run is named in `missed`, and the others still run. */
async function makeOne(media: Media, short: FoundShort, said: Said[], signal: AbortSignal, told: (done: number) => void): Promise<{ project: Project; missed: string[] }> {
  const missed: string[] = [];
  let now = shortProject(media, short.times, short.title);
  const step = async (name: string, work: () => Promise<void> | void) => {
    signal.throwIfAborted();
    try { await work(); } catch (e) { signal.throwIfAborted(); console.warn(`${name}:`, e); missed.push(name); }
  };
  await step('pauses', async () => {
    const { scan } = await import('../../engine/listen');
    const heard = await scan(media);
    if (!heard) throw new Error('no sound');
    for (const clip of now.items) {
      const own = now.items.find((i) => i.id === clip.id);
      const cuts = own ? pausesOf(own, heard.peak, QUIET, PAUSE) : [];
      if (cuts.length) now = cutOut(now, clip.id, cuts);
    }
  });
  await step('face', async () => {
    const wider = media.width / media.height / ratioValue(SHAPE);
    if (wider <= 1.001) return;
    const { findLooks } = await import('../../engine/reframe');
    const wide = { ...now, ratio: `${media.width}:${media.height}` };
    const { looks, faced } = await findLooks(wide, [media], 0, totalLength(wide), signal, told);
    now = faced >= FACED ? { ...now, items: now.items.map((i) => faceKeys(i, looks, wider)) } : wholePicture(now);
  });
  await step('captions', () => {
    const look = CAPTION_LOOKS[0];
    now = captionsIn(now, media.id, short.times, said, { ...TEXT, ...look.style }, look.y);
  });
  return { project: now, missed };
}

/** Gives how many were made, and the names of steps that did not work. Those that are ready stay when it is stopped. */
export async function makeShorts(media: Media, file: File, shorts: FoundShort[], said: Said[], signal: AbortSignal, told: Told): Promise<{ made: string[]; missed: string[] }> {
  told('Keeping the video', 0);
  await db.saveFile(media.id, file);
  const { url: _url, proxyUrl: _proxy, ...meta } = media;
  const made: string[] = [];
  const missed = new Set<string>();
  // The best one is made last, so that it is the first on the home page.
  for (const [i, short] of [...shorts].reverse().entries()) {
    const show = (done: number) => told(`Making Short ${i + 1} of ${shorts.length}`, (i + done) / shorts.length);
    show(0);
    const one = await makeOne(media, short, said, signal, show);
    one.missed.forEach((m) => missed.add(m));
    const changed = Date.now();
    await db.saveProject({ id: one.project.id, name: one.project.name, changed, project: { ...one.project, changed }, media: [meta] });
    made.push(one.project.id);
  }
  return { made, missed: [...missed] };
}
