// GLSL ES 3.00 shaders for the wave simulator.
// Field texture: RG float, R = u(t), G = u(t-1). Grid row 0 = top of screen.
// Materials texture: RGBA8. R = wall, G = absorber, B = speed multiplier
// (0..127 maps 0.2x..1.0x, 128 = 1.0x, 129..255 maps 1.0x..3.0x), A unused.

export const MAX_SOURCES = 48;
export const MAX_POKES = 24;

export const VS_QUAD = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

// ---------------------------------------------------------------- sim substep
export const FS_STEP = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uField;
uniform sampler2D uMat;
uniform ivec2 uGrid;
uniform float uCourant;      // base Courant number (at 1x speed multiplier)
uniform float uGamma;        // global damping per step
uniform float uAbsorbMax;    // extra damping at absorber == 1
uniform int uStencil;        // 0 = 5-point, 1 = 9-point
uniform ivec4 uEdge;         // x=top y=right z=bottom w=left; 0 reflect,1 free,2 open,3 wrap
uniform float uSpongeDepth;
uniform float uSpongeStr;
uniform int uNS;
uniform vec4 uSrcA[${MAX_SOURCES}];  // x, y (grid), sigma, value
uniform vec4 uSrcB[${MAX_SOURCES}];  // isLine, dirX, dirY, halfLen
uniform int uNP;
uniform vec4 uPoke[${MAX_POKES}];    // x, y, sigma, value

out vec4 outC;

float speedMult(float b) {
  float bb = b * 255.0;
  if (abs(bb - 128.0) < 1.5) return 1.0;
  return bb < 128.0 ? mix(0.2, 1.0, bb / 128.0) : mix(1.0, 3.0, (bb - 128.0) / 127.0);
}

// Resolve a possibly-out-of-range coordinate against the edge rules.
// Returns -1 in x if the ghost value is 0 (Dirichlet outside).
ivec2 resolve(int x, int y) {
  if (x < 0)         { if (uEdge.w == 3) x += uGrid.x; else if (uEdge.w == 0) return ivec2(-1, 0); else x = 0; }
  if (x >= uGrid.x)  { if (uEdge.y == 3) x -= uGrid.x; else if (uEdge.y == 0) return ivec2(-1, 0); else x = uGrid.x - 1; }
  if (y < 0)         { if (uEdge.x == 3) y += uGrid.y; else if (uEdge.x == 0) return ivec2(-1, 0); else y = 0; }
  if (y >= uGrid.y)  { if (uEdge.z == 3) y -= uGrid.y; else if (uEdge.z == 0) return ivec2(-1, 0); else y = uGrid.y - 1; }
  return ivec2(x, y);
}

float uAt(int x, int y) {
  ivec2 p = resolve(x, y);
  if (p.x < 0) return 0.0;
  return texelFetch(uField, p, 0).r;
}

float c2At(int x, int y) {
  ivec2 p = resolve(x, y);
  if (p.x < 0) p = ivec2(clamp(x, 0, uGrid.x - 1), clamp(y, 0, uGrid.y - 1));
  float m = speedMult(texelFetch(uMat, p, 0).b);
  float c = uCourant * m;
  return c * c;
}

float spongeRamp(float d) {
  if (d >= uSpongeDepth) return 0.0;
  float t = 1.0 - d / uSpongeDepth;
  return uSpongeStr * t * t;
}

