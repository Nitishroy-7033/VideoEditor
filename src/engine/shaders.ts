// What the graphics card does with each pixel. The order of the steps is the order of the lines in GRADE.
import { TABLE } from '../model/grade.ts';
import { LUMA } from '../model/light.ts';

const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; precision highp sampler3D;
in vec2 v; out vec4 color;
const vec3 LIGHT = vec3(${LUMA.join(', ')});
vec3 toLight(vec3 c) { return mix(c / 12.92, pow((max(c, 0.) + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 fromLight(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
`;

/** The picture of the file with the green screen taken out. `a` is how clear a pixel is, `dark` how dark the shadow is that falls there. */
const FILE = `
uniform sampler2D image; uniform vec3 key; uniform float near; uniform float soft; uniform float spill; uniform vec2 trim; uniform float shadow; uniform float keyed;
uniform float made; uniform sampler2D ready; uniform sampler2D wider; uniform float fill; uniform vec2 levels;
uniform float incoming; uniform sampler2D decode; uniform mat3 gamut;
// Only the color counts, not how bright it is, so shadows on the green go away too.
vec2 tone(vec3 c) { return vec2(dot(c, vec3(-.169, -.331, .5)), dot(c, vec3(.5, -.419, -.081))); }
// How much of a pixel belongs to the picture, and in y how dark the shadow is that falls on the key color there.
vec2 matte(vec2 place) {
  vec4 c = texture(image, place);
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
vec3 file(out float a, out float dark) {
  vec4 c = texture(image, v);
  a = c.a; dark = 0.;
  if (keyed > .5) {
    vec2 own = made > .5 ? texture(ready, v).rg : matte(v);
    a = own.x; dark = own.y;
    if (made < .5 && trim.x > 0.) for (int i = 0; i < 8; i++) { // the edge moves in: a pixel is as clear as the clearest one near it
      vec2 way = vec2(cos(float(i) * .7854), sin(float(i) * .7854)) * trim;
      a = min(a, min(matte(v + way).x, matte(v + way * .5).x));
    }
    // A small hole is closed when nearly everything around it belongs to the picture.
    if (made > .5 && fill > 0.) a = max(a, fill * smoothstep(.55, .8, texture(wider, v).r));
    a = clamp((a - levels.x) / max(.001, levels.y - levels.x), 0., 1.);
    if (key.g > key.r && key.g > key.b) c.g = min(c.g, mix(c.g, max(c.r, c.b), spill));
    else if (key.b > key.r && key.b > key.g) c.b = min(c.b, mix(c.b, max(c.r, c.g), spill));
  }
  if (incoming > .5) { // from the color space of the camera, over real light, to the one of the screen. Light above white stays
    for (int n = 0; n < 3; n++) {
      float at = clamp(c[n], 0., 1.) * ${TABLE - 1}.; int i = min(int(at), ${TABLE - 2});
      c[n] = mix(texelFetch(decode, ivec2(i, 0), 0).r, texelFetch(decode, ivec2(i + 1, 0), 0).r, at - float(i));
    }
    c.rgb = gamut * c.rgb;
    float least = min(c.r, min(c.g, c.b)); float y = dot(c.rgb, LIGHT);
    if (least < 0.) c.rgb = y <= 0. ? vec3(0.) : y + (c.rgb - y) * y / (y - least); // a color the screen cannot show moves to grey
    c.rgb = fromLight(c.rgb);
  }
  return c.rgb;
}
`;

/** Which colors "one color only" has chosen. */
const CHOICE = `
uniform vec4 which; uniform vec4 range;
vec3 toHsl(vec3 c) {
  float top = max(c.r, max(c.g, c.b)); float least = min(c.r, min(c.g, c.b)); float d = top - least; float sum = top + least;
  if (d < .0005) return vec3(0., 0., sum * .5);
  float h = top == c.r ? (c.g - c.b) / d + 6. : top == c.g ? (c.b - c.r) / d + 2. : (c.r - c.g) / d + 4.;
  return vec3(fract(h / 6.), min(1., d / max(.0005, 1. - abs(sum - 1.))), sum * .5);
}
// How much a color belongs to the chosen ones. The soft edge lies outside of them.
float chosen(vec3 c) {
  vec3 h = toHsl(clamp(c, 0., 1.));
  float s = max(.001, which.z);
  float far = abs(fract(h.x - which.x + .5) - .5);
  float a = which.y >= .5 ? 1. : 1. - smoothstep(which.y, which.y + s * .25, far);
  a *= smoothstep(range.x - s * .5, range.x, h.y) * (1. - smoothstep(range.y, range.y + s * .5, h.y));
  return a * smoothstep(range.z - s * .5, range.z, h.z) * (1. - smoothstep(range.w, range.w + s * .5, h.z));
}
`;

/** What the green screen leaves, as a picture of its own, so it can be made soft and its holes can be closed. */
export const MATTE = `${HEAD}${FILE}
void main() { float a; float dark; file(a, dark); color = vec4(a, dark, 0., 1.); }`;
/** The chosen area as a picture of its own, so it can be cleaned and made soft. */
export const CHOSEN = `${HEAD}${FILE}${CHOICE}
void main() { float a; float dark; color = vec4(vec3(chosen(file(a, dark))), 1.); }`;
/** After a small blur: single dots are too weak to stay, and small holes are full enough to close. */
export const CLEAN = `${HEAD}
uniform sampler2D image;
void main() { color = vec4(vec3(smoothstep(.3, .7, texture(image, v).r)), 1.); }`;

/** The file as real light, for the steps that look at the pixels around. The shadow on a green screen is black with its own alpha. */
export const OPEN = `${HEAD}${FILE}
void main() {
  float a; float dark;
  vec3 c = file(a, dark);
  color = vec4(toLight(c) * a, a + (1. - a) * dark);
}`;

/** The bright part of the opened picture. `stop`: how much brighter it is made later. */
export const GLOW = `${HEAD}
uniform sampler2D image; uniform float stop;
void main() { vec4 c = texture(image, v); color = vec4(min(c.rgb, 16.) * smoothstep(.5, 1.1, dot(c.rgb, LIGHT) * stop), c.a); }`;

/** Half as large. Each new pixel is the middle of four. */
export const HALF = `${HEAD}
uniform sampler2D image;
void main() { color = texture(image, v); }`;

/** A soft picture in one direction. Two pixels are read at once, between them, so it needs half as many steps. */
export const BLUR = `${HEAD}
uniform sampler2D image; uniform vec2 way; uniform float wide;
void main() {
  vec4 sum = texture(image, v); float all = 1.;
  for (float i = 1.; i <= 32.; i += 2.) {
    if (i > wide * 3.) break;
    float a = exp(-.5 * i * i / (wide * wide)); float b = exp(-.5 * (i + 1.) * (i + 1.) / (wide * wide));
    vec2 to = way * (i + b / (a + b));
    sum += (texture(image, v + to) + texture(image, v - to)) * (a + b);
    all += 2. * (a + b);
  }
  color = sum / all;
}`;

export const GRADE = `${HEAD}${FILE}${CHOICE}
uniform float opened; uniform sampler2D open; uniform sampler2D around; uniform float sharp;
uniform float lit; uniform mat3 white; uniform float bright; uniform float contrast; uniform float pivot;
uniform vec3 lift; uniform vec3 gamma; uniform vec3 gain; uniform vec3 offset; uniform float logged;
uniform sampler2D table; uniform float baked; uniform float saturation; uniform float vibrance; uniform mat3 hue; uniform float grey;
uniform float only; uniform vec3 to; uniform float picked; uniform sampler2D area; uniform float turned;
uniform float toned; uniform vec3 toneDark; uniform vec3 toneMid; uniform vec3 toneLight; uniform vec3 toneAll; uniform vec2 toneAt;
uniform mat3 filterBy; uniform vec3 filterAdd;
uniform sampler3D cube; uniform sampler2D line; uniform float lut; uniform float size; uniform float amount; uniform vec3 low; uniform vec3 high;
uniform float dither; uniform float stage; uniform float matted;
uniform vec2 knee; uniform float glows; uniform vec3 glow; uniform float stop; uniform sampler2D halo; uniform sampler2D bloom; uniform sampler2D mist;
uniform vec4 film; uniform vec3 grain; uniform vec2 full;
uniform float masked; uniform sampler2D cut; uniform float much;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = p - i; f *= f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y) - .5;
}
vec3 rolled(vec3 c) {
  vec3 t = max(c - knee.x, 0.) / (1. - knee.x); float w = (knee.y - knee.x) / (1. - knee.x);
  return mix(c, knee.x + (1. - knee.x) * t * (1. + t / (w * w)) / (1. + t), step(knee.x, c));
}
vec4 read(float x, int row) {
  float at = clamp(x, 0., 1.) * ${TABLE - 1}.;
  int i = min(int(at), ${TABLE - 2});
  return mix(texelFetch(table, ivec2(i, row), 0), texelFetch(table, ivec2(i + 1, row), 0), at - float(i));
}
// Light above white and below black goes on as steep as the curve ends. So a curve can bring back what the exposure pushed out.
float curved(float x, int row, int c) {
  float y = read(x, row)[c];
  if (x > 1.) y += (x - 1.) * (y - read(1. - 1. / ${TABLE - 1}., row)[c]) * ${TABLE - 1}.;
  else if (x < 0.) y += x * (read(1. / ${TABLE - 1}., row)[c] - y) * ${TABLE - 1}.;
  return y;
}
vec3 curve(vec3 c, int row) { return vec3(curved(c.r, row, 0), curved(c.g, row, 1), curved(c.b, row, 2)); }
vec3 fromHsl(vec3 c) {
  vec3 k = clamp(abs(mod(c.x * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.);
  return c.z + c.y * (k - .5) * (1. - abs(2. * c.z - 1.));
}
// Another hue, saturation and light. by: from -1 to 1 each, the hue in turns. Light above white keeps its strength.
vec3 moved(vec3 c, vec3 by, float up) {
  c = max(c, 0.);
  float over = max(1., max(c.r, max(c.g, c.b)));
  vec3 h = toHsl(c / over);
  h = vec3(h.x + by.x, clamp(h.y * (1. + by.y), 0., 1.), h.z + (by.z > 0. ? 1. - h.z : h.z) * by.z * up);
  return fromHsl(h) * over;
}
vec3 look(vec3 c) {
  c = clamp((c - low) / (high - low), 0., 1.) * (size - 1.);
  if (lut > 1.5) return texture(cube, (c + .5) / size).rgb;
  vec3 y;
  for (int n = 0; n < 3; n++) {
    int i = min(int(c[n]), int(size) - 2);
    y[n] = mix(texelFetch(line, ivec2(i, 0), 0)[n], texelFetch(line, ivec2(i + 1, 0), 0)[n], c[n] - float(i));
  }
  return y;
}
void finish(vec3 c, float a, float dark) {
  if (stage > .5) { float all = a + (1. - a) * dark; color = vec4(clamp(c, 0., 1.) * a / max(.0001, all), all); return; } // another part of the grade follows
  c = clamp(c, 0., 1.) * a;
  // Half a step of noise before the picture is rounded to 8 bits, so a soft sky has no bands. A value that is exact already stays.
  float grains = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  float whole = a + (1. - a) * dark; // the shadow is black
  // It is rounded here, because cards round a little differently.
  if (dither > .5) c = min(floor(c * 255. + .5 + grains * .98) / 255., whole);
  color = vec4(c, whole);
}
void main() {
  float a; float dark = 0.;
  vec3 c; vec3 light;
  // 1. The file as real light, and what looks at the pixels around: soft or sharp.
  if (opened > .5) {
    vec4 own = texture(open, v);
    a = own.a;
    light = own.rgb / max(.0001, a);
    if (sharp > 0.) {
      vec4 near = texture(around, v);
      float y = dot(light, LIGHT);
      light = max(light + sharp * (y - dot(near.rgb, LIGHT) / max(.0001, near.a)), 0.); // only how bright it is, so edges get no color
    }
    c = fromLight(light);
  } else {
    c = file(a, dark);
    light = toLight(c);
  }
  if (matted > .5) { color = vec4(vec3(a), 1.); return; }
  vec3 first = c;
  // Chosen from the colors of the file, so a change of the others does not change the choice.
  float part = only < .5 ? 0. : picked > .5 ? texture(area, v).r : chosen(c);
  if (only > .5 && turned > .5) part = 1. - part;
  if (only > 2.5) { finish(vec3(part), a, dark); return; }
  if (only > 1.5) { finish(mix(vec3(dot(c, LIGHT) * .3 + .08), c, part), a, dark); return; }
  if (grey > .5) { finish(read(dot(c, LIGHT), 1).rgb, a, dark); return; }
  // 2. White balance and exposure, on real light.
  if (lit > .5 || glows > .5 || knee.y > 1.) { // else the way there and back would only cost exactness
    if (glows > .5) { // what bright light does in the lens and in the film
      vec4 near = texture(halo, v);
      light = mix(light, texture(mist, v).rgb / max(.0001, a), glow.z * .4);
      vec3 own = light * smoothstep(.5, 1.1, dot(light, LIGHT) * stop);
      light += max(near.rgb - own, 0.) * vec3(1., .26, .06) * glow.x * 1.4 + texture(bloom, v).rgb * glow.y * .7;
    }
    light = white * light;
    if (knee.y > 1.) light = rolled(light);
    c = fromLight(light);
  }
  // 3. How bright the parts are.
  c = (c * bright - pivot) * contrast + pivot;
  if (baked > .5) c = curve(c, 0);
  // 4. The wheels.
  c += offset;
  if (logged > .5) {
    float y = dot(c, LIGHT);
    float under = 1. - smoothstep(.15, .45, y); float over = smoothstep(.55, .85, y);
    c += lift * under + gamma * (1. - under - over) + gain * over;
  } else {
    c *= gain;
    c += lift * max(1. - c, 0.);
    if (gamma != vec3(1.)) c = mix(c, pow(max(c, 0.), 1. / gamma), step(0., c));
  }
  // 5. The curves.
  if (baked > .5) c = curve(c, 1);
  // 6. The strength of the colors, and their hue.
  c = mix(vec3(dot(c, LIGHT)), c, saturation);
  if (vibrance != 0.) {
    float strong = clamp(max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)), 0., 1.);
    c = mix(vec3(dot(c, LIGHT)), c, 1. + vibrance * (1. - strong) * (vibrance > 0. ? 1. : .9));
  }
  c = hue * c;
  if (baked > 1.5) {
    vec3 h = toHsl(clamp(c, 0., 1.));
    // Grey has no color, so nothing may happen to it.
    vec3 by = read(h.x, 2).rgb - .5;
    float y = dot(c, LIGHT);
    by += vec3(read(y, 2).a - .5, read(y, 0).a + read(h.y, 1).a - 1., 0.);
    c = moved(c, by * vec3(2. / 6., 2., 2.) * smoothstep(.02, .2, h.y), .6);
  }
  // 7. One color only.
  if (part > 0.) c = moved(c, to * part, .7);
  // 8. Split toning. Black and white get less of it than the middle.
  if (toned > .5) {
    float y = clamp(dot(c, LIGHT), 0., 1.);
    float up = smoothstep(toneAt.x - toneAt.y, toneAt.x + toneAt.y, y);
    c += (toneDark * (1. - up) + toneMid * 4. * up * (1. - up) + toneLight * up + toneAll) * (.3 + 2.8 * y * (1. - y));
  }
  // 9. The looks: the ready filter, then the LUT.
  c = filterBy * c + filterAdd;
  if (lut > .5) c = mix(c, look(c), amount);
  // 10. Film: the print, silver that stays in it, age, the corners and the grain.
  if (film != vec4(0.) || grain.x > 0.) {
    vec3 h = clamp(c, 0., 1.);
    c = mix(c, h * h * (3. - 2. * h), film.x * .6);
    float y = clamp(dot(c, LIGHT), 0., 1.);
    vec3 silver = y < .5 ? 2. * c * y : 1. - 2. * (1. - c) * (1. - y);
    c = mix(c, mix(vec3(dot(silver, LIGHT)), silver, .5), film.y);
    c = c * (1. - .2 * film.z) + .11 * film.z;
    if (film.w > 0.) { vec2 far = (v - .5) * full / length(full) * 2.; c *= 1. - film.w * .85 * smoothstep(.35, 1.1, length(far)); }
    if (grain.x > 0.) {
      vec2 at = v * full / grain.y + grain.z * vec2(37.17, 91.53);
      y = clamp(dot(c, LIGHT), 0., 1.);
      c += (noise(at) + .6 * noise(at * 2.03 + 17.)) * grain.x * .28 * (.25 + 3. * y * (1. - y));
    }
  }
  c = clamp(c, 0., 1.); // so half as strong is half of what is seen
  if (masked > .5) c = mix(first, c, texture(cut, v).a * much); else if (much < 1.) c = mix(first, c, much);
  finish(c, a, dark);
}`;

/* ---------- Effects ---------- */

/** The bright part of a picture, in real light. */
export const BRIGHT = `${HEAD}
uniform sampler2D image; uniform float from;
void main() {
  vec4 c = texture(image, v);
  float much = smoothstep(from - .12, from + .12, dot(c.rgb, LIGHT));
  color = vec4(toLight(c.rgb) * c.a * much, 1.);
}`;

/** How bright each part is, as how clear it is. */
export const BRIGHTNESS = `${HEAD}
uniform sampler2D image;
void main() { vec4 c = texture(image, v); color = vec4(0., 0., 0., dot(c.rgb, LIGHT) * c.a); }`;

/** Places go from the left top corner, 0 to 1. Lengths are parts of the shorter side, so an effect looks the same in every size and shape. */
export const EFFECT = `${HEAD}
uniform sampler2D image; uniform sampler2D around;
uniform float a; uniform vec2 full; uniform vec2 pixel; uniform float px; uniform float time;
uniform vec2 place; uniform float size; uniform float angle; uniform float bend; uniform float fringe; uniform float dark;
vec2 here() { return vec2(v.x, 1. - v.y); }
vec4 raw(vec2 p) { return texture(image, vec2(p.x, 1. - p.y)); }
vec4 at(vec2 p) { vec4 c = raw(p); return vec4(c.rgb * c.a, c.a); }
vec2 turned(vec2 d, float t) { float s = sin(t); float c = cos(t); return vec2(d.x * c - d.y * s, d.x * s + d.y * c); }
float grey(vec2 p) { vec4 c = at(p); return dot(c.rgb, LIGHT); }
`;
/** The picture seen from another side. Its edge is smooth, about one pixel wide. */
export const BENT = `${EFFECT}
uniform mat3 grid;
void main() {
  vec3 p = grid * vec3(here(), 1.);
  vec2 q = p.xy / p.z;
  vec2 one = max(fwidth(q), 1e-6);
  vec2 edge = clamp(min(q, 1. - q) / one + .5, 0., 1.);
  color = p.z <= 0. ? vec4(0.) : at(q) * edge.x * edge.y;
}`;
const bent = (code: string) => `${EFFECT}
void main() { vec2 d = (here() - place) * full; float r = length(d); ${code} color = at(place + d / full); }`;
/** `c` is the pixel, `to` what it becomes at full strength. */
const redrawn = (code: string) => `${EFFECT}
void main() { vec2 p = here(); vec4 c = raw(p); vec3 to = c.rgb; ${code} vec3 made = mix(c.rgb, to, a); color = vec4(made * c.a, c.a); }`;

export const FX: Record<string, string> = {
  // Green screen: one color becomes see-through, and its light on hair and shoulders is taken out.
  key: `${EFFECT}
vec2 tone(vec3 c) { return vec2(dot(c, vec3(-.1146, -.3854, .5)), dot(c, vec3(.5, -.4542, -.0458))); }
vec3 wall(float h) { return clamp(abs(mod(h / 60. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.); }
void main() {
  vec4 c = raw(here());
  vec2 k = normalize(tone(wall(degrees(angle))));
  vec2 t = tone(c.rgb);
  float amount = dot(t, k) - abs(t.x * k.y - t.y * k.x);
  float begin = mix(.3, .01, size);
  float gone = smoothstep(begin, begin + .01 + bend * .2, amount) * a;
  float extra = max(0., amount) * dark * a;
  t -= k * extra;
  float y = dot(c.rgb, LIGHT);
  vec3 clean = extra > 0. ? vec3(y + 1.5748 * t.y, y - .1873 * t.x - .4681 * t.y, y + 1.8556 * t.x) : c.rgb;
  float solid = c.a * (1. - gone);
  color = vec4(clamp(clean, 0., 1.) * solid, solid);
}`,
  dirblur: `${EFFECT}
void main() { vec2 way = vec2(cos(angle), sin(angle)) * a * .15 / full; vec4 sum = vec4(0.); for (int i = -32; i <= 32; i++) sum += at(here() + way * float(i) / 64.); color = sum / 65.; }`,
  spinblur: `${EFFECT}
void main() { vec2 d = (here() - place) * full; vec4 sum = vec4(0.); for (int i = -32; i <= 32; i++) sum += at(place + turned(d, a * .35 * float(i) / 64.) / full); color = sum / 65.; }`,
  twirl: bent('float k = max(0., 1. - r / max(.001, size)); d = turned(d, a * 4. * k * k);'),
  bulge: bent('float k = max(0., 1. - r * r / max(.000001, size * size)); d *= 1. - .7 * a * k * k;'),
  pinch: bent('float k = max(0., 1. - r * r / max(.000001, size * size)); d *= 1. + 1.2 * a * k * k;'),
  ripple: bent('d += d / max(.0001, r) * sin(r * 6.2832 / max(.005, size) - time * 4.) * a * .03;'),
  posterize: `${EFFECT}
void main() { vec4 c = raw(here()); float n = floor(mix(16., 2., a) + .5) - 1.; color = vec4(floor(c.rgb * n + .5) / n * c.a, c.a); }`,
  edges: redrawn(`vec2 s = pixel * max(1., 1.5 * px);
    float q = grey(p - s); float w = grey(p + vec2(0., -s.y)); float e = grey(p + vec2(s.x, -s.y));
    float l = grey(p - vec2(s.x, 0.)); float g = grey(p + vec2(s.x, 0.));
    float y = grey(p + vec2(-s.x, s.y)); float x = grey(p + vec2(0., s.y)); float z = grey(p + s);
    to = vec3(clamp(length(vec2(e + 2. * g + z - q - 2. * l - y, y + 2. * x + z - q - 2. * w - e)), 0., 1.));`),
  emboss: redrawn(`vec2 s = vec2(cos(angle), sin(angle)) * pixel * max(1., 1.5 * px);
    to = vec3(clamp(.5 + 2. * (grey(p + s) - grey(p - s)), 0., 1.));`),
  halftone: redrawn(`float cell = max(2., size * px); vec2 q = turned(p / pixel, angle) / cell;
    float far = length(fract(q) - .5); vec2 middle = turned((floor(q) + .5) * cell, -angle) * pixel;
    float ink = sqrt(1. - clamp(grey(middle), 0., 1.)) * .75; float e = .7 / cell;
    to = vec3(smoothstep(ink - e, ink + e, far));`),
  bloom: `${EFFECT}
void main() { vec4 c = raw(here()); vec3 light = texture(around, v).rgb * a * 1.6; float more = max(light.r, max(light.g, light.b));
  color = vec4(clamp(fromLight(toLight(c.rgb) * c.a + light), 0., 1.), clamp(max(c.a, fromLight(vec3(more)).r), 0., 1.)); }`,
  // Seen from the middle, with 1 in the corners. Straightening never reads outside of the picture.
  lensfix: `${EFFECT}
vec2 from(vec2 q, float k) { q *= k; return .5 + q * length(full) * .5 / full; }
void main() {
  vec2 q = (here() - .5) * full / (length(full) * .5); float r = dot(q, q); float b = bend * a;
  float s = b >= 0. ? 1. - .3 * b * r : (1. - .3 * b * r) / (1. - .3 * b);
  float f = fringe * a * .008;
  vec4 c = at(from(q, s)); vec4 red = at(from(q, s * (1. - f))); vec4 blue = at(from(q, s * (1. + f)));
  color = vec4(min(vec3(red.r, c.g, blue.b) * (1. + dark * a * r), c.a), c.a);
}`,
};
