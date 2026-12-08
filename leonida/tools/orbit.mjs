// four views round a point (N, E, S, W of it), trees optionally hidden: node tools/orbit.mjs <tag> "<x> <z>" [dist] [height] [hideVeg 0|1] [js]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [tag, where, dist = '16', height = '3', hide = '0', js = ''] = process.argv.slice(2); const [x, z] = where.split(' ').map(Number);
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.spots, null, { timeout: 120000 });
await p.waitForTimeout(2500);
console.log(await p.evaluate(([hide, js]) => { const g = window.__game; if (+hide) g.scene.traverse((o) => { if (/^(veg|tree3d|cover)/.test(o.name || '')) o.visible = false; });
  try { return js ? String(new Function('g', js)(g)) : JSON.stringify(g.spots); } catch (e) { return 'ERR ' + e.message; } }, [hide, js]));
const dirs = [['n', 0, -1], ['e', 1, 0], ['s', 0, 1], ['w', -1, 0]];
for (const [n, dx, dz] of dirs) {
  await p.evaluate(([x, z, dx, dz, d, h]) => { const g = window.__game; g.goTo({ x: x + dx * (d + 30), z: z + dz * (d + 30), yaw: 0, speed: 0 }); g.camFree = { pos: [x + dx * d, h, z + dz * d], look: [x, h * 0.8, z] }; g.warp(0.5); g.state.frozen = true; }, [x, z, dx, dz, +dist, +height]);
  await p.waitForTimeout(1200); await p.screenshot({ path: `shots/${tag}/${n}.png` });
}
console.log('errors', JSON.stringify(errs)); await b.close();
