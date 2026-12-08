// proves the driver moves: same camera, boat held still, frames 0.7 s apart -> mean abs pixel difference inside the driver box
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
const clip = { x: 330, y: 130, width: 420, height: 560 };
fs.mkdirSync('shots/motion', { recursive: true });
for (let i = 0; i < 4; i++) {
  await p.evaluate((i) => { const g = window.__game; g.state.frozen = true; if (i === 0) g.goTo({ x: 60, z: -66, yaw: 1.6, speed: 0, cam: { yawOff: 1.35, pitch: 0.2, dist: 4.6 } }); g.boat.hold = i < 2 ? 0 : 9; g.warp(i === 0 ? 1 : 0.7); }, i);
  await p.screenshot({ path: `shots/motion/f${i}.png`, clip });
}
console.log('hairBones', await p.evaluate(() => Object.keys(window.__game.boat.bones).filter((n) => n.startsWith('Hair'))), 'clips', await p.evaluate(() => Object.keys(window.__game.boat.actions || {})), 'errors', JSON.stringify(errs));
await b.close();
