// Draws the effects and moves of plugins on the graphics card. The rules for their shaders are version 1 and must not change: see docs/plugins/.
// It only gets a card to draw on, so the editor and the live picture use the same code.
import type { Effect } from '../model/project.ts';
import { plugged, trouble, troubleOf, type PluginEffect, type PluginMove } from '../model/plugins.ts';
import type { Card, Program, Values } from './gpu.ts';
import { EFFECT } from './shaders.ts';

/** The app itself uses the places up to 13. */
export const PLUG_UNITS = { image: 0, people: 14, next: 15 };

/** `#line 1`: a mistake is told with the line of the plugin's own file. */
export const effectCode = (code: string, keys: string[]) => `${EFFECT}
uniform sampler2D people;
float person(vec2 p) { return texture(people, vec2(p.x, 1. - p.y)).a; }
${keys.filter((k) => !OURS.has(k)).map((k) => `uniform float ${k};`).join('\n')}
#line 1
${code}`;
/** Values with these names are told in the way of the effects of the app. */
const OURS = new Set(['x', 'y', 'size', 'angle']);

const MOVE = `${EFFECT}
uniform sampler2D next; uniform float k;
vec4 from(vec2 p) { return at(p); }
vec4 to(vec2 p) { vec4 c = texture(next, vec2(p.x, 1. - p.y)); return vec4(c.rgb * c.a, c.a); }
`;
/** The rules of gl-transitions.com, with the left bottom corner as 0. Its files work as they are. */
const OPEN_RULES = `
#define progress k
#define ratio (full.x / full.y)
vec4 getFromColor(vec2 p) { return from(vec2(p.x, 1. - p.y)); }
vec4 getToColor(vec2 p) { return to(vec2(p.x, 1. - p.y)); }
`;
export function moveCode(code: string) {
  if (/\bvoid\s+main\s*\(/.test(code)) return `${MOVE}#line 1\n${code}`;
  // Its numbers are written as `uniform float size; // = 0.2`. They get that value.
  const fixed = code.replace(/^([ \t]*)uniform\s+(\w+)\s+(\w+)\s*;?[ \t]*\/[/*][ \t]*=[ \t]*([^;\n*]+?)[ \t]*(?:;.*|\*\/.*)?$/gm, (_, space, type, name, value) => `${space}const ${type} ${name} = ${type === 'float' && /^-?\d+$/.test(value) ? `${value}.` : value};`);
  return `${MOVE}${OPEN_RULES}#line 1\n${fixed}\nvoid main() { color = transition(v); }`;
}

/** The program of a plugin, or null when it has a mistake. That is told once. */
function programOf(card: Card, one: PluginEffect | PluginMove, make: () => string): Program | null {
  if (troubleOf(one.id)) return null;
  try { return card.program(`${one.id}#${one.stamp}`, make(), PLUG_UNITS); } catch (e) {
    trouble(one.id, String((e as Error).message).replace(/^[^:]*: /, '').replace(/\0/g, '').trim());
    return null;
  }
}

const frame = (w: number, h: number, time: number): Values => { const short = Math.min(w, h); return { full: [w / short, h / short], pixel: [1 / w, 1 / h], px: short / 1080, time }; };

export type PlugEffect = Pick<Effect, 'kind' | 'amount'> & Partial<Effect>;
/** Draws the picture that lies on the card with this effect. False: it was not drawn. `people` puts the mask of the people on the card, and says whether there is one. */
export function drawPlugged(card: Card, e: PlugEffect, time: number, w: number, h: number, to: Parameters<Card['draw']>[0], people?: (unit: number) => boolean): boolean {
  const info = plugged.effects.get(e.kind);
  if (!info) return false;
  const all = info.values ?? [];
  const program = programOf(card, info, () => effectCode(info.code, all.map((v) => v.key)));
  if (!program || (info.people && !people?.(PLUG_UNITS.people))) return false;
  const own = e as unknown as Record<string, number | undefined>;
  const value = (key: string, normal: number) => own[key] ?? all.find((v) => v.key === key)?.normal ?? normal;
  program.use();
  program.set({
    ...frame(w, h, time), a: e.amount / 100, place: [value('x', 0.5), value('y', 0.5)], size: value('size', 0.5), angle: (value('angle', 0) * Math.PI) / 180,
    ...Object.fromEntries(all.filter((v) => !OURS.has(v.key)).map((v) => [v.key, value(v.key, v.normal)])),
  });
  card.back();
  card.draw(to, w, h);
  return true;
}

/** Between the picture on the card and `next`. `k` goes from 0 to 1. */
export function drawMove(card: Card, id: string, k: number, time: number, w: number, h: number, to: Parameters<Card['draw']>[0], next: (unit: number) => void): boolean {
  const info = plugged.moves.get(id);
  const program = info && programOf(card, info, () => moveCode(info.code));
  if (!program) return false;
  next(PLUG_UNITS.next);
  program.use();
  program.set({ ...frame(w, h, time), k });
  card.back();
  card.draw(to, w, h);
  return true;
}

/** Can this move be drawn? Without it a fade takes its place. */
export const hasMove = (id: string | undefined) => !!id && plugged.moves.has(id) && !troubleOf(id);

/** Milliseconds for one picture of 1920 × 1080 with this effect. Null when it cannot be drawn. It waits for the card, so only for a test. */
export function costOf(card: Card, id: string): number | null {
  const [w, h, times] = [1920, 1080, 8];
  card.upload(new Float32Array(16 * 16 * 4).fill(0.5), 16, 16);
  const to = card.target('cost', w, h);
  const wait = () => { card.g.bindFramebuffer(card.g.FRAMEBUFFER, to.frame); card.g.readPixels(0, 0, 1, 1, card.g.RGBA, card.g.FLOAT, new Float32Array(4)); };
  const run = () => (plugged.moves.has(id) ? drawMove(card, id, 0.5, 0, w, h, to, (u) => card.bind(u, card.target('cost-next', 16, 16))) : drawPlugged(card, { kind: id, amount: 60 }, 0, w, h, to, (u) => { card.bind(u, card.target('cost-next', 16, 16)); return true; }));
  if (!run()) return null; // and the first one is slower, because the shader is made for the card
  wait();
  const from = performance.now();
  for (let i = 0; i < times; i++) run();
  wait();
  return (performance.now() - from) / times;
}
