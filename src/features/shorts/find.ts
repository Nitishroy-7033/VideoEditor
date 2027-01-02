// Finds the Shorts in a long video: listens, reads, joins moments, and looks at the pictures. Everything stays on this computer.
import { jump } from '../../engine/jump';
import { hear } from '../../engine/speech';
import type { Media } from '../../model/media';
import { newItem, newProject, type Project } from '../../model/project';
import { hearTiny, TINY_LANGUAGES } from '../tinyasr';
import { askBrain, endBrain, startBrain } from './brain';
import { linesOf, type Line, type Said } from './lines';
import { apart, breaksOf, chooseAnswer, chooseAsk, endAnswer, endAsk, framed, longEnough, lookAnswer, lookAsk, partnerAnswer, partnerAsk, partnersFor, readAnswer, readAsks, sameAnswer, sameAsk, settle, shortList, showsNothing, tidy, timesOf, touching, worth, type Length, type Moment, type Short } from './pick';

export interface Want { count: number; length: Length; language: string }
export type Told = (text: string, done: number) => void;
/** A Short that was found. `times`: its parts as seconds in the file. */
export interface FoundShort extends Short { id: number; times: [number, number][]; seen: string; bad: boolean }
/** What is known about a video. It is kept, so that other Shorts are found without listening and reading again. */
export interface Known { language: string; said: Said[]; lines: Line[]; moments?: Moment[]; taken: [number, number][]; /** For how many Shorts it was read. */ readFor?: number }

const wholeProject = (media: Media): Project => {
  const p = newProject('Long video', `${media.width}:${media.height}`);
  return { ...p, items: [newItem({ type: 'video', name: media.name, media: media.id, track: p.tracks.filter((t) => t.kind === 'video').pop()!.id, end: media.duration, source: media.duration })] };
};

/** TinyASR is many times faster than Whisper, so it listens when it knows the language. */
export async function listen(media: Media, language: string, signal: AbortSignal, told: Told): Promise<Known> {
  const p = wholeProject(media);
  const mediaOf = (id?: string) => (id === media.id ? media : undefined);
  const say: Told = (text, done) => told(text === 'Listening' ? 'Listening to the video' : text, done);
  let spoken = language;
  if (!spoken) {
    const from = media.duration > 120 ? 30 : 0; // not the music at the start
    await hear(p, mediaOf, 'good', undefined, signal, () => told('Finding out the language', 0), { from, to: Math.min(media.duration, from + 28), onLanguage: (code) => { spoken = code; } });
  }
  const tiny = TINY_LANGUAGES.some((l) => l.code === spoken);
  const heard = tiny ? await hearTiny(p, mediaOf, spoken, signal, say) : await hear(p, mediaOf, 'good', spoken || undefined, signal, say);
  const said = heard.map(({ text, at, end }) => ({ text, at, end }));
  return { language: spoken, said, lines: linesOf(said), taken: [] };
}

const SIDE = 448; // pixels of the longer side, enough to see what is there
const LOOKS = 3;
/** A few pictures of the file, spread over these times. */
async function picturesOf(el: HTMLVideoElement, times: [number, number][]): Promise<{ files: string[]; empty: boolean }> {
  const all = times.reduce((n, [a, b]) => n + b - a, 0);
  const canvas = document.createElement('canvas');
  const by = SIDE / Math.max(el.videoWidth, el.videoHeight);
  [canvas.width, canvas.height] = [Math.round(el.videoWidth * by), Math.round(el.videoHeight * by)];
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  const files: string[] = [];
  const bright: number[][] = [];
  for (let i = 0; i < LOOKS; i++) {
    let into = ((i + 0.5) / LOOKS) * all;
    const part = times.find(([a, b]) => { if (into <= b - a) return true; into -= b - a; return false; }) ?? times[times.length - 1];
    await jump(el, Math.min(part[1], part[0] + into));
    pen.drawImage(el, 0, 0, canvas.width, canvas.height);
    files.push(canvas.toDataURL('image/jpeg', 0.8));
    const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
    bright.push(Array.from({ length: Math.floor(data.length / 64) }, (_, k) => (data[k * 64] + data[k * 64 + 1] * 2 + data[k * 64 + 2]) / 4));
  }
  return { files, empty: showsNothing(bright) };
}

