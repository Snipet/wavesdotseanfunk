// Non-reactive probe sample rings shared between the engine hook and the scope panel.
export const CAP = 2048;
export const probeData = {
  bufs: [],          // Float32Array rings, parallel to S.probes
  idx: 0,            // shared write index
  count: 0,          // valid samples
  dt: 1 / 60         // sim-seconds per sample (last frame)
};

export function pushSamples(vals, dtF) {
  const d = probeData;
  while (d.bufs.length < vals.length) d.bufs.push(new Float32Array(CAP));
  if (d.bufs.length > vals.length) d.bufs.length = vals.length;
  for (let i = 0; i < vals.length; i++) d.bufs[i][d.idx] = vals[i];
  d.idx = (d.idx + 1) % CAP;
  d.count = Math.min(CAP, d.count + 1);
  if (dtF > 0) d.dt = dtF;
}

export function probeSeries(i, n) {
  const d = probeData;
  const buf = d.bufs[i];
  if (!buf) return null;
  const m = Math.min(n, d.count);
  const out = new Float32Array(m);
  for (let k = 0; k < m; k++) out[k] = buf[(d.idx - m + k + CAP) % CAP];
  return out;
}

export const PROBE_COLORS = ['#4fd1ff', '#ff9e64', '#7ee787', '#ff5470', '#d2a8ff', '#ffd866', '#66d9ce', '#f286c4'];
