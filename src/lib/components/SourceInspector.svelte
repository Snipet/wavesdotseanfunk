<script>
  import { S } from '../state.svelte.js';
  import { engineRef } from '../engineRef.js';
  import Param from './Param.svelte';
  import Seg from './Seg.svelte';

  const src = $derived(S.sources.find(q => q.id === S.selectedSource) ?? null);

  let lambda = $derived.by(() => {
    if (!src || !engineRef.engine) return null;
    return (engineRef.engine.waveSpeed() / src.freq).toFixed(0);
  });

  // popover position near the source glyph, clamped to viewport
  let pos = $derived.by(() => {
    if (!src) return { x: 0, y: 0 };
    const w = window.innerWidth, h = window.innerHeight;
    let x = src.x * w + 24, y = src.y * h - 40;
    x = Math.min(x, w - 300); y = Math.max(12, Math.min(y, h - 460));
    return { x, y };
  });
</script>

{#if src}
<div class="inspector glass scroll" style="left:{pos.x}px; top:{pos.y}px" role="dialog" aria-label="Source inspector">
  <header>
    <b>Source</b>
    <span class="tag">{src.shape}</span>
    <button class="btn icon x" title="Close (Esc)" onclick={() => { S.selectedSource = null; }}>✕</button>
  </header>

  <div class="lbl">Shape</div>
  <Seg options={[{id:'point',label:'Point'},{id:'line',label:'Line',tip:'Emits plane waves — the ripple-tank beam bar'}]}
    bind:value={src.shape} label="Shape" />
  {#if src.shape === 'line'}
    <Param label="Line length" bind:value={src.lineLen} min={0.05} max={1} dflt={0.35}
      tip="Length as a fraction of the tank" />
    <Param label="Angle" bind:value={src.lineAngle} min={0} max={180} step={1} unit="°" dflt={90} />
  {/if}

  <div class="lbl">Waveform</div>
  <Seg options={[{id:'cont',label:'Cont'},{id:'pulse',label:'Pulse'},{id:'packet',label:'Packet'},{id:'chirp',label:'Chirp'},{id:'noise',label:'Noise'}]}
    bind:value={src.wave} label="Waveform" />

  {#if src.wave !== 'pulse'}
    <Param label="Frequency" bind:value={src.freq} min={0.2} max={20} curve="log" unit="Hz" dflt={4}
      tip="Wavelength λ = c/f ≈ {lambda} cells right now" />
    {#if lambda}<p class="dim">λ ≈ {lambda} cells</p>{/if}
  {/if}
  <Param label="Amplitude" bind:value={src.amp} min={0} max={2} dflt={1}
    tip="Soft-clipped injection — cannot destabilize" />
  <Param label="Phase" bind:value={src.phase} min={0} max={360} step={1} unit="°" dflt={0}
    tip="Relative phasing sculpts interference" />
  {#if src.wave === 'pulse' || src.wave === 'packet'}
    <Param label="Pulse width" bind:value={src.pulseWidth} min={0.02} max={1} unit="s" dflt={0.15} />
    <button class="btn" onclick={() => engineRef.engine?.fireSource(src.id)}
      title="Re-trigger the pulse">Fire ▸</button>
  {/if}
  {#if src.wave === 'chirp'}
    <Param label="Sweep to f₁" bind:value={src.chirpF1} min={0.2} max={20} curve="log" unit="Hz" dflt={12} />
    <Param label="Sweep time" bind:value={src.chirpT} min={1} max={20} unit="s" dflt={6} />
  {/if}
  <Param label="Footprint σ" bind:value={src.sigma} min={0.5} max={8} unit="cells" dflt={2}
    tip="Spatial size of the injection Gaussian" />

  <div class="lbl">Motion</div>
  <Seg options={[{id:'none',label:'None'},{id:'linear',label:'Linear'},{id:'orbit',label:'Orbit'}]}
    bind:value={src.motion} label="Motion"
    onchange={() => { src._mx = null; src.t0 = engineRef.engine?.simTime ?? 0; }} />
  {#if src.motion !== 'none'}
    <Param label="Speed" bind:value={src.motionSpeed} min={0} max={3} unit="× c" dflt={0.7}
      tip="Below 1×: Doppler shift. Above 1×: Mach cone, sin θ = c/v" />
    {#if src.motion === 'linear'}
      <Param label="Direction" bind:value={src.motionAngle} min={0} max={360} step={1} unit="°" dflt={0} />
    {:else}
      <Param label="Orbit radius" bind:value={src.orbitRadius} min={0.02} max={0.5} dflt={0.15} />
    {/if}
  {/if}

  <div class="rowbtns">
    <button class="btn" class:active={src.muted} onclick={() => { src.muted = !src.muted; }}>Mute</button>
    <button class="btn" class:active={src.solo} onclick={() => { src.solo = !src.solo; }}>Solo</button>
    <button class="btn danger" onclick={() => engineRef.engine?.removeSource(src.id)}>Delete</button>
  </div>
</div>
{/if}

<style>
  .inspector {
    position: fixed; width: 282px; max-height: min(470px, calc(100vh - 24px));
    overflow-y: auto; z-index: 25; padding: 10px 14px 14px;
  }
  header { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
  header b { flex: 1; }
  .x { width: 26px; height: 26px; }
  .lbl { color: var(--text-dim); font-size: 12px; margin: 8px 0 4px; }
  .rowbtns { display: flex; gap: 6px; margin-top: 12px; }
  .dim { color: var(--text-dim); font-size: 11.5px; margin: 2px 0; }
  @media (max-width: 760px) {
    .inspector { left: 10px !important; right: 10px; width: auto; top: auto !important; bottom: 10px; max-height: 55vh; }
  }
</style>
