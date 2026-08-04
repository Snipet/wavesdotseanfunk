<script>
  let {
    label, value = $bindable(), min = 0, max = 1, step = 'any',
    curve = 'lin',            // 'lin' | 'log' (min>0) | 'cube' (eases toward min)
    unit = '', dflt = null, tip = '', digits = null
  } = $props();

  const D = $derived(digits ?? (max - min > 50 ? 0 : max - min > 3 ? 1 : 3));

  function toPos(v) {
    if (curve === 'log') return Math.log(v / min) / Math.log(max / min);
    if (curve === 'cube') return Math.cbrt((v - min) / (max - min));
    return (v - min) / (max - min);
  }
  function toVal(p) {
    let v;
    if (curve === 'log') v = min * Math.pow(max / min, p);
    else if (curve === 'cube') v = min + (max - min) * p * p * p;
    else v = min + (max - min) * p;
    if (step !== 'any' && step > 0) v = Math.round(v / step) * step;
    return Math.max(min, Math.min(max, v));
  }

  let pos = $derived(toPos(value));

  function onSlide(e) { value = toVal(+e.target.value); }
  function onNum(e) {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) value = Math.max(min, Math.min(max, v));
    e.target.value = fmt(value);
  }
  function fmt(v) { return (+v).toFixed(D).replace(/\.?0+$/, '') || '0'; }
  function reset() { if (dflt !== null) value = dflt; }
</script>

<div class="param" title={tip}>
  <div class="plabel">
    <b role="button" tabindex="-1" ondblclick={reset}
      title={tip + (dflt !== null ? ' (double-click to reset)' : '')}>{label}</b>
    {#if unit}<span>{unit}</span>{/if}
  </div>
  <input type="range" min="0" max="1" step="0.001" value={pos} oninput={onSlide}
    aria-label={label} aria-valuetext={fmt(value) + ' ' + unit} />
  <input class="num" type="text" value={fmt(value)} onchange={onNum} aria-label={label + ' value'} />
</div>
