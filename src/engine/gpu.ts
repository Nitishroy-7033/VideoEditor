// The graphics card for colors: WebGL2 with pictures in 16-bit float, so nothing is rounded or cut off between two steps.
// It knows nothing about colors. What is drawn is in shaders.ts, and chroma.ts puts the steps together.

export type G = WebGL2RenderingContext;
export interface Target { texture: WebGLTexture; frame: WebGLFramebuffer; w: number; h: number }
/** What a shader is told. Nine numbers are a matrix, row by row. */
export type Values = Record<string, number | readonly number[]>;
export interface Program { use(): void; set(values: Values): void }

const VERTEX = `#version 300 es
in vec2 p; out vec2 v; void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const MOST_KEPT = 24; // tables of each kind
/** Enough for 8K. A larger picture gains nothing, and needs more memory than many cards have. */
const LARGEST = 8192;

/** Everything that lies on the card. When the card is taken away, all of it is gone at once. */
export class Card {
  readonly g: G;
  readonly largest: number;
  /** How often pictures were drawn, for tests. */
  passes = 0;
  private programs = new Map<string, Program>();
  private targets = new Map<string, Target>();
  /** A table with keyframes is another one in every picture. So each kind has a list of its own, and they do not push out the looks, which are large. */
  private kept = new Map<number, Map<string, WebGLTexture>>();
  private source: WebGLTexture;
  /** The picture to work on: what was uploaded, or what an earlier round drew. */
  private base: WebGLTexture;

  constructor(g: G) {
    this.g = g;
    const [w, h] = g.getParameter(g.MAX_VIEWPORT_DIMS) as Int32Array;
    this.largest = Math.min(LARGEST, g.getParameter(g.MAX_TEXTURE_SIZE) as number, w, h);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    this.base = this.source = g.createTexture()!;
  }

  /** `units`: which place each picture of the shader is read from. */
  program(name: string, code: string, units: Record<string, number>): Program {
    const known = this.programs.get(name);
    if (known) return known;
    const { g } = this;
    const own = g.createProgram()!;
    for (const [type, text] of [[g.VERTEX_SHADER, VERTEX], [g.FRAGMENT_SHADER, code]] as const) {
      const shader = g.createShader(type)!;
      g.shaderSource(shader, text);
      g.compileShader(shader);
      if (!g.getShaderParameter(shader, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(`The colors cannot be drawn (${name}): ${g.getShaderInfoLog(shader)}`);
      g.attachShader(own, shader);
    }
    g.bindAttribLocation(own, 0, 'p');
    g.linkProgram(own);
    if (!g.getProgramParameter(own, g.LINK_STATUS) && !g.isContextLost()) throw new Error(`The colors cannot be drawn (${name}): ${g.getProgramInfoLog(own)}`);
    const at = new Map<string, WebGLUniformLocation | null>();
    const place = (n: string) => { if (!at.has(n)) at.set(n, g.getUniformLocation(own, n)); return at.get(n)!; };
    const made: Program = {
      use: () => g.useProgram(own),
      set(values) {
        for (const [n, v] of Object.entries(values)) {
          if (typeof v === 'number') g.uniform1f(place(n), v);
          else if (v.length === 2) g.uniform2fv(place(n), v);
          else if (v.length === 3) g.uniform3fv(place(n), v);
          else if (v.length === 4) g.uniform4fv(place(n), v);
          else g.uniformMatrix3fv(place(n), true, v);
        }
      },
    };
    made.use();
    for (const [n, unit] of Object.entries(units)) g.uniform1i(place(n), unit);
    this.programs.set(name, made);
    return made;
  }

  /** The picture to work on, at unit 0. An array has the colors of a table: red, green, blue and alpha as 0 to 1. */
  upload(from: TexImageSource | Float32Array, w: number, h: number) {
    const { g } = this;
    g.activeTexture(g.TEXTURE0);
    this.base = this.source;
    g.bindTexture(g.TEXTURE_2D, this.source);
    const table = from instanceof Float32Array;
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, !table);
    if (table) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA32F, w, h, 0, g.RGBA, g.FLOAT, from);
    else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, from);
    this.settle(g.TEXTURE_2D, !table);
  }

  private settle(kind: number, smooth: boolean) {
    const { g } = this;
    for (const side of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T, g.TEXTURE_WRAP_R]) g.texParameteri(kind, side, g.CLAMP_TO_EDGE);
    for (const size of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(kind, size, smooth ? g.LINEAR : g.NEAREST);
  }

  /** A picture in float that can be drawn on and read again. The same name gives the same one, in the new size. */
  target(name: string, w: number, h: number): Target {
    const { g } = this;
    let t = this.targets.get(name);
    if (t && t.w === w && t.h === h) return t;
    t ??= { texture: g.createTexture()!, frame: g.createFramebuffer()!, w, h };
    [t.w, t.h] = [w, h];
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, t.texture);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, w, h, 0, g.RGBA, g.HALF_FLOAT, null);
    this.settle(g.TEXTURE_2D, true);
    g.bindFramebuffer(g.FRAMEBUFFER, t.frame);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t.texture, 0);
    g.bindTexture(g.TEXTURE_2D, this.base);
    this.targets.set(name, t);
    return t;
  }

  /** The picture to work on is at unit 0 again. */
  back() {
    this.g.activeTexture(this.g.TEXTURE0);
    this.g.bindTexture(this.g.TEXTURE_2D, this.base);
  }
  /** Goes on with what was drawn there. */
  from(t: Target) { this.base = t.texture; this.back(); }

  private pictures = new Map<number, WebGLTexture>();
  /** A canvas in another place, as a mask. */
  picture(unit: number, from: TexImageSource) {
    const { g } = this;
    const texture = this.pictures.get(unit) ?? g.createTexture()!;
    this.pictures.set(unit, texture);
    g.activeTexture(g.TEXTURE0 + unit);
    g.bindTexture(g.TEXTURE_2D, texture);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, from);
    this.settle(g.TEXTURE_2D, true);
    g.activeTexture(g.TEXTURE0);
  }

  bind(unit: number, t: Target) {
    const { g } = this;
    g.activeTexture(g.TEXTURE0 + unit);
    g.bindTexture(g.TEXTURE_2D, t.texture);
    g.activeTexture(g.TEXTURE0);
  }

  /** Puts a table on the card, or takes the one that is there. With `d` it is a cube, which the card mixes by itself. */
  table(unit: number, key: string, make: () => { w: number; h: number; d?: number; data: Float32Array }) {
    const { g } = this;
    const list = this.kept.get(unit) ?? new Map<string, WebGLTexture>();
    this.kept.set(unit, list);
    let texture = list.get(key);
    g.activeTexture(g.TEXTURE0 + unit);
    if (texture) {
      list.delete(key); // to the end of the list: used last
      g.bindTexture(unit === CUBE ? g.TEXTURE_3D : g.TEXTURE_2D, texture);
    } else {
      if (list.size < MOST_KEPT) texture = g.createTexture()!;
      else { // the one that was not used for the longest time gets the new content
        const [old] = list.keys();
        texture = list.get(old)!;
        list.delete(old);
      }
      const { w, h, d, data } = make();
      const kind = d ? g.TEXTURE_3D : g.TEXTURE_2D;
      g.bindTexture(kind, texture);
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      if (d) g.texImage3D(kind, 0, g.RGBA16F, w, h, d, 0, g.RGBA, g.FLOAT, data);
      else g.texImage2D(kind, 0, g.RGBA32F, w, h, 0, g.RGBA, g.FLOAT, data); // the shader mixes its values, so it needs no filter
      this.settle(kind, !!d);
    }
    list.set(key, texture);
    g.activeTexture(g.TEXTURE0);
  }

  /** Draws the whole picture with the program that is in use. Without a target: on the canvas. */
  draw(to: Target | null, w: number, h: number) {
    const { g } = this;
    g.bindFramebuffer(g.FRAMEBUFFER, to?.frame ?? null);
    g.viewport(0, 0, w, h);
    g.drawArrays(g.TRIANGLES, 0, 3);
    this.passes++;
  }
}
/** The place of the cube. It is the only one that is not flat. */
export const CUBE = 2;

let card: Card | null = null;
/** Null when this device has no card that can do it. */
export function useCard(): Card | null {
  if (card && !card.g.isContextLost()) return card;
  card = null;
  const g = document.createElement('canvas').getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false });
  if (!g || !(g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float'))) return null;
  return (card = new Card(g));
}
