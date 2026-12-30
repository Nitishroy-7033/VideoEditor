// The rules of gl-transitions.com: most of its files work here as they are.
uniform float bars; // = 8.0
vec4 transition(vec2 p) {
  return fract(p.y * bars) < progress ? getToColor(p) : getFromColor(p);
}
