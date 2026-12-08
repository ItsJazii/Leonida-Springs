// proves the water moves: top-down camera over the channel, frames 0.5 s apart; also prints how far the drifting leaves travel in 10 s
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
fs.mkdirSync('shots/flow', { recursive: true });
const view = { x: 262, z: -70, yaw: 1.6, speed: 0, free: { pos: [262, 14, -90.0], look: [262, 0, -90.01], fov: 50 } };
for (let i = 0; i < 3; i++) {
  await p.evaluate(async ({ v, i }) => { const g = window.__game; g.state.frozen = true; if (i === 0) { g.camFree = v.free; g.goTo(v); g.warp(1.5); } else g.warp(0.5); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, { v: view, i });
  await p.screenshot({ path: `shots/flow/f${i}.png` });
}
const out = await p.evaluate(() => { const g = window.__game, f = g.water.flowAt(262, -90), m = g.scene.getObjectByName('drift'), T = g.THREE, a = [], M = new T.Matrix4();
  const read = () => { const r = []; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M); r.push([M.elements[12], M.elements[14], M.elements[0] ** 2 + M.elements[2] ** 2]); } return r; };
  const p0 = read(); g.warp(10); const p1 = read(); let n = 0, dx = 0, dz = 0, sp = 0;
  for (let i = 0; i < p0.length; i++) { if (p0[i][2] < 1e-6 || p1[i][2] < 1e-6) continue; const ex = p1[i][0] - p0[i][0], ez = p1[i][1] - p0[i][1], d = Math.hypot(ex, ez); if (d > 12) continue; n++; dx += ex; dz += ez; sp += d / 10; }
  return { flowAtCamera: f.map((v) => +v.toFixed(2)), leavesTracked: n, meanLeafSpeed: +(sp / n).toFixed(3), meanDrift: [+(dx / n).toFixed(2), +(dz / n).toFixed(2)] }; });
console.log(JSON.stringify(out));
await b.close();
