<script>
  import { onMount } from 'svelte';
  import { S, toast, dismissHint } from '../state.svelte.js';
  import { WaveEngine } from '../engine/engine.js';
  import { pushSamples, PROBE_COLORS } from '../probeData.js';
  import { engineRef } from '../engineRef.js';

  let fieldCanvas, overlayCanvas;
  let engine = null;
  let failed = $state(null);

  const pointers = new Map();   // pointerId -> {tool, lx, ly, t, sourceId, probeIdx}
  let ghost = null;             // stamp preview {ax, ay, bx, by} in grid coords
  let cursor = $state({ x: -1, y: -1, show: false });

  function cssPos(e) {
    const r = overlayCanvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top, r.width, r.height];
  }
  function gridPos(e) {
    const [x, y, w, h] = cssPos(e);
    return [x / w * engine.W, y / h * engine.H, x / w, y / h];
  }

  function hitSource(nx, ny) {
    const thr = 0.03;
    let best = null, bd = thr;
    for (const s of S.sources) {
      const px = s._mx != null ? s._mx / engine.W : (s.motion === 'orbit' ? s.x : s.x);
      const py = s._my != null ? s._my / engine.H : s.y;
      const d = Math.hypot(nx - px, ny - py);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  function hitProbe(nx, ny) {
    for (let i = 0; i < S.probes.length; i++) {
      if (Math.hypot(nx - S.probes[i].x, ny - S.probes[i].y) < 0.03) return i;
    }
    return -1;
  }

  function onPointerDown(e) {
    if (!engine) return;
    dismissHint();
    overlayCanvas.setPointerCapture(e.pointerId);
    const [gx, gy, nx, ny] = gridPos(e);
    const tool = e.button === 2 ? 'poke' : S.tool;
    const p = { tool, lx: gx, ly: gy, t: performance.now() };
    const press = e.pressure > 0 && e.pointerType === 'pen' ? e.pressure : 1;

    if (tool === 'poke') {
      engine.poke(gx, gy, 1.6 * press);
    } else if (tool === 'brush') {
      engine.snapshotMaterials();
      engine.strokeBrush(gx, gy, gx, gy);
    } else if (tool === 'stamp') {
      p.ax = gx; p.ay = gy;
      ghost = { ax: gx, ay: gy, bx: gx, by: gy };
    } else if (tool === 'source') {
      const hit = hitSource(nx, ny);
      if (hit) { S.selectedSource = hit.id; p.sourceId = hit.id; }
      else {
        const s = engine.addSource({ x: nx, y: ny, ...structuredClone($state.snapshot(S.srcDefaults)) });
        S.selectedSource = s.id;
        p.sourceId = s.id;
      }
    } else if (tool === 'probe') {
      const hi = hitProbe(nx, ny);
      if (hi >= 0) p.probeIdx = hi;
      else if (S.probes.length < 8) { S.probes.push({ x: nx, y: ny }); p.probeIdx = S.probes.length - 1; }
      else toast('Max 8 probes — drag one instead');
    }
    pointers.set(e.pointerId, p);
  }

  function onPointerMove(e) {
    if (!engine) return;
    const [gx, gy, nx, ny] = gridPos(e);
    cursor = { x: e.clientX, y: e.clientY, gx, gy, show: true };
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const press = e.pressure > 0 && e.pointerType === 'pen' ? e.pressure : 1;

    if (p.tool === 'poke') {
      const now = performance.now();
      const dist = Math.hypot(gx - p.lx, gy - p.ly);
      const speed = dist / Math.max(1, now - p.t);
      const k = Math.min(1.4, 0.25 + speed * 3) * press;
      if (dist > 1.5) { engine.poke(gx, gy, k); p.lx = gx; p.ly = gy; p.t = now; }
    } else if (p.tool === 'brush') {
      engine.strokeBrush(p.lx, p.ly, gx, gy);
      p.lx = gx; p.ly = gy;
    } else if (p.tool === 'stamp') {
      ghost = { ax: p.ax, ay: p.ay, bx: gx, by: gy };
    } else if (p.tool === 'source' && p.sourceId != null) {
      const s = S.sources.find(q => q.id === p.sourceId);
      if (s) { s.x = nx; s.y = ny; s._mx = null; }
    } else if (p.tool === 'probe' && p.probeIdx != null && S.probes[p.probeIdx]) {
      S.probes[p.probeIdx].x = nx; S.probes[p.probeIdx].y = ny;
    }
  }

  function onPointerUp(e) {
    const p = pointers.get(e.pointerId);
    if (p?.tool === 'stamp' && ghost) {
      engine.commitStamp(ghost.ax, ghost.ay, ghost.bx, ghost.by);
      ghost = null;
    }
    pointers.delete(e.pointerId);
  }

  function onWheel(e) {
    e.preventDefault();
    const d = e.deltaY > 0 ? -1 : 1;
    if (S.tool === 'brush') S.brush.size = Math.max(1, Math.min(128, Math.round(S.brush.size * (d > 0 ? 1.15 : 0.87)) + (d > 0 ? 1 : -1)));
    else S.poke.radius = Math.max(1, Math.min(64, Math.round(S.poke.radius * (d > 0 ? 1.15 : 0.87)) + (d > 0 ? 1 : -1)));
  }

  // ---- overlay glyphs ----
  function drawOverlay() {
    const ctx = overlayCanvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = overlayCanvas.clientWidth, h = overlayCanvas.clientHeight;
    if (overlayCanvas.width !== Math.round(w * dpr)) {
      overlayCanvas.width = Math.round(w * dpr);
      overlayCanvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!S.display.glyphs) { drawGhost(ctx, w, h); return; }
    const lab = S.theme === 'lab';
    const acc = lab ? '#4fd1ff' : '#0e7490';

    // sources
    for (const s of S.sources) {
      const px = (s._mx != null ? s._mx / engine.W : s.x) * w;
      const py = (s._my != null ? s._my / engine.H : s.y) * h;
      const sel = S.selectedSource === s.id;
      ctx.save();
      ctx.translate(px, py);
      if (s.shape === 'line') {
        const L = s.lineLen * Math.min(w, h) / 2;
        const a = s.lineAngle * Math.PI / 180;
        ctx.rotate(a);
        ctx.strokeStyle = sel ? acc : (lab ? 'rgba(221,227,238,0.8)' : 'rgba(42,45,51,0.75)');
        ctx.lineWidth = sel ? 3 : 2;
        ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(L, 0); ctx.stroke();
        ctx.rotate(-a);
      }
      ctx.beginPath();
      ctx.arc(0, 0, sel ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = s.muted ? 'rgba(128,128,128,0.5)' : acc;
      ctx.globalAlpha = 0.9;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = lab ? '#0b0e14' : '#f6f4ef';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (sel) {
        ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.strokeStyle = acc; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.stroke();
        ctx.setLineDash([]);
      }
      // tiny waveform mark
      ctx.strokeStyle = lab ? '#0b0e14' : '#fff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = -4; i <= 4; i++) {
        const y = s.wave === 'noise' ? (((i * 7919) % 5) - 2) * 0.8 : -Math.sin(i * 1.1) * 2.6;
        i === -4 ? ctx.moveTo(i, y) : ctx.lineTo(i, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // probes
    for (let i = 0; i < S.probes.length; i++) {
      const p = S.probes[i];
      const px = p.x * w, py = p.y * h;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fillStyle = PROBE_COLORS[i];
      ctx.fill();
      ctx.strokeStyle = lab ? '#0b0e14' : '#fff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = lab ? '#0b0e14' : '#fff';
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), px, py + 0.5);
    }

    // brush/poke cursor ring
    if (cursor.show && (S.tool === 'brush' || S.tool === 'poke') && pointers.size === 0) {
      const r = (S.tool === 'brush' ? S.brush.size / 2 : S.poke.radius) * (Math.min(w, h) / Math.min(engine.W, engine.H)) * (Math.min(engine.W, engine.H) / 512);
      const rct = overlayCanvas.getBoundingClientRect();
      ctx.beginPath();
      ctx.arc(cursor.x - rct.left, cursor.y - rct.top, Math.max(3, r), 0, Math.PI * 2);
      ctx.strokeStyle = acc; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    drawGhost(ctx, w, h);
  }

  function drawGhost(ctx, w, h) {
    if (!ghost) return;
    const sx = w / engine.W, sy = h / engine.H;
    const acc = S.theme === 'lab' ? '#4fd1ff' : '#0e7490';
    ctx.save();
    ctx.strokeStyle = acc; ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.globalAlpha = 0.8;
    const ax = ghost.ax * sx, ay = ghost.ay * sy, bx = ghost.bx * sx, by = ghost.by * sy;
    const shape = S.stamp.shape;
    ctx.beginPath();
    if (shape === 'box') ctx.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
    else if (shape === 'ring') { ctx.arc(ax, ay, Math.hypot(bx - ax, by - ay), 0, Math.PI * 2); ctx.stroke(); }
    else { ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
    ctx.restore();
  }

  onMount(() => {
    engine = new WaveEngine(fieldCanvas, S, {
      onToast: toast,
      onProbeSample: pushSamples,
      onStats: (st) => {
        S.hud.fps = Math.round(st.fps);
        S.hud.sps = st.sps;
        S.hud.w = st.w; S.hud.h = st.h;
        S.hud.courant = st.courant;
      },
      onFrame: drawOverlay
    });
    if (engine.failed) { failed = engine.failed; return; }
    engineRef.engine = engine;
    if (import.meta.env.DEV) window.__engine = engine;
    engine.resize();
    engine.start();

    const ro = new ResizeObserver(() => {
      clearTimeout(ro._t);
      ro._t = setTimeout(() => engine.resize(), 200);
    });
    ro.observe(fieldCanvas);

    // greet with a gentle source-free pond; nothing until the user touches
    return () => { ro.disconnect(); engine.destroy(); engineRef.engine = null; };
  });

  // react to resolution changes
  $effect(() => {
    void S.resolution;
    if (engine && !engine.failed) engine.setResolution();
  });
</script>

<div class="stage">
  <canvas class="field" bind:this={fieldCanvas}></canvas>
  <canvas class="overlay" bind:this={overlayCanvas}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    onpointerleave={() => { cursor.show = false; }}
    onwheel={onWheel}
    oncontextmenu={(e) => e.preventDefault()}></canvas>
  {#if failed}
    <div class="failed glass">
      <h2>WebGL2 unavailable</h2>
      <p>This simulator needs WebGL2 with float render targets ({failed === 'nowebgl2' ? 'WebGL2 missing' : 'float buffers missing'}).
      Try a recent Chrome, Edge, Firefox, or Safari.</p>
    </div>
  {/if}
</div>

<style>
  .stage { position: absolute; inset: 0; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .overlay { touch-action: none; cursor: crosshair; }
  .failed {
    position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
    padding: 24px 32px; max-width: 420px; text-align: center;
  }
</style>
