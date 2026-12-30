/**
 * The premium transitions and effects. Each is its own small shader, built the
 * first time it is used, so the ones nobody picks cost nothing and the main
 * shaders stay small enough for any GPU.
 *
 * Positions run 0..1 from the top left. `asp` is the frame's width / height.
 */

export const PREMIUM_TRANSITIONS = [
  { id: 'cube', name: '3D cube' },
  { id: 'page-curl', name: 'Page curl' },
  { id: 'shatter', name: 'Glass shatter' },
  { id: 'portal', name: 'Portal' },
  { id: 'hyperspace', name: 'Hyperspace' },
  { id: 'liquid', name: 'Liquid melt' },
  { id: 'ink', name: 'Ink bloom' },
  { id: 'burn-away', name: 'Burn away' },
  { id: 'paper-tear', name: 'Paper tear' },
  { id: 'vortex', name: 'Black hole' },
  { id: 'flip-tiles', name: 'Flip tiles' },
  { id: 'pixel-storm', name: 'Pixel storm' },
  { id: 'kaleidoscope', name: 'Kaleidoscope' },
  { id: 'shockwave', name: 'Shockwave' },
  { id: 'neon-slices', name: 'Neon slices' },
] as const

export const PREMIUM_EFFECTS = [
  { id: 'cyberpunk', name: 'Cyberpunk' },
  { id: 'comic', name: 'Comic book' },
  { id: 'hologram', name: 'Hologram' },
  { id: 'embers', name: 'Fire embers' },
  { id: 'snowfall', name: 'Snowfall' },
  { id: 'rain-glass', name: 'Rain on glass' },
  { id: 'storm', name: 'Lightning storm' },
  { id: 'bokeh', name: 'Bokeh lights' },
  { id: 'lens-flare', name: 'Lens flare' },
  { id: 'prism', name: 'Prism' },
  { id: 'code-rain', name: 'Code rain' },
  { id: 'oil-paint', name: 'Oil paint' },
  { id: 'sketch', name: 'Pencil sketch' },
  { id: 'thermal', name: 'Thermal' },
  { id: 'mirror-world', name: 'Mirror world' },
] as const

export type PremiumTransitionId = (typeof PREMIUM_TRANSITIONS)[number]['id']
export type PremiumEffectId = (typeof PREMIUM_EFFECTS)[number]['id']

const COMMON = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uRes;
#define PI 3.14159265
#define asp (uRes.x / uRes.y)
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 17.13)); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += noise(p) * a; p = p * 2.03 + 7.7; a *= 0.5; } return s / 0.9375; }
vec3 rainbow(float h) { return 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67))); }
mat2 turn(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }
`

const MIX_HEAD = `${COMMON}
uniform sampler2D uA;
uniform sampler2D uB;
uniform float uProgress;
bool inFrame(vec2 uv) { return uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0; }
// Past an edge the picture mirrors, so nothing black shows while it moves.
vec2 fold(vec2 uv) { return 1.0 - abs(mod(uv, 2.0) - 1.0); }
vec3 A(vec2 uv) { uv = fold(uv); return texture(uA, vec2(uv.x, 1.0 - uv.y)).rgb; }
vec3 B(vec2 uv) { uv = fold(uv); return texture(uB, vec2(uv.x, 1.0 - uv.y)).rgb; }
vec2 centred(vec2 uv) { return (uv - 0.5) * vec2(asp, 1.0); }
vec2 framed(vec2 p) { return p / vec2(asp, 1.0) + 0.5; }
`

/** `e` is progress eased in and out, `hill` rises to 1 halfway and falls back. */
const MIX_TAIL = `
void main() {
  float p = clamp(uProgress, 0.0, 1.0);
  vec3 c = p <= 0.0 ? A(vUv) : p >= 1.0 ? B(vUv) : transition(vUv, p, p * p * (3.0 - 2.0 * p), sin(p * PI));
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`

const TRANSITION_BODIES: Record<PremiumTransitionId, string> = {
  'cube': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  float a = e * PI * 0.5, d = 1.7;
  vec2 P = uv - 0.5;
  vec2 o = vec2(0.0, -d - hill * 0.55), dir = vec2(P.x, d - 0.5);
  vec3 c = mix(vec3(0.02, 0.02, 0.04), vec3(0.1, 0.09, 0.16), smoothstep(0.75, 0.0, length(P)));
  float near = 1e9;
  for (int i = 0; i < 2; i++) {
    vec2 n = i == 0 ? vec2(-sin(a), -cos(a)) : vec2(cos(a), -sin(a));
    vec2 t = i == 0 ? vec2(cos(a), -sin(a)) : vec2(sin(a), cos(a));
    float facing = dot(dir, n);
    if (facing >= -0.0001) continue;
    float s = (0.5 - dot(o, n)) / facing;
    vec2 q = vec2(dot(o + s * dir, t) + 0.5, P.y * s + 0.5);
    if (s <= 0.0 || s > near) continue;
    float light = 0.35 + 0.65 * pow(max(-n.y, 0.0), 0.8);
    if (q.x >= 0.0 && q.x <= 1.0) {
      vec3 face = i == 0 ? A(q) : B(q);
      if (q.y >= 0.0 && q.y <= 1.0) { near = s; c = face * light + pow(max(1.0 - abs(q.x - uv.x) * 3.0, 0.0), 8.0) * 0.08 * hill; }
      else if (q.y > 1.0 && q.y < 1.35) c += face * light * 0.35 * (1.0 - (q.y - 1.0) / 0.35); // the floor reflects it
    }
  }
  return c;
}`,
  'page-curl': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 frame = vec2(asp, 1.0), dir = normalize(vec2(1.0, 0.42)), pos = uv * frame;
  float r = 0.13, d = dot(pos, dir) - mix(dot(frame, dir), -r * 1.3, e);
  vec3 c = B(uv) * (1.0 - 0.6 * smoothstep(0.0, 0.12, e) * (1.0 - e) * exp(-max(d - r, 0.0) * 7.0));
  if (d < r) {
    float a = d > 0.0 ? asin(d / r) : 0.0;
    vec2 front = d > 0.0 ? (pos + dir * (r * a - d)) / frame : uv;
    if (inFrame(front)) c = A(front) * (d > 0.0 ? 0.55 + 0.45 * cos(a) : 1.0 - 0.35 * exp(d * 9.0) * smoothstep(0.0, 0.1, e));
    vec2 back = (pos + dir * (d > 0.0 ? r * (PI - a) - d : PI * r - 2.0 * d)) / frame;
    if (inFrame(back)) {
      float sheen = d > 0.0 ? 0.72 + 0.35 * sin(a * 1.4 + 0.4) : 0.98 - 0.12 * exp(d * 6.0);
      c = mix(A(back), vec3(0.97, 0.96, 0.94), 0.8) * sheen;
    }
  }
  return c;
}`,
  'shatter': `
