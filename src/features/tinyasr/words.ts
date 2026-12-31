// Turns the words of TinyASR into the words with times that the subtitles are made from.
export interface TinyWord { text: string; start: number; end: number }

/** Words of one piece, moved to the time of the project. A word always lasts a little. */
export function toHeard(words: TinyWord[], offset: number): { text: string; at: number; end: number }[] {
  return words.filter((w) => w.text.trim()).map((w) => ({ text: ` ${w.text.trim()}`, at: offset + w.start, end: offset + Math.max(w.end ?? 0, w.start + 0.05) }));
}
