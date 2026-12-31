// The points of light. Each has three homes: under the water (a), a cluster
// beside the screen (b) and a spot on the outline of a part of the app (c).
// u lifts them out of the water, w pulls them onto the outline.

export const POINTS_VERT = /* glsl */ `
attribute vec3 a;
attribute vec2 b, c;
attribute float s;
uniform vec2 R;
uniform float T, h, F, u, w, al, px;
varying vec3 k;

float e(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }

void main() {
  vec3 p = a;
  p.x += sin(T * .23 + s * 40.) * .22;
  p.y += sin(T * .5 + s * 70.) * .09;
  p.z += cos(T * .19 + s * 55.) * .2;
  vec2 A = vec2(p.x / (p.z * F * R.x / R.y), h + (p.y - 1.) / (p.z * F));
  // s staggers each point so they don't all leave the water at once
  float d = s * .4;
  float ey = e((u - d) / .5), ex = e((u - d - .12) / .48);
  vec2 B = b + vec2(sin(T * .8 + s * 60.), cos(T * .7 + s * 90.)) * .006 * (1. - w);
  vec2 q = vec2(mix(A.x, B.x, ex), mix(A.y, B.y, ey));
  float g = e((w - s * .45) / .55);
  q = mix(q, c, g);
  gl_Position = vec4(q, 0., 1.);
  float near = clamp(5. / p.z, .5, 2.6);
  gl_PointSize = px * mix(near * 2.1, mix(2.6, 1.9, g), ey);
  float tw = .55 + .45 * sin(T * 1.3 + s * 200.);
  k = mix(vec3(0., .42, .55) * tw * .9, mix(vec3(.1, .55, .95), vec3(0., .9, .85), fract(s * 7.)), ey) * al;
}
`;

export const POINTS_FRAG = /* glsl */ `
precision mediump float;
varying vec3 k;
void main() {
  float d = length(gl_PointCoord - .5);
  gl_FragColor = vec4(k * smoothstep(.5, .12, d), 1.);
}
`;