let count = 0;
/** Finds Shorts with the lines that are not `taken` yet, and gives what is known now. */
export async function findShorts(media: Media, known: Known, want: Want, signal: AbortSignal, told: Told): Promise<{ shorts: FoundShort[]; known: Known }> {
  const { lines } = known;
  if (!lines.length) throw new Error('No speech was found in this video');
  told('Starting the AI', 0);
  const el = document.createElement('video');
  try {
    await startBrain(signal);
    let { moments } = known;
    if (!moments || (known.readFor ?? 0) < want.count) {
      moments = [];
      const asks = readAsks(lines, want.count, want.length);
      for (const [i, { piece, ask }] of asks.entries()) {
        told(asks.length > 1 ? `Reading part ${i + 1} of ${asks.length}` : 'Reading what is said', i / asks.length);
        moments.push(...readAnswer(await askBrain(ask, signal), piece));
      }
    }
    const fresh = (m: Moment) => !known.taken.some(([a, b]) => m.from <= b && a <= m.to);
    const breaks = breaksOf(lines);
    // Without clear pauses a short moment stays in: it gets its end, and more lines, further down.
    const left = shortList(breaks
      ? worth(lines, apart(moments.filter(fresh).map((m) => framed(lines, m, want.length, breaks)).filter(fresh)), want.length, want.count)
      : touching(lines, tidy(moments).filter(fresh), want.length));
    const next = { ...known, moments, readFor: Math.max(want.count, known.readFor ?? 0) };
    if (!left.length) return { shorts: [], known: next };
    told('Choosing the best moments', 0);
    const joined = chooseAnswer(await askBrain(chooseAsk(lines, left, Math.min(want.count, left.length)), signal), left, want.count);
    // Two moments far from each other are joined only when a second question agrees. Asked once, the AI joins what does not belong together.
    const inUse = new Set(joined.map((s) => s.own));
    for (const [i, s] of joined.entries()) {
      told('Looking for moments that belong together', i / joined.length);
      const partners = partnersFor(lines, left, s.own, inUse, want.length);
      const other = partners.length ? partnerAnswer(await askBrain(partnerAsk(lines, left, s.own, partners), signal), partners) : null;
      if (other === null) continue;
      const [first, later] = [left[Math.min(s.own, other)], left[Math.max(s.own, other)]];
      if (!sameAnswer(await askBrain(sameAsk(lines, first, later), signal))) continue;
      inUse.add(other);
      // In the order of the video, so that nobody hears the end before the beginning.
      s.parts = [[first.from, first.to], [later.from, later.to]];
    }
    const steps = joined.reduce((n, s) => n + s.parts.length, 0);
    let step = 0;
    const ends: (number | null)[][] = [];
    // The long pauses have already told where each story ends. Without them the AI says it.
    for (const s of breaks ? [] : joined) {
      const own: (number | null)[] = [];
      for (const part of s.parts) {
        told('Finding where each part ends', step++ / steps);
        own.push(endAnswer(await askBrain(endAsk(lines, s.title, part), signal), lines, part));
      }
      ends.push(own);
    }
    // A strong moment that is in no Short now is for another one, so no Short goes on into it.
    const used = new Set(joined.flatMap((s) => s.parts.map(([from]) => from)));
    const others = left.filter((m) => !used.has(m.from)).map((m): [number, number] => [m.from, m.to]);
    const ready = longEnough(lines, settle(lines, joined, ends, want.length, [...known.taken, ...others]), want.length);
    el.muted = true;
    el.preload = 'auto';
    el.src = media.url;
    await new Promise<void>((ok, bad) => { el.onloadeddata = () => ok(); el.onerror = () => bad(new Error('The video cannot be read')); });
    const shorts: FoundShort[] = [];
    for (const [i, s] of ready.entries()) {
      told(`Looking at Short ${i + 1} of ${ready.length}`, i / ready.length);
      const times = timesOf(lines, s.parts, media.duration);
      // A picture that cannot be looked at says nothing about the Short.
      let [seen, empty] = ['', false];
      try {
        const pictures = await picturesOf(el, times);
        empty = pictures.empty;
        seen = await askBrain(lookAsk(s), signal, pictures.files);
      } catch (e) { signal.throwIfAborted(); console.warn('The AI could not look:', e); }
      shorts.push({ ...lookAnswer(seen, s, empty), id: ++count, times });
    }
    return { shorts: shorts.sort((a, b) => b.score - a.score), known: { ...next, taken: [...known.taken, ...ready.flatMap((s) => s.parts)] } };
  } finally {
    el.removeAttribute('src');
    el.load();
    endBrain();
  }
}
