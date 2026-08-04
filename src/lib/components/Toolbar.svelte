<script>
  import { S } from '../state.svelte.js';
  import Param from './Param.svelte';
  import Seg from './Seg.svelte';

  const TOOLS = [
    { id: 'poke', key: '1', icon: '💧', label: 'Poke', tip: 'Tap or drag to disturb the surface' },
    { id: 'brush', key: '2', icon: '🖌', label: 'Brush', tip: 'Paint walls, absorbers, and media' },
    { id: 'stamp', key: '3', icon: '⬚', label: 'Stamp', tip: 'Drag to place slits, boxes, gratings…' },
    { id: 'source', key: '4', icon: '◉', label: 'Source', tip: 'Tap to drop an oscillator; tap one to edit' },
    { id: 'probe', key: '5', icon: '📍', label: 'Probe', tip: 'Drop measurement probes (max 8)' }
  ];

  const MATERIALS = [
    { id: 'wall', label: 'Wall', tip: 'Hard reflector — waves bounce off' },
    { id: 'absorber', label: 'Foam', tip: 'Absorber — waves die crossing it' },
    { id: 'slow', label: 'Slow', tip: 'Slow medium — refracts like dense glass' },
    { id: 'fast', label: 'Fast', tip: 'Fast medium — refracts like shallow water' },
    { id: 'eraser', label: 'Erase', tip: 'Remove painted materials' }
  ];
  const SHAPES = [
    { id: 'line', label: 'Line' }, { id: 'box', label: 'Box' }, { id: 'ring', label: 'Ring' },
    { id: 'slit', label: 'Slit' }, { id: 'dslit', label: '2-Slit' }, { id: 'grating', label: 'Grating' },
    { id: 'parabola', label: 'Parabola' }, { id: 'lens', label: 'Lens' }
  ];
</script>

