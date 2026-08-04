<script>
  import { S } from '../state.svelte.js';
  import { engineRef } from '../engineRef.js';

  let wl = $derived.by(() => {
    const e = engineRef.engine;
    if (!e) return 0;
    return (S.hud.courant * 240 / 4).toFixed(0); // λ at 4 Hz reference
  });
</script>

<button class="hud glass" onclick={() => { S.hud.expanded = !S.hud.expanded; }}
  title="Simulation stats — click to expand" aria-label="Stats">
  <span class="fps" class:bad={S.hud.fps < 45}>{S.hud.fps} fps</span>
  {#if S.hud.expanded}
    <span>{S.hud.sps} steps/s</span>
    <span>{S.hud.w}×{S.hud.h}</span>
    <span>C = {S.hud.courant.toFixed(3)}</span>
    <span>λ@4Hz ≈ {wl} cells</span>
  {/if}
</button>

<style>
  .hud {
    position: fixed; left: 14px; bottom: 16px; z-index: 18;
    display: flex; gap: 12px; padding: 7px 12px; border-radius: 999px;
    font-size: 11.5px; color: var(--text-dim); cursor: pointer; border: 1px solid var(--border);
    background: var(--panel);
  }
  .fps { color: var(--accent); font-variant-numeric: tabular-nums; }
  .fps.bad { color: var(--danger); }
  @media (max-width: 760px) { .hud { display: none; } }
</style>
