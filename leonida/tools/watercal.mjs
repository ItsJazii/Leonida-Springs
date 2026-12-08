// water look calibration: same three views, optional uniform overrides. usage: node tools/watercal.mjs <tag> ['{"absorb":[r,g,b],"scatter":[r,g,b],"turb":0.3,"amp":[a,b,c,d]}']
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const tag = process.argv[2] || 'wc', ov = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const R = Math.PI / 180;
const VIEWS = { k22: { x: 96, z: -72, yaw: 1.62, speed: 6, cam: { yawOff: -0.05, pitch: 13 * R, dist: 7.4 } }, k19: { x: 52, z: -62, yaw: 1.95, speed: 8, cam: { yawOff: 0.45, pitch: 11 * R, dist: 7.6 } },
  k09: { x: -38, z: 3.5, yaw: 1.85, speed: 1.5, cam: { yawOff: 0.3, pitch: 24 * R, dist: 8.6 } }, k58: { x: 100, z: -72, yaw: 1.6, speed: 1.5, cam: { yawOff: 0.35, pitch: 33 * R, dist: 10 } } };
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1560, height: 878 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error') console.log('console error', m.text().slice(0, 300)); });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
fs.mkdirSync(`shots/${tag}`, { recursive: true });
for (const [name, v] of Object.entries(VIEWS)) {
  await p.evaluate(async ({ v, ov }) => { const g = window.__game, u = g.water.uniforms, s = g.sky.sunE * 0.16; g.state.frozen = true; g.camFree = null;
    if (ov.absorb) u.uAbsorb.value.set(...ov.absorb); if (ov.scatter) u.uScatter.value.set(ov.scatter[0] * s, ov.scatter[1] * s, ov.scatter[2] * s); if (ov.turb != null) u.uTurb.value = ov.turb; if (ov.amp) u.uAmp.value.set(...ov.amp);
    g.goTo(v); g.warp(1.4); g.warp(0.02); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, { v, ov });
  await p.screenshot({ path: `shots/${tag}/${name}.png` });
}
await b.close();
