// Fit the impostor lighting to the 3D trees: one page load, LOD1 measured once per view, then every parameter set is rendered as impostors and
// compared on the SAME pixels (all tree pixels, grey ones included). usage: node tools/impfit.mjs "g0,g1,g2,p0,p1,p2,p3,thr,lee0,lee1" ["..."]
import { chromium } from '@playwright/test';
import { preT } from '../src/world/layout.js';
const P3 = (p) => { const q = preT(p[0], p[2]); return [q[0], p[1], q[1]]; };
const FIT = process.argv.includes('--fit'), sets = process.argv.slice(2).filter((s) => !s.startsWith('--')).map((s) => s.split(',').map(Number));
const VIEWS = { front: { x: 100, z: 100, yaw: 0, free: { pos: [100, 3, 102], look: [106, 9, 172] } }, back: { x: preT(-35, 2.6)[0], z: preT(-35, 2.6)[1], yaw: 2.9, free: { pos: P3([-35, 2.5, 0]), look: P3([-40, 8, 30]) } },
  swamp: { x: 0, z: 448, yaw: 0, free: { pos: [0, 2.5, 448], look: [34, 10, 482] } }, side: { x: -27, z: 323, yaw: 0, free: { pos: [-27, 3, 323], look: [-74, 9, 362] } },
  run: { x: preT(-175, -141)[0], z: preT(-175, -141)[1], yaw: 1.65, free: { pos: P3([-178, 3, -146]), look: P3([-146, 8, -96]) } } };
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
const measure = (v, mode, imp, name) => p.evaluate(async ({ v, mode, imp, name }) => {
  const g = window.__game; g.state.frozen = true;
  g.flora.LOD.imp.range.value.set(1e5, 1e6);        // far look off while fitting: it comes in with distance, beyond the hand-over
  if (imp) { const I = g.flora.LOD.imp; I.gain.value.set(imp[0], imp[1], imp[2]); I.p.value.set(imp[3], imp[4], imp[5], imp[6]); I.thr.value = imp[7]; I.lee.value.set(imp[8] ?? 0, imp[9] ?? 0, imp[10] ?? 0); }
  g.camFree = v.free; g.goTo({ ...v, speed: 0 }); g.warp(0.3); g.flora.force(mode); g.warp(0.2);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  g.warp(0.02);
  const src = document.querySelector('canvas'), W = 320, H = 180, c = (window.__c2 ||= Object.assign(document.createElement('canvas'), { width: W, height: H })), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, W, H); const d = x.getImageData(0, Math.round(H * 0.08), W, Math.round(H * 0.47)).data, n = d.length / 4;
  window.__mask ||= {};
  if (mode === 'lod1') { const m = new Uint8Array(n); for (let i = 0; i < n; i++) { const r = d[i * 4], gg = d[i * 4 + 1], bb = d[i * 4 + 2]; m[i] = Math.min(r, gg, bb) > 150 && Math.max(r, gg, bb) - Math.min(r, gg, bb) < 40 ? 0 : 1; } window.__mask[name] = m; }
  const m = window.__mask[name]; let R = 0, G = 0, B = 0, S = 0, k = 0;
  for (let i = 0; i < n; i++) { if (!m[i]) continue; const r = d[i * 4], gg = d[i * 4 + 1], bb = d[i * 4 + 2], mx = Math.max(r, gg, bb); R += r; G += gg; B += bb; S += (mx - Math.min(r, gg, bb)) / Math.max(mx, 1); k++; }
  return [R / k, G / k, B / k, S / k];
}, { v, mode, imp, name });
const fmt = (a) => `${a[0].toFixed(0).padStart(3)},${a[1].toFixed(0).padStart(3)},${a[2].toFixed(0).padStart(3)} s${a[3].toFixed(2)}`;
const ref = {}; for (const [n, v] of Object.entries(VIEWS)) ref[n] = await measure(v, 'lod1', null, n);
console.log('LOD1   ', Object.entries(ref).map(([n, a]) => `${n} ${fmt(a)}`).join(' | '));
const cost = async (s, show) => { let err = 0; const row = [];
  for (const [n, v] of Object.entries(VIEWS)) { const a = await measure(v, 'imp', s, n); row.push(`${n} ${fmt(a)}`); err += Math.abs(a[0] - ref[n][0]) + Math.abs(a[1] - ref[n][1]) + Math.abs(a[2] - ref[n][2]) + Math.abs(a[3] - ref[n][3]) * 60; }
  if (show) console.log('IMP    ', row.join(' | '), ' err', (err / 5).toFixed(1), ' <-', s.map((v) => +v.toFixed(3)).join(',')); return err / 5; };
if (!FIT) for (const s of sets) await cost(s, true);
else { let best = sets[0].slice(); while (best.length < 11) best.push(0); let e = await cost(best, true);
  // coordinate descent: gain as one scalar (0-2 together), then every other parameter on its own
  for (const step of [0.25, 0.12, 0.06]) { for (const k of ['gain', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) for (const dir of [1, -1]) {
      const t = best.slice(); if (k === 'gain') for (let i = 0; i < 3; i++) t[i] *= 1 + dir * step; else if (k >= 8 || t[k] < 0.02) t[k] = Math.max(0, t[k] + dir * step * (k >= 8 ? 2 : 0.3)); else t[k] *= 1 + dir * step;
      const c = await cost(t, false); if (c < e - 0.05) { e = c; best = t; } }
    await cost(best, true); }
  console.log('BEST', best.map((v) => +v.toFixed(3)).join(','), 'err', e.toFixed(1)); }
await p.evaluate(() => window.__game.flora.force(null));
await b.close();