#define SHARDS 18
vec2 seed(int i) { float f = float(i); float ring = sqrt((f + 0.6) / float(SHARDS)); float a = f * 2.39996 + hash(vec2(f, 3.0)) * 0.7; return vec2(cos(a) * asp, sin(a)) * ring * 0.56; }
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 pos = centred(uv);
  float crack = smoothstep(0.0, 0.14, p), fly = max(p - 0.16, 0.0) / 0.84;
  vec3 c = B(framed(pos * (1.12 - 0.12 * smoothstep(0.1, 1.0, p)))) * mix(0.35, 1.0, smoothstep(0.1, 0.8, p));
  float top = -1.0;
  for (int i = 0; i < SHARDS; i++) {
    vec2 s = seed(i);
    float f = float(i), rnd = hash(vec2(f, 9.0));
    float t = max(fly * 1.35 - length(s) * 0.3, 0.0);
    float size = 1.0 + t * (0.6 + rnd * 1.7);
    vec2 centre = s * (1.0 + t * t * (1.6 + rnd * 2.4)) + vec2(0.0, t * t * 1.1);
    float spin = (rnd - 0.5) * t * 5.0, tilt = max(0.12, abs(cos(t * (2.0 + rnd * 3.0))));
    vec2 q = turn(spin) * (pos - centre); q.x /= tilt; q = q / size + s;
    if (abs(q.x) > asp * 0.5 || abs(q.y) > 0.5) continue;
    float best = 1e9, second = 1e9; int who = -1;
    for (int j = 0; j < SHARDS; j++) { float d = distance(q, seed(j)); if (d < best) { second = best; best = d; who = j; } else if (d < second) second = d; }
    if (who != i || size < top) continue;
    float fade = 1.0 - smoothstep(0.75, 1.0, p);
    float edge = smoothstep(0.02, 0.0, second - best) * crack;
    vec3 glass = A(framed(q) + (hash2(vec2(f, 2.0)) - 0.5) * 0.02 * crack);
    glass = glass * (0.75 + 0.35 * tilt) + edge * vec3(0.75, 0.9, 1.0) * 0.75 + pow(1.0 - tilt, 3.0) * 0.55;
    c = mix(c, glass, fade); top = size;
  }
  return c + vec3(0.8, 0.92, 1.0) * exp(-length(pos) * 7.0) * smoothstep(0.0, 0.06, p) * smoothstep(0.3, 0.1, p) * 0.9;
}`,
  'portal': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 q = centred(uv);
  float r = length(q), a = atan(q.y, q.x);
  float edge = fbm(vec2(cos(a), sin(a)) * 2.4 + p * 5.0) * 0.16 * hill;
  float R = e * (length(vec2(asp, 1.0)) * 0.5 + 0.2) - 0.02, d = r - R - edge + 0.08 * hill;
  vec2 pull = turn(exp(-abs(d) * 6.0) * 1.1 * hill) * q;
  vec3 c = d < 0.0
    ? B(framed(turn((1.0 - e) * 2.2 * (1.0 - r)) * q * (0.55 + 0.45 * e)))
    : A(framed(pull * (1.0 - 0.35 * exp(-d * 5.0) * hill)));
  float strands = 0.55 + 0.9 * pow(noise(vec2(a * 9.0 + d * 26.0, p * 16.0)), 2.0);
  vec3 fire = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.86, 0.5), exp(-abs(d) * 45.0));
  c += fire * (exp(-abs(d) * 26.0) * 1.7 + exp(-abs(d) * 7.0) * 0.35) * strands * smoothstep(0.0, 0.18, hill);
  float spark = step(0.965, hash(floor(vec2(a * 34.0 - p * 30.0, d * 46.0 - p * 22.0))));
  return c + fire * spark * exp(-abs(d - 0.06) * 13.0) * hill * 1.3;
}`,
  'hyperspace': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 q = uv - 0.5;
  float pull = hill * hill * 0.5, start = hash(uv * uRes) * 0.06;
  vec3 a = vec3(0.0), b = vec3(0.0), total = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float f = float(i) / 15.0 + start;
    vec3 w = max(vec3(0.0), 1.0 - abs(f - vec3(0.2, 0.5, 0.8)) * mix(1.0, 2.4, hill));
    float z = 1.0 - pull * f;
    a += A(0.5 + q * z / (1.0 + pow(p, 3.0) * 3.2)) * w;
    b += B(0.5 + q * z * (1.0 + pow(1.0 - p, 3.0) * 2.2)) * w;
    total += w;
  }
  vec3 c = mix(a, b, smoothstep(0.42, 0.58, p)) / total;
  vec2 k = centred(uv);
  float angle = atan(k.y, k.x) * 40.0, r = length(k), id = floor(angle);
  float streak = pow(hash(vec2(id, 4.0)), 14.0) * smoothstep(0.5, 0.0, abs(fract(angle) - 0.5));
  streak *= smoothstep(0.03, 0.55, r) * (0.4 + 0.6 * sin(r * 9.0 - p * 42.0 + hash(vec2(id, 8.0)) * 6.28));
  c += max(streak, 0.0) * mix(vec3(0.5, 0.75, 1.0), vec3(1.0, 0.75, 1.0), hash(vec2(id, 2.0))) * 3.0 * hill;
  return c + vec3(0.75, 0.88, 1.0) * exp(-r * mix(16.0, 2.6, pow(hill, 6.0))) * pow(hill, 5.0);
}`,
  'liquid': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 k = uv * vec2(asp, 1.0) * 2.2;
  vec2 w = vec2(fbm(k + vec2(p * 1.4, 0.0)), fbm(k + vec2(5.2, p * 1.4 + 1.3)));
  float n = fbm(k + w * 2.6);
  vec2 push = (w - 0.5) * vec2(0.55, 0.9);
  float split = 0.012 * hill;
  vec2 ua = uv + push * e - vec2(0.0, n * e * 0.35), ub = uv - push * (1.0 - e) + vec2(0.0, n * (1.0 - e) * 0.35);
  vec3 a = vec3(A(ua + split).r, A(ua).g, A(ua - split).b), b = vec3(B(ub + split).r, B(ub).g, B(ub - split).b);
  float at = mix(-0.15, 1.15, p), m = smoothstep(n - 0.13, n + 0.13, at);
  float rim = exp(-pow((n - at) * 13.0, 2.0)) * hill;
  return mix(a, b, m) + rim * (0.22 + 0.3 * rainbow(n * 2.0 + p));
}`,
  'ink': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 q = centred(uv);
  float f = 9.0;
  for (int i = 0; i < 6; i++) {
    float n = float(i);
    vec2 at = i == 0 ? vec2(0.0) : (hash2(vec2(n, 5.0)) - 0.5) * vec2(asp, 1.0) * 0.95;
    float late = i == 0 ? 0.0 : 0.12 + hash(vec2(n, 1.0)) * 0.3;
    vec2 away = q - at; float a = atan(away.y, away.x);
    f = min(f, length(away) * (0.82 + 0.4 * noise(vec2(cos(a), sin(a)) * 3.0 + n * 9.0)) + late);
  }
  f += (fbm(uv * vec2(asp, 1.0) * 7.0) - 0.3) * 0.2;
  float at = mix(-0.14, 1.5, p * (0.55 + 0.45 * p)), d = f - at;
  vec3 c = mix(B(uv + (fbm(uv * 9.0) - 0.5) * 0.03 * (1.0 - e)), A(uv), smoothstep(-0.008, 0.012, d));
  float wet = exp(-abs(d) * 26.0) * smoothstep(0.0, 0.15, hill), wash = smoothstep(-0.32, 0.0, d) * step(d, 0.0) * (1.0 - e);
  c = mix(c, vec3(0.05, 0.03, 0.16), clamp(wet * 0.95 + wash * 0.5, 0.0, 1.0));
  return c + wet * vec3(0.2, 0.05, 0.42) * noise(uv * 30.0);
}`,
  'burn-away': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 k = uv * vec2(asp, 1.0);
  float f = fbm(k * 3.6) * 0.62 + distance(uv, vec2(0.12, 0.95)) * 0.42 + fbm(k * 17.0) * 0.12;
  float d = f - mix(-0.1, 1.3, p);
  vec2 heat = vec2(noise(k * 12.0 - vec2(0.0, p * 26.0)) - 0.5, 0.0) * 0.02 * exp(-abs(d) * 9.0);
  vec3 page = A(uv + heat);
  page = mix(page, page * vec3(0.32, 0.17, 0.08), smoothstep(0.16, 0.03, d));
  page = mix(page, vec3(0.02), smoothstep(0.035, 0.012, d));
  vec3 c = d > 0.0 ? page : B(uv + heat) * (1.0 - 0.45 * exp(d * 11.0));
  float flick = 0.7 + 0.6 * noise(k * 24.0 + p * 34.0);
  c += (vec3(1.0, 0.32, 0.04) * exp(-abs(d) * 42.0) * 1.6 + vec3(1.0, 0.85, 0.45) * exp(-abs(d) * 150.0) * 1.5) * flick * step(0.001, hill);
  vec2 g = k * 26.0 + vec2(sin(k.y * 9.0) * 1.5, p * 30.0);
  float ember = smoothstep(0.24, 0.0, distance(fract(g), 0.2 + 0.6 * hash2(floor(g)))) * step(0.9, hash(floor(g) + 3.0));
  return c + vec3(1.0, 0.55, 0.15) * ember * exp(-abs(d + 0.1) * 6.0) * 1.7 * hill;
}`,
  'paper-tear': `
float rip(float y) { return 0.5 + (fbm(vec2(y * 5.0, 2.0)) - 0.5) * 0.26 + (noise(vec2(y * 60.0, 8.0)) - 0.5) * 0.014; }
vec3 transition(vec2 uv, float p, float e, float hill) {
  float g = 0.8 * pow(clamp(e * 1.6 - uv.y * 0.6, 0.0, 1.0), 1.6), open = smoothstep(0.0, 0.015, g);
  vec3 c = B(uv);
  float edge = rip(uv.y), left = uv.x + g, right = uv.x - g, y = uv.y + g * 0.06;
  float gapL = left - edge, gapR = edge - right;
  float shade = max(exp(-max(gapL, 0.0) * 16.0), exp(-max(gapR, 0.0) * 16.0));
  c *= 1.0 - 0.6 * shade * open * (1.0 - e * e);
  float fibre = 0.012 + 0.02 * fbm(vec2(uv.y * 26.0, 4.0));
  if (gapL < 0.0) { c = A(vec2(left, y)); c = mix(c, vec3(0.96, 0.95, 0.92) * (0.86 + 0.14 * noise(uv * uRes * 0.35)), smoothstep(-fibre, -fibre * 0.7, gapL) * open); }
  else if (gapR < 0.0) { c = A(vec2(right, y)); c = mix(c, vec3(0.9, 0.89, 0.86) * (0.86 + 0.14 * noise(uv * uRes * 0.35)), smoothstep(-fibre * 0.5, -fibre * 0.3, gapR) * open); }
  return c;
}`,
  'vortex': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 q = centred(uv);
  float r = length(q), swirl = pow(hill, 1.5) * 7.0 * exp(-r * 2.4);
  float suck = 1.0 + pow(hill, 2.0) * 1.6 / (r * 5.0 + 0.35);
  vec3 a = A(framed(turn(swirl) * q * suck)), b = B(framed(turn(-swirl) * q * suck));
  vec3 c = mix(a, b, smoothstep(0.44, 0.56, p + (noise(q * 5.0) - 0.5) * 0.08));
  float hole = 0.24 * pow(hill, 2.0), d = r - hole, spin = noise(vec2(atan(q.y, q.x) * 3.0 + p * 22.0, r * 22.0));
  c *= mix(1.0, smoothstep(-0.01, 0.05, d), smoothstep(0.05, 0.3, hill));
  c += (vec3(1.0, 0.62, 0.25) * exp(-abs(d) * 34.0) * 1.7 + vec3(0.55, 0.35, 1.0) * exp(-abs(d - 0.05) * 11.0) * 0.6) * (0.5 + spin) * smoothstep(0.1, 0.6, hill);
  float disc = exp(-abs(q.y + q.x * 0.18) * 85.0) * exp(-r * 3.2);
  return c + vec3(1.0, 0.8, 0.55) * disc * pow(hill, 3.0) * 1.3;
}`,
  'flip-tiles': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 n = asp >= 1.0 ? vec2(8.0, max(2.0, floor(8.0 / asp + 0.5))) : vec2(max(2.0, floor(8.0 * asp + 0.5)), 8.0);
  vec2 id = floor(min(uv, 0.99999) * n), k = fract(min(uv, 0.99999) * n) - 0.5;
  float late = (id.x / n.x * 0.6 + id.y / n.y * 0.4) * 0.55 + hash(id) * 0.08;
  float t = clamp((p - late) / 0.36, 0.0, 1.0); t = t * t * (3.0 - 2.0 * t);
  float a = t * PI, cs = cos(a), sn = sin(a), side = sign(cs + 1e-5);
  float x = k.x / (abs(cs) - side * k.x * sn * 0.75 + 1e-4), y = k.y * (1.0 + side * x * sn * 0.75) * (1.0 + sn * 0.12);
  if (abs(x) > 0.5 || abs(y) > 0.5) return B(uv) * 0.3;
  vec2 s = (id + 0.5 + vec2(x, y)) / n;
  vec3 c = t < 0.5 ? A(s) : B(s);
  return c * (1.0 - 0.2 * sn) + pow(sn, 4.0) * smoothstep(0.5, 0.0, abs(x - 0.6 + t * 1.2)) * 0.6;
}`,
  'pixel-storm': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  float cells = floor(mix(150.0, 13.0, pow(hill, 0.55)));
  vec2 grid = vec2(floor(cells * asp), cells), id = floor(uv * grid);
  float h = hash(id), wave = p * 1.5 - 0.25 - (h - 0.5) * 0.45 - (id.x / grid.x - 0.5) * 0.22;
  float on = step(0.5, wave), jump = pow(hill, 2.0) * (hash(id + 5.0) - 0.5);
  vec2 slide = vec2(jump * 0.16 * step(0.55, h), jump * 0.42 * step(h, 0.4));
  vec2 s = mix(uv, (id + 0.5) / grid, smoothstep(0.02, 0.25, hill)) + slide;
  float split = 0.014 * hill;
  vec3 c = on > 0.5 ? vec3(B(s + split).r, B(s).g, B(s - split).b) : vec3(A(s + split).r, A(s).g, A(s - split).b);
  float flash = exp(-pow((wave - 0.5) * 11.0, 2.0)) * hill;
  vec2 k = abs(fract(uv * grid) - 0.5);
  return c + flash * mix(vec3(0.1, 0.95, 1.0), vec3(1.0, 0.15, 0.85), step(0.5, hash(id + 2.0))) * (0.55 + smoothstep(0.38, 0.5, max(k.x, k.y)) * 0.6);
}`,
  'kaleidoscope': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 q = turn(e * PI) * centred(uv);
  float r = length(q) * (1.0 - 0.35 * hill), slice = PI / 4.0, a = atan(q.y, q.x);
  a = abs(mod(a + p * 1.5, slice * 2.0) - slice);
  vec2 k = framed(vec2(cos(a), sin(a)) * r + vec2(sin(p * 4.0), cos(p * 3.0)) * 0.14);
  float m = smoothstep(0.0, 0.9, hill);
  float split = 0.01 * hill;
  vec2 s = mix(uv, k, m);
  vec3 x = vec3(A(s + split).r, A(s).g, A(s - split).b), y = vec3(B(s + split).r, B(s).g, B(s - split).b);
  float ring = smoothstep(-0.12, 0.12, p * 1.5 - 0.25 - length(centred(uv)) * 0.55);
  vec3 c = mix(x, y, ring);
  c = mix(c, c * (0.75 + 0.6 * rainbow(r * 1.4 + p)), 0.45 * hill);
  return c + pow(smoothstep(slice, slice - 0.05, a) * smoothstep(0.045, 0.0, a), 2.0) * 0.4 * hill;
}`,
  'shockwave': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  vec2 q = centred(uv);
  float r = length(q), reach = length(vec2(asp, 1.0)) * 0.5, R = mix(-0.1, reach + 0.4, p * (0.4 + 0.6 * p)), d = r - R;
  float wave = sin(d * 38.0) * exp(-abs(d) * 7.5), live = smoothstep(0.0, 0.08, p) * smoothstep(1.0, 0.85, p);
  vec2 dir = q / max(r, 0.001);
  vec2 s = framed(q - dir * wave * 0.11 * live);
  vec2 split = dir * 0.02 * exp(-abs(d) * 9.0) * live;
  vec3 a = vec3(A(s + split).r, A(s).g, A(s - split).b), b = vec3(B(s + split).r, B(s).g, B(s - split).b);
  vec3 c = mix(b, a, smoothstep(-0.03, 0.03, d));
  c += max(wave, 0.0) * 0.22 * live;
  c += vec3(0.45, 0.8, 1.0) * exp(-abs(d) * 48.0) * 1.15 * live;
  return c + vec3(1.0) * exp(-r * 9.0) * smoothstep(0.0, 0.05, p) * smoothstep(0.22, 0.05, p);
}`,
  'neon-slices': `
