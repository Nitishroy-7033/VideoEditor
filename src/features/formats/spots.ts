/** The layout of each format. A source has its normal place, which the first format uses. For another format it can have a spot of its own, and what the spot does not say is as in the first one. */
import type { Spot } from '../../model/project.ts';

interface Thing { place?: object; crop?: object; off?: boolean; /** It belongs to another scene. */ kept?: boolean; picture?: boolean; spots?: Record<string, Spot> }

/** A thing as it is in this format. Null: the first format. */
export function seenIn<T extends Thing>(x: T, format: string | null): T {
  const s = format && !x.kept ? x.spots?.[format] : undefined;
  if (!s) return x;
  return { ...x, ...(s.place !== undefined && { place: s.place ?? undefined }), ...(s.crop !== undefined && { crop: s.crop ?? undefined }), ...(s.off !== undefined && { off: s.off || undefined }) };
}

/** The change that has to be made to a thing, when `next` was done to it while this format was shown. Its place, its part and whether it is seen belong to the format, everything else to all. */
export function putIn<T extends Thing>(x: T, format: string | null, next: Partial<T>): Partial<T> {
  if (!format) return next;
  // Sound is the same in every format.
  const own = (['place', 'crop', ...(x.picture === false ? [] : ['off'])] as const).filter((k) => Object.hasOwn(next, k)) as ('place' | 'crop' | 'off')[];
  if (!own.length) return next;
  const rest = { ...next };
  const spot: Spot = { ...x.spots?.[format] };
  for (const k of own) {
    delete rest[k];
    if (k !== 'off') spot[k] = (next[k] ?? null) as never;
    else if (!!next.off === !!x.off) delete spot.off; // as in the first one again
    else spot.off = !!next.off;
  }
  return { ...rest, spots: { ...x.spots, [format]: spot } };
}

/** A change in the first format, which must not move anything in the others: they keep what they had from it until now. */
export function onlyHere<T extends Thing>(x: T, formats: readonly string[], next: Partial<T>): Partial<T> {
  const own = (['place', 'crop', ...(x.picture === false ? [] : ['off'])] as const).filter((k) => Object.hasOwn(next, k)) as ('place' | 'crop' | 'off')[];
  const spots = { ...x.spots };
  for (const f of own.length ? formats : []) {
    const spot: Spot = { ...spots[f] };
    for (const k of own) if (k === 'off') spot.off ??= !!x.off; else if (spot[k] === undefined) spot[k] = (x[k] ?? null) as never;
    spots[f] = spot;
  }
  return own.length && formats.length ? { ...next, spots } : next;
}

/** The change that hides it in every format. */
export const offEverywhere = (x?: Thing): { off: true; spots?: Record<string, Spot> } => ({ off: true, ...(x?.spots && { spots: Object.fromEntries(Object.entries(x.spots).map(([id, { off: _, ...s }]) => [id, s])) }) });

/** The change that shows it again. `before`: how it was when it was hidden, so a format that did not show it still does not. Without it, every format shows it. */
export function shownAgain(x: Thing, before?: Thing): { off?: boolean; spots?: Record<string, Spot> } {
  const ids = new Set([...Object.keys(x.spots ?? {}), ...Object.keys(before?.spots ?? {})]);
  const spots = Object.fromEntries([...ids].map((id) => { const { off: _, ...s } = x.spots?.[id] ?? {}; const off = before?.spots?.[id]?.off; return [id, off === undefined ? s : { ...s, off }]; }));
  return { off: before?.off || undefined, ...(ids.size && { spots }) };
}

/** Is it seen in at least one of these formats? `formats` are those beside the first one. */
export const seenSomewhere = (x: Thing, formats: readonly string[]) => !x.kept && (!x.off || formats.some((f) => x.spots?.[f]?.off === false));

/**
 * A thing as the recording shows it, which has one format only. A source that is hidden there but seen in another format, and has sound,
 * stays as a layer that nobody sees, else its sound would be lost.
 */
export function recordedIn<T extends Thing & { sound?: boolean; /** A film over the picture has sound too. */ kind?: string }>(x: T, format: string | null, formats: readonly string[]): T {
  const s = seenIn(x, format);
  return s.off && (s.sound || s.kind === 'video') && seenSomewhere(x, formats) ? { ...s, off: undefined, place: { x: 0.5, y: 0.5, scale: 1, ...s.place, opacity: 0 } } : s;
}
