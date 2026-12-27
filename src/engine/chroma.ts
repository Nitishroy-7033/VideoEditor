// Green screen and all colors that CSS filters cannot do: tone, wheels, curves, one color only and LUTs.
// Done on the graphics card, because they touch every pixel.
import { bakeTables, falseTable, LEVEL_BYTE, TABLE, type Grade } from '../model/grade.ts';
import { readyLook, type Lut } from '../model/lut.ts';
import type { Adjust, Chroma, Item, Wheel, Wheels } from '../model/project';

const VERTEX = `attribute vec2 p; varying vec2 v; void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `precision highp float;
varying vec2 v; uniform sampler2D image; uniform vec3 key; uniform float near; uniform float soft; uniform float spill; uniform vec2 trim; uniform float shadow;
uniform float keyed; uniform vec3 lift; uniform vec3 gamma; uniform vec3 gain; uniform vec3 offset; uniform float logged;
uniform sampler2D table; uniform float baked; uniform float vibrance; uniform float grey;
uniform float only; uniform vec4 which; uniform vec4 range; uniform vec3 to;
uniform sampler2D cube; uniform float lut; uniform float size; uniform vec2 tiles; uniform float amount; uniform vec3 low; uniform vec3 high;
const vec3 LIGHT = vec3(.2126, .7152, .0722);
// Only the color counts, not how bright it is, so shadows on the green go away too.
vec2 tone(vec3 c) { return vec2(dot(c, vec3(-.169, -.331, .5)), dot(c, vec3(.5, -.419, -.081))); }
// How much of a pixel belongs to the picture, and in y how dark the shadow is that falls on the key color there.
vec2 matte(vec2 place) {
  vec4 c = texture2D(image, place);
  vec2 t = tone(c.rgb); vec2 k = tone(key);
  float a = smoothstep(near, near + soft, distance(t, k));
  if (shadow <= 0.) return vec2(a * c.a, 0.);
  // The key color with less light: the same tone, only weaker, and as much darker.
  float size = max(.0001, dot(k, k));
  float light = dot(t, k) / size;
  float other = length(t - k * light) / sqrt(size);
  float even = abs(dot(c.rgb, LIGHT) / max(.01, dot(key, LIGHT)) - light);
  float back = smoothstep(.1, .25, light) * (1. - smoothstep(.12, .3, other)) * (1. - smoothstep(.15, .4, even));
  return vec2(a * (1. - back), max(0., .92 - light) / .92 * back * shadow) * c.a;
}
vec4 read(float x, float row) { return texture2D(table, vec2((clamp(x, 0., 1.) * ${TABLE - 1}. + .5) / ${TABLE}., (row + .5) / 3.)); }
vec3 curve(vec3 c, float row) { return vec3(read(c.r, row).r, read(c.g, row).g, read(c.b, row).b); }
vec3 toHsl(vec3 c) {
  float top = max(c.r, max(c.g, c.b)); float least = min(c.r, min(c.g, c.b)); float d = top - least; float sum = top + least;
  if (d < .0005) return vec3(0., 0., sum * .5);
  float h = top == c.r ? (c.g - c.b) / d + 6. : top == c.g ? (c.b - c.r) / d + 2. : (c.r - c.g) / d + 4.;
  return vec3(fract(h / 6.), min(1., d / max(.0005, 1. - abs(sum - 1.))), sum * .5);
}
vec3 fromHsl(vec3 c) {
  vec3 k = clamp(abs(mod(c.x * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.);
  return c.z + c.y * (k - .5) * (1. - abs(2. * c.z - 1.));
}
// How much a color belongs to the chosen ones. The soft edge lies outside of them.
float chosen(vec3 c) {
  vec3 h = toHsl(c);
  float s = max(.001, which.z);
  float far = abs(fract(h.x - which.x + .5) - .5);
  float a = which.y >= .5 ? 1. : 1. - smoothstep(which.y, which.y + s * .25, far);
  a *= smoothstep(range.x - s * .5, range.x, h.y) * (1. - smoothstep(range.y, range.y + s * .5, h.y));
  return a * smoothstep(range.z - s * .5, range.z, h.z) * (1. - smoothstep(range.w, range.w + s * .5, h.z));
}
vec3 tile(vec3 c, float slice) {
  float row = floor((slice + .5) / tiles.x); // the half, because 18 / 6 can be a little less than 3 here
  vec2 place = vec2(slice - row * tiles.x, row);
  return texture2D(cube, (place * size + c.rg * (size - 1.) + .5) / (tiles * size)).rgb;
}
vec3 look(vec3 c) {
  c = clamp((c - low) / (high - low), 0., 1.);
  if (lut < 1.5) {
    vec3 x = (c * (size - 1.) + .5) / size;
    return vec3(texture2D(cube, vec2(x.r, .5)).r, texture2D(cube, vec2(x.g, .5)).g, texture2D(cube, vec2(x.b, .5)).b);
  }
  float b = c.b * (size - 1.);
  float slice = min(floor(b), size - 2.);
  return mix(tile(c, slice), tile(c, slice + 1.), b - slice);
}
void main() {
  vec4 c = texture2D(image, v);
  float a = c.a;
  float dark = 0.;
  if (keyed > .5) {
  vec2 own = matte(v);
  a = own.x; dark = own.y;
  if (trim.x > 0.) for (int i = 0; i < 8; i++) { // the edge moves in: a pixel is as clear as the clearest one near it
    vec2 way = vec2(cos(float(i) * .7854), sin(float(i) * .7854)) * trim;
    a = min(a, min(matte(v + way).x, matte(v + way * .5).x));
  }
  if (key.g > key.r && key.g > key.b) c.g = min(c.g, mix(c.g, max(c.r, c.b), spill));
  else if (key.b > key.r && key.b > key.g) c.b = min(c.b, mix(c.b, max(c.r, c.g), spill));
  }
  // Chosen from the colors of the file, so a change of the others does not change the choice.
  float part = only > .5 ? chosen(c.rgb) : 0.;
  if (only > 1.5) { gl_FragColor = vec4(mix(vec3(dot(c.rgb, LIGHT) * .3 + .08), c.rgb, part) * a, a + (1. - a) * dark); return; }
  if (grey > .5) c.rgb = vec3(dot(c.rgb, LIGHT));
  if (baked > .5) c.rgb = curve(c.rgb, 0.);
  c.rgb = clamp(c.rgb + offset, 0., 1.);
  if (logged > .5) {
    float y = dot(c.rgb, LIGHT);
    float dark = 1. - smoothstep(.15, .45, y); float bright = smoothstep(.55, .85, y);
    c.rgb = clamp(c.rgb + lift * dark + gamma * (1. - dark - bright) + gain * bright, 0., 1.);
  } else {
  c.rgb = clamp(c.rgb * gain, 0., 1.);
  c.rgb = clamp(c.rgb + lift * (1. - c.rgb), 0., 1.);
  c.rgb = pow(c.rgb, 1. / gamma);
  }
  if (baked > .5) c.rgb = curve(c.rgb, 1.);
  if (vibrance != 0.) {
    float strong = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    c.rgb = clamp(mix(vec3(dot(c.rgb, LIGHT)), c.rgb, 1. + vibrance * (1. - strong) * (vibrance > 0. ? 1. : .9)), 0., 1.);
  }
  if (baked > 1.5) {
    vec3 h = toHsl(c.rgb);
    vec3 by = (read(h.x, 2.).rgb * 255. - ${LEVEL_BYTE}.) / 127.;
    // Grey has no color, so nothing may happen to it.
    float has = smoothstep(.02, .2, h.y);
    h = vec3(h.x + by.x / 6. * has, clamp(h.y * (1. + by.y * has), 0., 1.), h.z + (by.z > 0. ? 1. - h.z : h.z) * by.z * .6 * has);
    c.rgb = fromHsl(h);
  }
  if (part > 0.) {
    vec3 h = toHsl(c.rgb);
    h = vec3(h.x + to.x * part, clamp(h.y * (1. + to.y * part), 0., 1.), h.z + (to.z > 0. ? 1. - h.z : h.z) * to.z * .7 * part);
    c.rgb = fromHsl(h);
  }
  if (lut > .5) c.rgb = mix(c.rgb, look(c.rgb), amount);
  gl_FragColor = vec4(c.rgb * a, a + (1. - a) * dark); // the shadow is black
}`;
const LARGEST = 1920;
const LARGEST_GRADED = 4096;

let gl: WebGLRenderingContext | null = null;
let at: Record<string, WebGLUniformLocation | null> = {};
/**
 * Tables (unit 1) and looks (unit 2) that are on the graphics card already. Several clips on the screen take turns.
 * A curve with keyframes is another table in every picture. So the tables have a list of their own and do not push out the looks, which are large.
 */
const kept = { 1: new Map<string, WebGLTexture>(), 2: new Map<string, WebGLTexture>() };
const MOST_KEPT = 24; // of each

function start(): WebGLRenderingContext | null {
  if (gl && !gl.isContextLost()) return gl;
  kept[1].clear();
  kept[2].clear();
  gl = document.createElement('canvas').getContext('webgl', { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const g = gl;
  const program = g.createProgram()!;
  for (const [type, code] of [[g.VERTEX_SHADER, VERTEX], [g.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = g.createShader(type)!;
    g.shaderSource(shader, code);
    g.compileShader(shader);
    g.attachShader(program, shader);
  }
  g.bindAttribLocation(program, 0, 'p');
  g.linkProgram(program);
  g.useProgram(program);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  g.enableVertexAttribArray(0);
  g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  const names = ['key', 'near', 'soft', 'spill', 'trim', 'shadow', 'keyed', 'lift', 'gamma', 'gain', 'offset', 'logged', 'table', 'baked', 'vibrance', 'grey', 'only', 'which', 'range', 'to', 'cube', 'lut', 'size', 'tiles', 'amount', 'low', 'high'];
  at = Object.fromEntries(names.map((n) => [n, g.getUniformLocation(program, n)]));
  g.uniform1i(at.table, 1);
  g.uniform1i(at.cube, 2);
  g.bindTexture(g.TEXTURE_2D, g.createTexture());
  settle(g);
  return g;
}

function settle(g: WebGLRenderingContext) {
  for (const side of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, side, g.CLAMP_TO_EDGE);
  for (const size of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, size, g.LINEAR);
}

/** Puts a table on the graphics card, or takes the one that is there. */
function useTable(g: WebGLRenderingContext, unit: 1 | 2, key: string, make: () => { w: number; h: number; data: Uint8Array }) {
  g.activeTexture(g.TEXTURE0 + unit);
  const list = kept[unit];
  let texture = list.get(key);
  if (texture) {
    list.delete(key); // to the end of the list: used last
    g.bindTexture(g.TEXTURE_2D, texture);
  } else {
    if (list.size < MOST_KEPT) texture = g.createTexture()!;
    else { // the one that was not used for the longest time gets the new content
      const [old] = list.keys();
      texture = list.get(old)!;
      list.delete(old);
    }
    const { w, h, data } = make();
    g.bindTexture(g.TEXTURE_2D, texture);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, data);
    settle(g);
  }
  list.set(key, texture);
  g.activeTexture(g.TEXTURE0);
}

/* ---------- Looks ---------- */

const looks = new Map<string, Lut>();
/** Looks from files have to be told once. The ready-made ones are there by themselves. */
export function keepLuts(list: Lut[]) { for (const l of list) looks.set(l.id, l); }
function lutOf(id: string): Lut | undefined {
  const known = looks.get(id) ?? readyLook(id);
  if (known) looks.set(id, known);
  return known;
}
export const hasLut = (id: string) => !!lutOf(id);

/** The slices for blue lie side by side in one picture, because old graphics cards know no cubes. */
function flatten(l: Lut) {
  if (!l.cube) return { w: l.size, h: 1, data: l.data };
  const [cols, rows] = tilesOf(l);
  const w = cols * l.size;
  const data = new Uint8Array(w * rows * l.size * 4);
  for (let b = 0; b < l.size; b++) {
    for (let y = 0; y < l.size; y++) {
      const from = (b * l.size + y) * l.size * 4;
      data.set(l.data.subarray(from, from + l.size * 4), ((Math.floor(b / cols) * l.size + y) * w + (b % cols) * l.size) * 4);
    }
  }
  return { w, h: rows * l.size, data };
}
const tilesOf = (l: Lut) => { const cols = Math.ceil(Math.sqrt(l.size)); return [cols, Math.ceil(l.size / cols)]; };

/* ---------- Drawing ---------- */

/** The dot of a wheel as red, green and blue. Red is at the right, and the others follow counterclockwise. */
export function wheelColor({ x, y }: Pick<Wheel, 'x' | 'y'>): [number, number, number] {
  const side = Math.sqrt(3) / 2;
  return [x, -x / 2 - y * side, -x / 2 + y * side]; // y goes down on the screen
}
export const isPlain = (w?: Wheels) => !w || [w.low, w.mid, w.high, w.all].every((v) => !v || (!v.x && !v.y && !v.light));

/** `show`: only the colors that "one color only" has chosen keep their color. `grey`: how bright each part is, in false colors. */
export interface Extra { adjust?: Adjust; grade?: Grade; show?: boolean; grey?: boolean }
/** Does this clip need the graphics card? */
export const isGraded = ({ wheels, adjust: a, grade }: Pick<Item, 'wheels' | 'adjust' | 'grade'>) =>
  !isPlain(wheels) || !!grade || !!(a.highlights || a.shadows || a.whites || a.blacks || a.vibrance);

/** The same canvas every time: draw it before the next call. Null when there is no graphics card to use. */
export function recolor(source: TexImageSource, w: number, h: number, c?: Chroma, wheels?: Wheels, { adjust, grade, show, grey }: Extra = {}): HTMLCanvasElement | null {
  const g = start();
  if (!g) return null;
  const s = Math.min(1, (c ? LARGEST : LARGEST_GRADED) / Math.max(w, h));
  const canvas = g.canvas as HTMLCanvasElement;
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  g.viewport(0, 0, cw, ch);
  g.clearColor(0, 0, 0, 0);
  g.clear(g.COLOR_BUFFER_BIT);
  g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, source);
  g.uniform1f(at.keyed, c ? 1 : 0);
  if (c) {
    const n = parseInt(c.color.slice(1), 16);
    g.uniform3f(at.key, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    g.uniform1f(at.near, (c.amount / 100) * 0.45);
    g.uniform1f(at.soft, 0.005 + (c.soft / 100) * 0.25);
    g.uniform1f(at.spill, c.spill / 100);
    const edge = ((c.trim ?? 0) / 100) * 0.012 * Math.min(cw, ch);
    g.uniform2f(at.trim, edge / cw, edge / ch);
    g.uniform1f(at.shadow, (c.shadow ?? 0) / 100);
  }
  const set = (name: string, wheel: Wheel | undefined, make: (color: number, light: number) => number) => {
    const [r, green, b] = wheel ? wheelColor(wheel) : [0, 0, 0];
    const light = wheel?.light ?? 0;
    g.uniform3f(at[name], make(r, light), make(green, light), make(b, light));
  };
  const added = (v: number, l: number) => 0.25 * v + 0.35 * l;
  const log = !!wheels?.log;
  g.uniform1f(at.logged, log ? 1 : 0);
  set('offset', wheels?.all, added);
  set('lift', wheels?.low, added);
  set('gamma', wheels?.mid, log ? added : (v, l) => 2 ** (0.8 * v + 1.2 * l));
  set('gain', wheels?.high, log ? added : (v, l) => Math.max(0, 1 + 0.5 * v + 0.8 * l));

  const { highlights, shadows, whites, blacks, vibrance = 0 } = adjust ?? ({} as Partial<Adjust>);
  const { curves, only, lut } = grade ?? {};
  const hues = !!(curves?.hueHue || curves?.hueSat || curves?.hueLight);
  const table = !!(highlights || shadows || whites || blacks || curves);
  if (table || grey) {
    const key = grey ? 'false' : JSON.stringify([highlights, shadows, whites, blacks, curves]);
    useTable(g, 1, key, () => ({ w: TABLE, h: 3, data: grey ? falseTable() : bakeTables(adjust ?? {}, curves)! }));
  }
  g.uniform1f(at.grey, grey ? 1 : 0);
  g.uniform1f(at.baked, grey || table ? (hues ? 2 : 1) : 0);
  g.uniform1f(at.vibrance, vibrance / 100);
  g.uniform1f(at.only, only ? (show ? 2 : 1) : 0);
  if (only) {
    g.uniform4f(at.which, only.hue / 360, only.width / 360, only.soft / 100, 0);
    g.uniform4f(at.range, only.sat[0] / 100, only.sat[1] / 100, only.light[0] / 100, only.light[1] / 100);
    g.uniform3f(at.to, only.toHue / 360, only.toSat / 100, only.toLight / 100);
  }
  const own = lut && lut.amount > 0 ? lutOf(lut.id) : undefined;
  g.uniform1f(at.lut, own ? (own.cube ? 2 : 1) : 0);
  if (own) {
    useTable(g, 2, own.id, () => flatten(own));
    const [cols, rows] = tilesOf(own);
    g.uniform1f(at.size, own.size);
    g.uniform2f(at.tiles, cols, rows);
    g.uniform1f(at.amount, lut!.amount);
    g.uniform3f(at.low, ...own.low);
    g.uniform3f(at.high, ...own.high);
  }
  g.drawArrays(g.TRIANGLES, 0, 3);
  return canvas;
}

/** The picture in the colors that show how bright each part is. */
export const inFalseColors = (picture: HTMLCanvasElement) => recolor(picture, picture.width, picture.height, undefined, undefined, { grey: true });
