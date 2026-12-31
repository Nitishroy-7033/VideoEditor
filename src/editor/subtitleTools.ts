// What the Subtitles screen does: listens, translates, finds the speakers, reads and writes files. Its panels share the choices in here.
import { useSyncExternalStore } from 'react';
import { LANGUAGES, SAFE_AREAS, SUBTITLE_LOOKS, SUBTITLE_MOVES, TEXT, type SubtitleLook, type SubtitleMove } from '../data/catalog';
import { addCaptions, captionsOf, cuesOf, type Cue } from '../model/captions';
import { sounding } from '../model/heard';
import { clamp, endOf, totalLength, updateTrack, type Item, type Project, type TextStyle, type Track } from '../model/project';
import { FILE_KINDS, parseSubtitles, writeSubtitles, type FileKind } from '../model/subtitleFiles';
import { addTranslation, clearFor, cuesIn, importLanguage, LIMITS, markKeywords, pairsOf, isOld, showLanguages, styleMany, subtitleTracks, type Limits } from '../model/subtitles';
import type { Editor } from './useEditor';
import { hearTiny, tinyLanguage } from '../features/tinyasr';

/* ---------- What is chosen on the screen ---------- */

export type Page = 'listen' | 'style' | 'move' | 'translate' | 'files';
/** A style of one's own, kept for every project. */
export type OwnLook = SubtitleLook;
interface Choices {
  page: Page;
  /** The language beside the original. */
  second: string;
  find: string;
  language: string;
  /** Whisper (fast, good) or TinyASR (tiny), which downloads one small model for each language. */
  model: 'fast' | 'good' | 'tiny';
  level: 'words' | 'sentences';
  part: 'all' | 'range' | 'chosen' | 'clip';
  /** What happens to corrected ones when it listens again. */
  corrected: 'keep' | 'aside';
  tidy: boolean;
  people: number;
  look: string;
  limits: Limits;
  own: OwnLook[];
  advanced: boolean;
  kind: FileKind;
  /** Why the last job did not work, with the way to try it again. */
  failed: { text: string; again(): void } | null;
}
const KEEP = 'video-editor:subtitles';
const KEPT = ['language', 'model', 'level', 'corrected', 'tidy', 'look', 'limits', 'own', 'advanced', 'kind'] as const;
const start: Choices = {
  page: 'listen', second: '', find: '', language: '', model: 'good', level: 'words', part: 'all', corrected: 'keep', tidy: true, people: 2, look: 'Minimal', limits: LIMITS, own: [], advanced: false, kind: 'srt', failed: null,
};
const stored = (): Partial<Choices> => {
  try { const all = JSON.parse(localStorage.getItem(KEEP) ?? '{}'); return Object.fromEntries(KEPT.filter((k) => typeof all[k] === typeof start[k]).map((k) => [k, all[k]])); } catch { return {}; }
};
let choices: Choices = { ...start, ...stored() };
const listeners = new Set<() => void>();
export const subtitleChoices = () => choices;
export function choose(patch: Partial<Choices>) {
  choices = { ...choices, ...patch };
  if (KEPT.some((k) => k in patch)) localStorage.setItem(KEEP, JSON.stringify(Object.fromEntries(KEPT.map((k) => [k, choices[k]]))));
  listeners.forEach((f) => f());
}
export const useSubtitleChoices = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => choices);

/* ---------- What is there ---------- */

export const languageName = (code?: string) => LANGUAGES.find(([c]) => c === code && c)?.[1] ?? '';
export const trackName = (t: Track) => languageName(t.lang) || (t.from ? t.name : 'Original');