vec3 transition(vec2 uv, float p, float e, float hill) {
  float lean = 0.28, n = max(4.0, floor(7.0 * min(asp, 1.3)));
  float across = (uv.x + (uv.y - 0.5) * lean) * n, id = floor(across), k = fract(across);
  float late = (id + 1.0) / (n + 2.0) * 0.42, t = clamp((p - late) / 0.55, 0.0, 1.0);
  t = t < 0.5 ? 8.0 * t * t * t * t : 1.0 - 8.0 * pow(1.0 - t, 4.0);
  float way = mod(id, 2.0) < 0.5 ? 1.0 : -1.0, moving = sin(t * PI);
  vec2 dir = vec2(-lean, 1.0) * way;
  float y = way > 0.0 ? uv.y : 1.0 - uv.y;
  vec3 c = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float f = (float(i) / 5.0 - 0.5) * 0.14 * moving, s = t + f;
    vec3 px = y + s < 1.0 ? A(uv + dir * s) : B(uv + dir * (s - 1.0));
    vec3 w = vec3(i < 3 ? 1.35 : 0.65, 1.0, i < 3 ? 0.65 : 1.35);
    c += px * mix(vec3(1.0), w, moving) / 6.0;
  }
  float line = min(k, 1.0 - k) / n;
  vec3 glow = mix(vec3(0.05, 0.95, 1.0), vec3(1.0, 0.1, 0.75), step(0.5, mod(id + step(0.5, k), 2.0)));
  c += glow * (exp(-line * 330.0) * 1.5 + exp(-line * 60.0) * 0.45) * smoothstep(0.05, 0.8, hill);
  return c + glow * exp(-abs(y + t - 1.0) * 60.0) * moving * 1.2;
}`,
}

const FX_HEAD = `${COMMON}
uniform sampler2D uA;
uniform float uAmt;
uniform float uTime;
uniform float uOpacity;
uniform float uKeep;   // what fading does to the see-through part: 1 on the main track, the opacity on tracks above
// How solid the picture is here; effects that move pixels set it from where they read.
float solid = 1.0;
vec4 S(vec2 uv) { uv = clamp(uv, 0.0, 1.0); return texture(uA, vec2(uv.x, 1.0 - uv.y)); }
vec3 C(vec2 uv) { vec4 t = S(uv); return t.rgb / max(t.a, 0.004); }
vec3 M(vec2 uv) { solid = S(uv).a; return C(uv); }
vec3 soft(vec2 uv, float px) {
  vec2 o = px / 1080.0 / vec2(asp, 1.0); vec3 s = C(uv) * 2.0; float w = 2.0;
  for (int i = 0; i < 12; i++) { float f = float(i), a = f * 2.39996, r = sqrt((f + 1.0) / 12.0); s += C(uv + vec2(cos(a), sin(a)) * r * o); w += 1.0; }
  return s / w;
}
vec3 screenOver(vec3 a, vec3 b) { return 1.0 - (1.0 - clamp(a, 0.0, 1.0)) * (1.0 - clamp(b, 0.0, 1.0)); }
`
const FX_TAIL = `
void main() {
  solid = S(vUv).a;
  vec3 c = clamp(effect(vUv, clamp(uAmt, 0.0, 1.0), uTime), 0.0, 1.0);
  outColor = vec4(c * solid, solid) * vec4(vec3(clamp(uOpacity, 0.0, 1.0)), uKeep);
}`

const EFFECT_BODIES: Record<PremiumEffectId, string> = {
  'cyberpunk': `
