// The studio: a sheet of colored paper, one big softbox, one strip light. All lighting is worked out in camera
// space, so turning the globe turns the globe and the lamps stay where the photographer put them.
export const studio = /* glsl */ `
uniform vec3 uPaper, uDeep;
float box(vec2 p, vec2 half_, float soft) {
  vec2 d = smoothstep(half_ + soft, half_ - soft, abs(p));
  return d.x * d.y;
}
vec3 env(vec3 d) {
  vec3 c = mix(uDeep * .35, uPaper * 1.05, smoothstep(-.9, .7, d.y + d.z * .25));
  vec3 a = normalize(vec3(-.55, .68, .48));                       // softbox, up and to the left
  vec3 ax = normalize(cross(vec3(0., 1., 0.), a)), ay = cross(a, ax);
  if (dot(d, a) > 0.) c += vec3(1., .985, .96) * 2.6 * box(vec2(dot(d, ax), dot(d, ay)) / dot(d, a), vec2(.4, .28), .07);
  vec3 b = normalize(vec3(.93, .12, .1));                         // strip light, right edge
  vec3 bx = normalize(cross(vec3(0., 1., 0.), b)), by = cross(b, bx);
  if (dot(d, b) > 0.) c += vec3(1., .93, .9) * 1.1 * box(vec2(dot(d, bx), dot(d, by)) / dot(d, b), vec2(.07, .75), .03);
  return c;
}
const vec3 KEY = vec3(-.5316, .6573, .5340);
vec3 milk(vec3 n, vec3 v) {
  float l = dot(n, KEY);
  float wrap = clamp((l + .45) / 1.45, 0., 1.);
  vec3 body = mix(uDeep * .55 + vec3(.13, .1, .11), vec3(.97, .955, .93), smoothstep(0., .8, wrap));
  body += uPaper * .16 * smoothstep(.1, -.8, n.y);                // paper color bouncing up from below
  float f = .035 + .75 * pow(1. - clamp(dot(n, v), 0., 1.), 4.);
  return mix(body, env(reflect(-v, n)), f);
}
vec3 lacquer(vec3 n, vec3 v, vec3 base) {
  float l = clamp((dot(n, KEY) + .3) / 1.3, 0., 1.);
  float f = .036 + .6 * pow(1. - clamp(dot(n, v), 0., 1.), 4.5);
  return base * (.16 + .95 * l) + env(reflect(-v, n)) * f;
}
vec3 finish(vec3 c) {
  c = c / (1. + max(vec3(0.), c - .8) * .55);
  return pow(clamp(c, 0., 1.), vec3(1. / 2.2));
}
`;

export const paper = {
  vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 1., 1.); }',
  fragmentShader: /* glsl */ `${studio}
varying vec2 vP; uniform float uAspect;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = vP * vec2(max(uAspect, 1.), max(1. / uAspect, 1.));
  float glow = exp(-dot(p - vec2(-.25, .3), p - vec2(-.25, .3)) * .55);
  vec3 c = mix(uDeep, uPaper, glow);
  gl_FragColor = vec4(finish(c) + (hash(gl_FragCoord.xy) - .5) * .022, 1.);
}`,
};

