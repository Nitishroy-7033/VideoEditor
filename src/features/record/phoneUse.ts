// What a phone is used for in the record view: its picture, its sound, or both. The choice is kept for the next phone.
export const PHONE_USES = ['both', 'video', 'audio'] as const;
export type PhoneUse = (typeof PHONE_USES)[number];

const KEY = 'video-editor:phone-use';
export const cleanUse = (v: unknown): PhoneUse => (PHONE_USES.includes(v as PhoneUse) ? (v as PhoneUse) : 'both');
export const lastUse = (): PhoneUse => { try { return cleanUse(localStorage.getItem(KEY)); } catch { return 'both'; } };
export const keepUse = (v: PhoneUse) => { try { localStorage.setItem(KEY, v); } catch { /* then only until the app is closed */ } };

/** The same phone, with only the part that is wanted. */
export const usedAs = <T extends { picture: boolean; sound: boolean }>(phone: T, use: PhoneUse): T => ({ ...phone, picture: phone.picture && use !== 'audio', sound: phone.sound && use !== 'video' });
/** A phone that sends no picture cannot be used for its picture. */
export const canUse = (phone: { picture: boolean }, use: PhoneUse) => use !== 'video' || phone.picture;
