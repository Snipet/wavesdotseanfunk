import { VS_QUAD, FS_STEP, FS_INTENSITY, FS_RESAMPLE, FS_RENDER, MAX_SOURCES, MAX_POKES } from './shaders.js';

// One sim second = STEPS_PER_SIMSEC solver steps (60 fps x 4 substeps at 1x).
export const STEPS_PER_SIMSEC = 240;
const DT = 1 / STEPS_PER_SIMSEC;      // sim seconds per solver step
const ABSORB_MAX = 0.12;              // extra per-step damping at absorber = 1

const STENCIL_LIMIT = { 5: Math.SQRT1_2, 9: Math.sqrt(3) / 2 };

export const VIEW_IDS = { height: 0, water: 1, intensity: 2, contours: 3, slope: 4 };
export const CMAP_IDS = { deep: 0, ocean: 1, phosphor: 2, ink: 3, ember: 4, viridis: 5 };

const SPEED_NEUTRAL = 128;

export function encodeSpeed(mult) {
  if (Math.abs(mult - 1) < 1e-3) return SPEED_NEUTRAL;
  if (mult < 1) return Math.round(Math.max(0, Math.min(127, ((mult - 0.2) / 0.8) * 128)));
  return Math.round(Math.max(129, Math.min(255, 128 + ((mult - 1) / 2) * 127)));
}
export function decodeSpeed(b) {
  if (Math.abs(b - 128) < 1.5) return 1;
  return b < 128 ? 0.2 + (b / 128) * 0.8 : 1 + ((b - 128) / 127) * 2;
}

let nextId = 1;

export function makeSource(over = {}) {
  return {
    id: nextId++,
    x: 0.5, y: 0.5,               // normalized position
    shape: 'point',               // 'point' | 'line'
    lineLen: 0.35,                // fraction of short side
    lineAngle: 90,                // degrees
    wave: 'cont',                 // cont | pulse | packet | chirp | noise
    freq: 4, amp: 1, phase: 0,    // sim-Hz, 0..2, degrees
    sigma: 2,                     // cells (at 512 reference; scaled with grid)
    pulseWidth: 0.15,             // seconds (pulse/packet)
    chirpF1: 12, chirpT: 6,       // chirp target + duration
    motion: 'none',               // none | linear | orbit
    motionSpeed: 0.7,             // x wave speed
    motionAngle: 0,               // degrees, for linear
    orbitRadius: 0.15,            // normalized
    muted: false, solo: false,
    arrayTag: null,
    t0: 0,
    _ph: 0, _noise: 0, _mx: null, _my: null,
    ...over
  };
}

