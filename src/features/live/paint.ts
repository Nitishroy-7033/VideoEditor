// Draws the scenes of a stream on the graphics card: every layer with its place, colors and effects, and the change from one scene to the next.
// It gives the same picture as the canvas in canvas.ts, which draws where there is no graphics card. It runs in the worker of the mixer.
import { drawEffect } from '../../engine/fx.ts';
import { Card, type Target } from '../../engine/gpu.ts';
import { drawMove, hasMove } from '../../engine/plugged.ts';
import type { Effect } from '../../model/project.ts';
import { edgeOf, shiftIn, type Edge } from './frame.ts';
import { backOf, MOST_STEPS, stepsOf } from './paintMath.ts';
import { ease, partOf, type Layer, type Painter, type Pictures, type SceneMove, type SceneNow, type Tone } from './scene.ts';

const HEAD = `#version 300 es
precision highp float;
in vec2 v; out vec4 color;
uniform sampler2D image;`;
/** One layer. `back` takes a place of the whole picture to a place in the box, where 0 to 1 is inside. */
const LAYER = `${HEAD}
uniform mat3 back; uniform vec2 full; uniform vec2 box; uniform vec4 part; uniform vec2 inside; uniform float up; uniform float seen; uniform float steps; uniform vec3 tint;
uniform vec4 corners; uniform float blur; uniform float line; uniform vec3 lineColor; uniform float dark; uniform float spread; uniform vec2 shift; uniform vec3 castColor;
${Array.from({ length: MOST_STEPS }, (_, i) => `uniform mat3 m${i}; uniform vec3 o${i};`).join('\n')}
/** How far a place is outside of the box with its round corners, in pixels. Below 0 it is inside. */
float outside(vec2 q, float inset) {
  float r = max(0., (q.x < 0. ? (q.y < 0. ? corners.x : corners.w) : (q.y < 0. ? corners.y : corners.z)) - inset);
  vec2 d = abs(q) - box * .5 + inset + r;
  return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - r;
}
/** The soft edge: nearly the same line as a blur gives. */
float softly(vec2 q) { return blur > 0. ? 1. / (1. + exp(clamp(1.7 * outside(q, blur * 1.5) / blur, -30., 30.))) : 1.; }
vec2 inPicture(vec2 p) {
  vec2 q = clamp(part.xy + p * part.zw, part.xy + inside, part.xy + part.zw - inside);
  return vec2(q.x, up > .5 ? 1. - q.y : q.y);
}
/** How dark the shadow is here: looks at the picture in many places around, most of them near. So it follows a person before a green screen too. */
float shadowAt(vec2 q) {
  float sum = 0.;
  float wide = max(1., spread * .5);
  for (int i = 0; i < 48; i++) {
    float turn = float(i) * 2.39996;
    vec2 at = q - shift + spread * sqrt(-2. * log(1. - (float(i) + .5) / 48.)) * vec2(cos(turn), sin(turn));
    float k = clamp(.5 - outside(at, 0.) / wide, 0., 1.) * softly(at);
    if (k > 0.) sum += k * textureLod(image, inPicture(at / box + .5), 0.).a;
  }
  return sum / 48.;
}
void main() {
  vec2 p = (back * vec3(v.x * full.x, (1. - v.y) * full.y, 1.)).xy;
  vec2 q = (p - .5) * box;
  float far = outside(q, 0.);
  float edge = clamp(.5 - far, 0., 1.);
  if (edge <= 0. && dark <= 0.) discard;
  vec4 c = texture(image, inPicture(p));
  if (steps > .5 || tint.r + tint.g + tint.b < 2.999) {
    vec3 t = c.a > 0. ? c.rgb / c.a : c.rgb;
${Array.from({ length: MOST_STEPS }, (_, i) => `    if (steps > ${i}.5) t = clamp(m${i} * t + o${i}, 0., 1.);`).join('\n')}
    c.rgb = t * tint * c.a;
  }
  c *= edge * softly(q);
  float k = line > 0. ? clamp(.5 + far + line, 0., 1.) * edge * seen : 0.;
  c = c * seen * (1. - k) + vec4(lineColor, 1.) * k;
  if (dark > 0. && c.a < .999) c += vec4(castColor, 1.) * shadowAt(q) * dark * seen * (1. - c.a);
  color = c;
}`;
/** The way back for effects, which want colors that were not multiplied with how solid they are. */
const PLAIN = `${HEAD}
void main() { vec4 c = texture(image, v); color = vec4(c.a > 0. ? c.rgb / c.a : vec3(0.), c.a); }`;
/** One whole scene: moved, made smaller, cut off at the right, or see-through. */
const WHOLE = `${HEAD}
uniform vec2 by; uniform float size; uniform float until; uniform float seen;
void main() {
  vec2 p = (vec2(v.x, 1. - v.y) - by - .5) / size + .5;
  if (p.x < 0. || p.y < 0. || p.x > 1. || p.y > 1. || v.x > until) discard;
  vec4 c = texture(image, vec2(p.x, 1. - p.y));
  color = c * seen;
}`;
const UNITS = { image: 0 };

