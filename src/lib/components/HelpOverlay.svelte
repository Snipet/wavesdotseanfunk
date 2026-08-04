<script>
  import { S } from '../state.svelte.js';

  const KEYS = [
    ['Space', 'Play / pause'], ['.', 'Single step'],
    ['1–5', 'Select tool'], ['B', 'Cycle brush material'],
    ['R / Shift+R', 'Reset field / everything'], ['[ ]', 'Brush & poke size'],
    ['V / C', 'Cycle view / colormap'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo drawing'],
    ['G', 'Grid overlay'], ['Ctrl+S / O', 'Save / open scene'],
    ['D', 'Theme toggle'], ['S', 'Screenshot'],
    ['H or ?', 'This help'], ['Esc', 'Deselect / close'],
    ['F', 'Fullscreen'], ['Right-drag', 'Always poke']
  ];
</script>

{#if S.helpOpen}
<div class="backdrop" onclick={() => { S.helpOpen = false; }} role="presentation">
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="help glass scroll" onclick={(e) => e.stopPropagation()} role="dialog" aria-label="Help" tabindex="-1">
    <header>
      <h2>waves<span class="dot">[dot]</span>seanfunk</h2>
      <button class="btn icon" onclick={() => { S.helpOpen = false; }} title="Close (Esc)">✕</button>
    </header>

    <p class="lede">The whole window is a ripple tank. <b>Touch the water.</b> Then paint walls,
    drop oscillators, and watch the physics happen — a real damped wave equation runs on your GPU.</p>

    <h3>The 30-second physics primer</h3>
    <p><b>Waves add up.</b> When two ripples cross, they pass through each other — where crest meets
    crest the water doubles up, where crest meets trough it goes flat. That's <b>interference</b>, and
    it's why two sources (or two slits) make bright and dark bands. Switch to the <i>Intensity</i> view
    and the bands hold still.</p>
    <p><b>Damping drains energy</b> — like honey vs. water. Painted foam (absorber) does it locally;
    the global slider does it everywhere.</p>
    <p><b>Edges matter.</b> A <i>reflect</i> edge is a hard wall (the wave flips upside-down when it
    bounces). A <i>free</i> edge bounces without flipping. An <i>open</i> edge quietly swallows waves
    with a sponge layer, like an infinite pond. A <i>wrap</i> edge teleports waves to the other side.</p>
    <p><b>Media bend waves.</b> Waves travel slower in the blue "slow" material and faster in the warm
    one — crossing a boundary bends their direction, exactly how lenses focus light.</p>
    <p><b>It can't blow up.</b> A stability guard (the CFL condition) quietly caps the timestep no
    matter what you set, and a watchdog clears the water if numbers ever go bad. Play fearlessly.</p>

    <h3>Tools</h3>
    <ul>
      <li><b>1 · Poke</b> — tap or drag to splash. Rain mode for ambience.</li>
      <li><b>2 · Brush</b> — paint wall / foam / slow / fast, with symmetry modes.</li>
      <li><b>3 · Stamp</b> — drag out slits, gratings, boxes, parabolas, lenses.</li>
      <li><b>4 · Source</b> — drop oscillators; tap one to edit everything about it.</li>
      <li><b>5 · Probe</b> — numbered measurement points; open the Scope to see u(t) and its spectrum.</li>
    </ul>

    <h3>Keyboard</h3>
    <div class="keys">
      {#each KEYS as [k, d] (k)}
        <div><kbd>{k}</kbd></div><div>{d}</div>
      {/each}
    </div>

    <p class="foot">Try the presets menu — each one is a little experiment with a hint about what to look for.</p>
  </div>
</div>
{/if}

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 50; background: rgba(0, 0, 0, 0.4);
    display: grid; place-items: center;
  }
  .help {
    width: min(620px, calc(100vw - 32px)); max-height: calc(100vh - 60px);
    overflow-y: auto; padding: 20px 26px 26px;
  }
  header { display: flex; align-items: center; justify-content: space-between; }
  h2 { margin: 0; font-size: 18px; }
  .dot { color: var(--accent); }
  h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-dim); margin: 18px 0 6px; }
  .lede { font-size: 14px; }
  p { margin: 6px 0; }
  ul { margin: 4px 0; padding-left: 18px; }
  li { margin: 3px 0; }
  .keys { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 5px 10px; font-size: 12.5px; }
  .foot { color: var(--text-dim); margin-top: 14px; }
</style>