export const globe = {
  vertexShader: /* glsl */ `
varying vec3 vV, vW;
void main() { vW = normalize(position); vec4 m = modelViewMatrix * vec4(position, 1.); vV = -m.xyz; gl_Position = projectionMatrix * m; }`,
  fragmentShader: /* glsl */ `${studio}
uniform sampler2D uLand; uniform vec3 uLacquer;
varying vec3 vV, vW;
const float PI = 3.14159265;
void main() {
  vec3 w = normalize(vW);
  vec2 uv = vec2(atan(-w.z, w.x) / (2. * PI) + .5, asin(clamp(w.y, -1., 1.)) / PI + .5);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x = fract(dx.x + .5) - .5; dy.x = fract(dy.x + .5) - .5;     // no seam where the map wraps around
  #define AT(o) textureGrad(uLand, uv + (o), dx, dy).rg
  vec2 here = AT(vec2(0.));
  float e = max(length(dx) + length(dy), 1. / 4096.) * 1.2;
  float c = max(sqrt(1. - w.y * w.y), .08);
  // The swell is so gentle that neighboring texels are often equal, so its slope is read over a longer reach.
  float far_ = max(e, 9. / 4096.);
  #define SLOPE(ch, r) vec2(AT(vec2(r / c, 0.)).ch - AT(vec2(-r / c, 0.)).ch, AT(vec2(0., r * 2.)).ch - AT(vec2(0., -r * 2.)).ch) / (4. * r * PI)
  vec2 lip = SLOPE(r, e), swell = SLOPE(g, far_);
  vec2 gx = vec2(lip.x, swell.x), gy = vec2(lip.y, swell.y);
  vec3 east = normalize(vec3(w.z, 0., -w.x) * -1. + vec3(1e-6, 0., 0.)), north = cross(w, east);
  north *= sign(north.y + 1e-6);
  float land = smoothstep(.42, .58, here.r);
  // The land bulges like thick enamel; the milk climbs a little way up its edge.
  vec2 k = mix(vec2(-.0042, -.004), vec2(.0062, .012), land);
  vec3 bump = (east * (gx.r * k.x + gx.g * k.y) + north * (gy.r * k.x + gy.g * k.y));
  float steep = length(bump); bump *= min(1., 1.1 / max(steep, 1e-4));
  vec3 n = normalize(mat3(viewMatrix) * normalize(w - bump)), v = normalize(vV);
  vec3 col = mix(milk(n, v), lacquer(n, v, uLacquer), land);
  col *= 1. - .3 * (1. - land) * smoothstep(.08, .42, here.r);    // contact shadow where milk meets land
  gl_FragColor = vec4(finish(col), 1.);
}`,
};

export const drop = {
  vertexShader: /* glsl */ `
attribute vec3 aPos, aDir; attribute vec4 aLook; // size, ink, alpha, wobble phase
varying vec3 vN, vV; varying vec2 vLook;
void main() {
  vec3 z = normalize(aDir), x = normalize(cross(abs(z.y) > .95 ? vec3(1., 0., 0.) : vec3(0., 1., 0.), z)), y = cross(z, x);
  float s = 1. + .13 * sin(aLook.w);                               // a freed drop breathes between egg and bun
  vec3 k = vec3(1. / sqrt(s), 1. / sqrt(s), s * 1.12);
  float tail = 1. - .28 * smoothstep(0., -1., position.z);
  vec3 p = position * k * vec3(tail, tail, 1.), n = normalize(normal / k);
  mat3 m = mat3(x, y, z);
  vec4 q = modelViewMatrix * vec4(aPos + m * p * aLook.x, 1.);
  vN = normalMatrix * (m * n); vV = -q.xyz; vLook = aLook.yz;
  gl_Position = projectionMatrix * q;
}`,
  fragmentShader: /* glsl */ `${studio}
varying vec3 vN, vV; varying vec2 vLook;
void main() {
  vec3 n = normalize(vN), v = normalize(vV);
  vec3 c = mix(milk(n, v), lacquer(n, v, vec3(.012, .01, .014)), vLook.x);
  float rim = pow(1. - clamp(dot(n, v), 0., 1.), 2.5);
  c = mix(c, uDeep * .5, rim * .55 * (1. - vLook.x));             // a dark edge keeps milk readable over milk
  gl_FragColor = vec4(finish(c), vLook.y);
}`,
};

