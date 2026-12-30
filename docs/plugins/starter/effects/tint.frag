void main() {
  vec4 c = raw(here());                       // the pixel here, its colors from 0 to 1
  vec3 to = c.rgb * (1. + vec3(.3, 0., -.3) * warm / 100.);
  vec3 made = mix(c.rgb, to, a);              // `a` is the strength from 0 to 1
  color = vec4(clamp(made, 0., 1.) * c.a, c.a);
}
