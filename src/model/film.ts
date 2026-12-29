/** What film and old lenses do to a picture. It comes after all corrections. All values 0 to 100. */
export interface Film {
  /** Light that comes back from the film: a red edge around bright things. */
  halation: number;
  /** Light that spreads in the lens. */
  bloom: number;
  /** A soft filter before the lens. Edges stay. */
  mist: number;
  contrast: number;
  bleach: number;
  fade: number;
  vignette: number;
  grain: number;
  grainSize: number;
}
export const NO_FILM: Film = { halation: 0, bloom: 0, mist: 0, contrast: 0, bleach: 0, fade: 0, vignette: 0, grain: 0, grainSize: 30 };
export const FILM_LOOKS: readonly (readonly [name: string, set: Partial<Film>])[] = [
  ['Cinema', { contrast: 30, halation: 25, bloom: 10, grain: 18, grainSize: 25 }],
  ['Night street', { halation: 60, bloom: 35, mist: 20, contrast: 20, grain: 25 }],
  ['Dream', { mist: 60, bloom: 35, fade: 15 }],
  ['Bleach bypass', { bleach: 70, contrast: 20, grain: 35, grainSize: 40 }],
  ['Old film', { fade: 40, halation: 30, vignette: 35, grain: 50, grainSize: 55 }],
  ['Documentary', { grain: 30, grainSize: 20, contrast: 15 }],
];
