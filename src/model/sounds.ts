// Sounds that other people made: where they come from, under which licence, and the text that thanks them.
import type { Media } from './media.ts';
import type { Project } from './project.ts';

/** Who made a sound. It stays with the file in the project, so the credits can be written at any time. */
export interface Credit {
  title: string;
  by: string;
  licence: 'CC0' | 'CC BY';
  /** Of the licence, as "4.0". */
  version: string;
  /** The page of the sound. */
  page: string;
  /** The site, as "Freesound". */
  from: string;
}
/** A sound of the starter pack or of the online search, before it is in the project. */
export interface OpenSound { id: string; name: string; seconds: number; url: string; credit: Credit }
/** One line of src/data/soundPack.json. Made by scripts/make-sound-pack.mjs. */
export interface PackLine { id: string; name: string; group: string; seconds: number; by: string; page: string }

export const packSound = (s: PackLine): OpenSound => ({
  id: `pack:${s.id}`, name: s.name, seconds: s.seconds, url: `./sounds/${s.id}.mp3`,
  credit: { title: s.name, by: s.by, licence: 'CC0', version: '1.0', page: s.page, from: 'Wikimedia Commons' },
});

/** The sites behind Openverse. Files and pages of any other place are not used. The same list is in electron/main.cjs. */
const SITES: Record<string, { name: string; hosts: RegExp }> = {
  freesound: { name: 'Freesound', hosts: /(^|\.)freesound\.org$/ },
  jamendo: { name: 'Jamendo', hosts: /(^|\.)jamendo\.com$/ },
  wikimedia_audio: { name: 'Wikimedia Commons', hosts: /(^|\.)wikimedia\.org$/ },
};
const onSite = (url: unknown, hosts: RegExp) => { try { const u = new URL(String(url)); return u.protocol === 'https:' && hosts.test(u.hostname); } catch { return false; } };
/** Only a page of one of the sites becomes a link: a project file from somewhere else could name anything. */
export const isSoundPage = (url: string) => Object.values(SITES).some((s) => onSite(url, s.hosts));

const text = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');

/** One result of Openverse. Null for one that cannot be used: another licence, another site, or no length. */
export function readFound(raw: unknown): OpenSound | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const site = Object.hasOwn(SITES, String(r.source)) ? SITES[String(r.source)] : undefined;
  const licence = r.license === 'cc0' ? 'CC0' : r.license === 'by' ? 'CC BY' : null;
  const seconds = Number(r.duration) / 1000;
  if (!site || !licence || !text(r.id, 60) || !(seconds > 0) || !onSite(r.url, site.hosts) || !onSite(r.foreign_landing_url, site.hosts)) return null;
  const title = text(r.title, 120) || 'Sound';
  return {
    id: `web:${text(r.id, 50)}`, name: title.replace(/\.(mp3|wav|flac|ogg|oga|opus|aiff?|m4a)$/i, ''), seconds, url: String(r.url),
    credit: { title, by: text(r.creator, 80) || 'Unknown', licence, version: text(r.license_version, 8) || (licence === 'CC0' ? '1.0' : '4.0'), page: String(r.foreign_landing_url), from: site.name },
  };
}

export type SoundKind = 'all' | 'music' | 'effects';
/** The address of a search. Only licences that allow every use, also cut and in a video that earns money. */
export function searchUrl(find: string, kind: SoundKind, free: boolean, page: number): string {
  const source = { all: 'freesound,jamendo,wikimedia_audio', music: 'jamendo', effects: 'freesound' }[kind];
  return `https://api.openverse.org/v1/audio/?${new URLSearchParams({ q: find.trim().slice(0, 100), license: free ? 'cc0' : 'cc0,by', source, page_size: '20', page: String(page) })}`;
}

/** The ending of a file, by its type. Without one the app would not know what it is. */
export const endingOf = (type: string) => (/ogg|opus/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : /flac/.test(type) ? 'flac' : /mp4|m4a|aac/.test(type) ? 'm4a' : 'mp3');
export const fileName = (s: OpenSound, type: string) => `${s.name.replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Sound'}.${endingOf(type)}`;

/** A file that was made from others, as a merged clip, keeps the credits of all of them. */
export function withCredits(media: Media[], id: string | undefined, from: (string | undefined)[]): Media[] {
  const all = new Map(media.filter((m) => from.includes(m.id)).flatMap((m) => m.credits ?? []).map((c) => [c.page, c]));
  return all.size ? media.map((m) => (m.id === id ? { ...m, credits: [...all.values()] } : m)) : media;
}

/** The credits of everything on the timeline, each once. Those that the licence asks for come first. */
export function creditsOf(p: Project, media: Media[]): Credit[] {
  const used = new Set(p.items.map((i) => i.media));
  const all = new Map(media.filter((m) => used.has(m.id)).flatMap((m) => m.credits ?? []).map((c) => [c.page, c]));
  return [...all.values()].sort((a, b) => Number(b.licence === 'CC BY') - Number(a.licence === 'CC BY') || a.title.localeCompare(b.title));
}

const LICENCE = { CC0: 'publicdomain/zero', 'CC BY': 'licenses/by' };
/** For the description of the video. CC BY also asks to say that a work was changed. */
export function creditsText(credits: Credit[]): string {
  if (!credits.length) return '';
  const lines = credits.map((c) => `"${c.title}" by ${c.by} (${c.from}), ${c.licence} ${c.version}\n${c.page}\nhttps://creativecommons.org/${LICENCE[c.licence]}/${c.version}/`);
  return `Music and sounds. Some were cut or changed for this video.\n\n${lines.join('\n\n')}`;
}