<div class="toolbar glass" role="toolbar" aria-label="Tools">
  {#each TOOLS as t (t.id)}
    <button class="btn icon" class:active={S.tool === t.id} title="{t.label} ({t.key}) — {t.tip}"
      aria-label={t.label} onclick={() => { S.tool = t.id; }}>
      <span aria-hidden="true">{t.icon}</span>
    </button>
  {/each}
</div>

<div class="options glass scroll" aria-label="Tool options">
  {#if S.tool === 'poke'}
    <h4>Poke</h4>
    <Param label="Strength" bind:value={S.poke.strength} min={-2} max={2} dflt={1}
      tip="Push or pull the surface — negative pokes depress it" />
    <Param label="Radius" bind:value={S.poke.radius} min={1} max={64} step={1} unit="cells" dflt={6}
      tip="Footprint of the disturbance (mouse wheel too)" />
    <label class="row" title="Random droplets fall on their own — ambient mode">
      <input type="checkbox" bind:checked={S.poke.rain} /> Rain mode
    </label>
    {#if S.poke.rain}
      <Param label="Rate" bind:value={S.poke.rainRate} min={0.5} max={20} curve="log" unit="drops/s" dflt={3}
        tip="How often droplets fall" />
    {/if}
  {:else if S.tool === 'brush'}
    <h4>Brush</h4>
    <Seg options={MATERIALS} bind:value={S.brush.material} label="Material" />
    <Param label="Size" bind:value={S.brush.size} min={1} max={128} step={1} unit="cells" dflt={12}
      tip="Brush diameter (mouse wheel too)" />
    <Param label="Softness" bind:value={S.brush.softness} min={0} max={1} dflt={0.3}
      tip="Feathered vs. crisp edge" />
    <Param label="Strength" bind:value={S.brush.strength} min={0.05} max={1} dflt={1}
      tip="Opacity for absorbers and media" />
    {#if S.brush.material === 'slow'}
      <Param label="Slow speed" bind:value={S.brush.slowSpeed} min={0.2} max={1} unit="× c" dflt={0.5}
        tip="Wave speed inside the slow medium" />
    {:else if S.brush.material === 'fast'}
      <Param label="Fast speed" bind:value={S.brush.fastSpeed} min={1} max={3} unit="× c" dflt={2}
        tip="Wave speed inside the fast medium — the solver slows globally to stay stable" />
    {/if}
    <h5>Symmetry</h5>
    <Seg options={[{id:'none',label:'Off'},{id:'mirror-x',label:'Mir X'},{id:'mirror-y',label:'Mir Y'},{id:'4-fold',label:'4-fold'},{id:'radial',label:'Radial'}]}
      bind:value={S.brush.symmetry} label="Symmetry" />
    {#if S.brush.symmetry === 'radial'}
      <Param label="Sectors" bind:value={S.brush.sectors} min={3} max={12} step={1} dflt={6}
        tip="Number of radial copies — instant mandala resonators" />
    {/if}
  {:else if S.tool === 'stamp'}
    <h4>Stamp <span class="tag">drag on canvas</span></h4>
    <Seg options={SHAPES} bind:value={S.stamp.shape} label="Shape" />
    <Seg options={[{id:'wall',label:'Wall'},{id:'absorber',label:'Foam'},{id:'slow',label:'Slow'},{id:'fast',label:'Fast'}]}
      bind:value={S.stamp.material} label="Stamp material" />
    <Param label="Thickness" bind:value={S.stamp.thickness} min={2} max={16} step={1} unit="cells" dflt={4} />
    {#if S.stamp.shape === 'slit' || S.stamp.shape === 'dslit' || S.stamp.shape === 'grating'}
      <Param label="Slit width" bind:value={S.stamp.slitWidth} min={2} max={64} step={1} unit="cells" dflt={8}
        tip="Gap size — narrower spreads more (diffraction)" />
    {/if}
    {#if S.stamp.shape === 'dslit'}
      <Param label="Separation" bind:value={S.stamp.slitSep} min={4} max={128} step={1} unit="cells" dflt={28}
        tip="Distance between the two slits — sets fringe spacing" />
    {/if}
    {#if S.stamp.shape === 'grating'}
      <Param label="Slit count" bind:value={S.stamp.slitCount} min={2} max={24} step={1} dflt={8} />
      <Param label="Pitch" bind:value={S.stamp.pitch} min={4} max={64} step={1} unit="cells" dflt={16} />
    {/if}
  {:else if S.tool === 'source'}
    <h4>New source defaults</h4>
    <Seg options={[{id:'cont',label:'Cont'},{id:'pulse',label:'Pulse'},{id:'packet',label:'Packet'},{id:'chirp',label:'Chirp'},{id:'noise',label:'Noise'}]}
      bind:value={S.srcDefaults.wave} label="Waveform" />
    <Param label="Frequency" bind:value={S.srcDefaults.freq} min={0.2} max={20} curve="log" unit="Hz" dflt={4}
      tip="Oscillation rate in sim-hertz" />
    <Param label="Amplitude" bind:value={S.srcDefaults.amp} min={0} max={2} dflt={1} />
    <p class="dim">Tap water to drop a source. Tap a source to edit it.</p>
  {:else if S.tool === 'probe'}
    <h4>Probe</h4>
    <p class="dim">Tap to drop a numbered probe (max 8). Open the Scope from the Measure panel or the transport bar to see traces.</p>
  {/if}
</div>

<style>
  .toolbar {
    position: fixed; top: 14px; left: 14px; z-index: 20;
    display: flex; flex-direction: column; gap: 6px; padding: 8px;
  }
  .options {
    position: fixed; top: 14px; left: 68px; z-index: 19;
    width: 228px; padding: 10px 14px; max-height: calc(100vh - 28px); overflow-y: auto;
  }
  h4 { margin: 2px 0 6px; font-size: 12.5px; display: flex; justify-content: space-between; align-items: center; }
  h5 { margin: 8px 0 4px; font-size: 11px; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.05em; }
  .row { display: flex; align-items: center; gap: 8px; margin: 8px 0; cursor: pointer; }
  .dim { color: var(--text-dim); font-size: 12px; }
  @media (max-width: 760px) {
    .toolbar { flex-direction: row; top: 10px; left: 10px; right: auto; }
    .options { top: 62px; left: 10px; width: min(260px, calc(100vw - 20px)); max-height: 40vh; }
  }
</style>
