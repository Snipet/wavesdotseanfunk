<script>
  import { S } from '../state.svelte.js';
  import { engineRef } from '../engineRef.js';

  function reset(all) {
    const e = engineRef.engine;
    if (!e) return;
    if (all) e.resetAll(); else e.resetField();
  }
</script>

<div class="transport glass" role="group" aria-label="Transport">
  <button class="btn icon" title="{S.playing ? 'Pause' : 'Play'} (Space)"
    onclick={() => { S.playing = !S.playing; }}>
    {S.playing ? '⏸' : '▶'}
  </button>
  <button class="btn icon" title="Single step (.)" onclick={() => engineRef.engine?.stepOnce()}>⏭</button>
  <label class="speed" title="Sim speed: solver substeps per frame (0 = paused)">
    <span class="dim">speed</span>
    <input type="range" min="0" max="16" step="1" bind:value={S.substeps} aria-label="Simulation speed" />
    <span class="val">{S.substeps === 4 ? '1×' : (S.substeps / 4) + '×'}</span>
  </label>
  <button class="btn" title="Clear the water, keep drawings and sources (R)" onclick={() => reset(false)}>Reset field</button>
  <button class="btn danger" title="Clear everything back to defaults (Shift+R)" onclick={() => reset(true)}>Reset all</button>
  <button class="btn" class:active={S.scope.open} title="Toggle scope panel"
    onclick={() => { S.scope.open = !S.scope.open; }}>Scope</button>
</div>

<style>
  .transport {
    position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 20;
    display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 999px;
    max-width: calc(100vw - 20px); flex-wrap: wrap; justify-content: center;
  }
  .speed { display: flex; align-items: center; gap: 6px; }
  .speed input { width: 90px; accent-color: var(--accent); }
  .val { min-width: 26px; font-size: 12px; color: var(--accent); }
  .dim { color: var(--text-dim); font-size: 11px; }
  @media (max-width: 760px) {
    .transport { bottom: 10px; gap: 5px; padding: 6px 8px; }
    .speed { display: none; }
  }
</style>
