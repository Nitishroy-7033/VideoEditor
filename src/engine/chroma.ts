// Green screen and color wheels. Done on the graphics card, because both touch every pixel.
import type { Chroma, Wheel, Wheels } from '../model/project';

const VERTEX = `attribute vec2 p; varying vec2 v; void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `precision highp float;
varying vec2 v; uniform sampler2D image; uniform vec3 key; uniform float near; uniform float soft; uniform float spill;
uniform float keyed; uniform vec3 lift; uniform vec3 gamma; uniform vec3 gain;
// Only the color counts, not how bright it is, so shadows on the green go away too.
vec2 tone(vec3 c) { return vec2(dot(c, vec3(-.169, -.331, .5)), dot(c, vec3(.5, -.419, -.081))); }
void main() {
  vec4 c = texture2D(image, v);
  float a = c.a;
  if (keyed > .5) {
  a *= smoothstep(near, near + soft, distance(tone(c.rgb), tone(key)));
  if (key.g > key.r && key.g > key.b) c.g = min(c.g, mix(c.g, max(c.r, c.b), spill));
  else if (key.b > key.r && key.b > key.g) c.b = min(c.b, mix(c.b, max(c.r, c.g), spill));
  }
  c.rgb = clamp(c.rgb * gain, 0., 1.);
  c.rgb = clamp(c.rgb + lift * (1. - c.rgb), 0., 1.);
  c.rgb = pow(c.rgb, 1. / gamma);
  gl_FragColor = vec4(c.rgb * a, a);
}`;
const LARGEST = 1920;
const LARGEST_GRADED = 4096;

let gl: WebGLRenderingContext | null = null;
let at: Record<string, WebGLUniformLocation | null> = {};

function start(): WebGLRenderingContext | null {
  if (gl && !gl.isContextLost()) return gl;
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
  at = Object.fromEntries(['key', 'near', 'soft', 'spill', 'keyed', 'lift', 'gamma', 'gain'].map((n) => [n, g.getUniformLocation(program, n)]));
  g.bindTexture(g.TEXTURE_2D, g.createTexture());
  for (const side of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, side, g.CLAMP_TO_EDGE);
  for (const size of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, size, g.LINEAR);
  g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
  return g;
}

/** The dot of a wheel as red, green and blue. Red is at the right, and the others follow counterclockwise. */
export function wheelColor({ x, y }: Pick<Wheel, 'x' | 'y'>): [number, number, number] {
  const side = Math.sqrt(3) / 2;
  return [x, -x / 2 - y * side, -x / 2 + y * side]; // y goes down on the screen
}
export const isPlain = (w?: Wheels) => !w || [w.low, w.mid, w.high].every((v) => !v.x && !v.y && !v.light);

/** The same canvas every time: draw it before the next call. Null when there is no graphics card to use. */
export function recolor(source: TexImageSource, w: number, h: number, c?: Chroma, wheels?: Wheels): HTMLCanvasElement | null {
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
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, source);
  g.uniform1f(at.keyed, c ? 1 : 0);
  if (c) {
    const n = parseInt(c.color.slice(1), 16);
    g.uniform3f(at.key, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    g.uniform1f(at.near, (c.amount / 100) * 0.45);
    g.uniform1f(at.soft, 0.005 + (c.soft / 100) * 0.25);
    g.uniform1f(at.spill, c.spill / 100);
  }
  const set = (name: string, wheel: Wheel | undefined, make: (color: number, light: number) => number) => {
    const [r, green, b] = wheel ? wheelColor(wheel) : [0, 0, 0];
    const light = wheel?.light ?? 0;
    g.uniform3f(at[name], make(r, light), make(green, light), make(b, light));
  };
  set('lift', wheels?.low, (v, l) => 0.25 * v + 0.35 * l);
  set('gamma', wheels?.mid, (v, l) => 2 ** (0.8 * v + 1.2 * l));
  set('gain', wheels?.high, (v, l) => Math.max(0, 1 + 0.5 * v + 0.8 * l));
  g.drawArrays(g.TRIANGLES, 0, 3);
  return canvas;
}
