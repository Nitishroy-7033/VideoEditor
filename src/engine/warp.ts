// Effects that bend the picture or its colors. Every pixel comes from another place, so this runs on the graphics card.
const VERTEX = `attribute vec2 p; varying vec2 v; void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `precision highp float;
varying vec2 v; uniform sampler2D image; uniform float amount; uniform float kind; uniform float ratio;
void main() {
  vec2 d = (v - .5) * vec2(ratio, 1.);
  float far = length(vec2(ratio, 1.)) * .5;
  float r = length(d) / far;
  if (kind < .5) { // fisheye: the middle comes closer, the corners stay
    float k = 1. - .62 * amount * (1. - r * r);
    vec4 c = texture2D(image, .5 + (v - .5) * k);
    gl_FragColor = vec4(c.rgb * c.a, c.a);
  } else { // a cheap lens: colors part towards the edges
    vec2 s = (v - .5) * r * amount * .06;
    vec4 a = texture2D(image, v - s), b = texture2D(image, v), c = texture2D(image, v + s);
    gl_FragColor = vec4(a.r * a.a, b.g * b.a, c.b * c.a, max(b.a, max(a.a, c.a)));
  }
}`;

let gl: WebGLRenderingContext | null = null;
let at: Record<string, WebGLUniformLocation | null> = {};

function start(): WebGLRenderingContext | null {
  if (gl && !gl.isContextLost()) return gl;
  gl = document.createElement('canvas').getContext('webgl', { antialias: false });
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
  at = Object.fromEntries(['amount', 'kind', 'ratio'].map((n) => [n, g.getUniformLocation(program, n)]));
  g.bindTexture(g.TEXTURE_2D, g.createTexture());
  for (const side of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, side, g.CLAMP_TO_EDGE);
  for (const size of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, size, g.LINEAR);
  g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
  return g;
}

/** The same canvas every time: draw it before the next call. Null when there is no graphics card to use. */
export function warp(source: HTMLCanvasElement, kind: 'fisheye' | 'lens', amount: number): HTMLCanvasElement | null {
  const g = start();
  if (!g) return null;
  const canvas = g.canvas as HTMLCanvasElement;
  const { width, height } = source;
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  g.viewport(0, 0, width, height);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, source);
  g.uniform1f(at.amount, amount);
  g.uniform1f(at.kind, kind === 'fisheye' ? 0 : 1);
  g.uniform1f(at.ratio, width / height);
  g.drawArrays(g.TRIANGLES, 0, 3);
  return canvas;
}
