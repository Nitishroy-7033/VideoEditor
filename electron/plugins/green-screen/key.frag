// The color of a pixel without its brightness: blue and red difference, as video keeps it.
vec2 tone(vec3 c) { return vec2(dot(c, vec3(-.1146, -.3854, .5)), dot(c, vec3(.5, -.4542, -.0458))); }
vec3 wall(float h) { return clamp(abs(mod(h / 60. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.); }

void main() {
  vec2 p = here();
  vec4 c = raw(p);
  vec2 k = normalize(tone(wall(hue)));
  vec2 t = tone(c.rgb);
  float along = dot(t, k);                    // how much of the color of the wall is in it
  float across = abs(t.x * k.y - t.y * k.x);  // how far it is from that color
  float amount = along - across;
  float begin = mix(.3, .01, reach / 100.);
  float gone = smoothstep(begin, begin + .01 + edge / 100. * .2, amount) * a;

  // The light of the wall on hair and shoulders: its color is taken out, the brightness stays.
  float extra = max(0., amount) * spill / 100. * a;
  t -= k * extra;
  float y = dot(c.rgb, LIGHT);
  vec3 clean = extra > 0. ? vec3(y + 1.5748 * t.y, y - .1873 * t.x - .4681 * t.y, y + 1.8556 * t.x) : c.rgb;
  float solid = c.a * (1. - gone);
  color = vec4(clamp(clean, 0., 1.) * solid, solid);
}
