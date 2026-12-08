// triangle budget by object name at a boat position. usage: node tools/tris.mjs <x> <z> [yaw]
import { chromium } from '@playwright/test';
const [x, z, yaw] = [+process.argv[2], +process.argv[3], +(process.argv[4] || 1.6)];
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
const out = await p.evaluate(async (o) => {
  const g = window.__game; g.state.frozen = true; g.goTo(o); g.warp(1.5);
  const by = {};
  g.scene.traverse((m) => {
    if (!m.isMesh || !m.visible) return; let vis = true; for (let q = m.parent; q; q = q.parent) if (!q.visible) vis = false; if (!vis) return;
    const geo = m.geometry, n = (geo.index ? geo.index.count : geo.attributes.position.count) / 3, inst = m.isInstancedMesh ? m.count : (geo.isInstancedBufferGeometry ? geo.instanceCount : 1);
    const k = (m.name || m.parent?.name || 'unnamed') + (m.layers.mask === 2 ? ' [L1]' : '') + (m.castShadow ? ' [sh]' : '');
    by[k] = by[k] || { tris: 0, draws: 0 }; by[k].tris += n * inst; by[k].draws++;
  });
  const t0 = performance.now(); let f = 0; g.state.frozen = false;
  await new Promise((res) => { const tick = () => { f++; if (performance.now() - t0 > 3000) res(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  return { by, fps: f / 3, info: g.info(), flora: g.flora?.counts() };
}, { x, z, yaw, speed: 2, cam: { yawOff: 0.3, pitch: 0.5, dist: 9 } });
const rows = Object.entries(out.by).sort((a, b) => b[1].tris - a[1].tris).slice(0, 22);
for (const [k, v] of rows) console.log(String(Math.round(v.tris)).padStart(9), String(v.draws).padStart(4), k);
console.log('fps(3s real)', out.fps.toFixed(1), 'frame tris', out.info.tris, 'calls', out.info.calls);
console.log('flora', JSON.stringify(out.flora));
await b.close();
