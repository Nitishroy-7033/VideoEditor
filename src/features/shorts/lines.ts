// What is said in a video, as numbered lines that the AI can read. Plain functions only.

export interface Said { text: string; at: number; end: number }
/** One sentence, or a part of a long one. `from`, `to`: its first and last word. */
export interface Line { at: number; end: number; text: string; from: number; to: number }

const PAUSE = 0.9; // seconds without a word: a new line begins
const MOST = 24; // words in a line

export function linesOf(said: Said[]): Line[] {
  const lines: Line[] = [];
  let open: Line | null = null;
  said.forEach((w, i) => {
    const text = w.text.trim();
    if (!text) return;
    if (open && (w.at - open.end > PAUSE || /[.!?।…]["')]?$/.test(open.text) || open.to - open.from + 1 >= MOST)) open = null;
    if (!open) lines.push((open = { at: w.at, end: w.end, text, from: i, to: i }));
    else { open.text += ` ${text}`; open.end = Math.max(open.end, w.end); open.to = i; }
  });
  return lines;
}

export const size = (text: string) => new TextEncoder().encode(text).length;

/** Cuts a long video into pieces that the AI can read at once, as first and last line. Two pieces share a few lines, so nothing good is lost at a cut. */
export function piecesOf(lines: Line[], most = 9000, shared = 4): [number, number][] {
  const pieces: [number, number][] = [];
  for (let from = 0; from < lines.length;) {
    let to = from;
    for (let all = size(lines[from].text); to + 1 < lines.length; to++) {
      all += size(lines[to + 1].text) + 6;
      if (all > most) break;
    }
    pieces.push([from, to]);
    if (to + 1 >= lines.length) break;
    from = Math.max(from + 1, to + 1 - shared);
  }
  return pieces;
}
