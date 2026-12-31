// The name over the picture, and the look of the brand.
import type { TextLook } from './extras.ts';

/** A name over the lower left corner, in a box: who is speaking. */
export const LOWER_THIRD = { text: 'Your name\nWhat you do', place: { x: 0.24, y: 0.84, scale: 0.55 } };

/** The look of the brand: kept on this computer and given to every new text. */
const BRAND = 'video-editor:brand';
export const brandOf = (): TextLook => { try { return JSON.parse(localStorage.getItem(BRAND) ?? '{}') as TextLook; } catch { return {}; } };
export const keepBrand = (look: TextLook | undefined) => (look ? localStorage.setItem(BRAND, JSON.stringify(look)) : localStorage.removeItem(BRAND));
