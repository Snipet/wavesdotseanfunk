<script>
  import { S, persist, autoColormap, VIEWS, CMAPS, CMAP_CSS, toast } from '../state.svelte.js';
  import { engineRef } from '../engineRef.js';
  import { PRESETS, applyPreset } from '../presets.js';
  import { saveScene, openScenePicker, screenshot } from '../io.js';
  import Param from './Param.svelte';
  import Seg from './Seg.svelte';
  import EdgePicker from './EdgePicker.svelte';

  let open = $state({ sim: true, bounds: false, sources: true, display: true, measure: false, capture: false });

  function toggleTheme() {
    S.theme = S.theme === 'lab' ? 'studio' : 'lab';
  }
  function pickPreset(e) {
    const id = e.target.value;
    if (!id) return;
    const p = applyPreset(id, S, engineRef.engine);
    if (p?.hint) toast(p.hint);
    e.target.value = '';
  }

  // phased-array steering: apply Δφ across array-tagged sources
  $effect(() => {
    const dphi = S.array.dphi;
    const arr = S.sources.filter(s => s.arrayTag);
    arr.forEach((s, i) => { s.phase = i * dphi; });
  });

  let steering = $derived.by(() => {
    const arr = S.sources.filter(s => s.arrayTag);
    if (arr.length < 2 || !engineRef.engine) return null;
    const e = engineRef.engine;
    const d = Math.hypot((arr[1].x - arr[0].x) * e.W, (arr[1].y - arr[0].y) * e.H);
    const lambda = e.waveSpeed() / arr[0].freq;
    const s = (S.array.dphi * Math.PI / 180) * lambda / (2 * Math.PI * d);
    if (Math.abs(s) > 1) return '—';
    return (Math.asin(s) * 180 / Math.PI).toFixed(1) + '°';
  });

  const hasArray = $derived(S.sources.some(s => s.arrayTag));
  const groups = $derived.by(() => {
    const g = new Map();
    for (const p of PRESETS) {
      if (!g.has(p.group)) g.set(p.group, []);
      g.get(p.group).push(p);
    }
    return [...g.entries()];
  });

  function clearKind(kind) { engineRef.engine?.clearMaterials(kind); }
</script>