vec3 effect(vec2 uv, float k, float t) {
  float band = floor(uv.y * 34.0), hit = step(0.93, hash(vec2(band, floor(t * 9.0)))) * step(0.72, noise(vec2(t * 1.7, 3.0)));
  vec2 u = uv + vec2(hit * (hash(vec2(band, floor(t * 14.0))) - 0.5) * 0.09 * k, 0.0);
  float s = 0.005 * k;
  vec3 c = vec3(C(u + vec2(s, 0.0)).r, M(u).g, C(u - vec2(s, 0.0)).b), base = C(uv);
  vec3 bloom = max(soft(u, 46.0) - 0.42, 0.0);
  float l = luma(c);
  vec3 night = mix(vec3(0.03, 0.0, 0.16), vec3(0.62, 0.02, 0.72), smoothstep(0.05, 0.5, l));
  night = mix(night, vec3(0.05, 0.95, 1.0), smoothstep(0.42, 0.78, l)); night = mix(night, vec3(1.0, 0.95, 1.0), smoothstep(0.8, 1.0, l));
  vec3 o = mix(c, night, 0.62) + bloom * vec3(1.6, 0.6, 2.0);
  float sweep = uv.x * 0.7 + uv.y * 0.35;
  o += (vec3(1.0, 0.05, 0.6) * exp(-pow((sweep - 0.12 - 0.05 * sin(t)) * 3.2, 2.0)) + vec3(0.0, 0.7, 1.0) * exp(-pow((sweep - 0.95 + 0.05 * cos(t * 0.8)) * 3.2, 2.0))) * 0.3;
  o *= 0.93 + 0.07 * sin(uv.y * 900.0);
  return mix(base, o, k);
}`,
  'comic': `
