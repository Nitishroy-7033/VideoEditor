// Dubbing: each subtitle of a language is read aloud and placed at its own time. Pure logic, without the browser.

/** The fastest that a line may be read to fit its time. Faster sounds hurried. */
export const MOST_SPEED = 1.25;

/** How much faster a line must be read to fit in `slot` seconds, and whether it still does not fit. */
export function fitSpeed(seconds: number, slot: number, most = MOST_SPEED): { speed: number; over: boolean } {
  if (slot <= 0 || seconds <= slot * 1.02) return { speed: 1, over: false };
  const speed = Math.min(seconds / slot, most);
  return { speed, over: seconds / speed > slot * 1.02 };
}

export interface DubLine { text: string; at: number; end: number }
/** The lines that can be read: with words, in the order of time. */
export const dubLines = (lines: DubLine[]) => lines.filter((l) => l.text.trim()).sort((a, b) => a.at - b.at);

/** What happens to the sound that is there: lower it while the new voice speaks, turn it off, or leave it. */
export type Original = 'lower' | 'mute' | 'keep';
export const ORIGINAL_NAMES: Record<Original, string> = { lower: 'Lower', mute: 'Mute', keep: 'Keep' };
/** How much quieter the original gets under the new voice (the `duck` of a clip, 0 to 100). */
export const LOWER_BY = 70;
