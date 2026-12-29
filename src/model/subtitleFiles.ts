/** Files with subtitles: SRT, VTT and ASS. */
import { parseSrt, timesOf, toSrt, wordsOf, type Cue } from './captions.ts';
import { sceneSize, type Item, type TextStyle } from './project.ts';
import { asCues, wrapped } from './subtitles.ts';

export type FileKind = 'srt' | 'vtt' | 'ass';
export const FILE_KINDS: readonly (readonly [FileKind, string])[] = [['srt', 'SRT'], ['vtt', 'VTT'], ['ass', 'ASS']];

const two = (n: number, size = 2) => String(Math.floor(n)).padStart(size, '0');
/** `.` before the parts of a second, and a number of digits. */
const stamp = (s: number, digits: 2 | 3, long = 2) => {
  const n = Math.round(s * 10 ** digits);
  const per = 10 ** digits;
  return `${two(n / per / 3600, long)}:${two((n / per / 60) % 60)}:${two((n / per) % 60)}.${two(n % per, digits)}`;
};

/** WebVTT, with the speaker and the time of each word. */
export const toVtt = (cues: Cue[]): string => `WEBVTT\n\n${cues.map((c) => {
  const words = wordsOf(c.text);
  let n = -1;
  const escaped = (w: string) => w.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const text = c.text.replace(/\S+/g, (w) => (++n && c.words?.length === words.length && c.words[n] > c.at && c.words[n] < c.end ? `<${stamp(c.words[n], 3)}>${escaped(w)}` : escaped(w)));
  return `${stamp(c.at, 3)} --> ${stamp(c.end, 3)}\n${c.speaker ? `<v ${c.speaker.replace(/[<>&\n]/g, '')}>` : ''}${text}\n`;
}).join('\n')}`;

/** #RRGGBB as ASS wants it: first how see-through, then blue, green, red. */
const color = (hex: string, alpha = 100) => `&H${Math.round(255 - alpha * 2.55).toString(16).padStart(2, '0')}${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();
const ASS_FIELDS = 'Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';

function assStyle(name: string, t: TextStyle, y: number, W: number, H: number): string {
  const unit = Math.min(W, H) / 1080;
  const karaoke = t.spoken?.kind === 'karaoke';
  const align = (y < 0.34 ? 7 : y < 0.67 ? 4 : 1) + (t.align === 'left' ? 0 : t.align === 'right' ? 2 : 1);
  const margin = Math.max(0, Math.round((y < 0.34 ? y : y < 0.67 ? 0 : 1 - y) * H - (t.size * t.height * unit) / 2));
  return `Style: ${[name, t.font, Math.round(t.size * unit), color(karaoke ? t.spoken!.color : t.color, t.colorAlpha), color(t.color, t.colorAlpha), color(t.back ?? t.border ?? '#000000', t.back ? t.backAlpha ?? 100 : 100), color(t.shadow, t.shadowAlpha), t.weight >= 600 ? -1 : 0, 0, 0, 0, 100, 100, Math.round(t.spacing * unit), 0,
    t.back ? 3 : 1, t.back ? Math.round((t.size * (t.pad ?? 30) * unit) / 100) : t.border ? Math.round(t.borderWidth * unit) : 0, t.shadowAlpha && !t.back ? 2 : 0, align, 40, 40, margin, 1].join(',')}`;
}

/** Advanced SubStation Alpha, with the look and the time of each word. What the format cannot do, as a word that grows, is left out. */
export function toAss(items: Item[], ratio: string): string {
  const [W, H] = sceneSize(ratio, 1080);
  const names = new Map<string, string>();
  const lines = items.map((i) => {
    const t = i.text!;
    const key = JSON.stringify([{ ...t, content: '' }, i.y]);
    if (!names.has(key)) names.set(key, names.size ? `Look ${names.size + 1}` : 'Default');
    const words = wordsOf(t.content);
    const times = timesOf(i);
    const [cue] = asCues([i]);
    const cased = (s: string) => (t.textCase === 'uppercase' ? s.toUpperCase() : t.textCase === 'lowercase' ? s.toLowerCase() : s);
    const safe = (s: string) => cased(s).replace(/[{}]/g, '').replace(/\\/g, '');
    let n = -1;
    const long = cue.end - cue.at;
    const text = wrapped(t.content, t.wrap).map((l) => l.replace(/\S+/g, (w) => {
      n++;
      if (t.spoken?.kind !== 'karaoke' || times.length !== words.length) return safe(w);
      return `{\\kf${Math.max(1, Math.round(((times[n + 1] ?? long) - times[n]) * 100))}}${safe(w)}`;
    })).join('\\N');
    const lead = t.spoken?.kind === 'karaoke' && times[0] > 0.01 ? `{\\k${Math.round(times[0] * 100)}}` : '';
    const fade = i.tIn?.kind === 'fade' || i.tOut?.kind === 'fade' ? `{\\fad(${i.tIn?.kind === 'fade' ? Math.round(i.tIn.seconds * 1000) : 0},${i.tOut?.kind === 'fade' ? Math.round(i.tOut.seconds * 1000) : 0})}` : '';
    return `Dialogue: 0,${stamp(cue.at, 2, 1)},${stamp(cue.end, 2, 1)},${names.get(key)},${(i.speaker ?? '').replace(/,/g, '')},0,0,0,,${fade}${lead}${text}`;
  });
  const styles = [...names].map(([key, name]) => { const [t, y] = JSON.parse(key) as [TextStyle, number]; return assStyle(name, t, y, W, H); });
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: ${ASS_FIELDS}\n${styles.join('\n')}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${lines.join('\n')}\n`;
}