vec3 effect(vec2 uv, float k, float t) {
  vec3 c = soft(uv, 5.0), base = C(uv);
  vec2 px = vec2(1.0 / asp, 1.0) * 1.7 / 720.0;
  float a = luma(C(uv + vec2(-px.x, -px.y))), b = luma(C(uv + vec2(0.0, -px.y))), d = luma(C(uv + vec2(px.x, -px.y)));
  float e = luma(C(uv + vec2(-px.x, 0.0))), f = luma(C(uv + vec2(px.x, 0.0)));
  float g = luma(C(uv + vec2(-px.x, px.y))), h = luma(C(uv + vec2(0.0, px.y))), i = luma(C(uv + vec2(px.x, px.y)));
  float ink = smoothstep(0.22, 0.6, length(vec2(d + 2.0 * f + i - a - 2.0 * e - g, g + 2.0 * h + i - a - 2.0 * b - d)));
  float l = luma(c); c = mix(vec3(l), c, 1.75);
  vec3 flatC = floor(c * 4.0 + 0.5) / 4.0;
  vec2 dots = turn(0.6) * (uv * vec2(asp, 1.0)) * 92.0; float dotD = length(fract(dots) - 0.5);
  float r = (1.0 - smoothstep(0.1, 0.72, l)) * 0.6;
  vec3 o = mix(flatC * 1.1 + 0.05, flatC * 0.5, smoothstep(r + 0.06, r - 0.06, dotD));
  return mix(base, mix(o, vec3(0.04, 0.03, 0.08), ink), k);
}`,
  'hologram': `
vec3 effect(vec2 uv, float k, float t) {
  float roll = fract(uv.y * 0.7 + t * 0.22), kick = smoothstep(0.9, 1.0, noise(vec2(t * 3.0, 1.0)));
  vec2 u = uv + vec2(sin(uv.y * 46.0 + t * 7.0) * 0.0025 + (hash(vec2(floor(uv.y * 60.0), floor(t * 20.0))) - 0.5) * 0.06 * kick, 0.0) * k;
  vec3 c = M(u), base = C(uv); float l = luma(c);
  float px = 1.6 / 720.0, edge = length(vec2(luma(C(u + vec2(px / asp, 0.0))) - luma(C(u - vec2(px / asp, 0.0))), luma(C(u + vec2(0.0, px))) - luma(C(u - vec2(0.0, px)))));
  vec3 tint = mix(vec3(0.05, 0.75, 1.0), vec3(0.62, 0.35, 1.0), 0.5 + 0.5 * sin(uv.y * 5.0 + t * 1.3 + uv.x * 3.0));
  vec3 o = tint * (pow(l, 0.85) * 1.15 + 0.08) + vec3(0.65, 0.97, 1.0) * edge * 3.0;
  o += rainbow(uv.x * 1.2 + uv.y + t * 0.2) * 0.14 * smoothstep(0.3, 0.9, l);
  o *= 0.72 + 0.28 * step(0.42, fract(uv.y * 170.0 - t * 2.0));
  o += tint * exp(-pow((roll - 0.5) * 13.0, 2.0)) * 0.4;
  o *= 0.93 + 0.07 * sin(t * 47.0);
  return mix(base, o, k);
}`,
  'embers': `
