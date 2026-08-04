<script>
  import { onMount } from 'svelte';
  import { S, toast } from '../state.svelte.js';
  import { probeData, probeSeries, PROBE_COLORS } from '../probeData.js';
  import { spectrum } from '../fft.js';

  let canvas;
  let peakText = $state('');

  function draw() {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const lab = S.theme === 'lab';
    ctx.strokeStyle = lab ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    const n = S.probes.length;
    if (!n) {
      ctx.fillStyle = lab ? '#8b93a7' : '#7a7d85';
      ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Drop probes with the Probe tool (5) to see traces', w / 2, h / 2 - 8);
      peakText = '';
      return;
    }

    if (S.scope.fft) { drawFFT(ctx, w, h, n); return; }

    const dt = probeData.dt || 1 / 60;
    const samples = Math.min(2048, Math.max(16, Math.round(S.scope.window / dt)));
    const stack = S.scope.layout === 'stack' && n > 1;
    for (let i = 0; i < n; i++) {
      const ser = probeSeries(i, samples);
      if (!ser || !ser.length) continue;
      let mx = 0.02;
      for (let k = 0; k < ser.length; k++) mx = Math.max(mx, Math.abs(ser[k]));
      const bandH = stack ? h / n : h;
      const cy = stack ? bandH * (i + 0.5) : h / 2;
      ctx.strokeStyle = PROBE_COLORS[i];
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let k = 0; k < ser.length; k++) {
        const x = (k / (samples - 1)) * w;
        const y = cy - (ser[k] / mx) * (bandH * 0.42);
        k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    peakText = '';
  }

  function drawFFT(ctx, w, h, n) {
    const dt = probeData.dt || 1 / 60;
    let peaks = [];
    for (let i = 0; i < n; i++) {
      const ser = probeSeries(i, S.scope.fftSize);
      if (!ser || ser.length < 64) continue;
      const mag = spectrum(ser, S.scope.fftSize);
      if (!mag) continue;
      const fmax = 0.5 / dt;                       // Nyquist in sim-Hz
      const showMax = Math.min(24, fmax);
      const bins = Math.floor(mag.length * showMax / fmax);
      let mx = 1e-6, pk = 0;
      for (let k = 1; k < bins; k++) { if (mag[k] > mx) { mx = mag[k]; pk = k; } }
      peaks.push(`P${i + 1}: ${(pk * fmax / mag.length).toFixed(2)} Hz`);
      ctx.strokeStyle = PROBE_COLORS[i];
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let k = 1; k < bins; k++) {
        const x = (k / bins) * w;
        let v = mag[k] / mx;
        if (S.scope.logMag) v = Math.max(0, 1 + Math.log10(Math.max(v, 1e-4)) / 4);
        const y = h - 6 - v * (h - 16);
        k === 1 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    peakText = peaks.join('   ');
  }

  function exportCsv() {
    const dt = probeData.dt || 1 / 60;
    const samples = Math.min(2048, Math.max(16, Math.round(S.scope.window / dt)));
    const cols = S.probes.map((_, i) => probeSeries(i, samples) || []);
    const m = Math.max(...cols.map(c => c.length), 0);
    if (!m) { toast('No probe data yet'); return; }
    let csv = 't_sim,' + S.probes.map((_, i) => 'probe' + (i + 1)).join(',') + '\n';
    for (let k = 0; k < m; k++) {
      csv += (k * dt).toFixed(4);
      for (const c of cols) csv += ',' + (c[k] !== undefined ? c[k].toPrecision(5) : '');
      csv += '\n';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'waves-probes.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  onMount(() => {
    let raf;
    const loop = () => { raf = requestAnimationFrame(loop); draw(); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="scope glass" role="region" aria-label="Probe scope">
  <header>
    <b>{S.scope.fft ? 'Spectrum' : 'Scope'}</b>
    {#if peakText}<span class="peak">{peakText}</span>{/if}
    <span class="spacer"></span>
    <button class="btn" class:active={S.scope.fft} title="Toggle FFT spectrum view"
      onclick={() => { S.scope.fft = !S.scope.fft; }}>FFT</button>
    <button class="btn" title="Export visible window as CSV" onclick={exportCsv}>CSV</button>
    <button class="btn icon" title="Close" onclick={() => { S.scope.open = false; }}>✕</button>
  </header>
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .scope {
    position: fixed; left: 70px; right: 330px; bottom: 70px; height: 180px; z-index: 15;
    display: flex; flex-direction: column; padding: 6px 10px 10px;
  }
  header { display: flex; align-items: center; gap: 8px; padding: 2px 2px 6px; font-size: 12.5px; }
  .spacer { flex: 1; }
  .peak { color: var(--accent); font-size: 11.5px; font-variant-numeric: tabular-nums; }
  canvas { flex: 1; width: 100%; min-height: 0; }
  @media (max-width: 960px) {
    .scope { left: 10px; right: 10px; bottom: 64px; height: 150px; }
  }
</style>
