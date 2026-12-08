// close looks at the banks, the way a player sees them when driving along a shore: node tools/banks.mjs <tag> [hour] [js]  -> shots/<tag>/b<i>.png + sheet.jpg
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const tag = process.argv[2] || 'banks', hour = process.argv[3] || 'day', js = process.argv[4] || '';
// [boat x, z, heading, camera yaw offset, pitch, distance]
const VIEWS = [[58, 168, 0, 0, 0.1, 9], [20, 150, 0.4, 0.9, 0.08, 9], [-19.9, 418.2, 0, 1.45, 0.06, 8], [-19.9, 418.2, 0, -1.45, 0.06, 8], [-60, 14, 1.57, 1.3, 0.06, 8], [-60, 14, 1.57, -1.3, 0.06, 8],
  [-162, -56, 0, 1.4, 0.07, 8], [-162, -56, 0, -1.4, 0.07, 8], [14.4, 556, 0, 1.5, 0.06, 8], [-64.7, 787.4, 0, -1.5, 0.06, 8], [60, 60, 0.2, 1.57, 0.1, 9], [-100, 246, -1.2, 1.2, 0.06, 9]];
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error' || /bucket full/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.time, null, { timeout: 180000 });
await p.waitForTimeout(2500);
await p.evaluate(([hour, js]) => { const g = window.__game; if (hour !== 'day') g.time.apply(hour); if (js) new Function('g', js)(g); }, [hour, js]);
const info = [];
for (let i = 0; i < VIEWS.length; i++) { const [x, z, yaw, yo, pitch, dist] = VIEWS[i];
  info.push(await p.evaluate(([x, z, yaw, yo, pitch, dist]) => { const g = window.__game; g.state.frozen = false; g.goTo({ x, z, yaw, speed: 0, cam: { yawOff: yo, pitch, dist } }); g.warp(0.6); g.state.frozen = true; const f = g.info(); return (f.tris / 1e6).toFixed(1) + 'M'; }, [x, z, yaw, yo, pitch, dist]));
  await p.waitForTimeout(1100); await p.screenshot({ path: `shots/${tag}/b${i}.png` }); }
console.log('tris', info.join(' '), 'errors', JSON.stringify(errs)); await b.close();
