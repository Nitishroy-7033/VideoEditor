/** Care for the sound of the sources: a delay that brings a sound in line with the picture, and music that gets quieter while someone talks. Kept for each device, on this computer. */
import type { Project } from '../../model/project.ts';

/** `sync`: milliseconds that the sound of a device waits, by its id. `duck`: other sound gets quieter while a microphone is heard. */
export interface SoundCare { sync: Record<string, number>; duck: boolean }
export const LONGEST_SYNC = 1000;
export const NO_CARE: SoundCare = { sync: {}, duck: false };
const KEY = 'video-editor:sound-care';

export function cleanCare(raw: unknown): SoundCare {
  const r = (raw ?? {}) as Partial<SoundCare>;
  const sync = Object.fromEntries(Object.entries(r.sync && typeof r.sync === 'object' ? r.sync : {})
    .flatMap(([id, ms]) => (typeof ms === 'number' && ms > 0 ? [[id, Math.min(LONGEST_SYNC, Math.round(ms))]] : [])));
  return { sync, duck: r.duck === true };
}
export function readCare(): SoundCare {
  try { return cleanCare(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return NO_CARE; }
}
export const keepCare = (care: SoundCare) => localStorage.setItem(KEY, JSON.stringify(care));

/**
 * After a recording: a sound that waits in the stream also waits in the recording. Only sound alone is moved,
 * because a camera with its own microphone has picture and sound in one clip.
 */
export function syncRecorded(p: Project, from: number, to: number, care: SoundCare, soundOnly: (device: string) => boolean): Project {
  const late = new Map(p.tracks.flatMap((t) => {
    const ms = t.source && !t.cut ? care.sync[t.source.device] ?? 0 : 0;
    return ms > 0 && soundOnly(t.source!.device) ? [[t.id, ms / 1000]] : [];
  }));
  if (!late.size) return p;
  return { ...p, items: p.items.map((i) => (late.has(i.track) && i.at >= from - 0.01 && i.at < to ? { ...i, at: i.at + late.get(i.track)! } : i)) };
}
