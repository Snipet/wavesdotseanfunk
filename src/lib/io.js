import { makeSource } from './engine/engine.js';
import { toast } from './state.svelte.js';

const CLEAN_KEYS = ['x', 'y', 'shape', 'lineLen', 'lineAngle', 'wave', 'freq', 'amp', 'phase',
  'sigma', 'pulseWidth', 'chirpF1', 'chirpT', 'motion', 'motionSpeed', 'motionAngle',
  'orbitRadius', 'muted', 'solo', 'arrayTag'];

export function saveScene(S, engine, name = 'scene') {
  const sources = S.sources.map(s => {
    const o = {};
    for (const k of CLEAN_KEYS) o[k] = s[k];
    return o;
  });
  const obj = {
    app: 'wavesdotseanfunk', version: 1,
    meta: { name, created: new Date().toISOString() },
    sim: {
      resolution: S.resolution, courantFrac: S.courantFrac, damping: S.damping,
      substeps: S.substeps, stencil: S.stencil, headroom: S.headroom
    },
    boundaries: { ...S.edges, spongeDepth: S.spongeDepth, spongeStrength: S.spongeStrength },
    display: {
      view: S.display.view, colormap: S.display.colormap, gain: S.display.gain,
      gamma: S.display.gamma, tau: S.display.tau, theme: S.theme,
      overlays: { grid: S.display.grid, glyphs: S.display.glyphs }
    },
    materials: { png: engine.materialsToPng() },
    sources,
    probes: S.probes.map(p => ({ x: p.x, y: p.y })),
    field: null
  };
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'waves-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Scene saved');
}

export async function loadScene(text, S, engine) {
  let obj;
  try { obj = JSON.parse(text); } catch { toast('Not a valid scene file'); return; }
  if (obj.app !== 'wavesdotseanfunk' && obj.app !== 'wavelab') { toast('Not a scene file from this app'); return; }
  try {
    engine.resetAll();
    const sim = obj.sim || {};
    if (sim.courantFrac != null) S.courantFrac = clamp(sim.courantFrac, 0.05, 0.95);
    if (sim.damping != null) S.damping = clamp(sim.damping, 0, 0.05);
    if (sim.substeps != null) S.substeps = clamp(sim.substeps | 0, 0, 16);
    if (sim.stencil === 9 || sim.stencil === 5) S.stencil = sim.stencil;
    if (sim.headroom != null) S.headroom = clamp(sim.headroom, 0.5, 0.95);
    const b = obj.boundaries || {};
    for (const e of ['top', 'right', 'bottom', 'left']) {
      if (['reflect', 'free', 'open', 'wrap'].includes(b[e])) S.edges[e] = b[e];
    }
    if (b.spongeDepth != null) S.spongeDepth = clamp(b.spongeDepth, 8, 96);
    if (b.spongeStrength != null) S.spongeStrength = clamp(b.spongeStrength, 0.005, 0.2);
    const d = obj.display || {};
    if (d.view) S.display.view = d.view;
    if (d.colormap) { S.display.colormap = d.colormap; S.display.cmapUser = true; }
    if (d.gain != null) S.display.gain = clamp(d.gain, 0.1, 20);
    if (d.gamma != null) S.display.gamma = clamp(d.gamma, 0.5, 2.2);
    if (d.tau != null) S.display.tau = clamp(d.tau, 0.2, 10);
    if (d.theme === 'lab' || d.theme === 'studio') S.theme = d.theme;
    for (const so of obj.sources || []) {
      if (S.sources.length >= 40) break;
      S.sources.push(makeSource({ ...pickClean(so), t0: 0 }));
    }
    for (const p of obj.probes || []) {
      if (S.probes.length >= 8) break;
      S.probes.push({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) });
    }
    if (obj.materials?.png) await engine.loadMaterialsPng(obj.materials.png);
    engine.resetField();
    toast('Scene loaded' + (obj.meta?.name ? ': ' + obj.meta.name : ''));
  } catch (e) {
    console.error(e);
    toast('Scene load failed — file may be corrupted');
  }
}

function pickClean(o) {
  const out = {};
  for (const k of CLEAN_KEYS) if (o[k] !== undefined) out[k] = o[k];
  if (out.freq != null) out.freq = clamp(out.freq, 0.2, 20);
  if (out.amp != null) out.amp = clamp(out.amp, 0, 2);
  if (out.x != null) out.x = clamp(out.x, 0, 1);
  if (out.y != null) out.y = clamp(out.y, 0, 1);
  return out;
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, +v || 0)); }

export function screenshot(fieldCanvas) {
  const overlay = document.querySelector('canvas.overlay');
  const c = document.createElement('canvas');
  c.width = fieldCanvas.width; c.height = fieldCanvas.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(fieldCanvas, 0, 0);
  if (overlay) ctx.drawImage(overlay, 0, 0, c.width, c.height);
  const a = document.createElement('a');
  a.href = c.toDataURL('image/png');
  a.download = 'waves-' + Date.now() + '.png';
  a.click();
  toast('Screenshot saved');
}

export function openScenePicker(S, engine) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (f) loadScene(await f.text(), S, engine);
  };
  input.click();
}
