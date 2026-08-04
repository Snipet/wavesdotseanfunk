// Headless physics validation: drives the solver directly via window.__engine.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ root: process.cwd(), server: { port: 5198 } });
await server.listen();

const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await page.goto('http://localhost:5198/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__engine && window.__engine.W > 100, { timeout: 15000 });

const result = await page.evaluate(() => {
  const e = window.__engine;
  const out = {};
  e.playing = false;

  // --- 1. propagation speed: poke center, probes at 20 and 40 cells ---
  e.resetField();
  const W = e.W, H = e.H;
  e.P.probes.length = 0;
  e.P.probes.push({ x: 0.5 + 20 / W, y: 0.5 }, { x: 0.5 + 40 / W, y: 0.5 });
  e.P.poke.radius = 6; e.P.poke.strength = 1;
  e.poke(W / 2, H / 2, 1);
  const C = e.courant();
  let arr1 = -1, arr2 = -1, peak = 0;
  for (let i = 0; i < 400; i++) {
    e._substep();
    const [p1, p2] = e._readProbes();
    peak = Math.max(peak, Math.abs(p1));
    if (arr1 < 0 && Math.abs(p1) > 0.004) arr1 = i;
    if (arr2 < 0 && Math.abs(p2) > 0.004) arr2 = i;
  }
  out.speed = {
    C, arr1, arr2,
    measuredC: arr2 > arr1 && arr1 > 0 ? 20 / (arr2 - arr1) : null,
    peak
  };

  // --- 2. stability at extremes: max speed, fast media everywhere, 9-point ---
  e.P.courantFrac = 0.95; e.P.headroom = 0.95; e.P.stencil = 9;
  e.P.brush.fastSpeed = 3; e.maxMult = 3;
  for (let i = 2; i < e.mat.length; i += 4) e.mat[i] = 255; // all fast
  e._matDirty = true;
  e.frame(); // upload materials
  e.resetField();
  e.poke(W / 2, H / 2, 2);
  let worst = 0, finite = true;
  for (let i = 0; i < 600; i++) {
    e._substep();
    if ((i & 63) === 0) {
      const [p1] = e._readProbes();
      if (!Number.isFinite(p1)) finite = false;
      worst = Math.max(worst, Math.abs(p1));
    }
  }
  out.extreme = { finite, worst, C: e.courant() };

  // --- 3. continuous source amplitude sanity at defaults ---
  for (let i = 2; i < e.mat.length; i += 4) e.mat[i] = 128;
  e._matDirty = true; e.maxMult = 1;
  e.P.courantFrac = 0.4; e.P.headroom = 0.85; e.P.stencil = 5;
  e.frame();
  e.resetField();
  e.P.sources.length = 0;
  e.addSource({ x: 0.5, y: 0.5, freq: 4, amp: 1 });
  e.P.probes.length = 0;
  e.P.probes.push({ x: 0.5 + 30 / W, y: 0.5 });
  let mx = 0;
  for (let i = 0; i < 700; i++) {
    e._substep();
    const [p] = e._readProbes();
    if (Math.abs(p) > mx) mx = Math.abs(p);
  }
  out.source = { fieldAmp30cellsAway: mx };

  // --- 4. wall reflection: field should stay near zero behind a wall ---
  e.resetField();
  e.P.sources.length = 0;
  // vertical wall at x = 0.5 W, full height
  e.paintBar(W * 0.5, H / 2, H, 4, Math.PI / 2, 'wall');
  e.frame();
  e.addSource({ x: 0.25, y: 0.5, freq: 4, amp: 1 });
  e.P.probes.length = 0;
  e.P.probes.push({ x: 0.75, y: 0.5 }, { x: 0.35, y: 0.5 });
  let behind = 0, front = 0;
  for (let i = 0; i < 600; i++) {
    e._substep();
    const [b, f] = e._readProbes();
    behind = Math.max(behind, Math.abs(b));
    front = Math.max(front, Math.abs(f));
  }
  out.wall = { behind, front, blocked: behind < front * 0.02 };

  // cleanup
  e.resetAll();
  e.P.courantFrac = 0.4;
  return out;
});

console.log(JSON.stringify(result, null, 2));
await browser.close();
await server.close();

const ok =
  result.speed.measuredC && Math.abs(result.speed.measuredC - result.speed.C) / result.speed.C < 0.35 &&
  result.extreme.finite && result.extreme.worst < 10 &&
  result.source.fieldAmp30cellsAway > 0.02 && result.source.fieldAmp30cellsAway < 5 &&
  result.wall.blocked;
console.log(ok ? 'PHYSICS OK' : 'PHYSICS CHECK FAILED');
process.exit(ok ? 0 : 1);