void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  int ix = ip.x, iy = ip.y;

  vec2 f = texelFetch(uField, ip, 0).rg;
  float uc = f.r, up = f.g;
  vec4 mat = texelFetch(uMat, ip, 0);

  float c2c = c2At(ix, iy);

  // Laplacian
  float L;
  float uE = uAt(ix + 1, iy), uW = uAt(ix - 1, iy);
  float uN = uAt(ix, iy - 1), uS = uAt(ix, iy + 1);
  if (uStencil == 0) {
    // flux-conservative variable-coefficient form: sum of face-averaged c^2 gradients
    float cE = 0.5 * (c2c + c2At(ix + 1, iy));
    float cW = 0.5 * (c2c + c2At(ix - 1, iy));
    float cN = 0.5 * (c2c + c2At(ix, iy - 1));
    float cS = 0.5 * (c2c + c2At(ix, iy + 1));
    L = cE * (uE - uc) + cW * (uW - uc) + cN * (uN - uc) + cS * (uS - uc);
  } else {
    float uNE = uAt(ix + 1, iy - 1), uNW = uAt(ix - 1, iy - 1);
    float uSE = uAt(ix + 1, iy + 1), uSW = uAt(ix - 1, iy + 1);
    L = c2c * (4.0 * (uE + uW + uN + uS) + (uNE + uNW + uSE + uSW) - 20.0 * uc) / 6.0;
  }

  // damping: global + absorber material + open-edge sponge
  float g = uGamma + mat.g * uAbsorbMax;
  if (uEdge.x == 2) g += spongeRamp(float(iy));
  if (uEdge.z == 2) g += spongeRamp(float(uGrid.y - 1 - iy));
  if (uEdge.w == 2) g += spongeRamp(float(ix));
  if (uEdge.y == 2) g += spongeRamp(float(uGrid.x - 1 - ix));

  // forcing: sources + pokes (soft Gaussian injection)
  float S = 0.0;
  vec2 pos = vec2(float(ix), float(iy));
  for (int i = 0; i < uNS; i++) {
    vec4 a = uSrcA[i];
    if (a.w == 0.0) continue;
    vec2 d = pos - a.xy;
    float dist2;
    vec4 b = uSrcB[i];
    if (b.x > 0.5) {
      float t = clamp(dot(d, b.yz), -b.w, b.w);
      vec2 pp = d - t * b.yz;
      dist2 = dot(pp, pp);
    } else {
      dist2 = dot(d, d);
    }
    float s2 = 2.0 * a.z * a.z;
    if (dist2 < 12.0 * s2) S += a.w * exp(-dist2 / s2);
  }
  for (int i = 0; i < uNP; i++) {
    vec4 a = uPoke[i];
    if (a.w == 0.0) continue;
    vec2 d = pos - a.xy;
    float dist2 = dot(d, d);
    float s2 = 2.0 * a.z * a.z;
    if (dist2 < 12.0 * s2) S += a.w * exp(-dist2 / s2);
  }

  float ha = 0.5 * g;
  float un = (2.0 * uc - (1.0 - ha) * up + L + S) / (1.0 + ha);

  un *= (1.0 - mat.r);            // walls clamp toward zero (phase-inverting reflector)
  un = clamp(un, -6.0, 6.0);      // belt-and-suspenders amplitude cap

  // Dirichlet edge rows for reflect boundaries
  if ((uEdge.x == 0 && iy == 0) || (uEdge.z == 0 && iy == uGrid.y - 1) ||
      (uEdge.w == 0 && ix == 0) || (uEdge.y == 0 && ix == uGrid.x - 1)) un = 0.0;

  outC = vec4(un, uc, 0.0, 1.0);
}`;

// ------------------------------------------------------------- intensity EMA
export const FS_INTENSITY = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform sampler2D uPrev;
uniform float uK;             // EMA coefficient this frame
out vec4 outC;
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  float u = texelFetch(uField, ip, 0).r;
  float prev = texelFetch(uPrev, ip, 0).r;
  outC = vec4(mix(prev, u * u, uK), 0.0, 0.0, 1.0);
}`;

// ----------------------------------------------------- resample (for resize)
export const FS_RESAMPLE = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform ivec2 uSrcSize;
uniform ivec2 uDstSize;
out vec4 outC;
vec4 fetchC(ivec2 p) {
  p = clamp(p, ivec2(0), uSrcSize - 1);
  return texelFetch(uTex, p, 0);
}
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(uDstSize);
  vec2 g = uv * vec2(uSrcSize) - 0.5;
  ivec2 i0 = ivec2(floor(g));
  vec2 fr = g - vec2(i0);
  vec4 a = mix(fetchC(i0), fetchC(i0 + ivec2(1, 0)), fr.x);
  vec4 b = mix(fetchC(i0 + ivec2(0, 1)), fetchC(i0 + ivec2(1, 1)), fr.x);
  outC = mix(a, b, fr.y);
}`;

// ------------------------------------------------------------------- render
export const FS_RENDER = `#version 300 es
precision highp float;

uniform sampler2D uField;
uniform sampler2D uIntens;
uniform sampler2D uMat;
uniform ivec2 uGrid;
uniform vec2 uCanvas;
uniform int uView;            // 0 height, 1 water, 2 intensity, 3 contours, 4 slope
uniform int uCmap;            // 0 deep, 1 ocean, 2 phosphor, 3 ink, 4 ember, 5 viridis
uniform float uGain;
uniform float uGamma;
uniform float uContourN;
uniform vec3 uLight;          // normalized light direction
uniform float uSpec;
uniform float uMatOpacity;
uniform int uGridOverlay;     // 0 off, 1 coarse, 2 fine
uniform int uSponges;         // draw sponge zone hint
uniform ivec4 uEdge;
uniform float uSpongeDepth;
uniform int uTheme;           // 0 lab, 1 studio
uniform vec3 uWallCol;
uniform vec3 uBgCol;

