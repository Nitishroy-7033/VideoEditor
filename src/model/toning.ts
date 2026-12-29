/** Split toning: another tint for the dark, the middle and the light parts. How bright a part is stays. */
export interface Toning {
  darkHue: number; dark: number; // hue 0 to 360, amount 0 to 100
  midHue: number; mid: number;
  lightHue: number; light: number;
  /** One tint over everything. */
  allHue: number; all: number;
  /** Where dark ends and light begins. More than 0: more of the picture counts as light. -100 to 100 */
  balance: number;
  /** How softly one part goes over into the next, 0 to 100. */
  blend: number;
  /** All of it, 0 to 100. */
  strength: number;
}
export const NO_TONING: Toning = { darkHue: 215, dark: 0, midHue: 35, mid: 0, lightHue: 40, light: 0, allHue: 35, all: 0, balance: 0, blend: 50, strength: 100 };
export const TONING_PARTS = [['dark', 'Shadows'], ['mid', 'Midtones'], ['light', 'Highlights'], ['all', 'Everything']] as const;
export const TONING_LOOKS: readonly (readonly [name: string, set: Partial<Toning>])[] = [
  ['Teal and orange', { darkHue: 190, dark: 45, lightHue: 32, light: 45 }],
  ['Warm film', { darkHue: 25, dark: 15, lightHue: 45, light: 35, balance: 10 }],
  ['Cold night', { darkHue: 225, dark: 50, lightHue: 200, light: 20 }],
  ['Golden light', { darkHue: 280, dark: 12, lightHue: 42, light: 60, balance: 15 }],
  ['Green shadows', { darkHue: 145, dark: 30, lightHue: 50, light: 20 }],
  ['Old print', { darkHue: 35, dark: 30, lightHue: 48, light: 40, allHue: 38, all: 15 }],
];