export class WaveEngine {
  constructor(canvas, params, hooks = {}) {
    this.canvas = canvas;
    this.P = params;              // shared reactive state object (read every frame)
    this.hooks = hooks;           // { onToast, onFrame, onStats, onProbeSample }
    this.W = 0; this.H = 0;
    this.simTime = 0;
    this.stepCount = 0;
    this.playing = true;
    this.pokes = [];              // transient {x,y(grid),sigma,strength,age,dur}
    this.maxMult = 1;
    this.undoStack = [];
    this.redoStack = [];
    this._stepOnce = 0;
    this._frames = 0;
    this._fpsT = performance.now();
    this._fps = 60;
    this._rainAcc = 0;
    this._matDirty = true;
    this._destroyed = false;
    this._lost = false;

    const gl = canvas.getContext('webgl2', {
      antialias: false, alpha: false, depth: false, stencil: false,
      preserveDrawingBuffer: true, powerPreference: 'high-performance'
    });
    if (!gl) { this.failed = 'nowebgl2'; return; }
    this.gl = gl;
    const extF = gl.getExtension('EXT_color_buffer_float');
    const extH = extF ? null : gl.getExtension('EXT_color_buffer_half_float');
    if (!extF && !extH) { this.failed = 'nofloat'; return; }
    this.half = !extF;

    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this._lost = true; }, false);
    canvas.addEventListener('webglcontextrestored', () => { this._rebuild(); }, false);

    this._build();
  }

  _build() {
    const gl = this.gl;
    this.progStep = this._program(VS_QUAD, FS_STEP);
    this.progInt = this._program(VS_QUAD, FS_INTENSITY);
    this.progRes = this._program(VS_QUAD, FS_RESAMPLE);
    this.progRender = this._program(VS_QUAD, FS_RENDER);
    this.vao = gl.createVertexArray();
    this.fbo = gl.createFramebuffer();
    this._sizeToCanvas(true);
    this._lost = false;
  }

  _rebuild() {
    // context restored: rebuild pipeline; field clears but materials + sources survive
    this._build();
    this._matDirty = true;
    this.hooks.onToast?.('Graphics context restored — field cleared, drawings kept');
  }

  _program(vsSrc, fsSrc) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  _makeFieldTex(w, h) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    return t;
  }

  _makeMatTex(w, h) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return t;
  }

  // Compute grid dims from canvas aspect + resolution (cells on the short side)
  _gridDims() {
    const res = this.P.resolution;
    const cw = this.canvas.width, ch = this.canvas.height;
    const aspect = cw / Math.max(1, ch);
    let W, H;
    if (aspect >= 1) { H = res; W = Math.min(2048, Math.round(res * aspect)); }
    else { W = res; H = Math.min(2048, Math.round(res / aspect)); }
    return [Math.max(64, W), Math.max(64, H)];
  }

  _sizeToCanvas(fresh) {
    const gl = this.gl;
    const [W, H] = this._gridDims();
    if (!fresh && W === this.W && H === this.H) return;

    const oldA = this.texA, oldB = this.texB, oldI = this.intA, oldIB = this.intB;
    const oldMatTex = this.matTex;
    const oldW = this.W, oldH = this.H;
    const oldMat = this.mat;

    this.W = W; this.H = H;
    this.texA = this._makeFieldTex(W, H);
    this.texB = this._makeFieldTex(W, H);
    this.intA = this._makeFieldTex(W, H);
    this.intB = this._makeFieldTex(W, H);
    this.matTex = this._makeMatTex(W, H);
    const newMat = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) newMat[i * 4 + 2] = SPEED_NEUTRAL;

    if (!fresh && oldA && oldW) {
      // resample field + intensity bilinearly so waves survive a resize
      this._resamplePass(oldA, oldW, oldH, this.texA, W, H);
      this._resamplePass(oldB, oldW, oldH, this.texB, W, H);
      this._resamplePass(oldI, oldW, oldH, this.intA, W, H);
      // materials: nearest with threshold keeps walls crisp
      for (let y = 0; y < H; y++) {
        const sy = Math.min(oldH - 1, Math.round((y + 0.5) / H * oldH - 0.5));
        for (let x = 0; x < W; x++) {
          const sx = Math.min(oldW - 1, Math.round((x + 0.5) / W * oldW - 0.5));
          const si = (sy * oldW + sx) * 4, di = (y * W + x) * 4;
          newMat[di] = oldMat[si]; newMat[di + 1] = oldMat[si + 1];
          newMat[di + 2] = oldMat[si + 2]; newMat[di + 3] = oldMat[si + 3];
        }
      }
      gl.deleteTexture(oldA); gl.deleteTexture(oldB); gl.deleteTexture(oldI);
    } else {
      this._clearTex(this.texA); this._clearTex(this.texB); this._clearTex(this.intA);
    }
    if (oldIB) gl.deleteTexture(oldIB);
    if (oldMatTex && oldIB !== oldMatTex) gl.deleteTexture(oldMatTex);
    this._clearTex(this.intB);
    this.mat = newMat;
    this._matDirty = true;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  _clearTex(tex) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  _resamplePass(srcTex, sw, sh, dstTex, dw, dh) {
    const gl = this.gl;
    gl.useProgram(this.progRes);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dstTex, 0);
    gl.viewport(0, 0, dw, dh);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(gl.getUniformLocation(this.progRes, 'uTex'), 0);
    gl.uniform2i(gl.getUniformLocation(this.progRes, 'uSrcSize'), sw, sh);
    gl.uniform2i(gl.getUniformLocation(this.progRes, 'uDstSize'), dw, dh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (w === this.canvas.width && h === this.canvas.height) return;
    this.canvas.width = w; this.canvas.height = h;
    this._sizeToCanvas(false);
  }

  setResolution() { this._sizeToCanvas(false); }

  // ---------------------------------------------------------------- Courant
  courant() {
    const P = this.P;
    const limit = STENCIL_LIMIT[P.stencil] || STENCIL_LIMIT[5];
    const cap = limit * P.headroom / Math.max(1, this.maxMult);
    return cap * P.courantFrac;
  }
  // wave speed in cells per sim-second (at 1x local multiplier)
  waveSpeed() { return this.courant() * STEPS_PER_SIMSEC; }

  // -------------------------------------------------------------- materials
  snapshotMaterials() {
    this.undoStack.push(new Uint8ClampedArray(this.mat));
    if (this.undoStack.length > 16) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(new Uint8ClampedArray(this.mat));
    this.mat.set(this.undoStack.pop());
    this._recomputeMaxMult();
    this._matDirty = true;
    return true;
  }
  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(new Uint8ClampedArray(this.mat));
    this.mat.set(this.redoStack.pop());
    this._recomputeMaxMult();
    this._matDirty = true;
    return true;
  }

  _recomputeMaxMult() {
    let mx = 128;
    const m = this.mat;
    for (let i = 2; i < m.length; i += 4) if (m[i] > mx) mx = m[i];
    this.maxMult = decodeSpeed(mx);
  }

  clearMaterials(kind = 'all') {
    this.snapshotMaterials();
    const m = this.mat;
    for (let i = 0; i < m.length; i += 4) {
      if (kind === 'all' || kind === 'walls') m[i] = 0;
      if (kind === 'all' || kind === 'absorbers') m[i + 1] = 0;
      if (kind === 'all' || kind === 'media') m[i + 2] = SPEED_NEUTRAL;
    }
    if (kind === 'all' || kind === 'media') this.maxMult = 1;
    this._matDirty = true;
  }

  // Apply material at one pixel with coverage a (0..1)
  _applyMat(idx, mat, a, P) {
    const m = this.mat;
    const i = idx * 4;
    if (mat === 'wall') m[i] = Math.max(m[i], a * 255);
    else if (mat === 'absorber') m[i + 1] = Math.max(m[i + 1], a * P.brush.strength * 255);
    else if (mat === 'slow' || mat === 'fast') {
      const target = encodeSpeed(mat === 'slow' ? P.brush.slowSpeed : P.brush.fastSpeed);
      const s = a * P.brush.strength;
      m[i + 2] = m[i + 2] * (1 - s) + target * s;
      if (mat === 'fast' && P.brush.fastSpeed > this.maxMult) this.maxMult = P.brush.fastSpeed;
    } else if (mat === 'eraser') {
      m[i] *= (1 - a); m[i + 1] *= (1 - a);
      m[i + 2] = m[i + 2] * (1 - a) + SPEED_NEUTRAL * a;
    }
  }

  paintDisk(cx, cy, r, softness, mat) {
    const P = this.P;
    const W = this.W, H = this.H;
    const rr = Math.max(0.7, r);
    const x0 = Math.max(0, Math.floor(cx - rr - 1)), x1 = Math.min(W - 1, Math.ceil(cx + rr + 1));
    const y0 = Math.max(0, Math.floor(cy - rr - 1)), y1 = Math.min(H - 1, Math.ceil(cy + rr + 1));
    const soft = Math.max(0.5, rr * softness);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        let a = (rr - d) / soft + 0.5;
        a = a < 0 ? 0 : a > 1 ? 1 : a;
        if (a > 0.003) this._applyMat(y * W + x, mat, a, P);
      }
    }
    this._matDirty = true;
  }

  // Stroke with symmetry: stamps disks along a segment
  strokeBrush(x0, y0, x1, y1) {
    const P = this.P;
    const b = P.brush;
    const rad = b.size / 2 * (Math.min(this.W, this.H) / 512);
    const rr = Math.max(0.8, rad);
    const pts = this._symPoints(x0, y0).map((p, i) => [p, this._symPoints(x1, y1)[i]]);
    for (const [[ax, ay], [bx, by]] of pts) {
      const dist = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.ceil(dist / (rr / 2)));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        this.paintDisk(ax + (bx - ax) * t, ay + (by - ay) * t, rr, b.softness, b.material);
      }
    }
  }

  _symPoints(x, y) {
    const P = this.P;
    const W = this.W, H = this.H, cx = W / 2, cy = H / 2;
    const mode = P.brush.symmetry;
    if (mode === 'none') return [[x, y]];
    if (mode === 'mirror-x') return [[x, y], [W - x, y]];
    if (mode === 'mirror-y') return [[x, y], [x, H - y]];
    if (mode === '4-fold') return [[x, y], [W - x, y], [x, H - y], [W - x, H - y]];
    // radial-N
    const n = Math.max(3, Math.min(12, P.brush.sectors | 0));
    const dx = x - cx, dy = y - cy;
    const r = Math.hypot(dx, dy), a0 = Math.atan2(dy, dx);
    const out = [];
    for (let k = 0; k < n; k++) {
      const a = a0 + (2 * Math.PI * k) / n;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return out;
  }

  // Bar (rotated rectangle) — used by stamps. Coordinates in grid cells.
  paintBar(cx, cy, len, thick, angleRad, mat, gaps = []) {
    const P = this.P;
    const W = this.W, H = this.H;
    const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
    const hl = len / 2, ht = Math.max(0.8, thick / 2);
    const ex = Math.abs(ca) * hl + Math.abs(sa) * ht + 2;
    const ey = Math.abs(sa) * hl + Math.abs(ca) * ht + 2;
    const x0 = Math.max(0, Math.floor(cx - ex)), x1 = Math.min(W - 1, Math.ceil(cx + ex));
    const y0 = Math.max(0, Math.floor(cy - ey)), y1 = Math.min(H - 1, Math.ceil(cy + ey));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx, dy = y - cy;
        const u = dx * ca + dy * sa;        // along
        const v = -dx * sa + dy * ca;       // across
        if (Math.abs(u) > hl || Math.abs(v) > ht + 1) continue;
        let inGap = false;
        for (const g of gaps) if (Math.abs(u - g.offset) < g.width / 2) { inGap = true; break; }
        if (inGap) continue;
        const aU = Math.min(1, hl - Math.abs(u) + 0.5);
        const aV = Math.min(1, ht - Math.abs(v) + 0.5);
        const a = Math.max(0, Math.min(aU, aV));
        if (a > 0.003) this._applyMat(y * W + x, mat, a, P);
      }
    }
    this._matDirty = true;
  }

  paintRing(cx, cy, radius, thick, mat, arc = null) {
    const P = this.P;
    const W = this.W, H = this.H;
    const ht = Math.max(0.8, thick / 2);
    const x0 = Math.max(0, Math.floor(cx - radius - ht - 1)), x1 = Math.min(W - 1, Math.ceil(cx + radius + ht + 1));
    const y0 = Math.max(0, Math.floor(cy - radius - ht - 1)), y1 = Math.min(H - 1, Math.ceil(cy + radius + ht + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        const a = Math.max(0, Math.min(1, ht - Math.abs(d - radius) + 0.5));
        if (a > 0.003) this._applyMat(y * W + x, mat, a, P);
      }
    }
    this._matDirty = true;
  }

  paintParabola(vx, vy, focal, extent, angleRad, mat, thick = 3) {
    // parabola opening along +axis direction; vertex at (vx,vy)
    const W = this.W, H = this.H, P = this.P;
    const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
    const ht = Math.max(0.9, thick / 2);
    const x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - vx, dy = y - vy;
        const u = dx * ca + dy * sa;
        const v = -dx * sa + dy * ca;
        if (Math.abs(v) > extent) continue;
        const uCurve = v * v / (4 * focal);
        const a = Math.max(0, Math.min(1, ht - Math.abs(u - uCurve) + 0.5));
        if (a > 0.003) this._applyMat(y * W + x, mat, a, P);
      }
    }
    this._matDirty = true;
  }

  paintLens(cx, cy, halfHeight, curvR, mat) {
    // biconvex lens: intersection of two circles of radius curvR
    const W = this.W, H = this.H, P = this.P;
    const d = Math.sqrt(Math.max(1, curvR * curvR - halfHeight * halfHeight));
    const c1x = cx - d, c2x = cx + d;
    const x0 = Math.max(0, Math.floor(cx - (curvR - d) - 2)), x1 = Math.min(W - 1, Math.ceil(cx + (curvR - d) + 2));
    const y0 = Math.max(0, Math.floor(cy - halfHeight - 2)), y1 = Math.min(H - 1, Math.ceil(cy + halfHeight + 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d1 = Math.hypot(x - c1x, y - cy), d2 = Math.hypot(x - c2x, y - cy);
        const a = Math.max(0, Math.min(1, Math.min(curvR - d1, curvR - d2) + 0.5));
        if (a > 0.003) this._applyMat(y * W + x, mat, a, P);
      }
    }
    this._matDirty = true;
  }

  commitStamp(ax, ay, bx, by) {
    const P = this.P;
    const st = P.stamp;
    const dx = bx - ax, dy = by - ay;
    const len = Math.max(8, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    const cx = (ax + bx) / 2, cy = (ay + by) / 2;
    const scale = Math.min(this.W, this.H) / 512;
    const th = Math.max(2, st.thickness * scale);
    this.snapshotMaterials();
    const mat = st.material;
    switch (st.shape) {
      case 'line': this.paintBar(cx, cy, len, th, ang, mat); break;
      case 'box': {
        const hw = Math.abs(dx) / 2, hh = Math.abs(dy) / 2;
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        this.paintBar(mx, ay, hw * 2 + th, th, 0, mat);
        this.paintBar(mx, by, hw * 2 + th, th, 0, mat);
        this.paintBar(ax, my, hh * 2 + th, th, Math.PI / 2, mat);
        this.paintBar(bx, my, hh * 2 + th, th, Math.PI / 2, mat);
        break;
      }
      case 'ring': this.paintRing(ax, ay, len, th, mat); break;
      case 'slit': this.paintBar(cx, cy, len, th, ang, mat, [{ offset: 0, width: st.slitWidth * scale }]); break;
      case 'dslit': {
        const s = st.slitSep * scale / 2;
        this.paintBar(cx, cy, len, th, ang, mat,
          [{ offset: -s, width: st.slitWidth * scale }, { offset: s, width: st.slitWidth * scale }]);
        break;
      }
      case 'grating': {
        const gaps = [];
        const n = st.slitCount | 0;
        const pitch = st.pitch * scale;
        for (let i = 0; i < n; i++) gaps.push({ offset: (i - (n - 1) / 2) * pitch, width: st.slitWidth * scale });
        this.paintBar(cx, cy, len, th, ang, mat, gaps);
        break;
      }
      case 'parabola': this.paintParabola(ax, ay, Math.max(8, len / 4), len, ang, mat, th); break;
      case 'lens': this.paintLens(cx, cy, Math.max(10, len / 2), Math.max(len * 0.75, len / 2 + 8), 'slow'); break;
    }
  }

  // ------------------------------------------------------------------ pokes
  poke(gx, gy, strengthMul = 1) {
    const P = this.P;
    const scale = Math.min(this.W, this.H) / 512;
    this.pokes.push({
      x: gx, y: gy,
      sigma: Math.max(1, P.poke.radius * scale * 0.5),
      strength: P.poke.strength * strengthMul,
      age: 0, dur: 6
    });
    if (this.pokes.length > MAX_POKES) this.pokes.splice(0, this.pokes.length - MAX_POKES);
  }

  // -------------------------------------------------------------- sources
  addSource(over) {
    const s = makeSource({ t0: this.simTime, ...over });
    this.P.sources.push(s);
    return s;
  }
  removeSource(id) {
    const i = this.P.sources.findIndex(s => s.id === id);
    if (i >= 0) this.P.sources.splice(i, 1);
    if (this.P.selectedSource === id) this.P.selectedSource = null;
  }

  _sourceValue(s, t) {
    // returns injection value for this substep
    if (s.muted) return 0;
    const anySolo = this.P.sources.some(q => q.solo);
    if (anySolo && !s.solo) return 0;
    const A = s.amp * 0.055;
    const age = t - s.t0;
    switch (s.wave) {
      case 'cont':
        s._ph += 2 * Math.PI * s.freq * DT;
        return A * Math.sin(s._ph + s.phase * Math.PI / 180) * (0.5 + s.freq / 8);
      case 'pulse': {
        const tc = s.pulseWidth * 2.5;
        const e = (age - tc) / s.pulseWidth;
        return A * 10 * Math.exp(-0.5 * e * e);
      }
      case 'packet': {
        const tc = s.pulseWidth * 3;
        const e = (age - tc) / s.pulseWidth;
        s._ph += 2 * Math.PI * s.freq * DT;
        return A * 6 * Math.sin(s._ph + s.phase * Math.PI / 180) * Math.exp(-0.5 * e * e) * (0.5 + s.freq / 8);
      }
      case 'chirp': {
        const frac = (age % s.chirpT) / s.chirpT;
        const f = s.freq + (s.chirpF1 - s.freq) * frac;
        s._ph += 2 * Math.PI * f * DT;
        return A * Math.sin(s._ph) * (0.5 + f / 8);
      }
      case 'noise': {
        const alpha = Math.min(1, 2 * Math.PI * Math.max(0.5, s.freq) * DT);
        s._noise += alpha * ((Math.random() * 2 - 1) - s._noise);
        return A * 3 * s._noise;
      }
    }
    return 0;
  }

  _sourcePos(s, t) {
    // returns [gx, gy] applying motion; updates cached position
    const W = this.W, H = this.H;
    let gx = s.x * W, gy = s.y * H;
    if (s.motion === 'none') { s._mx = null; return [gx, gy]; }
    const cCells = this.waveSpeed() * Math.min(W, H) / Math.min(W, H); // cells per sim-sec
    const v = s.motionSpeed * this.waveSpeed();                        // cells / sim-sec
    if (s.motion === 'orbit') {
      const r = s.orbitRadius * Math.min(W, H);
      const omega = r > 0.5 ? v / r : 0;
      const a = omega * (t - s.t0);
      return [gx + r * Math.cos(a), gy + r * Math.sin(a)];
    }
    // linear: bounce inside the tank
    if (s._mx == null) { s._mx = gx; s._my = gy; s._vx = Math.cos(s.motionAngle * Math.PI / 180); s._vy = Math.sin(s.motionAngle * Math.PI / 180); }
    s._mx += s._vx * v * DT;
    s._my += s._vy * v * DT;
    if (s._mx < 4) { s._mx = 4; s._vx = Math.abs(s._vx); }
    if (s._mx > W - 4) { s._mx = W - 4; s._vx = -Math.abs(s._vx); }
    if (s._my < 4) { s._my = 4; s._vy = Math.abs(s._vy); }
    if (s._my > H - 4) { s._my = H - 4; s._vy = -Math.abs(s._vy); }
    return [s._mx, s._my];
  }

  fireSource(id) {
    const s = this.P.sources.find(q => q.id === id);
    if (s) { s.t0 = this.simTime; s._ph = 0; }
  }

  syncPhases() {
    for (const s of this.P.sources) { s._ph = 0; s.phase = 0; s.t0 = this.simTime; }
  }

  // -------------------------------------------------------------- field ops
  resetField() {
    this._clearTex(this.texA); this._clearTex(this.texB);
    this._clearTex(this.intA); this._clearTex(this.intB);
    this.simTime = 0;
    for (const s of this.P.sources) { s.t0 = 0; s._ph = 0; s._mx = null; }
    this.pokes.length = 0;
  }

  resetAll() {
    this.resetField();
    this.mat.fill(0);
    for (let i = 2; i < this.mat.length; i += 4) this.mat[i] = SPEED_NEUTRAL;
    this.maxMult = 1;
    this._matDirty = true;
    this.P.sources.length = 0;
    this.P.probes.length = 0;
    this.P.selectedSource = null;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  stepOnce() { this._stepOnce = 1; }

  // ------------------------------------------------------------- main loop
  start() {
    const loop = () => {
      if (this._destroyed) return;
      this._raf = requestAnimationFrame(loop);
      if (this._lost) return;
      try { this.frame(); } catch (e) { console.error(e); }
    };
    this._raf = requestAnimationFrame(loop);
    // note: hidden tabs stop receiving rAF, which pauses the sim for free —
    // stepping is per-frame, not per-elapsed-time, so there is no catch-up jump
  }

  destroy() {
    this._destroyed = true;
    cancelAnimationFrame(this._raf);
  }

  frame() {
    const gl = this.gl, P = this.P;

    // fps
    this._frames++;
    const now = performance.now();
    if (now - this._fpsT > 500) {
      this._fps = this._frames * 1000 / (now - this._fpsT);
      this._frames = 0; this._fpsT = now;
    }

    if (this._matDirty) {
      gl.bindTexture(gl.TEXTURE_2D, this.matTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(this.mat.buffer));
      this._matDirty = false;
    }

    let steps = this.playing ? P.substeps : 0;
    if (this._stepOnce) { steps = this._stepOnce; this._stepOnce = 0; }

    // rain mode
    if (P.tool === 'poke' && P.poke.rain && this.playing && steps > 0) {
      this._rainAcc += P.poke.rainRate / this._fpsSafe();
      while (this._rainAcc >= 1) {
        this._rainAcc -= 1;
        const scale = Math.min(this.W, this.H) / 512;
        this.pokes.push({
          x: Math.random() * this.W, y: Math.random() * this.H,
          sigma: Math.max(1, (1 + Math.random() * 4) * scale),
          strength: (0.4 + Math.random() * 0.8) * (Math.random() < 0.12 ? -1 : 1),
          age: 0, dur: 5
        });
      }
      if (this.pokes.length > MAX_POKES) this.pokes.splice(0, this.pokes.length - MAX_POKES);
    }

    for (let i = 0; i < steps; i++) this._substep();

    // intensity EMA
    const dtF = steps * DT;
    const k = steps > 0 ? 1 - Math.exp(-dtF / Math.max(0.05, P.display.tau)) : 0;
    if (k > 0) this._intensityPass(k);

    this._renderPass();

    // probes readback (sync, tiny)
    if (P.probes.length && this.hooks.onProbeSample) {
      const vals = this._readProbes();
      this.hooks.onProbeSample(vals, dtF);
    }

    // NaN watchdog
    if ((this.stepCount & 255) === 0 && steps > 0) this._watchdog();

    this.hooks.onFrame?.();
    if ((this._frames & 7) === 0) {
      this.hooks.onStats?.({
        fps: this._fps,
        sps: Math.round(this._fps * steps),
        w: this.W, h: this.H,
        courant: this.courant(),
        maxMult: this.maxMult
      });
    }
  }

  _fpsSafe() { return Math.max(20, Math.min(120, this._fps)); }

  _substep() {
    const gl = this.gl, P = this.P;
    const t = this.simTime;
    const prog = this.progStep;
    gl.useProgram(prog);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texB, 0);
    gl.viewport(0, 0, this.W, this.H);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.matTex);

    const U = (n) => gl.getUniformLocation(prog, n);
    gl.uniform1i(U('uField'), 0);
    gl.uniform1i(U('uMat'), 1);
    gl.uniform2i(U('uGrid'), this.W, this.H);
    gl.uniform1f(U('uCourant'), this.courant());
    gl.uniform1f(U('uGamma'), P.damping);
    gl.uniform1f(U('uAbsorbMax'), ABSORB_MAX);
    gl.uniform1i(U('uStencil'), P.stencil === 9 ? 1 : 0);
    const em = { reflect: 0, free: 1, open: 2, wrap: 3 };
    gl.uniform4i(U('uEdge'), em[P.edges.top], em[P.edges.right], em[P.edges.bottom], em[P.edges.left]);
    const scale = Math.min(this.W, this.H) / 512;
    gl.uniform1f(U('uSpongeDepth'), Math.max(4, P.spongeDepth * scale));
    gl.uniform1f(U('uSpongeStr'), P.spongeStrength);

    // sources
    const srcA = this._srcA || (this._srcA = new Float32Array(MAX_SOURCES * 4));
    const srcB = this._srcB || (this._srcB = new Float32Array(MAX_SOURCES * 4));
    let ns = 0;
    for (const s of P.sources) {
      if (ns >= MAX_SOURCES) break;
      const val = this._sourceValue(s, t);
      const [gx, gy] = this._sourcePos(s, t);
      srcA[ns * 4] = gx; srcA[ns * 4 + 1] = gy;
      srcA[ns * 4 + 2] = Math.max(0.6, s.sigma * scale);
      srcA[ns * 4 + 3] = val;
      const isLine = s.shape === 'line' ? 1 : 0;
      const a = s.lineAngle * Math.PI / 180;
      srcB[ns * 4] = isLine;
      srcB[ns * 4 + 1] = Math.cos(a); srcB[ns * 4 + 2] = Math.sin(a);
      srcB[ns * 4 + 3] = s.lineLen * Math.min(this.W, this.H) / 2;
      ns++;
    }
    gl.uniform1i(U('uNS'), ns);
    if (ns) {
      gl.uniform4fv(U('uSrcA'), srcA.subarray(0, ns * 4));
      gl.uniform4fv(U('uSrcB'), srcB.subarray(0, ns * 4));
    }

    // pokes
    const pk = this._pk || (this._pk = new Float32Array(MAX_POKES * 4));
    let np = 0;
    for (const p of this.pokes) {
      if (np >= MAX_POKES) break;
      const env = Math.sin(Math.PI * Math.min(1, p.age / p.dur));
      pk[np * 4] = p.x; pk[np * 4 + 1] = p.y;
      pk[np * 4 + 2] = p.sigma;
      pk[np * 4 + 3] = p.strength * env * 0.55;
      p.age++;
      np++;
    }
    this.pokes = this.pokes.filter(p => p.age < p.dur);
    gl.uniform1i(U('uNP'), np);
    if (np) gl.uniform4fv(U('uPoke'), pk.subarray(0, np * 4));

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const tmp = this.texA; this.texA = this.texB; this.texB = tmp;
    this.simTime += DT;
    this.stepCount++;
  }

  _intensityPass(k) {
    const gl = this.gl;
    gl.useProgram(this.progInt);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.intB, 0);
    gl.viewport(0, 0, this.W, this.H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.intA);
    gl.uniform1i(gl.getUniformLocation(this.progInt, 'uField'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progInt, 'uPrev'), 1);
    gl.uniform1f(gl.getUniformLocation(this.progInt, 'uK'), k);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const tmp = this.intA; this.intA = this.intB; this.intB = tmp;
  }

  _renderPass() {
    const gl = this.gl, P = this.P, D = P.display;
    gl.useProgram(this.progRender);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.intA);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.matTex);
    const U = (n) => gl.getUniformLocation(this.progRender, n);
    gl.uniform1i(U('uField'), 0);
    gl.uniform1i(U('uIntens'), 1);
    gl.uniform1i(U('uMat'), 2);
    gl.uniform2i(U('uGrid'), this.W, this.H);
    gl.uniform2f(U('uCanvas'), this.canvas.width, this.canvas.height);
    gl.uniform1i(U('uView'), VIEW_IDS[D.view] ?? 0);
    gl.uniform1i(U('uCmap'), CMAP_IDS[D.colormap] ?? 1);
    gl.uniform1f(U('uGain'), D.gain);
    gl.uniform1f(U('uGamma'), D.gamma);
    gl.uniform1f(U('uContourN'), D.contours);
    const az = D.lightAz * Math.PI / 180, el = D.lightEl * Math.PI / 180;
    gl.uniform3f(U('uLight'), Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el));
    gl.uniform1f(U('uSpec'), D.spec);
    gl.uniform1f(U('uMatOpacity'), D.matOpacity);
    gl.uniform1i(U('uGridOverlay'), D.grid === 'off' ? 0 : D.grid === 'coarse' ? 1 : 2);
    gl.uniform1i(U('uSponges'), D.sponges ? 1 : 0);
    const em = { reflect: 0, free: 1, open: 2, wrap: 3 };
    gl.uniform4i(U('uEdge'), em[P.edges.top], em[P.edges.right], em[P.edges.bottom], em[P.edges.left]);
    const scale = Math.min(this.W, this.H) / 512;
    gl.uniform1f(U('uSpongeDepth'), Math.max(4, P.spongeDepth * scale));
    gl.uniform1i(U('uTheme'), P.theme === 'studio' ? 1 : 0);
    const wall = P.theme === 'studio' ? [0.18, 0.16, 0.15] : [0.72, 0.76, 0.86];
    gl.uniform3f(U('uWallCol'), wall[0], wall[1], wall[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  _readProbes() {
    const gl = this.gl, P = this.P;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texA, 0);
    const px = this._probeBuf || (this._probeBuf = new Float32Array(4));
    const out = [];
    for (const p of P.probes) {
      const gx = Math.max(0, Math.min(this.W - 1, Math.round(p.x * this.W)));
      const gy = Math.max(0, Math.min(this.H - 1, Math.round(p.y * this.H)));
      try {
        gl.readPixels(gx, gy, 1, 1, gl.RGBA, gl.FLOAT, px);
        out.push(px[0]);
      } catch { out.push(0); }
    }
    return out;
  }

  _watchdog() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texA, 0);
    const px = new Float32Array(4);
    const pts = [[this.W >> 1, this.H >> 1], [this.W >> 2, this.H >> 2], [3 * this.W >> 2, 3 * this.H >> 2]];
    for (const [x, y] of pts) {
      try { gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, px); } catch { return; }
      if (!Number.isFinite(px[0]) || !Number.isFinite(px[1]) || Math.abs(px[0]) > 1e4) {
        this._clearTex(this.texA); this._clearTex(this.texB);
        this._clearTex(this.intA); this._clearTex(this.intB);
        this.hooks.onToast?.('Simulation hiccuped — field cleared (drawings kept)');
        return;
      }
    }
  }

  // ------------------------------------------------------------ save / load
  materialsToPng() {
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(this.W, this.H);
    img.data.set(this.mat);
    // PNG alpha premultiplies; keep A=255 and stash nothing there
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  async loadMaterialsPng(dataUrl) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, this.W, this.H);
    const data = ctx.getImageData(0, 0, this.W, this.H).data;
    this.mat.set(data);
    this._recomputeMaxMult();
    this._matDirty = true;
  }
}
