# waves[dot]seanfunk

A full-screen interactive 2D wave simulator. The whole browser window is a ripple
tank: poke the water, paint walls and lenses, drop oscillators, and watch
interference fringes crystallize. Underneath is a real damped 2D wave equation
(leapfrog FDTD) running on the GPU via WebGL2.

Built as a single-page [Svelte 5](https://svelte.dev) static site.

## Features

- **Physics core** — damped 2D wave equation `∂²u/∂t² = c²∇²u − γ∂u/∂t + s`,
  with spatially varying speed (refraction) and damping, flux-conservative
  variable-coefficient form at media boundaries, selectable 5-point / 9-point
  Laplacian, and an always-on CFL stability guard: no reachable combination of
  settings can blow up. A NaN watchdog soft-resets the field if numerics ever
  go bad.
- **Per-edge boundary conditions** — reflect (Dirichlet), free (Neumann),
  open (quadratic sponge layer), or wrap (periodic), mixed freely via the
  edge-picker widget.
- **Tools** — Poke (with rain mode), Brush (wall / absorber / slow / fast /
  eraser, symmetry modes incl. radial-N), Stamp (line, box, ring, single/double
  slit, grating, parabola, lens), Source, Probe. Multi-touch, pen pressure,
  right-drag always pokes, wheel resizes the brush.
- **Sources** — point or line (plane waves), five waveforms (continuous, pulse,
  wave packet, chirp, band-limited noise), phase/amplitude/footprint control,
  linear or orbital motion up to 3× wave speed (Doppler and Mach cones), mute/
  solo, phased-array steering with live beam-angle readout.
- **Views** — Height, Water (lit liquid, theme-aware), Intensity (time-averaged
  ⟨u²⟩ — the interference-teaching view), Contours, Slope; six colormaps with
  colorblind-safe options flagged.
- **Measurement** — up to 8 probes, rolling scope panel, FFT spectrum with peak
  readout, CSV export.
- **Presets** — 14 one-click experiments (double slit, grating, lens, parabolic
  mirror, waveguide, resonant box, Doppler flyby, Mach cone, phased array,
  maze…), each with a "what to look for" hint.
- **Two themes** — **Lab** (dark) and **Studio** (light), switchable live (`D`),
  initialized from `prefers-color-scheme`.
- **Scenes** — save/load as versioned JSON (materials layer as PNG data-URL),
  drag-and-drop to load, PNG screenshots, undo/redo for all drawing.
- Keyboard-driven throughout — press `H` in the app for the full map and a
  plain-language physics primer.

## Development

```sh
npm install
npm run dev        # dev server
npm run build      # production build → dist/
npm run preview    # serve the build locally
```

Physics regression test (drives the solver in headless Chromium and checks
propagation speed, stability at extreme settings, source amplitudes, and wall
reflection):

```sh
node physics-test.mjs
```

## Deployment

Two branches, two hosts:

| Branch | Host | How |
|---|---|---|
| `main` | **Cloudflare Pages** | Connect the repo in the Cloudflare dashboard. Build command `npm run build`, output directory `dist`, production branch `main`. No base-path config needed (served from `/`). |
| `dev` | **GitHub Pages** | The included workflow (`.github/workflows/deploy-pages.yml`) builds and deploys on every push to `dev`. One-time setup: repo **Settings → Pages → Source: GitHub Actions**. The build sets `VITE_BASE=/<repo-name>/` so assets resolve under the project path. |

The base path is controlled by the `VITE_BASE` environment variable at build
time (defaults to `/`), see `vite.config.js`.

## Browser requirements

WebGL2 with float render targets (`EXT_color_buffer_float`, with a half-float
fallback) — present on effectively all 2020+ devices. A friendly banner appears
if unavailable.
