<script>
  import { S } from '../state.svelte.js';

  const CYCLE = ['open', 'reflect', 'free', 'wrap'];
  const ICON = { reflect: '▮', free: '▯', open: '≈', wrap: '⟳' };
  const TIP = {
    reflect: 'Reflect: mirror-like, crest returns as trough',
    free: 'Free: reflects without phase flip',
    open: 'Open: waves leave through an absorbing sponge',
    wrap: 'Wrap: exits one side, re-enters the other'
  };

  function cycle(edge) {
    const cur = S.edges[edge];
    S.edges[edge] = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
  }
</script>

<div class="edgepicker" role="group" aria-label="Boundary conditions per edge">
  {#each ['top', 'right', 'bottom', 'left'] as edge (edge)}
    <button class="edge {edge} t-{S.edges[edge]}" title="{edge}: {S.edges[edge]} — {TIP[S.edges[edge]]} (click to change)"
      aria-label="{edge} edge: {S.edges[edge]}"
      onclick={() => cycle(edge)}>
      <span>{ICON[S.edges[edge]]}</span><em>{S.edges[edge]}</em>
    </button>
  {/each}
  <div class="pond" aria-hidden="true">tank</div>
</div>

<style>
  .edgepicker {
    position: relative; width: 170px; height: 110px; margin: 8px auto;
  }
  .pond {
    position: absolute; inset: 26px 34px; border: 1px dashed var(--border); border-radius: 6px;
    display: grid; place-items: center; color: var(--text-dim); font-size: 10px;
    letter-spacing: 0.12em; text-transform: uppercase; pointer-events: none;
  }
  .edge {
    position: absolute; display: flex; align-items: center; justify-content: center; gap: 4px;
    background: var(--panel-solid); border: 1px solid var(--border); border-radius: 6px;
    color: var(--text); cursor: pointer; font-size: 12px; padding: 0;
  }
  .edge em { font-style: normal; font-size: 9.5px; color: var(--text-dim); }
  .edge:hover { border-color: var(--accent); }
  .edge.top { top: 0; left: 34px; right: 34px; height: 22px; }
  .edge.bottom { bottom: 0; left: 34px; right: 34px; height: 22px; }
  .edge.left { left: 0; top: 26px; bottom: 26px; width: 30px; flex-direction: column; }
  .edge.right { right: 0; top: 26px; bottom: 26px; width: 30px; flex-direction: column; }
  .t-open span { color: var(--accent); }
  .t-reflect span { color: var(--accent-2); }
  .t-free span { color: var(--text); }
  .t-wrap span { color: var(--danger); }
</style>