out vec4 outC;

float fieldAt(vec2 g) {
  ivec2 mx = uGrid - 1;
  vec2 gg = g - 0.5;
  ivec2 i0 = ivec2(floor(gg));
  vec2 fr = gg - vec2(i0);
  float a = texelFetch(uField, clamp(i0, ivec2(0), mx), 0).r;
  float b = texelFetch(uField, clamp(i0 + ivec2(1, 0), ivec2(0), mx), 0).r;
  float c = texelFetch(uField, clamp(i0 + ivec2(0, 1), ivec2(0), mx), 0).r;
  float d = texelFetch(uField, clamp(i0 + ivec2(1, 1), ivec2(0), mx), 0).r;
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}
float intensAt(vec2 g) {
  ivec2 mx = uGrid - 1;
  vec2 gg = g - 0.5;
  ivec2 i0 = ivec2(floor(gg));
  vec2 fr = gg - vec2(i0);
  float a = texelFetch(uIntens, clamp(i0, ivec2(0), mx), 0).r;
  float b = texelFetch(uIntens, clamp(i0 + ivec2(1, 0), ivec2(0), mx), 0).r;
  float c = texelFetch(uIntens, clamp(i0 + ivec2(0, 1), ivec2(0), mx), 0).r;
  float d = texelFetch(uIntens, clamp(i0 + ivec2(1, 1), ivec2(0), mx), 0).r;
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}

vec3 stops5(float t, vec3 c0, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  t = clamp(t, 0.0, 1.0) * 4.0;
  if (t < 1.0) return mix(c0, c1, t);
  if (t < 2.0) return mix(c1, c2, t - 1.0);
  if (t < 3.0) return mix(c2, c3, t - 2.0);
  return mix(c3, c4, t - 3.0);
}