/** Reads the texts, the times, the speakers and the time of each word of an ASS or SSA file. */
export function parseAss(source: string): Cue[] {
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const from = lines.findIndex((l) => /^\[events\]/i.test(l.trim()));
  if (from < 0) return [];
  let fields: string[] = [];
  const seconds = (s: string) => { const m = /(\d+):(\d+):(\d+)[.:](\d+)/.exec(s); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + Number(`0.${m[4]}`) : NaN; };
  const cues: Cue[] = [];
  for (const line of lines.slice(from + 1)) {
    if (/^\[/.test(line)) break;
    if (/^format:/i.test(line)) fields = line.slice(7).split(',').map((f) => f.trim().toLowerCase());
    if (!/^dialogue:/i.test(line) || !fields.length) continue;
    const all = line.slice(9).split(',');
    const values = [...all.slice(0, fields.length - 1), all.slice(fields.length - 1).join(',')];
    const get = (name: string) => values[fields.indexOf(name)]?.trim() ?? '';
    const [at, end] = [seconds(get('start')), seconds(get('end'))];
    const raw = get('text');
    if (/\\p[1-9]/.test(raw)) continue; // a drawing
    const words: number[] = [];
    let time = at;
    if (/\\k/i.test(raw)) for (const [, tag, said] of raw.matchAll(/((?:\{[^}]*\})*)([^{]*)/g)) {
      const start = time;
      for (const [, n] of tag.matchAll(/\\k[fo]?(\d+)/gi)) time += +n / 100;
      for (const _ of wordsOf(said.replace(/\\N/gi, ' '))) words.push(start);
    }
    const text = raw.replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n').replace(/\\[nh]/g, ' ').trim();
    const speaker = get('name') || get('actor');
    if (text && end > at) cues.push({ at, end, text, ...(words.length === wordsOf(text).length && words.length && { words }), ...(speaker && { speaker }) });
  }
  return cues.sort((a, b) => a.at - b.at);
}

export const isSubtitleFile = (name: string) => /\.(srt|vtt|ass|ssa)$/i.test(name);
export const parseSubtitles = (source: string, name = ''): Cue[] => (/\.(ass|ssa)$/i.test(name) || /^\uFEFF?\s*\[script info\]/i.test(source) ? parseAss(source) : parseSrt(source));

/** One file. `lines`: long texts are broken as they are in the video. */
export function writeSubtitles(kind: FileKind, items: Item[], ratio: string): string {
  if (kind === 'ass') return toAss(items, ratio);
  const cues = asCues(items).map((c, n) => ({ ...c, text: wrapped(c.text, items[n].text!.wrap).join('\n') }));
  return kind === 'vtt' ? toVtt(cues) : toSrt(cues);
}
