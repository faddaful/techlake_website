// Full-screen pass: sky, the circuit standing on the far shore, and the lake
// surface reflecting both. One triangle covers the screen.

export const WATER_VERT = /* glsl */ `
attribute vec2 a;
varying vec2 v;
void main() { v = a; gl_Position = vec4(a, 0., 1.); }
`;

// R viewport px, T seconds, h horizon in clip space, F field of view,
// tr/tx/ts circuit strength, offset and scale, fl light of the finished screen,
// grow how far the circuit has risen, box the screen's rect on the far plane,
// rp ripples as (x, z, start time)
export const WATER_FRAG = /* glsl */ `
precision highp float;
varying vec2 v;
uniform vec2 R;
uniform float T, h, F, tr, tx, ts, fl, grow;
uniform vec4 box;
uniform vec3 rp[6];
const float D = 7.;

float seg(vec2 p, vec2 a, vec2 b) {
  vec2 q = p - a, d = b - a;
  return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.));
}

// a circuit line with a ring on top, like the logo
float trace(vec2 p, float x, float t, float j) {
  float d = seg(p, vec2(x, -.3), vec2(x, t * .5));
  d = min(d, seg(p, vec2(x, t * .5), vec2(x + j, t * .5 + abs(j))));
  d = min(d, seg(p, vec2(x + j, t * .5 + abs(j)), vec2(x + j, t - .13)));
  return min(d, abs(length(p - vec2(x + j, t)) - .13));
}

// things standing at the far plane
vec3 wall(vec2 q, float rf) {
  vec3 c = vec3(0.);
  if (tr > .01) {
    vec2 p = vec2((q.x - tx) / ts, q.y / ts);
    if (abs(p.x) < 3.2 && p.y < 4.6) {
      float g = grow;
      float d = trace(p, 0., 3.5 * g, 0.);
      d = min(d, trace(p, -.55, 2.7 * g, -.45 * g));
      d = min(d, trace(p, .55, 2.7 * g, .45 * g));
      d = min(d, trace(p, -1.1, 1.55 * g, -.75 * g));
      d = min(d, trace(p, 1.1, 1.55 * g, .75 * g));
      vec3 k = mix(vec3(.05, .5, .95), vec3(0., .95, .88), clamp(p.x * .3 + .5, 0., 1.));
      float m = tr * smoothstep(-.3, .1, q.y);
      c += k * (smoothstep(.055, .03, d) * 1.15 + .2 * exp(-d * 7.) + .1 * exp(-d * 2.2)) * m;
    }
  }
  if (fl * rf > .01) {
    vec2 e = abs(q - box.xy) - box.zw;
    float d = max(e.x, e.y);
    c += fl * vec3(.8, .92, .95) * (smoothstep(.5, -.6, d) * .5 * smoothstep(4.6, .2, q.y) + .05 * exp(-max(d, 0.) * 1.4));
  }
  return c;
}

float n1(float x) {
  float i = floor(x), f = fract(x);
  f = f * f * (3. - 2. * f);
  return mix(fract(sin(i * 91.7) * 4375.5), fract(sin((i + 1.) * 91.7) * 4375.5), f);
}

// s is the view slope (x/z, y/z); the dark band at the bottom is the far treeline
vec3 sky(vec2 s) {
  float y = max(s.y, 0.);
  vec3 c = mix(vec3(.03, .2, .33), vec3(.008, .043, .094), smoothstep(0., .42, y));
  c += vec3(0., .22, .27) * exp(-y * 13.) * (.35 + .65 * exp(-pow((s.x - .16) * 1.6, 2.)));
  float t = .018 + .03 * n1(s.x * 9.) + .022 * n1(s.x * 31.) * n1(s.x * 4. + 3.) + .012 * n1(s.x * 95.);
  t *= smoothstep(.02, .5, abs(s.x - .1) + .12);
  return mix(c, vec3(.006, .05, .085), smoothstep(t + .003, t - .003, s.y));
}

void main() {
  float A = R.x / R.y;
  vec3 r = vec3(v.x * A * F, (v.y - h) * F, 1.);
  vec3 c;
  if (r.y >= 0.) {
    c = sky(r.xy);
    vec2 g = floor(gl_FragCoord.xy / 3.);
    float st = fract(sin(dot(g, vec2(12.9, 78.2))) * 43758.5);
    // copy sits over the sky and a star can land behind any letter, so its brightness
    // is capped: --text-lead stays near 5:1 on the cap wherever the star falls
    float tw = step(.9988, st) * .4 * smoothstep(.08, .4, r.y) * (.6 + .4 * sin(T + st * 9e3));
    c = min(c + tw, max(c, vec3(.26, .32, .4)));
    c += wall(vec2(r.x * D, 1. + r.y * D), 0.);
  } else {
    float z = 1. / -r.y;
    vec2 P = vec2(r.x * z, z);
    vec2 w = P;
    // fine waves fade with distance or they shimmer
    float f = 1. / (1. + z * z * .018);
    vec2 n = vec2(0.);
    n += vec2(.25, 1.) * cos(dot(w, vec2(.5, 1.9)) + T * .9) * .026;
    n += vec2(-.7, 1.) * cos(dot(w, vec2(-1.9, 2.6)) + T * 1.2) * .018;
    n += vec2(.9, .8) * cos(dot(w, vec2(4.3, 3.9)) - T * 1.5) * .014 * f;
    n += vec2(-.4, 1.) * cos(dot(w, vec2(-3.1, 8.7)) + T * 2.1) * .013 * f;
    n += vec2(.6, 1.) * cos(dot(w, vec2(7.9, 13.)) - T * 2.6) * .01 * f;
    for (int i = 0; i < 6; i++) {
      float a = T - rp[i].z;
      if (a < 5.) {
        vec2 q = P - rp[i].xy;
        float l = length(q), k = l - a * 1.5;
        n += q / (l + .05) * sin(k * 9.) * exp(-k * k * 3. - a * .9) * .13;
      }
    }
    vec3 N = normalize(vec3(-n.x, 1., -n.y)), I = normalize(r), O = reflect(I, N);
    O.y = abs(O.y) + .002;
    float fr = .06 + .94 * pow(1. - max(dot(-I, N), 0.), 4.);
    vec3 s = sky(O.xy / max(O.z, .08));
    if (z < D && O.z > 0.) {
      float t = (D - z) / O.z;
      s += wall(vec2(P.x + O.x * t, O.y * t), 1.) * (.5 + .4 * z / D);
    }
    c = mix(vec3(.004, .045, .085), s, clamp(fr + .12, 0., 1.));
    c = mix(c, sky(vec2(r.x, .02)), smoothstep(14., 60., z) * .6);
    if (z > D) c += wall(vec2(r.x * D, 1. + r.y * D), 0.);
  }
  c *= 1. - .22 * dot(v * .8, v * .8);
  gl_FragColor = vec4(pow(c, vec3(.94)), 1.);
}
`;
