// The way to the sounds on the internet: searches Openverse and gets the files. What a result is, is in model/sounds.ts.
import { fileName, type OpenSound, readFound, searchUrl, type SoundKind } from '../model/sounds';
import { getPlatform } from '../platform';

export interface Found { sounds: OpenSound[]; more: boolean }

/** Openverse allows few searches a day, so answers are kept on this device for a week. */
const STORE = 'video-editor:sound-searches';
const KEEP = 30;
const WEEK = 7 * 24 * 3600 * 1000;
type Kept = [url: string, when: number, found: Found];
function kept(): Kept[] {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(all) ? all.filter((k) => Array.isArray(k) && Date.now() - k[1] < WEEK && Array.isArray(k[2]?.sounds)) : [];
  } catch { return []; }
}

export async function searchSounds(find: string, kind: SoundKind, free: boolean, page = 1): Promise<Found> {
  const url = searchUrl(find.toLowerCase(), kind, free, page);
  const known = kept();
  const same = known.find((k) => k[0] === url);
  if (same) return same[2];
  let answer: Response;
  try {
    answer = await fetch(url, { signal: AbortSignal.timeout(20000) });
  } catch (cause) {
    throw new Error('Openverse cannot be reached. Look at your internet connection and try again.', { cause });
  }
  if (answer.status === 429) throw new Error('Openverse allows only a few new searches a day. Try again tomorrow. Searches you made this week still work.');
  if (!answer.ok) throw new Error('Openverse has a problem right now. Try again later.');
  const data = await answer.json();
  const found: Found = { sounds: (Array.isArray(data.results) ? data.results : []).map(readFound).filter((s: OpenSound | null) => s !== null), more: page < Math.min(Number(data.page_count) || 1, 12) };
  try { localStorage.setItem(STORE, JSON.stringify([[url, Date.now(), found], ...known].slice(0, KEEP))); } catch { /* full: the search works without */ }
  return found;
}

const MOST = 80e6;
/** The whole sound as a file, ready to import. */
export async function getSound(s: OpenSound): Promise<File> {
  const get = s.url.startsWith('https:') ? getPlatform().getSound : undefined;
  let blob: Blob;
  if (get) blob = await get(s.url);
  else {
    const answer = await fetch(s.url).catch(() => null);
    // Jamendo lets only the installed app read its files, not a page in a browser.
    if (!answer) throw new Error(`${s.credit.from} does not give its files to a browser. Use the installed app`);
    if (!answer.ok) throw new Error('The file is not there any more');
    blob = await answer.blob();
  }
  if (!blob.size) throw new Error('The file is empty');
  if (blob.size > MOST) throw new Error('The file is too large');
  const name = fileName(s, blob.type);
  return new File([blob], name, { type: blob.type.startsWith('audio/') ? blob.type : name.endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg' });
}
