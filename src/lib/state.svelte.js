// Shared app state (Svelte 5 runes). The engine reads this object every frame
// and mutates sources/probes in place; UI components bind to it.

function stored(key, fallback) {
  try {
    const v = localStorage.getItem('wdsf.' + key);
    return v === null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
export function persist(key, value) {
  try { localStorage.setItem('wdsf.' + key, JSON.stringify(value)); } catch { /* in-memory only */ }
}

function initialTheme() {
  const t = stored('theme', null);
  if (t === 'lab' || t === 'studio') return t;
  try {
    return matchMedia('(prefers-color-scheme: light)').matches ? 'studio' : 'lab';
  } catch { return 'lab'; }
}

function defaultResolution() {
  const small = Math.min(screen.width || 1024, screen.height || 768) < 800;
  return small ? 384 : 512;
}

export const S = $state({
  theme: initialTheme(),
  advanced: stored('advanced', false),
  tool: 'poke',
  dockOpen: true,
  helpOpen: false,
  playing: true,

  // simulation
  resolution: defaultResolution(),
  courantFrac: 0.4,
  headroom: 0.85,
  stencil: 5,
  damping: 0.0005,
  substeps: 4,

  // boundaries
  edges: { top: 'open', right: 'open', bottom: 'open', left: 'open' },
  spongeDepth: 32,
  spongeStrength: 0.05,

  // tools
  poke: { strength: 1, radius: 6, rain: false, rainRate: 3 },
  brush: {
    material: 'wall', size: 12, softness: 0.3, strength: 1,
    slowSpeed: 0.5, fastSpeed: 2.0, symmetry: 'none', sectors: 6
  },
  stamp: {
    shape: 'dslit', material: 'wall', thickness: 4,
    slitWidth: 8, slitSep: 28, slitCount: 8, pitch: 16
  },
  srcDefaults: { wave: 'cont', freq: 4, amp: 1 },

  // display
  display: {
    view: 'height', colormap: 'ocean', cmapUser: false,
    gain: 1, gamma: 1, tau: 2, contours: 12,
    lightAz: 135, lightEl: 45, spec: 0.5,
    matOpacity: 0.85, grid: 'off', sponges: true, glyphs: true
  },

  // measurement
  scope: { open: false, window: 10, layout: 'overlay', fft: false, fftSize: 2048, logMag: false },

  sources: [],
  probes: [],           // {x, y} normalized
  selectedSource: null, // id
  array: { dphi: 0 },   // live steering for array-tagged sources

  hud: { fps: 0, sps: 0, w: 0, h: 0, courant: 0, expanded: false },
  toasts: [],
  hint: !stored('touched', false),
  presetName: null
});

let toastId = 0;
export function toast(msg) {
  const id = ++toastId;
  S.toasts.push({ id, msg });
  setTimeout(() => {
    const i = S.toasts.findIndex(t => t.id === id);
    if (i >= 0) S.toasts.splice(i, 1);
  }, 4200);
}

export function dismissHint() {
  if (S.hint) { S.hint = false; persist('touched', true); }
}

// Per-theme default colormaps, applied unless the user picked one explicitly
export function autoColormap() {
  if (S.display.cmapUser) return;
  const int = S.display.view === 'intensity' || S.display.view === 'slope';
  S.display.colormap = S.theme === 'lab' ? (int ? 'ember' : 'ocean') : (int ? 'viridis' : 'ink');
}

export const VIEWS = ['height', 'water', 'intensity', 'contours', 'slope'];
export const CMAPS = [
  { id: 'deep', label: 'Deep', cb: true, type: 'diverging' },
  { id: 'ocean', label: 'Ocean', cb: false, type: 'sequential' },
  { id: 'phosphor', label: 'Phosphor', cb: false, type: 'sequential' },
  { id: 'ink', label: 'Ink', cb: true, type: 'diverging' },
  { id: 'ember', label: 'Ember', cb: false, type: 'sequential' },
  { id: 'viridis', label: 'Viridis', cb: true, type: 'sequential' }
];
export const CMAP_CSS = {
  deep: 'linear-gradient(90deg,#053061,#6badd6,#f7f7f7,#d66150,#66001f)',
  ocean: 'linear-gradient(90deg,#010517,#052652,#0d6b9e,#29bfde,#e5ffff)',
  phosphor: 'linear-gradient(90deg,#000300,#032608,#1a8c33,#59f280,#ebffee)',
  ink: 'linear-gradient(90deg,#29211c,#8c8278,#f5f2ed,#6b8c99,#1a3d4d)',
  ember: 'linear-gradient(90deg,#000004,#570d6e,#ba3854,#fa8c0a,#fcffa3)',
  viridis: 'linear-gradient(90deg,#440154,#3b528b,#21918c,#5ec962,#fde725)'
};
