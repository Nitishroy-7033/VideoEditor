/** The keys that work in every program. The same as in electron/record.cjs. */
export const RECORD_KEY = 'Ctrl + Shift + F9';
export const PAUSE_KEY = 'Ctrl + Shift + F10';
export const MARK_KEY = 'Ctrl + Shift + F8';
export const NEXT_KEY = 'Ctrl + Shift + F7';
export const SCENE_KEYS = 'Ctrl + Shift + 1 to 9';
/** What a key that works in every program asks for. */
export type RecordKey = 'record' | 'pause' | 'mark' | 'next' | `scene${number}`;