export const shade = {
  vertexShader: /* glsl */ `
attribute vec3 aPos, aLook; varying vec2 vP; varying vec2 vA; // size, strength, ripples or shadow
void main() {
  vec3 z = normalize(aPos), x = normalize(cross(abs(z.y) > .95 ? vec3(1., 0., 0.) : vec3(0., 1., 0.), z)), y = cross(z, x);
  vP = position.xy; vA = aLook.yz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(normalize(aPos + (x * position.x + y * position.y) * aLook.x) * 1.0012, 1.);
}`,
  fragmentShader: /* glsl */ `uniform vec3 uDeep; uniform float uTime; varying vec2 vP; varying vec2 vA;
void main() {
  float r = length(vP), fade = smoothstep(1., .15, r);
  float wave = sin(r * 21. - uTime * 5.);
  vec4 ripple = vec4(mix(uDeep * .6, vec3(1.), step(0., wave)), vA.x * fade * abs(wave));
  gl_FragColor = mix(vec4(uDeep * .12, vA.x * smoothstep(1., .1, r)), ripple, vA.y);
}`,
};

// The way each request travels: a lacquer-colored cable lying in the milk, and stitches where it crosses land.
export const cable = {
  vertexShader: /* glsl */ `
attribute vec3 aPos, aEnd; attribute vec4 aLook; // at sea, strength, number along the way, length
uniform float uUnit;
varying vec3 vN, vS, vV; varying vec2 vP; varying vec2 vA;
void main() {
  vec3 p = mix(aPos, aEnd, position.x + .5), n = normalize(p), s = normalize(cross(n, aEnd - aPos));
  float w = uUnit * mix(.16, .62, aLook.x) * (.45 + .55 * aLook.y);
  vP = vec2(position.x + .5, position.y * 2.); vA = aLook.xy;
  vec4 q = modelViewMatrix * vec4(normalize(p + s * vP.y * w) * 1.0008, 1.);
  vN = normalMatrix * n; vS = normalMatrix * s; vV = -q.xyz;
  gl_Position = projectionMatrix * q;
}`,
  fragmentShader: /* glsl */ `${studio}
varying vec3 vN, vS, vV; varying vec2 vP; varying vec2 vA;
void main() {
  float y = vP.y, core = clamp(y / .5, -1., 1.);
  vec3 n = normalize(vN * sqrt(max(0., 1. - core * core)) + vS * core), v = normalize(vV);
  float tube = smoothstep(.56, .46, abs(y));
  vec3 c = mix(uDeep * .5, lacquer(n, v, uPaper), tube);
  float a = mix(.28 * smoothstep(1., .5, abs(y)), 1., tube) * mix(.5, 1., vA.y);
  float stitch = smoothstep(.0, .12, vP.x) * smoothstep(.62, .5, vP.x) * smoothstep(1., .6, abs(y));
  gl_FragColor = mix(vec4(vec3(.98, .95, .92), stitch * .75 * mix(.35, 1., vA.y)), vec4(finish(c), a), vA.x);
}`,
};

