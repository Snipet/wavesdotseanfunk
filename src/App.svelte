<script>
  import { S, persist, autoColormap, dismissHint, VIEWS, CMAPS } from './lib/state.svelte.js';
  import { engineRef } from './lib/engineRef.js';
  import { saveScene, loadScene, openScenePicker, screenshot } from './lib/io.js';
  import Stage from './lib/components/Stage.svelte';
  import Toolbar from './lib/components/Toolbar.svelte';
  import Dock from './lib/components/Dock.svelte';
  import Transport from './lib/components/Transport.svelte';
  import Hud from './lib/components/Hud.svelte';
  import SourceInspector from './lib/components/SourceInspector.svelte';
  import ScopePanel from './lib/components/ScopePanel.svelte';
  import HelpOverlay from './lib/components/HelpOverlay.svelte';

  // theme -> DOM + persistence + auto colormap
  $effect(() => {
    document.documentElement.dataset.theme = S.theme;
    persist('theme', S.theme);
    autoColormap();
  });
  $effect(() => { void S.display.view; autoColormap(); });

  const TOOL_KEYS = { 1: 'poke', 2: 'brush', 3: 'stamp', 4: 'source', 5: 'probe' };
  const MATS = ['wall', 'absorber', 'slow', 'fast', 'eraser'];

  function onKey(e) {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const eng = engineRef.engine;
    const k = e.key;

    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? eng?.redo() : eng?.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 's') {
      e.preventDefault();
      if (eng) saveScene(S, eng);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    switch (k) {
      case ' ': e.preventDefault(); S.playing = !S.playing; break;
      case '.': eng?.stepOnce(); break;
      case '1': case '2': case '3': case '4': case '5': S.tool = TOOL_KEYS[k]; break;
      case 'r': eng?.resetField(); break;
      case 'R': eng?.resetAll(); break;
      case 'b': case 'B':
        S.brush.material = MATS[(MATS.indexOf(S.brush.material) + 1) % MATS.length];
        S.tool = 'brush';
        break;
      case '[': {
        const key = S.tool === 'brush' ? 'brush' : 'poke';
        const prop = key === 'brush' ? 'size' : 'radius';
        S[key][prop] = Math.max(1, Math.round(S[key][prop] * 0.85) - 1);
        break;
      }
      case ']': {
        const key = S.tool === 'brush' ? 'brush' : 'poke';
        const prop = key === 'brush' ? 'size' : 'radius';
        const cap = key === 'brush' ? 128 : 64;
        S[key][prop] = Math.min(cap, Math.round(S[key][prop] * 1.18) + 1);
        break;
      }
      case 'v': case 'V':
        S.display.view = VIEWS[(VIEWS.indexOf(S.display.view) + 1) % VIEWS.length];
        break;
      case 'c': case 'C': {
        const ids = CMAPS.map(c => c.id);
        S.display.colormap = ids[(ids.indexOf(S.display.colormap) + 1) % ids.length];
        S.display.cmapUser = true;
        break;
      }
      case 'g': case 'G': {
        const order = ['off', 'coarse', 'fine'];
        S.display.grid = order[(order.indexOf(S.display.grid) + 1) % order.length];
        break;
      }
      case 'd': case 'D': S.theme = S.theme === 'lab' ? 'studio' : 'lab'; break;
      case 's': if (eng) screenshot(eng.canvas); break;
      case 'o': case 'O': if (eng) openScenePicker(S, eng); break;
      case 'h': case 'H': case '?': S.helpOpen = !S.helpOpen; break;
      case 'f': case 'F':
        document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
        break;
      case 'Escape':
        if (S.helpOpen) S.helpOpen = false;
        else S.selectedSource = null;
        break;
    }
  }

  async function onDrop(e) {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f && engineRef.engine) loadScene(await f.text(), S, engineRef.engine);
  }
</script>

<svelte:window onkeydown={onKey} ondragover={(e) => e.preventDefault()} ondrop={onDrop} />

<Stage />
<Toolbar />
<Dock />
<Transport />
<Hud />
<SourceInspector />
{#if S.scope.open}<ScopePanel />{/if}
<HelpOverlay />

{#if S.hint}
  <div class="hint" aria-hidden="true">
    <div class="ring"></div>
    <p>touch the water</p>
  </div>
{/if}

<div class="toasts" aria-live="polite">
  {#each S.toasts as t (t.id)}
    <div class="toast glass">{t.msg}</div>
  {/each}
</div>
