// Numbers of a color for the color picker. Hue is 0 to 360, everything else of HSV and HSL 0 to 100, RGB 0 to 255.
export type Three = [number, number, number];

export const isHex = (text: string) => /^#[0-9a-f]{6}$/i.test(text);
export const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Three;
export const fromRgb = (rgb: Three) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

export function toHsv(hex: string): Three {
  const [r, g, b] = toRgb(hex).map((v) => v / 255);
  const top = Math.max(r, g, b);
  const d = top - Math.min(r, g, b);
  const h = !d ? 0 : top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, top ? (d / top) * 100 : 0, top * 100];
}
export function fromHsv([h, s, v]: Three): string {
  const part = (n: number) => { const k = (n + h / 60) % 6; return (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1))) * 255; };
  return fromRgb([part(5), part(3), part(1)]);
}

/** The same color with other names for its numbers, so the hue of a grey is kept. */
export function hsvToHsl([h, s, v]: Three): Three {
  const l = (v / 100) * (1 - s / 200);
  return [h, l > 0 && l < 1 ? ((v / 100 - l) / Math.min(l, 1 - l)) * 100 : 0, l * 100];
}
export function hslToHsv([h, s, l]: Three): Three {
  const v = l / 100 + (s / 100) * Math.min(l / 100, 1 - l / 100);
  return [h, v ? 200 * (1 - l / 100 / v) : 0, v * 100];
}