vec3 cmap(int id, float t) {
  if (id == 0) return stops5(t, vec3(0.02,0.19,0.38), vec3(0.42,0.68,0.84), vec3(0.97,0.97,0.97), vec3(0.84,0.38,0.30), vec3(0.40,0.0,0.12));
  if (id == 1) return stops5(t, vec3(0.004,0.02,0.09), vec3(0.02,0.15,0.32), vec3(0.05,0.42,0.62), vec3(0.16,0.75,0.87), vec3(0.90,1.0,1.0));
  if (id == 2) return stops5(t, vec3(0.0,0.01,0.0), vec3(0.01,0.15,0.03), vec3(0.10,0.55,0.20), vec3(0.35,0.95,0.50), vec3(0.92,1.0,0.93));
  if (id == 3) return stops5(t, vec3(0.16,0.13,0.11), vec3(0.55,0.51,0.47), vec3(0.96,0.95,0.93), vec3(0.42,0.55,0.60), vec3(0.10,0.24,0.30));
  if (id == 4) return stops5(t, vec3(0.0,0.0,0.015), vec3(0.34,0.06,0.43), vec3(0.73,0.22,0.33), vec3(0.98,0.55,0.04), vec3(0.99,1.0,0.64));
  return stops5(t, vec3(0.27,0.0,0.33), vec3(0.23,0.32,0.55), vec3(0.13,0.57,0.55), vec3(0.37,0.79,0.38), vec3(0.99,0.91,0.15));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uCanvas;
  vec2 uvT = vec2(uv.x, 1.0 - uv.y);        // y measured from screen top = grid row 0
  vec2 g = uvT * vec2(uGrid);

  float u = fieldAt(g) * uGain;
  vec3 col;

  if (uView == 1) {
    // water: lit liquid from field gradient
    float gx = (fieldAt(g + vec2(1.2, 0.0)) - fieldAt(g - vec2(1.2, 0.0))) * uGain;
    float gy = (fieldAt(g + vec2(0.0, 1.2)) - fieldAt(g - vec2(0.0, 1.2))) * uGain;
    vec3 n = normalize(vec3(-gx * 7.0, -gy * 7.0, 1.0));
    float diff = max(dot(n, uLight), 0.0);
    vec3 h = normalize(uLight + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, h), 0.0), 70.0) * uSpec;
    if (uTheme == 0) {
      vec3 deepC = vec3(0.012, 0.05, 0.10);
      vec3 liteC = vec3(0.08, 0.32, 0.46);
      col = mix(deepC, liteC, diff * diff) + spec * vec3(0.65, 0.95, 1.0);
    } else {
      vec3 paper = vec3(0.965, 0.957, 0.937);
      float shade = 0.55 + 0.75 * diff * diff;
      col = paper * min(shade, 1.25) + spec * vec3(0.9);
      col = min(col, vec3(1.0));
    }
  } else if (uView == 2) {
    float I = intensAt(g) * uGain * uGain * 6.0;
    float t = pow(clamp(1.0 - exp(-I), 0.0, 1.0), uGamma);
    col = cmap(uCmap, t);
  } else if (uView == 4) {
    float gx = fieldAt(g + vec2(1.0, 0.0)) - fieldAt(g - vec2(1.0, 0.0));
    float gy = fieldAt(g + vec2(0.0, 1.0)) - fieldAt(g - vec2(0.0, 1.0));
    float m = length(vec2(gx, gy)) * uGain * 4.0;
    col = cmap(uCmap, pow(clamp(m, 0.0, 1.0), uGamma));
  } else {
    float m = pow(min(abs(u), 1.0), uGamma) * sign(u);
    float t = 0.5 + 0.5 * m;
    col = cmap(uCmap, t);
    if (uView == 3) {
      float lv = u * uContourN * 0.5;
      float w = fwidth(lv) + 1e-5;
      float d = abs(fract(lv) - 0.5);
      float line = 1.0 - smoothstep(0.0, w * 1.6, d);
      col = mix(col, uTheme == 0 ? vec3(0.0) : vec3(0.15), line * 0.55);
    }
  }

  // ---- materials compositing ----
  vec4 mat = texture(uMat, uvT);
  float bb = mat.b * 255.0;
  float slowA = bb < 126.5 ? clamp(1.0 - bb / 128.0, 0.0, 1.0) * 0.9 + 0.25 : 0.0;
  float fastA = bb > 129.5 ? clamp((bb - 128.0) / 127.0, 0.0, 1.0) * 0.9 + 0.25 : 0.0;
  vec3 slowTint = uTheme == 0 ? vec3(0.25, 0.45, 0.95) : vec3(0.35, 0.55, 0.85);
  vec3 fastTint = uTheme == 0 ? vec3(0.95, 0.55, 0.25) : vec3(0.90, 0.55, 0.30);
  col = mix(col, slowTint, min(slowA, 1.0) * uMatOpacity * 0.38);
  col = mix(col, fastTint, min(fastA, 1.0) * uMatOpacity * 0.30);

  if (mat.g > 0.01) {
    float hatch = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 14.0));
    vec3 foam = uTheme == 0 ? vec3(0.42, 0.40, 0.48) : vec3(0.62, 0.60, 0.56);
    col = mix(col, foam, mat.g * uMatOpacity * (0.35 + 0.30 * hatch));
  }
  col = mix(col, uWallCol, mat.r * uMatOpacity);

  // sponge-zone hint at open edges
  if (uSponges == 1) {
    float sd = 1e9;
    if (uEdge.x == 2) sd = min(sd, g.y);
    if (uEdge.z == 2) sd = min(sd, float(uGrid.y) - g.y);
    if (uEdge.w == 2) sd = min(sd, g.x);
    if (uEdge.y == 2) sd = min(sd, float(uGrid.x) - g.x);
    if (sd < uSpongeDepth) {
      float t = 1.0 - sd / uSpongeDepth;
      float stripe = 0.5 + 0.5 * sin((sd) * 1.1);
      col = mix(col, uTheme == 0 ? vec3(0.5, 0.6, 0.8) : vec3(0.3, 0.4, 0.5), t * t * 0.10 * stripe);
    }
  }

  // grid overlay
  if (uGridOverlay > 0) {
    float sp = uGridOverlay == 1 ? 64.0 : 16.0;
    vec2 q = abs(fract(g / sp) - 0.5);
    float w = fwidth(g.x / sp) * 1.2;
    float line = 1.0 - smoothstep(0.0, w * 1.5, min(q.x, q.y));
    col = mix(col, uTheme == 0 ? vec3(1.0) : vec3(0.0), line * 0.10);
  }

  outC = vec4(col, 1.0);
}`;
