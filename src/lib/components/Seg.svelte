<script>
  let { options, value = $bindable(), label = '', onchange = null } = $props();
  const opts = $derived(options.map(o => typeof o === 'string' ? { id: o, label: o } : o));
</script>

<div class="seg" role="radiogroup" aria-label={label}>
  {#each opts as o (o.id)}
    <button type="button" class:on={value === o.id} role="radio" aria-checked={value === o.id}
      title={o.tip || o.label}
      onclick={() => { value = o.id; onchange?.(o.id); }}>{o.label}</button>
  {/each}
</div>
