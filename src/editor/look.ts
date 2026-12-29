// Puts the colors and sizes from the settings on every window of the app. The backgrounds themselves are in design/tokens.css.
import type { Settings } from '../model/settings';
import { onEachWindow } from './windows';

/** The dark or the light text color, whichever can be read on this color. */
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? 'var(--ink)' : 'var(--ink-light)';
}

export const applyLook = (s: Settings) => onEachWindow((w) => {
  const root = w.document.documentElement;
  root.style.setProperty('--accent', s.accent);
  root.style.setProperty('--on-accent', inkOn(s.accent));
  root.dataset.tone = s.tone;
  root.style.setProperty('--round', String(s.round / 100));
  root.style.setProperty('--window-gap', `${s.gap}px`);
  root.classList.toggle('calm', !s.motion);
  return () => {};
});

/** The value of a color token, for drawing on a canvas. A canvas in a hidden panel has no style of its own, the page always has. */
export const token = (name: `--${string}`) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