vec3 effect(vec2 uv, float k, float t) {
  float low = smoothstep(0.35, 1.05, uv.y);
  vec2 shimmer = vec2(noise(vec2(uv.x * 26.0, uv.y * 20.0 + t * 4.5)) - 0.5, 0.0) * 0.012 * low * k;
  vec3 c = M(uv + shimmer);
  c = mix(c, c * vec3(1.18, 0.93, 0.74), 0.8 * k);
  vec2 q = uv * vec2(asp, 1.0);
  float flame = fbm(vec2(q.x * 5.0, q.y * 3.0 + t * 1.8)) * smoothstep(0.62, 1.1, uv.y + 0.14 * fbm(vec2(q.x * 3.0, t * 0.9)));
  vec3 o = screenOver(c, mix(vec3(0.9, 0.12, 0.0), vec3(1.0, 0.72, 0.25), flame) * flame * 1.5 * k);
  for (int i = 0; i < 5; i++) {
    float f = float(i), size = 5.0 + f * 3.4;
    vec2 g = q * size + vec2(sin(q.y * 4.0 + t * 0.7 + f * 2.0) * 0.45 + f * 5.3, t * (2.3 - f * 0.14));
    vec2 id = floor(g); float h = hash(id + f * 31.0);
    if (h < 0.42) continue;
    vec2 d = fract(g) - 0.5 - (hash2(id + f) - 0.5) * 0.62; d.y *= 0.72;
    float r = length(d), glow = 0.6 + 0.4 * sin(t * 11.0 * h + h * 40.0);
    o += (vec3(1.0, 0.42, 0.08) * exp(-r * 17.0) * 0.95 + vec3(1.0, 0.9, 0.6) * exp(-r * 62.0) * 1.8) * glow * smoothstep(-0.1, 0.55, uv.y) * k * 1.25;
  }
  return o;
}`,
  'snowfall': `
vec3 effect(vec2 uv, float k, float t) {
  vec3 c = C(uv); float l = luma(c);
  c = mix(c, mix(vec3(l), c, 0.72) * vec3(0.9, 0.99, 1.14) + vec3(0.02, 0.035, 0.06), k);
  vec2 q = uv * vec2(asp, 1.0);
  float snow = 0.0;
  for (int i = 0; i < 7; i++) {
    float f = float(i), size = 3.2 + f * 2.7;
    vec2 g = q * size + vec2(sin(t * 0.6 + f * 1.7 + q.y * 2.0) * 0.4 + t * 0.22 + f * 7.1, -t * (1.25 + f * 0.1));
    vec2 id = floor(g); float h = hash(id + f * 13.0);
    if (h < 0.58) continue;
    vec2 d = fract(g) - 0.5 - (hash2(id + f * 3.0) - 0.5) * 0.6;
    float R = 0.05 + 0.075 * h, blur = i < 2 ? 0.1 : 0.03;
    snow += smoothstep(R + blur, R - blur * 0.6, length(d)) * (i < 2 ? 0.55 : 0.9);
  }
  float frost = smoothstep(0.42, 0.95, length((uv - 0.5) * vec2(1.05, 1.15)) + (fbm(q * 9.0) - 0.5) * 0.36);
  return mix(screenOver(c, vec3(0.94, 0.98, 1.0) * min(snow, 1.0) * k), vec3(0.88, 0.95, 1.0), frost * 0.55 * k);
}`,
  'rain-glass': `
vec3 drops(vec2 q, float t, float size) {
  vec2 cell = vec2(size, size * 0.42), g = q * cell; float col = floor(g.x), h = hash(vec2(col, size));
  g.y -= t * (0.25 + h * 0.4) + h * 9.0;
  vec2 id = floor(g), f = fract(g) - 0.5; float n = hash(id + size);
  if (n < 0.45) return vec3(0.0);
  float time = fract(t * 0.35 * (0.6 + n) + n * 7.0), slide = (time < 0.7 ? time / 0.7 * 0.14 : 0.14 + (time - 0.7) / 0.3 * 0.62) - 0.38;
  vec2 at = vec2((n - 0.72) * 0.9 + sin(f.y * 9.0 + n * 20.0) * 0.04, slide);
  vec2 d = (f - at) * vec2(1.0, 2.35);
  float R = 0.1 + 0.07 * n, body = smoothstep(R, R * 0.35, length(d));
  float trail = smoothstep(0.05, 0.0, abs(d.x)) * step(f.y, at.y) * smoothstep(-0.5, at.y, f.y) * 0.5;
  return vec3(d * body * 4.5 + vec2(d.x, 0.0) * trail * 4.0, max(body, trail));
}
vec3 effect(vec2 uv, float k, float t) {
  vec2 q = uv * vec2(asp, 1.0);
  vec3 a = drops(q, t, 5.0), b = drops(q + 4.2, t * 1.15, 8.5);
  vec2 bead = q * 21.0; vec2 bid = floor(bead), bd = fract(bead) - 0.5 - (hash2(bid) - 0.5) * 0.5;
  float br = hash(bid + 4.0), small = smoothstep(0.22 * br, 0.05 * br, length(bd)) * step(0.45, br) * smoothstep(0.0, 0.2, fract(br * 9.0 - t * 0.12));
  vec2 bend = (a.xy + b.xy) * 0.13 + bd * small * 0.09; float wet = clamp(a.z + b.z + small, 0.0, 1.0);
  vec3 fog = soft(uv, 30.0) * vec3(0.86, 0.95, 1.06) * 0.88 + 0.03;
  vec3 clear = C(uv - bend * k) * 1.08 + 0.02;
  vec3 o = mix(fog, clear, wet);
  o += pow(clamp(-(bend.x + bend.y) * 16.0, 0.0, 1.0), 2.0) * wet * 0.6;
  return mix(C(uv), o, smoothstep(0.0, 0.7, k));
}`,
  'storm': `
vec3 effect(vec2 uv, float k, float t) {
  vec3 c = C(uv); float l = luma(c), slot = floor(t / 2.4), at = fract(t / 2.4) * 2.4, seed = hash(vec2(slot, 7.0));
  // One soft double flash every 2.4 seconds: slow enough to be comfortable to watch.
  float flash = exp(-at * 5.0) * smoothstep(0.0, 0.05, at) + 0.5 * exp(-max(at - 0.42, 0.0) * 6.0) * smoothstep(0.36, 0.42, at);
  vec3 o = mix(vec3(l), c, 0.45) * vec3(0.42, 0.54, 0.82) * (0.75 + 0.35 * l) + c * flash * vec3(0.55, 0.65, 0.95);
  vec2 q = uv * vec2(asp, 1.0);
  o += vec3(0.16, 0.2, 0.34) * fbm(q * 2.4 + vec2(t * 0.22, 0.0)) * smoothstep(0.75, 0.0, uv.y);
  float x = (0.2 + seed * 0.6) * asp, bolt = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = float(i), from = f * 0.24 * (0.5 + seed), lean = (f - 0.5 * f * f * 0.9) * (seed - 0.5) * 2.4;
    float path = x + (fbm(vec2(uv.y * 5.0, seed * 60.0)) - 0.5) * 0.5 + (noise(vec2(uv.y * 38.0, seed * 90.0 + f)) - 0.5) * 0.05 + max(uv.y - from, 0.0) * lean * step(0.5, f);
    float d = abs(q.x - path), shown = step(from, uv.y) * smoothstep(i == 0 ? 0.98 : 0.72, i == 0 ? 0.8 : 0.45, uv.y);
    bolt += (exp(-d * 320.0) * 1.6 + exp(-d * 26.0) * 0.38) * shown / (1.0 + f * 0.9);
  }
  o += vec3(0.72, 0.82, 1.0) * bolt * min(flash * 1.9, 1.3) + vec3(0.35, 0.42, 0.7) * flash * 0.32 * (1.0 - uv.y * 0.6);
  for (int i = 0; i < 3; i++) {
    float f = float(i); vec2 g = vec2(q.x + uv.y * 0.12, uv.y) * vec2(48.0 + f * 26.0, 2.6 + f) - vec2(0.0, t * (7.5 + f * 2.0)); vec2 id = floor(g);
    o += vec3(0.6, 0.72, 0.95) * smoothstep(0.12, 0.0, abs(fract(g.x) - 0.5)) * step(0.72, hash(id + f)) * smoothstep(0.0, 0.5, fract(g.y)) * smoothstep(1.0, 0.8, fract(g.y)) * (0.3 - f * 0.07);
  }
  return mix(c, o, k);
}`,
  'bokeh': `