{#if S.dockOpen}
<aside class="dock glass scroll" aria-label="Control dock">
  <header class="dockhead">
    <div class="title">waves<span class="dot">[dot]</span>seanfunk</div>
    <div class="headrow">
      <button class="btn" class:active={S.advanced}
        title="Advanced mode reveals every solver coefficient"
        onclick={() => { S.advanced = !S.advanced; persist('advanced', S.advanced); }}>
        {S.advanced ? 'Advanced' : 'Simple'}
      </button>
      <button class="btn icon" title="Theme: {S.theme} (D)" onclick={toggleTheme}>
        {S.theme === 'lab' ? '☾' : '☀'}
      </button>
      <select class="btn presets" title="Load a preset experiment" onchange={pickPreset} aria-label="Presets">
        <option value="">Presets…</option>
        {#each groups as [group, list] (group)}
          <optgroup label={group}>
            {#each list as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
          </optgroup>
        {/each}
      </select>
      <button class="btn icon" title="Help (H)" onclick={() => { S.helpOpen = true; }}>?</button>
      <button class="btn icon" title="Collapse dock" onclick={() => { S.dockOpen = false; }}>»</button>
    </div>
  </header>

  <section class="acc">
    <button type="button" class="acchdr" aria-expanded={open.sim} onclick={() => open.sim = !open.sim}>Simulation <span>{open.sim ? "−" : "+"}</span></button>
    {#if open.sim}
    <div class="accbody">
      <Param label="Propagation speed" bind:value={S.courantFrac} min={0.05} max={0.95} dflt={0.4}
        tip="How fast waves travel — always kept below the stability limit" />
      <Param label="Damping" bind:value={S.damping} min={0} max={0.05} curve="cube" dflt={0.0005} digits={4}
        tip="Drains energy from the waves — like honey vs. water" />
      <Param label="Sim speed" bind:value={S.substeps} min={0} max={16} step={1} unit="substeps" dflt={4}
        tip="Solver steps per frame; 4 = real time, 0 = paused" />
      {#if S.advanced}
        <div class="lbl">Resolution (short side)</div>
        <Seg options={[{id:256,label:'256'},{id:384,label:'384'},{id:512,label:'512'},{id:768,label:'768'},{id:1024,label:'1024'}]}
          bind:value={S.resolution} label="Resolution" />
        <div class="lbl">Laplacian stencil</div>
        <Seg options={[{id:5,label:'5-point',tip:'Fastest; slight square-grid anisotropy'},{id:9,label:'9-point',tip:'Rounder wavefronts, a bit slower'}]}
          bind:value={S.stencil} label="Stencil" />
        <Param label="Courant headroom" bind:value={S.headroom} min={0.5} max={0.95} dflt={0.85}
          tip="Safety margin below the theoretical stability limit" />
      {/if}
    </div>
    {/if}
  </section>

  {#if S.advanced}
  <section class="acc">
    <button type="button" class="acchdr" aria-expanded={open.bounds} onclick={() => open.bounds = !open.bounds}>Boundaries <span>{open.bounds ? "−" : "+"}</span></button>
    {#if open.bounds}
    <div class="accbody">
      <EdgePicker />
      <Param label="Sponge depth" bind:value={S.spongeDepth} min={8} max={96} step={1} unit="cells" dflt={32}
        tip="Thickness of the absorbing layer at open edges" />
      <Param label="Sponge strength" bind:value={S.spongeStrength} min={0.005} max={0.2} curve="log" dflt={0.05} digits={3}
        tip="How aggressively open edges soak up waves" />
    </div>
    {/if}
  </section>
  {/if}

  <section class="acc">
    <button type="button" class="acchdr" aria-expanded={open.sources} onclick={() => open.sources = !open.sources}>Sources <span>{open.sources ? "−" : "+"}</span></button>
    {#if open.sources}
    <div class="accbody">
      {#if S.sources.length === 0}
        <p class="dim">No sources yet — pick the Source tool (4) and tap the water.</p>
      {:else}
        <ul class="srclist">
          {#each S.sources as s (s.id)}
            <li class:sel={S.selectedSource === s.id}>
              <button class="name" onclick={() => { S.selectedSource = S.selectedSource === s.id ? null : s.id; }}
                title="Select source">
                ◉ {s.wave} {s.wave === 'cont' || s.wave === 'packet' || s.wave === 'chirp' ? s.freq.toFixed(1) + ' Hz' : ''}
                {s.arrayTag ? '· array' : ''}
              </button>
              <button class="mini" class:on={s.muted} title="Mute" onclick={() => { s.muted = !s.muted; }}>M</button>
              <button class="mini" class:on={s.solo} title="Solo" onclick={() => { s.solo = !s.solo; }}>S</button>
              <button class="mini del" title="Delete" onclick={() => engineRef.engine?.removeSource(s.id)}>✕</button>
            </li>
          {/each}
        </ul>
        <div class="rowbtns">
          <button class="btn" title="Zero all source phases for clean interference"
            onclick={() => engineRef.engine?.syncPhases()}>Sync phases</button>
          <button class="btn danger" title="Remove all sources"
            onclick={() => { S.sources.length = 0; S.selectedSource = null; }}>Clear</button>
        </div>
      {/if}
      {#if hasArray}
        <Param label="Array Δφ (steering)" bind:value={S.array.dphi} min={-180} max={180} step={1} unit="°" dflt={0}
          tip="Per-element phase step — drag and watch the beam swing" />
        {#if steering}<p class="dim">Beam angle θ ≈ {steering}</p>{/if}
      {/if}
    </div>
    {/if}
  </section>

  <section class="acc">
    <button type="button" class="acchdr" aria-expanded={open.display} onclick={() => open.display = !open.display}>Display <span>{open.display ? "−" : "+"}</span></button>
    {#if open.display}
    <div class="accbody">
      <div class="lbl">View mode</div>
      <Seg options={VIEWS.map(v => ({ id: v, label: v[0].toUpperCase() + v.slice(1) }))}
        bind:value={S.display.view} label="View mode" onchange={() => autoColormap()} />
      <div class="lbl">Colormap</div>
      <div class="cmaps" role="radiogroup" aria-label="Colormap">
        {#each CMAPS as c (c.id)}
          <button class="cm" class:on={S.display.colormap === c.id}
            style="background:{CMAP_CSS[c.id]}"
            title="{c.label}{c.cb ? ' (colorblind-safe)' : ''}"
            aria-label={c.label} role="radio" aria-checked={S.display.colormap === c.id}
            onclick={() => { S.display.colormap = c.id; S.display.cmapUser = true; }}></button>
        {/each}
      </div>
      <Param label="Gain" bind:value={S.display.gain} min={0.1} max={20} curve="log" unit="×" dflt={1}
        tip="Visual amplification of the field" />
      {#if S.advanced}
        <Param label="Gamma" bind:value={S.display.gamma} min={0.5} max={2.2} dflt={1} />
        {#if S.display.view === 'intensity'}
          <Param label="Averaging τ" bind:value={S.display.tau} min={0.2} max={10} curve="log" unit="s" dflt={2}
            tip="Time constant of the intensity average — longer = smoother fringes" />
        {/if}
        {#if S.display.view === 'contours'}
          <Param label="Contour levels" bind:value={S.display.contours} min={4} max={32} step={1} dflt={12} />
        {/if}
        {#if S.display.view === 'water'}
          <Param label="Light azimuth" bind:value={S.display.lightAz} min={0} max={360} step={1} unit="°" dflt={135} />
          <Param label="Light elevation" bind:value={S.display.lightEl} min={10} max={80} step={1} unit="°" dflt={45} />
          <Param label="Specular" bind:value={S.display.spec} min={0} max={1} dflt={0.5} />
        {/if}
        <Param label="Material opacity" bind:value={S.display.matOpacity} min={0} max={1} dflt={0.85}
          tip="How strongly walls and media draw over the field" />
        <div class="lbl">Grid overlay</div>
        <Seg options={[{id:'off',label:'Off'},{id:'coarse',label:'Coarse'},{id:'fine',label:'Fine'}]}
          bind:value={S.display.grid} label="Grid overlay" />
        <label class="row"><input type="checkbox" bind:checked={S.display.sponges} /> Show sponge zones</label>
        <label class="row"><input type="checkbox" bind:checked={S.display.glyphs} /> Show source/probe glyphs</label>
      {/if}
    </div>
    {/if}
  </section>

  {#if S.advanced}
  <section class="acc">
    <button type="button" class="acchdr" aria-expanded={open.measure} onclick={() => open.measure = !open.measure}>Measure <span>{open.measure ? "−" : "+"}</span></button>
    {#if open.measure}
    <div class="accbody">
      <label class="row"><input type="checkbox" bind:checked={S.scope.open} /> Scope panel</label>
      <Param label="Scope window" bind:value={S.scope.window} min={2} max={30} unit="s" dflt={10}
        tip="How much probe history the scope shows" />
      <div class="lbl">Layout</div>
      <Seg options={[{id:'overlay',label:'Overlay'},{id:'stack',label:'Stack'}]} bind:value={S.scope.layout} label="Scope layout" />
      <label class="row"><input type="checkbox" bind:checked={S.scope.fft} /> Spectrum (FFT)</label>
      {#if S.scope.fft}
        <div class="lbl">FFT size</div>
        <Seg options={[{id:512,label:'512'},{id:1024,label:'1024'},{id:2048,label:'2048'}]} bind:value={S.scope.fftSize} label="FFT size" />
        <label class="row"><input type="checkbox" bind:checked={S.scope.logMag} /> Log magnitude</label>
      {/if}
      <button class="btn danger" onclick={() => { S.probes.length = 0; }}>Clear probes</button>
    </div>
    {/if}
  </section>

  <section class="acc">
    <button type="button" class="acchdr" aria-expanded={open.capture} onclick={() => open.capture = !open.capture}>Canvas &amp; Capture <span>{open.capture ? "−" : "+"}</span></button>
    {#if open.capture}
    <div class="accbody">
      <div class="lbl">Clear drawings</div>
      <div class="rowbtns">
        <button class="btn" onclick={() => clearKind('walls')}>Walls</button>
        <button class="btn" onclick={() => clearKind('absorbers')}>Foam</button>
        <button class="btn" onclick={() => clearKind('media')}>Media</button>
        <button class="btn danger" onclick={() => clearKind('all')}>All</button>
      </div>
      <div class="lbl">Undo</div>
      <div class="rowbtns">
        <button class="btn" title="Ctrl+Z" onclick={() => engineRef.engine?.undo()}>Undo</button>
        <button class="btn" title="Ctrl+Shift+Z" onclick={() => engineRef.engine?.redo()}>Redo</button>
      </div>
      <div class="lbl">Scene</div>
      <div class="rowbtns">
        <button class="btn" title="Ctrl+S — download scene as JSON"
          onclick={() => saveScene(S, engineRef.engine)}>Save</button>
        <button class="btn" title="O — open a scene file (or drop one on the window)"
          onclick={() => openScenePicker(S, engineRef.engine)}>Open</button>
        <button class="btn" title="S — save a PNG of the tank"
          onclick={() => screenshot(engineRef.engine.canvas)}>Screenshot</button>
      </div>
    </div>
    {/if}
  </section>
  {/if}
</aside>
{:else}
  <button class="dock-tab glass" title="Open dock" onclick={() => { S.dockOpen = true; }}>«</button>
{/if}

<style>
  .dock {
    position: fixed; top: 14px; right: 14px; bottom: 78px; width: 302px; z-index: 21;
    overflow-y: auto; overflow-x: hidden; border-radius: 14px; display: flex; flex-direction: column;
  }
  .dockhead { padding: 12px 12px 8px; border-bottom: 1px solid var(--border); }
  .title { font-weight: 700; font-size: 14px; letter-spacing: 0.01em; margin-bottom: 8px; }
  .title .dot { color: var(--accent); }
  .headrow { display: flex; gap: 5px; flex-wrap: wrap; }
  .presets { max-width: 110px; background: var(--panel-solid); border-radius: 8px; }
  .dock-tab {
    position: fixed; top: 14px; right: 0; z-index: 21; padding: 10px 8px;
    border-radius: 10px 0 0 10px; border-right: 0; cursor: pointer;
    background: var(--panel); border: 1px solid var(--border); color: var(--text);
  }
  .lbl { color: var(--text-dim); font-size: 12px; margin: 8px 0 4px; }
  .row { display: flex; align-items: center; gap: 8px; margin: 7px 0; cursor: pointer; font-size: 12.5px; }
  .rowbtns { display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0; }
  .dim { color: var(--text-dim); font-size: 12px; }
  .srclist { list-style: none; margin: 0; padding: 0; }
  .srclist li {
    display: flex; align-items: center; gap: 4px; padding: 3px 4px; border-radius: 6px; margin: 2px 0;
  }
  .srclist li.sel { background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .srclist .name {
    flex: 1; text-align: left; background: none; border: 0; color: var(--text);
    cursor: pointer; padding: 3px 4px; font-size: 12px; border-radius: 4px;
  }
  .srclist .name:hover { color: var(--accent); }
  .mini {
    width: 22px; height: 22px; border: 1px solid var(--border); border-radius: 4px;
    background: none; color: var(--text-dim); cursor: pointer; font-size: 10px; padding: 0;
  }
  .mini.on { color: var(--accent); border-color: var(--accent); }
  .mini.del:hover { color: var(--danger); border-color: var(--danger); }
  .cmaps { display: flex; gap: 5px; margin: 4px 0; }
  .cm {
    flex: 1; height: 20px; border-radius: 5px; border: 2px solid transparent; cursor: pointer; padding: 0;
  }
  .cm.on { border-color: var(--accent); box-shadow: var(--glow); }
  @media (max-width: 760px) {
    .dock {
      top: auto; left: 0; right: 0; bottom: 0; width: 100%;
      max-height: 55vh; border-radius: 16px 16px 0 0;
    }
  }
</style>
