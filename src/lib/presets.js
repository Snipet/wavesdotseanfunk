import { makeSource } from './engine/engine.js';

// Each preset: reset, set params, draw materials programmatically, add sources/probes.
// "hint" is the what-to-look-for line surfaced as a toast.

function base(S, engine, over = {}) {
  engine.resetAll();
  S.courantFrac = 0.4;
  S.damping = 0.0005;
  S.substeps = 4;
  S.stencil = 5;
  S.edges = { top: 'open', right: 'open', bottom: 'open', left: 'open' };
  S.spongeDepth = 32; S.spongeStrength = 0.05;
  S.poke.rain = false;
  S.display.view = 'height';
  S.display.cmapUser = false;
  Object.assign(S, over);
}

function src(S, engine, over) {
  const s = makeSource({ t0: engine.simTime, ...over });
  S.sources.push(s);
  return s;
}

export const PRESETS = [
  {
    id: 'pond', name: 'Open pond', group: 'Basics',
    hint: 'Pure expanding rings — baseline calm. Poke it!',
    apply(S, e) {
      base(S, e);
      src(S, e, { x: 0.5, y: 0.5, freq: 2.5, amp: 0.8 });
    }
  },
  {
    id: 'rain', name: 'Rain', group: 'Basics',
    hint: 'Chaotic superposition. Drop a probe and open the scope.',
    apply(S, e) {
      base(S, e);
      S.tool = 'poke';
      S.poke.rain = true; S.poke.rainRate = 4;
      S.damping = 0.002;
    }
  },
  {
    id: 'dslit', name: 'Double slit', group: 'Interference',
    hint: 'Watch interference fringes crystallize in Intensity view.',
    apply(S, e) {
      base(S, e);
      S.display.view = 'intensity';
      const W = e.W, H = e.H, sc = Math.min(W, H) / 512;
      src(S, e, { x: 0.12, y: 0.5, shape: 'line', lineLen: 0.75, lineAngle: 90, freq: 5, amp: 1 });
      e.paintBar(W * 0.38, H * 0.5, H * 0.96, 5 * sc, Math.PI / 2, 'wall',
        [{ offset: -16 * sc, width: 9 * sc }, { offset: 16 * sc, width: 9 * sc }]);
      S.probes.push({ x: 0.8, y: 0.5 });
    }
  },
  {
    id: 'slit', name: 'Single slit', group: 'Interference',
    hint: 'Diffraction: the narrower the slit, the wider the spread.',
    apply(S, e) {
      base(S, e);
      S.display.view = 'intensity';
      const W = e.W, H = e.H, sc = Math.min(W, H) / 512;
      src(S, e, { x: 0.12, y: 0.5, shape: 'line', lineLen: 0.75, lineAngle: 90, freq: 5, amp: 1 });
      e.paintBar(W * 0.38, H * 0.5, H * 0.96, 5 * sc, Math.PI / 2, 'wall',
        [{ offset: 0, width: 10 * sc }]);
    }
  },
  {
    id: 'grating', name: 'Grating', group: 'Interference',
    hint: 'Sharp multi-order beams fan out behind the slits.',
    apply(S, e) {
      base(S, e);
      S.display.view = 'intensity';
      const W = e.W, H = e.H, sc = Math.min(W, H) / 512;
      src(S, e, { x: 0.1, y: 0.5, shape: 'line', lineLen: 0.8, lineAngle: 90, freq: 6, amp: 1 });
      const gaps = [];
      for (let i = 0; i < 8; i++) gaps.push({ offset: (i - 3.5) * 22 * sc, width: 7 * sc });
      e.paintBar(W * 0.4, H * 0.5, H * 0.96, 5 * sc, Math.PI / 2, 'wall', gaps);
    }
  },
  {
    id: 'lens', name: 'Lens', group: 'Optics',
    hint: 'A slow-medium lens focuses the plane wave to a point.',
    apply(S, e) {
      base(S, e);
      const W = e.W, H = e.H, sc = Math.min(W, H) / 512;
      src(S, e, { x: 0.08, y: 0.5, shape: 'line', lineLen: 0.7, lineAngle: 90, freq: 4, amp: 1 });
      S.brush.slowSpeed = 0.55;
      e.snapshotMaterials();
      e.paintLens(W * 0.42, H * 0.5, 110 * sc, 150 * sc, 'slow');
      S.display.view = 'height';
    }
  },
  {
    id: 'parabola', name: 'Parabolic mirror', group: 'Optics',
    hint: 'A source at the focus reflects into a collimated beam.',
    apply(S, e) {
      base(S, e);
      const W = e.W, H = e.H, sc = Math.min(W, H) / 512;
      const f = 60 * sc;
      e.snapshotMaterials();
      e.paintParabola(W * 0.22, H * 0.5, f, 170 * sc, 0, 'wall', 4 * sc);
      src(S, e, { x: 0.22 + f / W, y: 0.5, freq: 5, amp: 1, sigma: 1.6 });
    }
  },
  {
    id: 'waveguide', name: 'Waveguide', group: 'Optics',
    hint: 'Waves guided down the channel, leaking at the open end.',
    apply(S, e) {
      base(S, e);
      const W = e.W, H = e.H, sc = Math.min(W, H) / 512;
      e.snapshotMaterials();
      e.paintBar(W * 0.45, H * 0.5 - 40 * sc, W * 0.75, 5 * sc, 0, 'wall');
      e.paintBar(W * 0.45, H * 0.5 + 40 * sc, W * 0.75, 5 * sc, 0, 'wall');
      src(S, e, { x: 0.1, y: 0.5, freq: 5, amp: 1.2 });
    }
  },
  {
    id: 'box', name: 'Resonant box', group: 'Cavities',
    hint: 'All edges reflect, zero damping — standing modes in Intensity view.',
    apply(S, e) {
      base(S, e);
      S.edges = { top: 'reflect', right: 'reflect', bottom: 'reflect', left: 'reflect' };
      S.damping = 0;
      S.display.view = 'intensity';
      S.display.tau = 4;
      src(S, e, { x: 0.31, y: 0.42, wave: 'packet', freq: 3, amp: 1.4, pulseWidth: 0.3 });
    }
  },
  {
    id: 'doppler', name: 'Doppler flyby', group: 'Motion',
    hint: 'Compressed wavefronts ahead of the source, stretched behind.',
    apply(S, e) {
      base(S, e);
      src(S, e, {
        x: 0.5, y: 0.5, freq: 6, amp: 1,
        motion: 'linear', motionSpeed: 0.7, motionAngle: 0
      });
      S.probes.push({ x: 0.5, y: 0.25 });
    }
  },
  {
    id: 'mach', name: 'Mach cone', group: 'Motion',
    hint: 'Faster than the waves: a V-shaped shock, sin θ = c/v.',
    apply(S, e) {
      base(S, e);
      src(S, e, {
        x: 0.5, y: 0.5, freq: 8, amp: 1.2,
        motion: 'linear', motionSpeed: 1.8, motionAngle: 0
      });
    }
  },
  {
    id: 'array', name: 'Phased array', group: 'Motion',
    hint: 'Drag the Δφ steering slider (Sources panel) and swing the beam.',
    apply(S, e) {
      base(S, e);
      S.display.view = 'intensity';
      S.display.tau = 1.2;
      const n = 12;
      for (let i = 0; i < n; i++) {
        src(S, e, {
          x: 0.5 + (i - (n - 1) / 2) * 0.022, y: 0.78,
          freq: 6, amp: 0.8, sigma: 1.5, arrayTag: 'A', phase: 0
        });
      }
      S.array.dphi = 0;
    }
  },
  {
    id: 'maze', name: 'Maze', group: 'Cavities',
    hint: 'A pulse floods the maze — shortest paths light up first.',
    apply(S, e) {
      base(S, e);
      const W = e.W, H = e.H, sc = Math.min(W, H) / 512;
      const t = 5 * sc;
      e.snapshotMaterials();
      // simple hand-made maze of bars
      const bars = [
        [0.25, 0.0, 0.25, 0.65], [0.45, 0.35, 0.45, 1.0], [0.65, 0.0, 0.65, 0.65],
        [0.85, 0.35, 0.85, 1.0], [0.25, 0.65, 0.45, 0.65], [0.65, 0.65, 0.85, 0.65],
        [0.45, 0.35, 0.65, 0.35]
      ];
      for (const [x0, y0, x1, y1] of bars) {
        const cx = (x0 + x1) / 2 * W, cy = (y0 + y1) / 2 * H;
        const len = Math.hypot((x1 - x0) * W, (y1 - y0) * H) + t;
        const ang = Math.atan2((y1 - y0) * H, (x1 - x0) * W);
        e.paintBar(cx, cy, len, t, ang, 'wall');
      }
      src(S, e, { x: 0.08, y: 0.5, wave: 'pulse', amp: 1.6, pulseWidth: 0.12 });
    }
  },
  {
    id: 'blank', name: 'Blank', group: 'Basics',
    hint: 'Empty canvas, defaults restored.',
    apply(S, e) { base(S, e); }
  }
];

export function applyPreset(id, S, engine) {
  const p = PRESETS.find(q => q.id === id);
  if (!p) return null;
  p.apply(S, engine);
  engine.resetField();
  S.presetName = p.name;
  S.selectedSource = null;
  return p;
}