vec3 effect(vec2 uv, float k, float t) {
  vec2 q = uv * vec2(asp, 1.0); vec3 c = C(uv), o = mix(c, soft(uv, 16.0) * 1.06, 0.35 * k), light = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float f = float(i), size = 1.9 + f * 1.25;
    vec2 g = q * size + vec2(t * (0.09 + f * 0.03) + f * 3.7, t * (0.13 + f * 0.02) + f * 1.9);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      vec2 id = floor(g) + vec2(float(x), float(y)); float h = hash(id + f * 19.0);
      if (h < 0.45) continue;
      vec2 d = g - id - 0.5 - (hash2(id + f * 2.0) - 0.5) * 0.85; float R = 0.16 + 0.24 * hash(id + 8.0), r = length(d);
      vec3 hue = mix(vec3(1.0, 0.62, 0.28), rainbow(h * 5.0), 0.55);
      float disc = smoothstep(R, R - 0.05, r) * (0.42 + 0.58 * smoothstep(R * 0.55, R, r));
      light += hue * disc * (0.35 + 0.35 * sin(t * 1.4 * h + h * 30.0)) * 0.95;
    }
  }
  return screenOver(o, light * k);
}`,
  'lens-flare': `
vec3 effect(vec2 uv, float k, float t) {
  vec3 c = C(uv), streak = vec3(0.0);
  for (int i = -12; i <= 12; i++) { float f = float(i) / 12.0; streak += max(C(uv + vec2(f * 0.34, 0.0)) - 0.72, 0.0) * exp(-abs(f) * 3.0); }
  vec2 q = (uv - 0.5) * vec2(asp, 1.0), s = vec2(cos(t * 0.35) * 0.42 * asp, -0.24 + sin(t * 0.5) * 0.06), d = q - s;
  float r = length(d), a = atan(d.y, d.x);
  vec3 o = c * mix(vec3(1.0), vec3(1.08, 1.0, 0.88), k) + streak * vec3(0.18, 0.42, 1.0) * 0.55 * k, f = vec3(0.0);
  f += vec3(1.0, 0.78, 0.5) * (exp(-r * 13.0) * 1.5 + exp(-r * 3.4) * 0.5);
  f += vec3(1.0, 0.85, 0.62) * pow(max(noise(vec2(a * 5.0, t * 0.4)) * noise(vec2(a * 13.0 + 9.0, t * 0.25)), 0.0), 1.4) * exp(-r * 3.2) * 1.3;
  f += vec3(0.32, 0.55, 1.0) * exp(-abs(d.y) * 95.0) * exp(-abs(d.x) * 1.5) * 1.15;
  f += rainbow(r * 5.0) * exp(-pow((r - 0.36) * 24.0, 2.0)) * 0.2;
  for (int i = 1; i <= 5; i++) {
    float n = float(i); vec2 g = q + s * (n * 0.42 - 0.25); float size = 0.035 + 0.032 * mod(n * 1.7, 3.0), gr = length(g);
    f += mix(vec3(0.3, 0.9, 0.7), rainbow(n * 0.21), 0.6) * smoothstep(size, size - 0.014, gr) * (0.35 + 0.65 * smoothstep(size * 0.5, size, gr)) * 0.24;
  }
  return screenOver(o, f * k);
}`,
  'prism': `
vec3 effect(vec2 uv, float k, float t) {
  vec2 q = (uv - 0.5) * vec2(asp, 1.0); float a = atan(q.y, q.x) + t * 0.25, face = floor(a / (PI / 3.0)), away = smoothstep(0.08, 0.62, length(q));
  float to = (face + 0.5) * PI / 3.0 - t * 0.25; vec2 dir = vec2(cos(to), sin(to)) / vec2(asp, 1.0);
  vec3 sum = vec3(0.0), total = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float f = float(i) / 11.0; vec3 w = max(vec3(0.02), 1.0 - abs(f - vec3(0.12, 0.5, 0.88)) * 3.0);
    sum += C(uv - dir * (f * 0.13 + 0.02) * away * k) * w; total += w;
  }
  vec3 o = sum / total, ghost = C(uv - dir * 0.24 * k);
  o = screenOver(o, ghost * rainbow(face / 6.0 + t * 0.05) * 0.42 * away * k);
  float seam = min(fract(a / (PI / 3.0)), 1.0 - fract(a / (PI / 3.0)));
  o += rainbow(length(q) * 2.0 + t * 0.15) * exp(-seam * 42.0) * away * 0.38 * k;
  float beam = dot(q, vec2(0.86, 0.5)) - 0.32 * sin(t * 0.45);
  return o + rainbow(beam * 3.2 + 0.1) * exp(-pow(beam * 5.5, 2.0)) * 0.24 * k;
}`,
  'code-rain': `
float glyph(vec2 id, vec2 f, float t) {
  vec2 cell = floor(f * vec2(5.0, 7.0)); if (cell.x > 3.5 || cell.y > 5.5) return 0.0;
  float change = floor(t * (1.5 + 5.0 * hash(id)) + hash(id + 3.0) * 9.0);
  float on = step(0.48, hash(vec2(min(cell.x, 3.0 - cell.x) + id.x * 7.0, cell.y + id.y * 11.0 + change * 5.0)));
  vec2 dotAt = abs(fract(f * vec2(5.0, 7.0)) - 0.5); return on * smoothstep(0.52, 0.34, max(dotAt.x, dotAt.y));
}
vec3 effect(vec2 uv, float k, float t) {
  vec3 c = C(uv); float rows = 34.0; vec2 g = uv * vec2(floor(rows * asp * 1.35), rows), id = floor(g), f = fract(g);
  float l = luma(C((id + 0.5) / vec2(floor(rows * asp * 1.35), rows)));
  float speed = 0.22 + 0.4 * hash(vec2(id.x, 1.0)), head = fract(id.y / rows * 0.75 - t * speed + hash(vec2(id.x, 6.0)));
  float trail = pow(head, 2.6), tip = smoothstep(0.965, 0.99, head), ch = glyph(id, f, t);
  vec3 green = vec3(0.12, 1.0, 0.42);
  vec3 o = vec3(0.0, 0.055, 0.025) + green * luma(c) * 0.42 + c * 0.12;
  o += green * ch * (trail * 0.75 + 0.1) * (0.4 + l * 1.5) + vec3(0.8, 1.0, 0.88) * ch * tip * 1.2;
  return mix(c, o, k);
}`,
  'oil-paint': `
