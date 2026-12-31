// Effects that need every pixel by itself: they bend the picture, smear it or redraw it. One small program for each kind.
// The other effects are drawn with the canvas in draw.ts.
import { isPlugged, plugged, troubleOf } from '../model/plugins.ts';
import type { Effect } from '../model/project';
import { soften, UNITS } from './chroma';
import { useCard, type Card, type Target, type Values } from './gpu';
import { costOf, drawMove, drawPlugged } from './plugged';
import { BENT, BRIGHT, BRIGHTNESS, FX } from './shaders';
import { camerasUseBest, personMask } from './vision';

export const isOnCard = (kind: string) => kind in FX || (plugged.effects.has(kind) && !troubleOf(kind));

/** How wide the light of a bloom can get, in parts of the shorter side. */
const BLOOM = 0.12;

function drawOn(card: Card, e: Omit<Effect, 'id'>, time: number, w: number, h: number, to: Target | null = null) {
  const short = Math.min(w, h);
  if (e.kind === 'bloom') {
    const bright = card.target('bright', w, h);
    const program = card.program('bright', BRIGHT, UNITS);
    program.use();
    program.set({ from: (e.from ?? 60) / 100 });
    card.back();
    card.draw(bright, w, h);
    card.bind(UNITS.around, soften(card, w, h, Math.max(0.6, (e.size ?? 0.4) * BLOOM * short), 'fx-bloom', 'bright'));
    card.back();
  }
  const program = card.program(`fx-${e.kind}`, FX[e.kind], UNITS);
  program.use();
  const values: Values = {
    a: e.amount / 100, full: [w / short, h / short], pixel: [1 / w, 1 / h], px: short / 1080, time,
    place: [e.x ?? 0.5, e.y ?? 0.5], size: e.size ?? 0.5, angle: ((e.angle ?? 0) * Math.PI) / 180,
    bend: (e.bend ?? 0) / 100, fringe: (e.fringe ?? 0) / 100, dark: (e.dark ?? 0) / 100,
  };
  program.set(values);
  card.draw(to, w, h);
}
/** Draws the picture that lies on the card with this effect. False: it was not drawn. For the live picture, which has a card of its own. */
export const drawEffect = (card: Card, e: Effect, time: number, w: number, h: number, to: Target, people: (unit: number) => boolean): boolean =>
  (isPlugged(e.kind) ? drawPlugged(card, e, time, w, h, to, people) : e.kind in FX && (drawOn(card, e, time, w, h, to), true));

/** The changed picture is on the canvas that also makes the colors: draw it before the next call. Null when there is no graphics card to use. */
function withCard(source: HTMLCanvasElement, draw: (card: Card, w: number, h: number) => void | false, [w, h] = [source.width, source.height]): HTMLCanvasElement | null {
  for (let i = 0; i < 2; i++) { // the computer can take the card away at any moment
    const card = useCard();
    if (!card || Math.max(w, h, source.width, source.height) > card.largest) return null;
    const canvas = card.g.canvas as HTMLCanvasElement;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    card.upload(source, source.width, source.height);
    if (draw(card, w, h) === false) return null;
    if (!card.g.isContextLost()) return canvas;
  }
  return null;
}

/** The picture with this effect. */
export const onCard = (source: HTMLCanvasElement, e: Omit<Effect, 'id'>, time: number) => withCard(source, (card, w, h) => {
  if (!isPlugged(e.kind)) return drawOn(card, e, time, w, h);
  return drawPlugged(card, e, time, w, h, null, (unit) => { const found = personMask(source, 0.2, camerasUseBest()); if (found) card.picture(unit, found); return !!found; }) && undefined;
});
/** From one picture to the next with a move of a plugin. `k` from 0 to 1. */
export const movedOnCard = (from: HTMLCanvasElement, to: HTMLCanvasElement, id: string, k: number, time: number) => withCard(from, (card, w, h) => drawMove(card, id, k, time, w, h, null, (unit) => card.picture(unit, to)) && undefined);
/** How long the graphics card needs for one picture in Full HD, in milliseconds. */
export function measured(id: string) { const card = useCard(); return card ? costOf(card, id) : null; }
/** Another picture of w by h. `grid` says for every place in it, 0 to 1, where that is in the old one. */
export const bentPicture = (source: HTMLCanvasElement, w: number, h: number, grid: readonly number[]) => withCard(source, (card) => {
  const program = card.program('bent', BENT, UNITS);
  program.use();
  program.set({ grid });
  card.draw(null, w, h);
}, [w, h]);
/** Clear where the picture is bright, and see-through where it is dark. */
export const brightness = (source: HTMLCanvasElement) => withCard(source, (card, w, h) => { card.program('brightness', BRIGHTNESS, UNITS).use(); card.draw(null, w, h); });
