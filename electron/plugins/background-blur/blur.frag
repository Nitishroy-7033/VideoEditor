const int POINTS = 24;

void main() {
  vec2 p = here();
  vec4 sharp = raw(p);
  float who = person(p);
  if (who > .995) { color = vec4(sharp.rgb * sharp.a, sharp.a); return; }

  // Points on a spiral, spread evenly over a circle. People count less, so they do not glow into the background.
  float wide = a * 48. * px;
  vec4 sum = vec4(sharp.rgb, 1.) * .02;
  for (int i = 0; i < POINTS; i++) {
    float r = sqrt((float(i) + .5) / float(POINTS)) * wide;
    float t = float(i) * 2.39996;
    vec2 q = clamp(p + vec2(cos(t), sin(t)) * r * pixel, 0., 1.);
    sum += vec4(raw(q).rgb, 1.) * (1.02 - person(q));
  }
  vec3 behind = sum.rgb / sum.a * (1. - darker / 100. * .8);
  color = vec4(mix(behind, sharp.rgb, who) * sharp.a, sharp.a);
}