vec3 effect(vec2 uv, float k, float t) {
  vec2 px = vec2(1.0 / asp, 1.0) * mix(1.0, 2.9, k) / 720.0; vec3 best = vec3(0.0); float low = 1e9;
  for (int s = 0; s < 4; s++) {
    vec2 way = vec2(s == 0 || s == 2 ? -1.0 : 1.0, s < 2 ? -1.0 : 1.0); vec3 m = vec3(0.0), v = vec3(0.0);
    for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) { vec3 c = C(uv + vec2(float(x), float(y)) * way * px); m += c; v += c * c; }
    m /= 16.0; v = abs(v / 16.0 - m * m); float d = v.r + v.g + v.b; if (d < low) { low = d; best = m; }
  }
  float l = luma(best); best = mix(vec3(l), best, 1.0 + 0.45 * k);
  vec2 q = uv * vec2(asp, 1.0); float flow = l * 7.0 + noise(q * 4.0) * 4.0;
  vec2 b = turn(flow) * q * vec2(26.0, 190.0); float bristle = noise(b), next = noise(b + vec2(0.0, 0.7));
  best += (bristle - next) * 0.3 * k + (noise(q * 330.0) - 0.5) * 0.045 * k;
  return mix(C(uv), best, smoothstep(0.0, 0.35, k));
}`,
  'sketch': `
vec3 effect(vec2 uv, float k, float t) {
  float beat = floor(t * 8.0); vec2 wob = (vec2(noise(uv * 11.0 + beat * 3.0), noise(uv * 11.0 + beat * 5.0 + 9.0)) - 0.5) * 0.005 * k, u = uv + wob;
  vec3 base = C(uv); float l = luma(C(u)), s = luma(soft(u, 15.0));
  float line = clamp(l / max(s, 0.03), 0.0, 1.0); line = smoothstep(0.62, 0.98, line);
  vec2 q = uv * vec2(asp, 1.0) * 175.0; float grain = noise(uv * uRes * 0.7 + beat);
  float h1 = smoothstep(0.2, 0.75, abs(fract((q.x + q.y) * 0.5 + noise(q * 0.06) * 1.5) - 0.5) * 2.0 + (grain - 0.5) * 0.5);
  float h2 = smoothstep(0.2, 0.75, abs(fract((q.x - q.y) * 0.5 + noise(q * 0.05 + 4.0) * 1.5) - 0.5) * 2.0 + (grain - 0.5) * 0.5);
  float shade = mix(1.0, h1, smoothstep(0.52, 0.2, s) * 0.62) * mix(1.0, h2, smoothstep(0.28, 0.06, s) * 0.62);
  vec3 paper = vec3(0.965, 0.95, 0.915) - (fbm(uv * vec2(asp, 1.0) * 90.0) - 0.5) * 0.07;
  vec3 o = paper * mix(vec3(0.13, 0.13, 0.17), vec3(1.0), line * shade);
  return mix(base, mix(o, o * (0.55 + base * 0.65), 0.22), k);
}`,
  'thermal': `
vec3 effect(vec2 uv, float k, float t) {
  vec3 base = C(uv); float l = luma(soft(uv, 9.0)) * 0.7 + luma(base) * 0.3;
  l = clamp((l - 0.08) * 1.2 + (noise(uv * 260.0 + t * 20.0) - 0.5) * 0.035 + 0.025 * sin(t * 1.6 + uv.y * 4.0), 0.0, 1.0);
  vec3 o = mix(vec3(0.02, 0.0, 0.16), vec3(0.28, 0.02, 0.62), smoothstep(0.0, 0.22, l));
  o = mix(o, vec3(0.86, 0.06, 0.46), smoothstep(0.2, 0.42, l)); o = mix(o, vec3(1.0, 0.45, 0.05), smoothstep(0.4, 0.62, l));
  o = mix(o, vec3(1.0, 0.9, 0.2), smoothstep(0.6, 0.82, l)); o = mix(o, vec3(1.0), smoothstep(0.84, 1.0, l));
  float scan = fract(t * 0.28); o += vec3(0.25, 0.3, 0.4) * exp(-pow((uv.y - scan) * 26.0, 2.0)) * 0.45;
  return mix(base, o * (0.95 + 0.05 * sin(uv.y * 700.0)), k);
}`,
  'mirror-world': `
vec3 effect(vec2 uv, float k, float t) {
  vec2 q = (uv - 0.5) * vec2(asp, 1.0); float r = length(q), slice = PI / 6.0, a = atan(q.y, q.x) + t * 0.18;
  a = abs(mod(a, slice * 2.0) - slice); float turnBy = t * 0.11;
  vec2 p = turn(turnBy) * (vec2(cos(a), sin(a)) * r * 0.85) + vec2(sin(t * 0.31), cos(t * 0.23)) * 0.1;
  vec2 s = 1.0 - abs(mod(p / vec2(asp, 1.0) + 0.5, 2.0) - 1.0);
  float m = smoothstep(0.0, 0.3, k); float d = 0.006 * k * (0.4 + r);
  vec3 o = vec3(C(s + d).r, C(s).g, C(s - d).b), base = C(uv);
  o *= 0.88 + 0.3 * rainbow(r * 1.1 - t * 0.08); o += exp(-min(a, slice - a) * r * 210.0) * 0.16;
  return mix(base, o, m);
}`,
}

export const isPremiumTransition = (id: string): id is PremiumTransitionId => Object.hasOwn(TRANSITION_BODIES, id)
export const isPremiumEffect = (id: string | undefined): id is PremiumEffectId => !!id && Object.hasOwn(EFFECT_BODIES, id)
export const transitionShader = (id: PremiumTransitionId) => MIX_HEAD + TRANSITION_BODIES[id] + MIX_TAIL
export const effectShader = (id: PremiumEffectId) => FX_HEAD + EFFECT_BODIES[id] + FX_TAIL