// A milk crown, after Edgerton: a thin wall thrown up in a ring, fingers along its rim, then a jet from the middle.
const crownShape = /* glsl */ `
attribute vec3 aPos; attribute vec4 aLook; // size, ink, age 0..1, seed
varying vec3 vN, vV; varying float vInk;
const float TAU = 6.2831853;
float rise(float a) { return 4.6 * a * exp(-4.2 * a) * 1.65 * smoothstep(1., .7, a); }
float fingers(float u, float seed) {
  float n = 13. + floor(mod(seed * 7., 5.));
  float w = u + .06 * sin(u * 3. + seed * 9.);
  return pow(.5 + .5 * cos(w * n), 2.);
}
mat3 ground(vec3 p) {
  vec3 z = normalize(p), x = normalize(cross(abs(z.y) > .95 ? vec3(1., 0., 0.) : vec3(0., 1., 0.), z));
  return mat3(x, cross(z, x), z);
}
void place(vec3 p, vec3 n) {
  mat3 g = ground(aPos);
  vec4 q = modelViewMatrix * vec4(normalize(aPos + g * vec3(p.xy, 0.) * aLook.x) * (1.0004 + p.z * aLook.x), 1.); // lies along the curve of the globe
  vN = normalMatrix * (g * n); vV = -q.xyz; vInk = aLook.y;
  gl_Position = projectionMatrix * q;
}`;
const crownPaint = /* glsl */ `${studio}
varying vec3 vN, vV; varying float vInk;
void main() {
  vec3 n = normalize(vN), v = normalize(vV);
  if (dot(n, v) < 0.) n = -n;
  gl_FragColor = vec4(finish(mix(milk(n, v), lacquer(n, v, vec3(.012, .01, .014)), vInk)), 1.);
}`;
export const crown = {
  vertexShader: /* glsl */ `${crownShape}
vec3 wall(float u, float v, float a, float seed) {
  float s = v * 2. - 1.;                                           // up the outside, over the rim, down the inside
  float up = 1. - s * s * s * s;
  float f = fingers(u, seed);
  float h = rise(a) * (up * .8 + f * pow(up, 5.) * .55) * (.9 + .1 * sin(u * 2. + seed * 5.));
  float r = .28 + 1.05 * sqrt(a) + h * h * .3 + s * mix(.2, .055 + .03 * f, pow(up, .6)) * smoothstep(1.02, .6, a);
  return vec3(cos(u) * r, sin(u) * r, h + .012 * up);
}
void main() {
  float u = position.x * TAU, v = position.y, a = aLook.z, seed = aLook.w;
  vec3 p = wall(u, v, a, seed);
  float dv = v > .5 ? -.02 : .02;
  vec3 n = cross(wall(u + .02, v, a, seed) - p, (wall(u, v + dv, a, seed) - p) * sign(dv));
  place(p, normalize(n + vec3(0., 0., 1e-5)));
}`,
  fragmentShader: crownPaint,
};
export const beads = {
  vertexShader: /* glsl */ `${crownShape}
attribute float aBead; // 0..13 are thrown off the fingers, 14 rides the central jet, 15 is the jet
void main() {
  float a = aLook.z, seed = aLook.w;
  float gone = smoothstep(1., .82, a);
  vec3 c, p = position; float r;
  if (aBead < 13.5) {
    float j = fract(sin(aBead * 12.98 + seed * 78.2) * 43758.5);
    float u = (aBead + .5 * j) / 14. * TAU;
    float t = max(0., a - .1);
    float h = rise(.1) * 1.1 + (2.6 + 1.7 * j) * t - 5.6 * t * t;
    float d = .28 + 1.05 * sqrt(min(a, .1)) + .2 + t * (1.1 + j);
    c = vec3(cos(u) * d, sin(u) * d, max(h, 0.));
    r = (.05 + .05 * j) * smoothstep(.05, .14, a) * smoothstep(-.05, .12, h) * gone;
  } else {
    float t = clamp((a - .38) / .62, 0., 1.);
    float h = 1.75 * sin(3.1416 * t) * step(.001, t);
    if (aBead > 14.5) { c = vec3(0., 0., h * .42); r = 1.; p *= vec3(vec2(.085 + .1 * smoothstep(0., -1., position.z)) * smoothstep(0., .1, h), max(h * .46, .001)); }
    else { c = vec3(0., 0., h * 1.12 + .02); r = .14 * smoothstep(0., .25, h); }
  }
  place(c + p * r, normal);
}`,
  fragmentShader: crownPaint,
};
export const pool = {
  vertexShader: /* glsl */ `${crownShape}
uniform float uTime;
void main() {
  float u = atan(position.y, position.x), r = length(position.xy);
  float edge = 1. + .07 * sin(u * 3. + 1.) + .05 * sin(u * 5. + 2.3);
  float swell = pow(1. - r * r * r * r, .5) * .1;
  float slope = r * r * r * .9 + .03 * sin(r * 14. - uTime * 3.) * aLook.z;
  place(vec3(position.xy * edge, swell), normalize(vec3(cos(u) * slope, sin(u) * slope, 1. - .8 * pow(r, 6.))));
}`,
  fragmentShader: crownPaint,
};
