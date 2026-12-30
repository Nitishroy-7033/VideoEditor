// Layouts of the record view: one click puts the cameras and screens of a scene where they belong, as streaming programs do.
import type { Place } from './places.ts';
import type { TextLook } from './extras.ts';

export const LAYOUTS = [['solo', 'Solo'], ['split', 'Split'], ['pip', 'Corner'], ['grid', 'Grid']] as const;
export type LayoutKind = (typeof LAYOUTS)[number][0];

/** Where each picture goes, the first one first. Null: it is switched off. Places are for a source with the shape of the scene. */
export function layoutOf(kind: LayoutKind, count: number): (Place | null)[] {
  const whole: Place = { x: 0.5, y: 0.5, scale: 1 };
  return Array.from({ length: count }, (_, i): Place | null => {
    if (kind === 'solo') return i === 0 ? whole : null;
    if (kind === 'pip') return i === 0 ? whole : i === 1 ? { x: 0.83, y: 0.81, scale: 0.3 } : null;
    if (kind === 'split') return i < 2 ? { x: i ? 0.75 : 0.25, y: 0.5, scale: 0.5 } : null;
    return i < 4 ? { x: i % 2 ? 0.75 : 0.25, y: i < 2 ? 0.25 : 0.75, scale: 0.5 } : null;
  });
}

/** A name over the lower left corner, in a box: who is speaking. */
export const LOWER_THIRD = { text: 'Your name\nWhat you do', place: { x: 0.24, y: 0.84, scale: 0.55 } };

/** The look of the brand: kept on this computer and given to every new text. */
const BRAND = 'video-editor:brand';
export const brandOf = (): TextLook => { try { return JSON.parse(localStorage.getItem(BRAND) ?? '{}') as TextLook; } catch { return {}; } };
export const keepBrand = (look: TextLook | undefined) => (look ? localStorage.setItem(BRAND, JSON.stringify(look)) : localStorage.removeItem(BRAND));