const toneOf = (tone?: Tone) => {
  const steps = tone ? stepsOf(tone.css) : [];
  return { steps: steps.length, tint: (tone?.tint ?? [255, 255, 255]).map((c) => c / 255), ...Object.fromEntries(steps.flatMap(([m, o], i) => [[`m${i}`, m], [`o${i}`, o]])) };
};

const NO_EDGE = { corners: [0, 0, 0, 0], blur: 0, line: 0, lineColor: [0, 0, 0], dark: 0, spread: 0, shift: [0, 0], castColor: [0, 0, 0] };
const edgeIn = (e: Edge | null, place: Layer['place'], least: number) => (e ? {
  corners: e.corners.map((c) => c * least), blur: e.blur * least, line: e.line * least, lineColor: colorOf(e.lineColor),
  dark: e.cast, spread: e.spread * least, shift: shiftIn(place, e.dx * least, e.dy * least), castColor: colorOf(e.castColor),
} : NO_EDGE);

/** Null without a graphics card that can do it. */
export function onCardPainter(W: number, H: number, pictures: Pictures): Painter | null {
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
  if (!g || !(g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float'))) return null;
  const card = new Card(g);
  if (Math.max(W, H) > card.largest) return null;
  /** What lies on the card of each source. It is only put there again when there is a new picture. */
  const textures = new Map<string, { texture: WebGLTexture; of: object; w: number; h: number; small: boolean }>();
  const masks = new Map<string, { texture: WebGLTexture; of: object }>();

  const wrap = (small: boolean) => {
    for (const side of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, side, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, small ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR);
  };
  const put = (texture: WebGLTexture, from: TexImageSource) => {
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, texture);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); // a still ignores it, so all of them lie the same way
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, from);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  };
  /** `small`: it is seen at less than two thirds of its size, where single pixels would flicker. */
  const load = (id: string, picture: VideoFrame | ImageBitmap, small: boolean) => {
    let t = textures.get(id);
    if (!t) textures.set(id, t = { texture: g.createTexture()!, of: {}, w: 0, h: 0, small: false });
    if (t.of !== picture) { put(t.texture, picture); t.of = picture; t.small = false; }
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, t.texture);
    if (small && !t.small) g.generateMipmap(g.TEXTURE_2D);
    t.small ||= small;
    wrap(small);
  };
  const people = (id: string) => (unit: number) => {
    const mask = pictures.mask(id);
    if (!mask) return false;
    let m = masks.get(id);
    if (!m) masks.set(id, m = { texture: g.createTexture()!, of: {} });
    if (m.of !== mask) { put(m.texture, mask); g.generateMipmap(g.TEXTURE_2D); m.of = mask; }
    g.activeTexture(g.TEXTURE0 + unit);
    g.bindTexture(g.TEXTURE_2D, m.texture);
    wrap(false);
    g.activeTexture(g.TEXTURE0);
    return true;
  };

  const over = (on: boolean) => { if (on) { g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); } else g.disable(g.BLEND); };
  const layerProgram = () => card.program('layer', LAYER, UNITS);
  const onto = (to: Target | null, w: number, h: number) => { g.bindFramebuffer(g.FRAMEBUFFER, to?.frame ?? null); g.viewport(0, 0, w, h); };

  /** The effects of a source, on a picture as large as it is seen. Gives that picture. */
  const changed = (layer: Layer, effects: Effect[], own: { uv: number[]; w: number; h: number; tone: ReturnType<typeof toneOf> }, bw: number, bh: number, time: number): Target => {
    const k = Math.min(1, 4096 / Math.max(bw, bh));
    const [w, h] = [Math.max(2, Math.round(bw * k)), Math.max(2, Math.round(bh * k))];
    let from = card.target(`a-${layer.from}`, w, h);
    let to = card.target(`b-${layer.from}`, w, h);
    // The colors come before the effects, as for a clip in the editor.
    onto(from, w, h);
    g.bindTexture(g.TEXTURE_2D, textures.get(layer.from)!.texture);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    const p = layerProgram();
    p.use();
    p.set({ back: backOf([0, 0, w, h], { cx: 0, cy: 0 }), full: [w, h], box: [1e6, 1e6], part: own.uv, inside: [0.5 / own.w, 0.5 / own.h], up: 0, seen: 1, ...NO_EDGE, ...own.tone });
    card.draw(from, w, h);
    for (const e of effects) {
      const plain = card.target(`c-${layer.from}`, w, h);
      card.from(from);
      card.program('plain', PLAIN, UNITS).use();
      card.draw(plain, w, h);
      card.from(plain);
      if (drawEffect(card, e, time, w, h, to, people(layer.from))) [from, to] = [to, from];
    }
    return from;
  };

  const paint = (scene: SceneNow, to: Target | null, time: number) => {
    const color = colorOf(scene.color);
    onto(to, W, H);
    over(false);
    g.clearColor(color[0], color[1], color[2], 1);
    g.clear(g.COLOR_BUFFER_BIT);
    for (const layer of scene.layers) {
      const picture = pictures.get(layer.from);
      if (!picture) continue;
      const [w, h] = 'displayWidth' in picture ? [picture.displayWidth, picture.displayHeight] : [picture.width, picture.height];
      const { part, box } = partOf(layer, w, h, W, H);
      const [x, y, bw, bh] = box;
      if (bw < 0.5 || bh < 0.5) continue;
      const uv = [part[0] / w, part[1] / h, part[2] / w, part[3] / h];
      load(layer.from, picture, bw < part[2] / 1.5);
      const { place } = layer;
      const effects = layer.effects?.filter((e) => !e.off) ?? [];
      let tone = toneOf(layer.tone);
      let made: Target | null = null;
      if (effects.length) {
        made = changed(layer, effects, { uv, w, h, tone }, bw, bh, time);
        tone = toneOf();
      }
      onto(to, W, H);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, made ? made.texture : textures.get(layer.from)!.texture);
      const least = Math.min(bw, bh);
      const edge = edgeOf(place.frame);
      const program = layerProgram();
      program.use();
      program.set({
        back: backOf(box, { cx: place.x * W, cy: place.y * H, turn: place.turn, flipX: place.flipX, flipY: place.flipY }), full: [W, H], box: [bw, bh],
        part: made ? [0, 0, 1, 1] : uv, inside: made ? [0.5 / made.w, 0.5 / made.h] : [0.5 / w, 0.5 / h], up: made ? 1 : 0, seen: place.opacity ?? 1, ...edgeIn(edge, place, least), ...tone,
      });
      // Only the part of the picture where the layer can be: around its box, with room for a turn and for the shadow.
      const far = place.turn ? Math.hypot(Math.abs(place.x * W - x) + bw, Math.abs(place.y * H - y) + bh) : 0;
      const room = edge?.cast ? (edge.spread * 3.1 + Math.max(Math.abs(edge.dx), Math.abs(edge.dy))) * least : 0;
      const [l, t, r, b] = place.turn ? [place.x * W - far, place.y * H - far, place.x * W + far, place.y * H + far]
        : [Math.min(x, 2 * place.x * W - x - bw), Math.min(y, 2 * place.y * H - y - bh), Math.max(x + bw, 2 * place.x * W - x), Math.max(y + bh, 2 * place.y * H - y)];
      g.enable(g.SCISSOR_TEST);
      const left = Math.max(0, Math.floor(l - room) - 1);
      const top = Math.max(0, Math.floor(t - room) - 1);
      g.scissor(left, Math.max(0, H - Math.ceil(b + room) - 1), Math.max(0, Math.min(W, Math.ceil(r + room) + 1) - left), Math.max(0, Math.min(H, Math.ceil(b + room) + 1) - top));
      over(true);
      card.draw(to, W, H);
      over(false);
      g.disable(g.SCISSOR_TEST);
    }
  };
  const whole = (from: Target, how: { by?: [number, number]; size?: number; until?: number; seen?: number }) => {
    onto(null, W, H);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, from.texture);
    const p = card.program('whole', WHOLE, UNITS);
    p.use();
    p.set({ by: how.by ?? [0, 0], size: how.size ?? 1, until: how.until ?? 2, seen: how.seen ?? 1 });
    over(true);
    card.draw(null, W, H);
    over(false);
  };

  return {
    canvas, kind: 'card',
    lost: () => g.isContextLost(),
    draw(scene, leaving, time) {
      if (!leaving) return paint(scene, null, time);
      const [old, now] = [card.target('old', W, H), card.target('now', W, H)];
      paint(leaving.scene, old, time);
      paint(scene, now, time);
      const { kind } = leaving.move as SceneMove;
      if (hasMove(kind)) {
        card.from(old);
        if (drawMove(card, kind, leaving.t, time, W, H, null, (unit) => card.bind(unit, now))) return;
      }
      const e = ease(leaving.t);
      onto(null, W, H);
      g.clearColor(0, 0, 0, 1);
      g.clear(g.COLOR_BUFFER_BIT);
      whole(old, kind === 'push' ? { by: [-e, 0] } : {});
      if (kind === 'slide' || kind === 'push') whole(now, { by: [1 - e, 0] });
      else if (kind === 'zoom') whole(now, { size: 0.8 + 0.2 * e, seen: e });
      else if (kind === 'wipe') whole(now, { until: e });
      else whole(now, { seen: e });
    },
    drop(id) {
      for (const list of [textures, masks]) { const t = list.get(id); if (t) g.deleteTexture(t.texture); list.delete(id); }
    },
  };
}

const colors = new Map<string, number[]>();
/** Any color of CSS as three parts of 1. */
function colorOf(css: string): number[] {
  let c = colors.get(css);
  if (!c) {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    colors.set(css, c = [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v / 255));
  }
  return c;
}
