// Renders the same view with every plant forced to one representation (impostor / LOD1 / LOD0) and prints the mean colour of the
// vegetation pixels, so the three can be calibrated to match. usage: node tools/lodcheck.mjs [tag]
import { chromium } from '@playwright/test';
import { preT } from '../src/world/layout.js';
const P3 = (p) => { const q = preT(p[0], p[2]); return [q[0], p[1], q[1]]; };
import fs from 'node:fs';
const tag = process.argv[2] || 'lod', imp = process.argv[3] && process.argv[3] !== '-' ? process.argv[3].split(',').map(Number) : null, modes = (process.argv[4] || 'imp,lod1,lod0').split(',');
const VIEWS = { front: { x: 100, z: 100, yaw: 0, free: { pos: [100, 3, 102], look: [106, 9, 172] } }, back: { x: preT(-35, 2.6)[0], z: preT(-35, 2.6)[1], yaw: 2.9, free: { pos: P3([-35, 2.5, 0]), look: P3([-40, 8, 30]) } },
  swamp: { x: 0, z: 448, yaw: 0, free: { pos: [0, 2.5, 448], look: [34, 10, 482] } }, side: { x: -27, z: 323, yaw: 0, free: { pos: [-27, 3, 323], look: [-74, 9, 362] } } };
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error') console.log('console error', m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
fs.mkdirSync(`shots/${tag}`, { recursive: true });
for (const [name, v] of Object.entries(VIEWS)) {
  const row = [];
  for (const mode of modes) {
    await p.evaluate(async ({ v, mode, imp }) => { const g = window.__game; g.state.frozen = true; if (imp) { const I = g.flora.LOD.imp; I.gain.value.set(imp[0], imp[1], imp[2]); I.p.value.set(imp[3], imp[4], imp[5], imp[6]); I.thr.value = imp[7]; } g.camFree = v.free; g.goTo({ ...v, speed: 0 }); g.warp(0.3); g.flora.force(mode); g.warp(0.2); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, { v, mode, imp });
    await p.screenshot({ path: `shots/${tag}/${name}_${mode}.png` });
  }
}
await p.evaluate(() => window.__game.flora.force(null));
await b.close();