/** The original, the language beside it, and the subtitles that are chosen. */
export function subtitlesNow(ed: Editor, second = choices.second) {
  const tracks = subtitleTracks(ed.project);
  const main = tracks.find((t) => !t.from);
  const others = tracks.filter((t) => t.from);
  const beside = others.find((t) => t.id === second);
  const chosen = ed.project.items.filter((i) => i.caption && i.text && ed.selection.includes(i.id)).sort((a, b) => a.at - b.at);
  return { tracks, main, others, beside, chosen, lang: main?.lang ?? '', changed: !!main?.heard && main.heard !== sounding(ed.project) };
}
/** What a tool works on: the chosen subtitles, or all of the layer when one or none is chosen. */
export function scopeOf(ed: Editor): Item[] {
  const { chosen, main } = subtitlesNow(ed);
  return chosen.length > 1 ? chosen : main ? cuesIn(ed.project, main.id) : [];
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const reason = (e: unknown, model: string) => (/fetch|network/i.test(message(e)) ? `The ${model} model could not be loaded. The first time needs internet` : message(e));

/** Runs a slow job with the bar and the stop button of the app. A job that fails can be tried again. */
async function work(ed: Editor, name: string, model: string, run: (signal: AbortSignal, show: (text: string, done: number) => void) => Promise<void>) {
  if (ed.working) return;
  const job = new AbortController();
  const show = (text: string, done: number) => ed.setWorking({ text, done, stop: () => job.abort() });
  choose({ failed: null });
  ed.engine.pause();
  show(name, 0);
  try {
    await run(job.signal, show);
  } catch (e) {
    if (job.signal.aborted) ed.say(`${name}: stopped`);
    else choose({ failed: { text: reason(e, model), again: () => void work(latest(ed), name, model, run) } });
  } finally {
    ed.setWorking(null);
  }
}
/** A job that is tried again needs the project as it is then. The panel keeps this up to date. */
let current: Editor | null = null;
export const keepCurrent = (ed: Editor) => { current = ed; };
const latest = (ed: Editor) => current ?? ed;
/** The project as it is now, also when it was changed while a job was running. */
const projectNow = (ed: Editor): Project => latest(ed).project;
/** Changes the project and gives what came out of it. The screen gets it a moment later. */
function changed(ed: Editor, run: (p: Project) => Project): Project {
  let next = ed.project;
  ed.change((p) => (next = run(p)));
  return next;
}

/* ---------- Listening ---------- */

const lookNow = (): SubtitleLook => choices.own.find((l) => l.name === choices.look) ?? SUBTITLE_LOOKS.find((l) => l.name === choices.look) ?? SUBTITLE_LOOKS[0];
/** How many letters a new subtitle can have, by its look. */
const lettersOf = (style: Partial<TextStyle>) => (style.wrap ?? choices.limits.cpl) * Math.max(1, choices.limits.lines);

/** The part of the time to listen to, or null when there is none. */
export function spanFor(ed: Editor): [number, number] | null {
  const { project: p } = ed;
  if (choices.part === 'range') return p.range ? [p.range.from, Math.min(p.range.to, totalLength(p))] : null;
  if (choices.part === 'clip') { const clips = p.items.filter((i) => ed.selection.includes(i.id) && !i.caption && (i.type === 'video' || i.type === 'audio')); return clips.length ? [Math.min(...clips.map((i) => i.at)), Math.max(...clips.map(endOf))] : null; }
  if (choices.part === 'chosen') { const { chosen } = subtitlesNow(ed); return chosen.length ? [chosen[0].at, Math.max(...chosen.map(endOf))] : null; }
  return totalLength(p) > 0 ? [0, totalLength(p)] : null;
}

export function putSubtitles(p: Project, cues: Cue[]): Project {
  const like = captionsOf(p)[0];
  const look = lookNow();
  const next = addCaptions(p, cues, like?.text ?? { ...TEXT, ...look.style }, like?.y ?? look.y);
  const known = new Set(p.items.map((i) => i.id));
  const { x, tIn, tOut, loop } = like ?? { x: look.x ?? 0.5, tIn: look.tIn ?? null, tOut: look.tOut ?? null, loop: undefined };
  return { ...next, items: next.items.map((i) => (known.has(i.id) ? i : { ...i, x, tIn, tOut, loop })) };
}

/** Writes down what is said. Corrected subtitles are never lost. */
export function listenNow(ed: Editor) {
  const span = spanFor(ed);
  if (!span) return ed.say(choices.part === 'clip' ? 'Select a video or sound clip on the timeline first' : choices.part === 'range' ? 'Set an in and an out point on the timeline first' : choices.part === 'chosen' ? 'Select the subtitles to listen to again' : 'Add a video or sound first');
  const { language, model, level, corrected, tidy } = choices;
  const [from, to] = span;
  void work(ed, 'Writing the subtitles', 'speech', async (signal, show) => {
    const { hear } = await import('../engine/speech');
    const { polish, retime } = await import('../model/subtitles');
    const p = projectNow(ed);
    const heardAs = sounding(p);
    let lang = language;
    const mediaOf = (id?: string) => ed.media.find((m) => m.id === id && m.url);
    const hearing = { from, to, onLanguage: (code: string) => { lang ||= code; } };
    const heard = model === 'tiny'
      ? await hearTiny(p, mediaOf, tinyLanguage(language).code, signal, show, hearing)
      : await hear(p, mediaOf, model, language || undefined, signal, show, hearing);
    if (!heard.length) return ed.say('No speech was found');
    const like = captionsOf(p)[0];
    const cues = cuesOf(heard, lettersOf(like?.text ?? lookNow().style)).map((c) => (level === 'words' ? c : { ...c, words: undefined, sure: c.sure }));
    let count = 0;
    ed.change((now) => {
      const [free, fits] = clearFor(now, cues, from, to, corrected === 'keep');
      count = fits.length;
      const known = new Set(free.items.map((i) => i.id));
      let next = putSubtitles(free, fits);
      const added = next.items.filter((i) => i.caption && !known.has(i.id)).map((i) => i.id);
      if (tidy) next = retime(polish(next, added, lang), added, choices.limits);
      const track = captionsOf(next)[0]?.track;
      return track ? updateTrack(next, track, { lang: lang || undefined, heard: heardAs }) : next;
    });
    ed.say(`${count} subtitle${count === 1 ? '' : 's'} added${!language && lang ? `. The language is ${languageName(lang) || lang}` : ''}`, true);
  });
}

/* ---------- Speakers ---------- */

/** Finds who speaks. With a microphone for each person the loudest one tells it, else the voices are compared. */
export function findSpeakers(ed: Editor) {
  const { main } = subtitlesNow(ed);
  if (!main) return;
  const { people } = choices;
  void work(ed, 'Finding the speakers', 'speech', async (signal, show) => {
    const p = projectNow(ed);
    const list = cuesIn(p, main.id);
    const [{ Mixer }, { lower }, { groupVoices, VOICE_RATE, voicePrint }, { clipsOf, voices }] = await Promise.all([import('../engine/exporter'), import('../engine/speech'), import('../model/voices'), import('../model/speakers')]);
    const mediaOf = (id?: string) => ed.media.find((m) => m.id === id && m.url);
    const mics = voices(p).filter((t) => !t.muted && !/music|noise/i.test(t.name));
    const names = new Map<string, string>();
    /** The loudness of what is heard while this one is said. */
    const loud = (d: Float32Array) => d.reduce((s, v) => s + v * v, 0) / Math.max(1, d.length);
    if (mics.length > 1 && mics.length <= 8) {
      const each = mics.map((t) => ({ t, mixer: new Mixer({ ...p, items: clipsOf(p, t.id).map((i) => ({ ...i, volume: 1, auto: undefined })), tracks: p.tracks.map((x) => ({ ...x, solo: undefined, volume: undefined, muted: false })) }, mediaOf, totalLength(p)) }));
      try {
        const open = await Promise.all(each.map((e) => e.mixer.open()));
        for (const [n, item] of list.entries()) {
          signal.throwIfAborted();
          show('Finding the speakers', n / list.length);
          let best = { v: 0, name: '' };
          for (const [i, e] of each.entries()) {
            if (!open[i]) continue;
            const v = loud(await lower(await e.mixer.piece(item.at, endOf(item))));
            if (v > best.v) best = { v, name: e.t.name };
          }
          if (best.name) names.set(item.id, best.name);
        }
      } finally { each.forEach((e) => e.mixer.close()); }
    } else {
      const mixer = new Mixer(p, mediaOf);
      try {
        if (!(await mixer.open())) throw new Error('There is no sound in this project');
        const prints: (number[] | null)[] = [];
        for (const [n, item] of list.entries()) {
          signal.throwIfAborted();
          show('Finding the speakers', n / list.length);
          const data = await lower(await mixer.piece(item.at, Math.min(endOf(item), item.at + 6)));
          prints.push(voicePrint(data.subarray(0, 6 * VOICE_RATE)));
        }
        groupVoices(prints, people).forEach((g, i) => names.set(list[i].id, `Speaker ${g + 1}`));
      } finally { mixer.close(); }
    }
    ed.change((now) => ({ ...now, items: now.items.map((i) => (names.has(i.id) ? { ...i, speaker: names.get(i.id) } : i.twin && names.has(i.twin) ? { ...i, speaker: names.get(i.twin) } : i)) }));
    const found = new Set(names.values()).size;
    ed.say(`${found} speaker${found === 1 ? '' : 's'} found. Check them, this is a guess`, true);
  });
}

/* ---------- Languages ---------- */

/** Translates into a language of its own. `only`: just the new ones and those whose original has changed. */
export function translateTo(ed: Editor, from: string, to: string, only = false, all = false) {
  const { main, others } = subtitlesNow(ed);
  if (!main) return;
  void work(ed, 'Translating', 'translation', async (signal, show) => {
    const p = projectNow(ed);
    const there = others.find((t) => t.lang === to);
    const ones = pairsOf(p, main.id, there?.id).filter((r) => r.one && (!only || !r.two || isOld(r))).map((r) => r.one!);
    if (!ones.length) return ed.say('Everything is translated already', true);
    const { translate } = await import('../engine/translate');
    const texts = await translate(ones.map((i) => i.text!.content), from, to, signal, show);
    const next = changed(ed, (now) => addTranslation(updateTrack(now, main.id, { lang: from }), main.id, to, languageName(to) || to, new Map(ones.map((i, n) => [i.id, texts[n]])), all));
    const track = subtitleTracks(next).find((t) => t.lang === to && t.from);
    if (track) choose({ second: track.id });
    ed.say(`${ones.length} subtitle${ones.length === 1 ? '' : 's'} in ${languageName(to)}`, true);
  });
}
export type Display = 'one' | 'two' | 'both' | 'none' | 'more';
/** What is seen in the video: the original, the language beside it, or both. */
export function displayOf(ed: Editor): Display {
  const { tracks, main, beside } = subtitlesNow(ed);
  const seen = tracks.filter((t) => !t.hidden);
  if (!seen.length) return 'none';
  if (seen.some((t) => t !== main && t !== beside)) return 'more';
  return seen.length > 1 ? 'both' : seen[0] === main ? 'one' : 'two';
}
export function setDisplay(ed: Editor, to: Display) {
  const { main, beside } = subtitlesNow(ed);
  ed.change((p) => showLanguages(p, [...(to !== 'two' && to !== 'none' && main ? [main.id] : []), ...((to === 'two' || to === 'both') && beside ? [beside.id] : [])]));
}

/* ---------- Files ---------- */

export async function openSubtitles(ed: Editor, file: File, lang: string) {
  const cues = parseSubtitles(await file.text(), file.name);
  if (!cues.length) return ed.say(`"${file.name}" has no subtitles in it`);
  const { main } = subtitlesNow(ed);
  if (main && lang) {
    const next = changed(ed, (p) => importLanguage(p, main.id, lang, languageName(lang) || 'Other language', cues));
    const track = subtitleTracks(next).find((t) => t.from && t.lang === lang);
    if (track) choose({ second: track.id });
  } else ed.change((p) => putSubtitles(p, cues));
  ed.say(`${cues.length} subtitle${cues.length === 1 ? '' : 's'} opened`, true);
}

const TYPES: Record<FileKind, string> = { srt: 'text/plain', vtt: 'text/vtt', ass: 'text/plain' };
export const fileFor = (p: Project, track: Track, kind: FileKind, from = 0, to = Infinity) => {
  // A part of the video starts at 0 in its own file.
  const items = cuesIn(p, track.id).filter((i) => i.at < to - 1e-3 && endOf(i) > from + 1e-3).map((i) => {
    const at = Math.max(0, i.at - from);
    return { ...i, at, start: 0, end: (Math.min(endOf(i), to) - from - at) * i.speed, words: i.words?.map((w) => clamp(w + i.at - from - at, 0, 1e6)) };
  });
  return { end: `${track.lang ? `.${track.lang}` : ''}.${kind}`, text: writeSubtitles(kind, items, p.ratio), empty: !items.length };
};
export async function saveSubtitles(ed: Editor, tracks: Track[], kind: FileKind) {
  for (const track of tracks) {
    const { end, text } = fileFor(ed.project, track, kind);
    await ed.saveAs(`${ed.project.name}${end}`, new Blob([text], { type: TYPES[kind] }));
  }
}
export { FILE_KINDS };

/* ---------- Looks and places ---------- */

export function applyLook(ed: Editor, look: SubtitleLook, ids: string[]) {
  choose({ look: look.name });
  if (!ids.length) return;
  const { content: _, ...style } = { ...TEXT, spoken: undefined, reveal: undefined, gradient: undefined, bar: undefined, rest: undefined, backAlpha: undefined, pad: undefined, round: undefined, wrap: undefined, ...look.style };
  ed.change((p) => {
    const others = translationsOf(p, ids);
    const next = styleMany(p, ids, style, { x: look.x ?? 0.5, y: look.y, tIn: look.tIn ?? null, tOut: look.tOut ?? null, loop: undefined });
    return styleMany(next, others, style, { tIn: look.tIn ?? null, tOut: look.tOut ?? null, loop: undefined });
  });
}
/** The other languages of these, so all of them keep one look. */
export const translationsOf = (p: Project, ids: string[]) => { const all = new Set(ids); return p.items.filter((i) => i.twin && all.has(i.twin) && !all.has(i.id)).map((i) => i.id); };

export function applyMove(ed: Editor, move: SubtitleMove, ids: string[]) {
  ed.change((p) => {
    const all = [...ids, ...translationsOf(p, ids)];
    const next = styleMany(p, all, { spoken: move.spoken, reveal: move.reveal }, { tIn: move.tIn ?? null, tOut: move.tOut ?? null, loop: undefined });
    return move.keywords ? markKeywords(next, all.filter((id) => !p.items.find((i) => i.id === id)?.strong)) : next;
  });
}
export const moveOf = (item?: Item) => SUBTITLE_MOVES.find((m) => (item?.text?.spoken?.kind ?? '') === (m.spoken?.kind ?? '') && item?.text?.spoken?.enter === m.spoken?.enter && item?.text?.reveal?.kind === m.reveal?.kind && (m.spoken || m.reveal || ((item?.tIn?.kind ?? '') === (m.tIn?.kind ?? ''))))?.name;

/** Those that a button of this app would cover, by the box they have in the picture. `box` gives it, in parts of the picture. */
export type Area = keyof typeof SAFE_AREAS;
export const isArea = (id: string): id is Area => id in SAFE_AREAS;
export function intoArea(id: Area, box: { x: number; y: number; w: number; h: number }): { x: number; y: number } | null {
  const a = SAFE_AREAS[id];
  const fit = (at: number, long: number, low: number, high: number) => (long > high - low ? (low + high) / 2 : clamp(at, low + long / 2, high - long / 2));
  const [x, y] = [fit(box.x, box.w, a.l, 1 - a.r), fit(box.y, box.h, a.t, 1 - a.b)];
  return Math.abs(x - box.x) + Math.abs(y - box.y) < 1e-3 ? null : { x, y };
}
